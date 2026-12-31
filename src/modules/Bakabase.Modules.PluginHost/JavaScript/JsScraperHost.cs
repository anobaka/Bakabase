using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Bakabase.Modules.PluginHost.Loading;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;
using CsQuery;
using Jint;
using Jint.Native;
using Jint.Native.Json;
using Jint.Native.Object;
using Jint.Runtime.Interop;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.PluginHost.JavaScript;

/// <summary>
/// Sandboxed JavaScript rule execution host (<see cref="PluginRuntimeKind.JavaScriptRule"/>)
/// powered by <see cref="Engine"/> (Jint) with CLR reflection disabled and bounded CPU/memory/HTTP limits.
/// </summary>
internal static class JsScraperHost
{
    public const int MaxScriptBytes = 2 * 1024 * 1024;
    public const int MaxHttpResponseBytes = 8 * 1024 * 1024;

    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly IReadOnlyList<PluginEnhancerTargetDescriptor> DefaultTargets =
    [
        new("title", "Title"),
        new("introduction", "Introduction"),
        new("cover", "Cover", IsMultiple: true),
        new("tags", "Tags", IsMultiple: true),
        new("rating", "Rating")
    ];

    public static void RegisterJavaScriptRulePlugin(
        PluginManifest manifest,
        string installDirectory,
        string entryPath,
        IPluginRegistrationBuilder builder,
        IPluginHostContext hostContext)
    {
        var fileInfo = new FileInfo(entryPath);
        if (fileInfo.Length > MaxScriptBytes)
        {
            throw new InvalidDataException(
                $"JavaScript rule entry '{manifest.EntryFile}' exceeds the {MaxScriptBytes} byte limit.");
        }

        var normalizedRelativeEntry = manifest.EntryFile.Replace('\\', '/').TrimStart('/');
        var probe = ProbeModuleExports(installDirectory, normalizedRelativeEntry);

        var adapter = new JsRulePluginRuntime(
            installDirectory,
            normalizedRelativeEntry,
            hostContext,
            probe);

        builder.AddEnhancer(adapter);
        if (probe.HasIdentityLookup)
        {
            builder.AddIdentityLookup(adapter);
        }

        if (probe.HasAuth)
        {
            builder.AddAuthHttp(adapter);
        }

        if (probe.HasActionHandler)
        {
            builder.AddActionHandler(adapter);
        }
    }

    private sealed record ModuleExportProbe(
        bool RequiresLocalFiles,
        IReadOnlyList<PluginEnhancerTargetDescriptor> Targets,
        PluginFormSchema? OptionsSchema,
        bool HasIdentityLookup,
        bool HasAuth,
        bool SupportsProxy,
        string? CookieCaptureStartUrl,
        PluginFormSchema? ConfigurationSchema,
        bool HasActionHandler);

    private static ModuleExportProbe ProbeModuleExports(string installDirectory, string relativeEntry)
    {
        using var engine = CreateSandboxedEngine(installDirectory, CancellationToken.None);
        InstallStubHostApi(engine);
        var moduleNamespace = LoadScriptNamespace(engine, installDirectory, relativeEntry);

        var requiresLocalFiles = TryReadBoolean(moduleNamespace, "requiresLocalFiles");
        var targets = TryDeserializeExport<List<PluginEnhancerTargetDescriptor>>(engine, moduleNamespace, "targets")
                      ?? DefaultTargets.ToList();
        if (targets.Count == 0)
        {
            targets = DefaultTargets.ToList();
        }

        var optionsSchema = TryDeserializeExport<PluginFormSchema>(engine, moduleNamespace, "optionsSchema");
        var hasIdentity = IsCallable(moduleNamespace, "lookupIdentity") ||
                          IsCallable(moduleNamespace, "tryParseSharedUrl");

        var authJson = TrySerializeExport(engine, moduleNamespace, "auth");
        var hasValidateCookie = IsCallable(moduleNamespace, "validateCookie");
        var hasAuth = authJson != null || hasValidateCookie;
        var supportsProxy = true;
        string? cookieCaptureUrl = null;
        PluginFormSchema? configSchema = null;

        if (authJson != null)
        {
            using var doc = JsonDocument.Parse(authJson);
            if (doc.RootElement.ValueKind == JsonValueKind.Object)
            {
                if (doc.RootElement.TryGetProperty("supportsProxy", out var spProp) &&
                    spProp.ValueKind is JsonValueKind.True or JsonValueKind.False)
                {
                    supportsProxy = spProp.GetBoolean();
                }

                if (doc.RootElement.TryGetProperty("cookieCaptureStartUrl", out var urlProp) &&
                    urlProp.ValueKind == JsonValueKind.String)
                {
                    cookieCaptureUrl = urlProp.GetString();
                }

                if (doc.RootElement.TryGetProperty("configurationSchema", out var schemaProp) &&
                    schemaProp.ValueKind == JsonValueKind.Object)
                {
                    configSchema = schemaProp.Deserialize<PluginFormSchema>(WebJson);
                }
            }
        }

        var hasActions = IsCallable(moduleNamespace, "invokeAction");

        return new ModuleExportProbe(
            requiresLocalFiles,
            targets,
            optionsSchema,
            hasIdentity,
            hasAuth,
            supportsProxy,
            cookieCaptureUrl,
            configSchema,
            hasActions);
    }

