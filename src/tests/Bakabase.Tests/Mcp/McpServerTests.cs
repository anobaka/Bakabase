using System.Net;
using System.Text.Json;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Modules.RemoteAccess.Abstractions.Services;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Bakabase.Service.Components;
using Bakabase.Service.Components.Mcp;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Tests.RemoteAccess.Service;
using Bootstrap.Components.Doc.Swagger;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using Swashbuckle.AspNetCore.Annotations;
using Swashbuckle.AspNetCore.Swagger;

namespace Bakabase.Tests.Mcp;

[TestClass]
public class McpServerTests
{
    [TestMethod]
    public async Task EveryPublishedOperationHasOneToolWithTwoDescriptionsAndSelfContainedReferences()
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { ApplicationName = typeof(BakabaseStartup).Assembly.GetName().Name });
        builder.Services.AddMvc().AddApplicationPart(typeof(BakabaseStartup).Assembly).AddNewtonsoftJson();
        builder.Services.AddBootstrapSwaggerGen<BakabaseSwaggerCustomModelDocumentFilter>("v1", "API");
        await using var app = builder.Build();
        var swagger = app.Services.GetRequiredService<ISwaggerProvider>();
        var catalog = new McpApiCatalog(swagger);
        var expected = swagger.GetSwagger("v1").Paths.SelectMany(p => p.Value.Operations.Keys
            .Select(method => $"{method.ToString().ToUpperInvariant()} {p.Key}")).ToHashSet();
        var names = new HashSet<string>();
        string? cursor = null;
        do
        {
            var en = catalog.List(cursor, false);
            var zh = catalog.List(cursor, true);
            foreach (var (first, second) in en.Tools.Zip(zh.Tools))
            {
                Assert.AreEqual(first.Name, second.Name);
                Assert.IsTrue(names.Add(first.Name));
                Assert.AreNotEqual(first.Description, second.Description);
                Assert.IsFalse(second.Description!.Contains("调用 Bakabase 的"), first.Name);
                var op = catalog.Find(first.Name);
                Assert.IsTrue(expected.Remove($"{op.Method} {op.Path}"), first.Name);
                foreach (var reference in References(first.InputSchema))
                {
                    StringAssert.StartsWith(reference, "#/$defs/");
                    Assert.IsTrue(first.InputSchema.GetProperty("$defs").TryGetProperty(reference[8..], out _), reference);
                }
            }
            cursor = en.NextCursor;
        } while (cursor != null);
        Assert.AreEqual(0, expected.Count);
    }

    private static IEnumerable<string> References(JsonElement node)
    {
        if (node.ValueKind == JsonValueKind.Object)
            foreach (var field in node.EnumerateObject())
            {
                if (field.Name == "$ref") yield return field.Value.GetString()!;
                foreach (var reference in References(field.Value)) yield return reference;
            }
        if (node.ValueKind == JsonValueKind.Array)
            foreach (var value in node.EnumerateArray())
            foreach (var reference in References(value)) yield return reference;
    }

    private static Task<ServiceGateHost> Start() => ServiceGateHost.StartAsync(
        [typeof(GuardProbeController), typeof(McpBindingProbeController)],
        services =>
        {
            services.AddBootstrapSwaggerGen<BakabaseSwaggerCustomModelDocumentFilter>("v1", "API");
            services.AddBakabaseMcp();
        }, mapHubs: routes => routes.MapMcp("/mcp").ExcludeFromDescription(), beforeGates: app => app.UseBakabaseMcp());

    [TestMethod]
    public async Task StandardClientDiscoversAndCallsJsonMultipartAndBinaryEndpoints()
    {
        await using var host = await Start();
        await using var client = await McpClient.CreateAsync(new HttpClientTransport(new() { Endpoint = new Uri(host.Origin + "/mcp?lang=en") }));
        var tools = await client.ListToolsAsync();
        Assert.IsTrue(tools.Any(t => t.Name == "EchoMcpBinding"));
        var result = await client.CallToolAsync("EchoMcpBinding", new Dictionary<string, object?>
        {
            ["path"] = new { id = 17 }, ["query"] = new { tags = new[] { "A&B", "空 格" } },
            ["body"] = new { title = "hello" }
        });
        Assert.IsFalse(result.IsError == true, string.Join(" ", result.Content.OfType<TextContentBlock>().Select(c => c.Text)));
        var value = JsonDocument.Parse(((TextContentBlock)result.Content[0]).Text).RootElement;
        Assert.AreEqual(17, value.GetProperty("id").GetInt32());
        Assert.AreEqual("空 格", value.GetProperty("tags")[1].GetString());
        Assert.AreEqual("hello", value.GetProperty("title").GetString());

        var upload = await client.CallToolAsync("EchoMcpUpload", new Dictionary<string, object?>
        { ["body"] = new { file = new { fileName = "sample.bin", base64 = "AP8=" } } });
        Assert.IsFalse(upload.IsError == true, string.Join(" ", upload.Content.OfType<TextContentBlock>().Select(c => c.Text)));
        var blob = (BlobResourceContents)((EmbeddedResourceBlock)upload.Content.Single()).Resource;
        CollectionAssert.AreEqual(new byte[] { 0, 255 }, blob.DecodedData.ToArray());
    }

    [TestMethod]
    public async Task AnMcpCallKeepsTheRemoteDeviceAndRequiresTheTargetActionsPermissions()
    {
        await using var host = await Start();
        var operation = host.Services.GetRequiredService<McpApiCatalog>().List(null, false)
            .Tools.Single(t => t.Description!.EndsWith("(GET /test-probe/read)")).Name;
        var devices = host.Services.GetRequiredService<IRemoteDeviceService>();
        var code = await devices.IssuePairingCodeAsync();
        var key = (await devices.PairWithCodeAsync(code.Code, "MCP", RemoteDevicePlatform.Windows)).Credentials!;

        async Task<(HttpStatusCode Status, string Body)> Call(bool paired = false, string? origin = null)
        {
            var json = JsonSerializer.Serialize(new { jsonrpc = "2.0", id = 1, method = "tools/call", @params = new {name = operation} });
            using var request = host.Request(HttpMethod.Post, "/mcp", origin: origin, json: json);
            request.Headers.Add("Accept", "application/json, text/event-stream");
            request.Headers.Add("MCP-Protocol-Version", "2025-11-25");
            request.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.0.2.5");
            if (paired)
            {
                var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
                var nonce = Guid.NewGuid().ToString("N");
                var canonical = RemoteRequestSignature.BuildCanonicalString(key.DeviceId, "POST", "/mcp", "", timestamp,
                    nonce, RemoteRequestSignature.HashBody(await request.Content!.ReadAsByteArrayAsync()));
                request.Headers.Add("Authorization", RemoteRequestSignature.BuildHeader(key.DeviceId, timestamp, nonce,
                    RemoteRequestSignature.Sign(RemoteRequestSignature.FromBase64Url(key.Key), canonical)));
            }
            using var response = await host.SendAsync(request);
            return (response.StatusCode, await response.Content.ReadAsStringAsync());
        }

        var guest = await Call();
        Assert.AreEqual(HttpStatusCode.OK, guest.Status, guest.Body);
        StringAssert.Contains(guest.Body, "HTTP 403");
        host.Remote.RequirePairing = true;
        Assert.AreEqual(HttpStatusCode.Unauthorized, (await Call()).Status);
        var allowed = await Call(paired: true);
        StringAssert.Contains(allowed.Body, "read");
        Assert.IsFalse(allowed.Body.Contains("HTTP 403"));
        Assert.AreEqual(HttpStatusCode.Forbidden, (await Call(origin: "https://unrelated.example")).Status);
    }
}

[ApiController, Route("mcp-binding-probe")]
public sealed class McpBindingProbeController : ControllerBase
{
    public sealed record Input(string Title);

    [RemoteAccessible, HttpPost("{id:int}"), SwaggerOperation(OperationId = "EchoMcpBinding")]
    public object Echo(int id, [FromQuery] string[] tags, [FromBody] Input input) => new { id, tags, input.Title };

    [RemoteAccessible, HttpPost("upload"), SwaggerOperation(OperationId = "EchoMcpUpload")]
    public async Task<IActionResult> Upload(IFormFile file)
    {
        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer);
        return File(buffer.ToArray(), "application/octet-stream");
    }
}
