using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Bakabase.Service.Services;

public record DiscoveryRequest(int ResourceId, DataOrigin Origin, ResourceDataType DataType, bool PromoteOnly = false);

public record DiscoveryResult
{
    public int ResourceId { get; init; }
    public DataOrigin Origin { get; init; }
    public ResourceDataType DataType { get; init; }
    public bool Success { get; init; }
    public string[]? CoverPaths { get; init; }         // when DataType=Cover
    public PlayableItem[]? PlayableItems { get; init; } // when DataType=PlayableItem
    public string? Error { get; init; }
}

public class ResourceDiscoveryService : BackgroundService
{
    private readonly ILogger<ResourceDiscoveryService> _logger;
    private readonly IServiceScopeFactory _scopeFactory;

    // SSE connections
    private readonly ConcurrentDictionary<string, SseConnection> _connections = new();

    private readonly ResourceDiscoveryQueue _queue = new();

    public ResourceDiscoveryService(
        ILogger<ResourceDiscoveryService> logger,
        IServiceScopeFactory scopeFactory)
    {
        _logger = logger;
        _scopeFactory = scopeFactory;
    }

    public string RegisterConnection(HttpResponse response)
    {
        var connectionId = Guid.NewGuid().ToString();
        var connection = new SseConnection(connectionId, response);
        _connections[connectionId] = connection;
        _logger.LogInformation("SSE connection registered: {ConnectionId}", connectionId);
        return connectionId;
    }

    public void UnregisterConnection(string connectionId)
    {
        if (_connections.TryRemove(connectionId, out _))
        {
            _logger.LogInformation("SSE connection unregistered: {ConnectionId}", connectionId);
        }
    }

    public Task SendHeartbeatAsync(string connectionId, CancellationToken ct) =>
        _connections.TryGetValue(connectionId, out var connection)
            ? connection.SendHeartbeatAsync(ct)
            : Task.CompletedTask;

    public Task EnqueueRequest(int resourceId, DataOrigin origin, ResourceDataType dataType) =>
        EnqueueRequests([new DiscoveryRequest(resourceId, origin, dataType)]);

    internal Task EnqueueRequests(IEnumerable<DiscoveryRequest> requests)
    {
        _queue.Enqueue(requests);
        return Task.CompletedTask;
    }

    private async Task BroadcastResult(DiscoveryResult result)
    {
        var deadConnections = new List<string>();

        foreach (var (connectionId, connection) in _connections)
        {
            try
            {
                await connection.SendResultAsync(result);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to send result to connection {ConnectionId}", connectionId);
                deadConnections.Add(connectionId);
            }
        }

        // Clean up dead connections
        foreach (var connectionId in deadConnections)
        {
            _connections.TryRemove(connectionId, out _);
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _logger.LogInformation("ResourceDiscoveryService started");

        // One slow directory scan or external provider must not block every visible card.
        await Task.WhenAll(Enumerable.Range(0, ResourceDiscoveryQueue.MaxWorkers)
            .Select(_ => ConsumeAsync(stoppingToken)));
        _logger.LogInformation("ResourceDiscoveryService stopped");
    }

    private async Task ConsumeAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            var request = await _queue.TakeAsync(stoppingToken);
            DiscoveryResult result;

            try
            {
                result = await ProcessRequest(request, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error processing discovery request for resource {ResourceId}", request.ResourceId);

                result = new DiscoveryResult
                {
                    ResourceId = request.ResourceId,
                    Origin = request.Origin,
                    DataType = request.DataType,
                    Success = false,
                    Error = ex.Message
                };
            }
            finally
            {
                // A new subscriber arriving during broadcast may not be in its connection snapshot.
                _queue.Complete(request);
            }

            await BroadcastResult(result);
        }
    }

    private async Task<DiscoveryResult> ProcessRequest(DiscoveryRequest request, CancellationToken ct)
    {
        using var scope = _scopeFactory.CreateScope();
        var resourceService = scope.ServiceProvider.GetRequiredService<IResourceService>();

        // Loading covers also hydrates all resource properties. A playback request only needs
        // its own cache and source links, just like IResourceService.DiscoverPlayableItems.
        var resource = await resourceService.Get(request.ResourceId, request.DataType == ResourceDataType.PlayableItem
            ? ResourceAdditionalItem.PlayableItem
            : ResourceAdditionalItem.Cover);
        if (resource == null)
            throw new InvalidOperationException($"Resource {request.ResourceId} no longer exists. Refresh the resource list.");

        DiscoveryResult result;

        if (request.DataType == ResourceDataType.Cover)
        {
            var coverProviders = scope.ServiceProvider.GetRequiredService<IEnumerable<ICoverProvider>>();
            var provider = coverProviders.FirstOrDefault(p => p.Origin == request.Origin);

            string[]? coverPaths = null;
            if (provider != null && provider.AppliesTo(resource))
            {
                var covers = await provider.GetCoversAsync(resource, ct);
                coverPaths = covers?.ToArray();
            }

            result = new DiscoveryResult
            {
                ResourceId = request.ResourceId,
                Origin = request.Origin,
                DataType = request.DataType,
                Success = true,
                CoverPaths = coverPaths,
            };
        }
        else if (request.DataType == ResourceDataType.PlayableItem)
        {
            var playableItemProviders = scope.ServiceProvider.GetRequiredService<IEnumerable<IPlayableItemProvider>>();
            var provider = playableItemProviders.FirstOrDefault(p => p.Origin == request.Origin);

            PlayableItem[]? items = null;
            if (provider != null && provider.AppliesTo(resource))
            {
                var providerResult = await provider.GetPlayableItemsAsync(resource, ct);
                items = providerResult.Items.Count > 0 ? providerResult.Items.ToArray() : null;
            }

            result = new DiscoveryResult
            {
                ResourceId = request.ResourceId,
                Origin = request.Origin,
                DataType = request.DataType,
                Success = true,
                PlayableItems = items,
            };
        }
        else
        {
            result = new DiscoveryResult
            {
                ResourceId = request.ResourceId,
                Origin = request.Origin,
                DataType = request.DataType,
                Success = false,
                Error = $"Unsupported data type: {request.DataType}"
            };
        }

        _logger.LogDebug("Discovery completed for resource {ResourceId}", request.ResourceId);
        return result;
    }

    private class SseConnection
    {
        private readonly string _connectionId;
        private readonly HttpResponse _response;
        private readonly SemaphoreSlim _writeLock = new(1, 1);

        public SseConnection(string connectionId, HttpResponse response)
        {
            _connectionId = connectionId;
            _response = response;
        }

        public async Task SendResultAsync(DiscoveryResult result)
        {
            await _writeLock.WaitAsync();
            try
            {
                var eventType = result.Success ? "result" : "error";
                var json = System.Text.Json.JsonSerializer.Serialize(result, System.Text.Json.JsonSerializerOptions.Web);

                await _response.WriteAsync($"event: {eventType}\n");
                await _response.WriteAsync($"data: {json}\n\n");
                await _response.Body.FlushAsync();
            }
            finally
            {
                _writeLock.Release();
            }
        }

        public async Task SendHeartbeatAsync(CancellationToken ct)
        {
            await _writeLock.WaitAsync(ct);
            try
            {
                await _response.WriteAsync(": heartbeat\n\n", ct);
                await _response.Body.FlushAsync(ct);
            }
            finally
            {
                _writeLock.Release();
            }
        }
    }
}