    private static Engine CreateSandboxedEngine(string installDirectory, CancellationToken ct) =>
        new(opts =>
        {
            opts.LimitMemory(64_000_000)
                .MaxStatements(500_000)
                .LimitRecursion(64)
                .TimeoutInterval(TimeSpan.FromSeconds(15))
                .CancellationToken(ct);
            opts.Host.StringCompilationAllowed = false;
            opts.Interop.Enabled = false;
            opts.Interop.AllowGetType = false;
            opts.Constraints.MaxArraySize = 100_000;
            opts.Constraints.RegexTimeout = TimeSpan.FromMilliseconds(250);
            opts.EnableModules(Path.GetFullPath(installDirectory), restrictToBasePath: true);
        });

    private static ObjectInstance LoadScriptNamespace(Engine engine, string installDirectory, string relativeEntry) =>
        engine.Modules.Import("./" + relativeEntry);

    private static void InstallStubHostApi(Engine engine)
    {
        var parser = new JsonParser(engine);
        engine.SetValue("baka", parser.Parse("""{"http":{},"html":{},"options":{}}"""));
    }

    private static void InstallLiveHostApi(
        Engine engine,
        IPluginHostContext context,
        JsonDocument? savedOptions,
        List<string> logs,
        ILogger logger,
        CancellationToken ct)
    {
        var parser = new JsonParser(engine);
        var serializer = new Jint.Native.Json.JsonSerializer(engine);

        var baka = new Jint.Native.JsObject(engine);
        var http = new Jint.Native.JsObject(engine);
        var html = new Jint.Native.JsObject(engine);
        var options = new Jint.Native.JsObject(engine);

        var optionsRawJson = savedOptions?.RootElement.GetRawText() ?? "{}";

        options.FastSetDataProperty("get", new ClrFunction(engine, "get", (_, _) => parser.Parse(optionsRawJson)));
        baka.FastSetDataProperty("log", new ClrFunction(engine, "log", (_, args) =>
        {
            var text = args.Length > 0 ? args[0].ToString() : string.Empty;
            logs.Add(text);
            logger.LogDebug("[JsRule:{PluginId}] {Message}", context.PluginId, text);
            return JsValue.Undefined;
        }));

        http.FastSetDataProperty("get", new ClrFunction(engine, "get", (_, args) =>
        {
            var url = args.Length > 0 && args[0].IsString()
                ? args[0].AsString()
                : throw new ArgumentException("baka.http.get requires a URL string.");
            var headers = ParseHeaderDictionary(serializer, args.Length > 1 ? args[1] : JsValue.Undefined);
            var responseJson = SendBoundedHttp(context, HttpMethod.Get, url, null, null, headers, ct);
            return parser.Parse(responseJson);
        }));

        http.FastSetDataProperty("post", new ClrFunction(engine, "post", (_, args) =>
        {
            var url = args.Length > 0 && args[0].IsString()
                ? args[0].AsString()
                : throw new ArgumentException("baka.http.post requires a URL string.");
            var body = args.Length > 1 && !args[1].IsNull() && !args[1].IsUndefined()
                ? (args[1].IsString() ? args[1].AsString() : serializer.Serialize(args[1]).AsString())
                : string.Empty;
            var contentType = args.Length > 2 && args[2].IsString() ? args[2].AsString() : "application/json";
            var headers = ParseHeaderDictionary(serializer, args.Length > 3 ? args[3] : JsValue.Undefined);
            var responseJson = SendBoundedHttp(context, HttpMethod.Post, url, body, contentType, headers, ct);
            return parser.Parse(responseJson);
        }));

        html.FastSetDataProperty("select", new ClrFunction(engine, "select", (_, args) =>
        {
            var markup = args.Length > 0 ? args[0].ToString() : string.Empty;
            var selector = args.Length > 1 ? args[1].ToString() : string.Empty;
            var cq = CQ.Create(markup);
            var elements = cq[selector].Select(el =>
            {
                var attrs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                if (el.HasAttributes)
                {
                    foreach (var kv in el.Attributes)
                    {
                        attrs[kv.Key] = kv.Value;
                    }
                }

                return new
                {
                    text = el.Cq().Text().Trim(),
                    html = el.InnerHTML ?? string.Empty,
                    attrs
                };
            }).ToList();
            return parser.Parse(System.Text.Json.JsonSerializer.Serialize(elements, WebJson));
        }));

        html.FastSetDataProperty("selectText", new ClrFunction(engine, "selectText", (_, args) =>
        {
            var markup = args.Length > 0 ? args[0].ToString() : string.Empty;
            var selector = args.Length > 1 ? args[1].ToString() : string.Empty;
            var cq = CQ.Create(markup);
            var first = cq[selector].FirstOrDefault();
            return first == null ? JsValue.Null : new JsString(first.Cq().Text().Trim());
        }));

        html.FastSetDataProperty("selectAttr", new ClrFunction(engine, "selectAttr", (_, args) =>
        {
            var markup = args.Length > 0 ? args[0].ToString() : string.Empty;
            var selector = args.Length > 1 ? args[1].ToString() : string.Empty;
            var attr = args.Length > 2 ? args[2].ToString() : string.Empty;
            var cq = CQ.Create(markup);
            var first = cq[selector].FirstOrDefault();
            var val = first?.GetAttribute(attr);
            return val == null ? JsValue.Null : new JsString(val);
        }));

        baka.FastSetDataProperty("http", http);
        baka.FastSetDataProperty("html", html);
        baka.FastSetDataProperty("options", options);
        engine.SetValue("baka", baka);
    }

