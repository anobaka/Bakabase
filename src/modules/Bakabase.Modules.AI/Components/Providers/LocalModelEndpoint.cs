using System.Net;
using System.Net.Sockets;
using Bakabase.Modules.AI.Models.Db;
using Bakabase.Modules.AI.Models.Domain;

namespace Bakabase.Modules.AI.Components.Providers;

public static class LocalModelEndpoint
{
    public static bool IsConfiguredLocalLlm(AiProviderDbModel provider)
    {
        if (provider.Kind is not (AiProviderKind.Ollama or AiProviderKind.OpenAI)) return false;
        if (string.IsNullOrWhiteSpace(provider.Endpoint)) return provider.Kind == AiProviderKind.Ollama;
        return Uri.TryCreate(provider.Endpoint, UriKind.Absolute, out var uri) &&
               uri.Scheme is "http" or "https" && IsLocal(uri);
    }

    internal static bool IsLocal(Uri endpoint)
    {
        if (endpoint.IsLoopback) return true;
        // Docker Desktop's explicit host alias reaches the local model server from a container.
        // Do not resolve or broadly trust arbitrary DNS names for template-specific overrides.
        if (string.Equals(endpoint.DnsSafeHost, "host.docker.internal", StringComparison.OrdinalIgnoreCase)) return true;
        if (!IPAddress.TryParse(endpoint.DnsSafeHost, out var address)) return false;
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        var bytes = address.GetAddressBytes();
        if (address.AddressFamily == AddressFamily.InterNetwork)
            return bytes[0] == 10 || bytes[0] == 172 && bytes[1] is >= 16 and <= 31 || bytes[0] == 192 && bytes[1] == 168;
        return address.AddressFamily == AddressFamily.InterNetworkV6 && (bytes[0] & 0xfe) == 0xfc;
    }
}