    private static Dictionary<string, string>? ParseHeaderDictionary(
        Jint.Native.Json.JsonSerializer serializer,
        JsValue value)
    {
        if (value.IsUndefined() || value.IsNull())
        {
            return null;
        }

        var raw = serializer.Serialize(value);
        return raw.IsString()
            ? System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, string>>(raw.AsString(), WebJson)
            : null;
    }

    private static string SendBoundedHttp(
        IPluginHostContext context,
        HttpMethod method,
        string url,
        string? body,
        string? contentType,
        Dictionary<string, string>? headers,
        CancellationToken ct)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            throw new ArgumentException($"Only absolute HTTP(S) URLs are supported by baka.http: '{url}'.");
        }

        using var client = context.Tools.CreateHttpClient(useProxy: true);
        using var req = new HttpRequestMessage(method, uri);
        if (headers != null)
        {
            foreach (var (k, v) in headers)
            {
                req.Headers.TryAddWithoutValidation(k, v);
            }
        }

        if (body != null)
        {
            req.Content = new StringContent(body, Encoding.UTF8);
            if (!string.IsNullOrWhiteSpace(contentType))
            {
                req.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(contentType);
            }
        }

        using var resp = client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).GetAwaiter().GetResult();
        using var stream = resp.Content.ReadAsStream(ct);
        using var buffer = new MemoryStream();
        var chunk = new byte[16 * 1024];
        int read;
        while ((read = stream.Read(chunk, 0, chunk.Length)) > 0)
        {
            if (buffer.Length + read > MaxHttpResponseBytes)
            {
                throw new InvalidDataException($"HTTP response from '{uri}' exceeded {MaxHttpResponseBytes} bytes.");
            }

            buffer.Write(chunk, 0, read);
        }

        var respHeaders = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var h in resp.Headers)
        {
            respHeaders[h.Key] = string.Join(", ", h.Value);
        }

        foreach (var h in resp.Content.Headers)
        {
            respHeaders[h.Key] = string.Join(", ", h.Value);
        }

        var text = Encoding.UTF8.GetString(buffer.ToArray());
        return System.Text.Json.JsonSerializer.Serialize(new
        {
            status = (int)resp.StatusCode,
            ok = resp.IsSuccessStatusCode,
            headers = respHeaders,
            text
        }, WebJson);
    }

    private static bool IsCallable(ObjectInstance ns, string exportName)
    {
        var prop = ns.Get(exportName);
        return !prop.IsUndefined() && !prop.IsNull() && prop is Jint.Native.Function.Function;
    }

    private static bool TryReadBoolean(ObjectInstance ns, string exportName)
    {
        var prop = ns.Get(exportName);
        return prop.IsBoolean() && prop.AsBoolean();
    }

    private static string? TrySerializeExport(Engine engine, ObjectInstance ns, string exportName)
    {
        var prop = ns.Get(exportName);
        if (prop.IsUndefined() || prop.IsNull())
        {
            return null;
        }

        var serialized = new Jint.Native.Json.JsonSerializer(engine).Serialize(prop);
        return serialized.IsString() ? serialized.AsString() : null;
    }

    private static T? TryDeserializeExport<T>(Engine engine, ObjectInstance ns, string exportName)
    {
        var json = TrySerializeExport(engine, ns, exportName);
        return json == null ? default : System.Text.Json.JsonSerializer.Deserialize<T>(json, WebJson);
    }

    private sealed class JsRulePluginRuntime(
        string installDirectory,
        string relativeEntry,
        IPluginHostContext hostContext,
        ModuleExportProbe probe) :
        IPluginEnhancerContributor,
        IPluginIdentityLookupContributor,
        IPluginAuthHttpContributor,
        IPluginActionHandler
    {
        private readonly ILogger _logger = hostContext.LoggerFactory.CreateLogger($"Bakabase.JsRule.{hostContext.PluginId}");

        public bool RequiresLocalFiles => probe.RequiresLocalFiles;
        public IReadOnlyList<PluginEnhancerTargetDescriptor> Targets => probe.Targets;
        public PluginFormSchema? OptionsSchema => probe.OptionsSchema;

        public bool SupportsProxy => probe.SupportsProxy;
        public string? CookieCaptureStartUrl => probe.CookieCaptureStartUrl;
        public PluginFormSchema? ConfigurationSchema => probe.ConfigurationSchema;

        public async Task<PluginEnhanceResult> EnhanceAsync(PluginEnhanceRequest request, CancellationToken ct = default)
        {
            using var savedOptions = await hostContext.ReadOptionsJsonAsync(ct);
            var logs = new List<string>();
            using var engine = CreateSandboxedEngine(installDirectory, ct);
            InstallLiveHostApi(engine, hostContext, savedOptions, logs, _logger, ct);
            var ns = LoadScriptNamespace(engine, installDirectory, relativeEntry);

            var enhanceFn = ns.Get("enhance");
            if (enhanceFn.IsUndefined() || enhanceFn.IsNull())
            {
                return new PluginEnhanceResult(request.ExternalId, [], logs);
            }

            var parser = new JsonParser(engine);
            var reqJson = System.Text.Json.JsonSerializer.Serialize(new
            {
                keywordOrPath = request.KeywordOrPath,
                externalId = request.ExternalId,
                options = request.Options
            }, WebJson);

            var resultVal = engine.Invoke(enhanceFn, parser.Parse(reqJson)).UnwrapIfPromise();
            if (resultVal.IsNull() || resultVal.IsUndefined())
            {
                return new PluginEnhanceResult(null, [], logs);
            }

            var serialized = new Jint.Native.Json.JsonSerializer(engine).Serialize(resultVal);
            if (!serialized.IsString())
            {
                return new PluginEnhanceResult(null, [], logs);
            }

            using var doc = JsonDocument.Parse(serialized.AsString());
            var root = doc.RootElement;
            string? matchedId = null;
            if (root.TryGetProperty("matchedExternalId", out var idEl) && idEl.ValueKind == JsonValueKind.String)
            {
                matchedId = idEl.GetString();
            }

            var values = new List<PluginEnhancedFieldValue>();
            if (root.TryGetProperty("values", out var valsEl))
            {
                if (valsEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (var item in valsEl.EnumerateArray())
                    {
                        if (item.ValueKind == JsonValueKind.Object &&
                            item.TryGetProperty("targetKey", out var kEl) &&
                            kEl.ValueKind == JsonValueKind.String &&
                            item.TryGetProperty("value", out var vEl) &&
                            vEl.ValueKind != JsonValueKind.Null &&
                            vEl.ValueKind != JsonValueKind.Undefined)
                        {
                            values.Add(new PluginEnhancedFieldValue(kEl.GetString()!, vEl.Clone()));
                        }
                    }
                }
                else if (valsEl.ValueKind == JsonValueKind.Object)
                {
                    foreach (var prop in valsEl.EnumerateObject())
                    {
                        if (prop.Value.ValueKind != JsonValueKind.Null && prop.Value.ValueKind != JsonValueKind.Undefined)
                        {
                            values.Add(new PluginEnhancedFieldValue(prop.Name, prop.Value.Clone()));
                        }
                    }
                }
            }

            return new PluginEnhanceResult(matchedId, values, logs);
        }

        public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
        {
            using var savedOptions = await hostContext.ReadOptionsJsonAsync(ct);
            using var engine = CreateSandboxedEngine(installDirectory, ct);
            InstallLiveHostApi(engine, hostContext, savedOptions, [], _logger, ct);
            var ns = LoadScriptNamespace(engine, installDirectory, relativeEntry);

            var fn = ns.Get("lookupIdentity");
            if (fn.IsUndefined() || fn.IsNull())
            {
                return null;
            }

            var res = engine.Invoke(fn, sourceKey).UnwrapIfPromise();
            if (res.IsNull() || res.IsUndefined())
            {
                return null;
            }

            var json = new Jint.Native.Json.JsonSerializer(engine).Serialize(res);
            if (!json.IsString())
            {
                return null;
            }

            return System.Text.Json.JsonSerializer.Deserialize<PluginExternalIdentityDetail>(json.AsString(), WebJson);
        }

        public bool TryParseSharedUrl(Uri url, out string sourceKey)
        {
            sourceKey = string.Empty;
            using var engine = CreateSandboxedEngine(installDirectory, CancellationToken.None);
            InstallStubHostApi(engine);
            var ns = LoadScriptNamespace(engine, installDirectory, relativeEntry);
            var fn = ns.Get("tryParseSharedUrl");
            if (fn.IsUndefined() || fn.IsNull())
            {
                return false;
            }

            var res = engine.Invoke(fn, url.AbsoluteUri);
            if (!res.IsString())
            {
                return false;
            }

            var str = res.AsString().Trim();
            if (string.IsNullOrEmpty(str))
            {
                return false;
            }

            sourceKey = str;
            return true;
        }

        public async Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default)
        {
            using var savedOptions = await hostContext.ReadOptionsJsonAsync(ct);
            using var engine = CreateSandboxedEngine(installDirectory, ct);
            InstallLiveHostApi(engine, hostContext, savedOptions, [], _logger, ct);
            var ns = LoadScriptNamespace(engine, installDirectory, relativeEntry);

            var fn = ns.Get("validateCookie");
            if (fn.IsUndefined() || fn.IsNull())
            {
                return new PluginCookieValidationResult(!string.IsNullOrWhiteSpace(cookie));
            }

            var res = engine.Invoke(fn, cookie).UnwrapIfPromise();
            var json = new Jint.Native.Json.JsonSerializer(engine).Serialize(res);
            if (!json.IsString())
            {
                return new PluginCookieValidationResult(false, ErrorMessage: "validateCookie returned no result.");
            }

            return System.Text.Json.JsonSerializer.Deserialize<PluginCookieValidationResult>(json.AsString(), WebJson)
                   ?? new PluginCookieValidationResult(false);
        }

        public async Task<JsonElement?> InvokeActionAsync(string actionName, JsonElement payload, CancellationToken ct = default)
        {
            using var savedOptions = await hostContext.ReadOptionsJsonAsync(ct);
            using var engine = CreateSandboxedEngine(installDirectory, ct);
            InstallLiveHostApi(engine, hostContext, savedOptions, [], _logger, ct);
            var ns = LoadScriptNamespace(engine, installDirectory, relativeEntry);

            var fn = ns.Get("invokeAction");
            if (fn.IsUndefined() || fn.IsNull())
            {
                return null;
            }

            var parser = new JsonParser(engine);
            var res = engine.Invoke(fn, actionName, parser.Parse(payload.GetRawText())).UnwrapIfPromise();
            if (res.IsUndefined() || res.IsNull())
            {
                return null;
            }

            var json = new Jint.Native.Json.JsonSerializer(engine).Serialize(res);
            if (!json.IsString())
            {
                return null;
            }

            using var doc = JsonDocument.Parse(json.AsString());
            return doc.RootElement.Clone();
        }
    }
}
