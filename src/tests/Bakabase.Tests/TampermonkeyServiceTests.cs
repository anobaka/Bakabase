using System;
using System.IO;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.TestKit.Utils;
using Microsoft.Extensions.DependencyInjection;
using Bakabase.InsideWorld.Business.Components.Tampermonkey;
using Bakabase.Infrastructures.Components.Configurations.App;
using Bakabase.TestKit.Implementations;
using AppContext = Bakabase.Infrastructures.Components.App.AppContext;

namespace Bakabase.Tests;

[TestClass]
public sealed class TampermonkeyServiceTests
{
    // The published bundle has optimized the empty DEFAULT_API_URL constant away
    // and omits public CDN update URLs; the server injects its own origin at install time.
    private const string Metadata = """
        // ==UserScript==
        // @name         Bakabase integration
        // @namespace    https://bakabase.example/userscripts
        // @version      2.1.0
        // @match        https://bakabase.invalid/*
        // @grant        GM_getValue
        // @grant        GM_setValue
        // ==/UserScript==
        """;

    private const string Bundle = """
        (function () {
          const _GM_getValue = (() => typeof GM_getValue !== "undefined" ? GM_getValue : void 0)();
          function getApiBaseUrl() {
            const stored = _GM_getValue("api_base_url", "");
            if (stored) return stored;
            return "";
          }
          globalThis.bakabaseEndpoint = getApiBaseUrl();
        })();
        """;

    private static readonly string CompiledScript = Metadata + "\n" + Bundle;

    private sealed class ScriptPlugin : IBakabasePlugin, IPluginUserscriptContributor
    {
        public const string Origin = "https://gallery.example";
        public IReadOnlyList<string> AllowedPageOrigins => [Origin];

        public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
            builder.AddUserscript(this);

        public Task<PluginUserscriptContribution?> GetUserscriptContributionAsync(CancellationToken ct = default) =>
            Task.FromResult<PluginUserscriptContribution?>(new(
                [Origin + "/*", "https://other.example/*", "junk\n// @grant GM_openInTab"],
                ["gallery.example", "images.example"],
                "globalThis.__BAKABASE_MONKEY__.registerSite({ key: 'gallery' });"));
    }

    [TestMethod]
    public async Task ActivePluginSuppliesBothItsOwnModuleAndExplicitPagePermission()
    {
        var provider = await TestServiceBuilder.BuildServiceProvider(services =>
            services.AddSingleton(new BuiltInPluginDescriptor(
                new PluginManifest { Id = "demo.gallery", Name = "Gallery" }, _ => new ScriptPlugin())));
        await using var lifetime = (IAsyncDisposable)provider;
        var host = provider.GetRequiredService<IPluginHostService>();
        await host.InitializeAsync();
        var origins = ServiceCorsOrigins.ForPlugins(host, provider.GetRequiredService<IProviderSlotRegistry>());
        var policy = origins.Build([]);
        using var bundled = new BundledAsset(CompiledScript);
        var service = new TampermonkeyService(new AppContext(),
            new TestBOptionsManager<AppOptions>(new AppOptions { Language = "zh-CN" }), bundled.FilePath, host);
        foreach (var enabled in new[] { true, false, true })
        {
            await host.SetPluginEnabledAsync("demo.gallery", enabled);
            var script = await service.GetScript("http://localhost:34567", scriptFile: null);
            Assert.IsNotNull(script);
            Assert.AreEqual(enabled, script.Contains("https://gallery.example/*"));
            Assert.AreEqual(enabled, script.Contains("@connect      images.example"));
            Assert.AreEqual(enabled, script.Contains("registerSite"));
            Assert.AreEqual(!enabled, script.Contains("https://bakabase.invalid/*"));
            Assert.IsFalse(script.Contains("GM_openInTab"));
            if (enabled) Assert.IsTrue(script.IndexOf("registerSite", StringComparison.Ordinal) >
                                      script.IndexOf(Bundle, StringComparison.Ordinal));
            Assert.AreEqual(enabled, policy.IsOriginAllowed(ScriptPlugin.Origin));
            Assert.IsFalse(policy.IsOriginAllowed("https://other.example"), "A script match is not a CORS grant.");
            Assert.IsFalse(policy.IsOriginAllowed("https://images.example"), "A connect grant is not a page origin.");
        }
    }

    [TestMethod]
    [DataRow("http://192.168.3.23:34567/", "http://192.168.3.23:34567")]
    [DataRow("https://bakabase.example:443/", "https://bakabase.example")]
    [DataRow("http://127.0.0.1:34568", "http://127.0.0.1:34568")]
    public async Task CompiledScriptIsSeededBeforeTheBundleAndUpdatesFromTheCanonicalOrigin(
        string requestedEndpoint, string expectedEndpoint)
    {
        using var bundled = new BundledAsset(CompiledScript);
        var service = Service(bundled.FilePath);

        var script = await service.GetScript(requestedEndpoint, scriptFile: null);

        Assert.IsNotNull(script);
        Assert.IsFalse(CompiledScript.Contains("DEFAULT_API_URL", StringComparison.Ordinal));
        var metadataEnd = script.IndexOf("// ==/UserScript==", StringComparison.Ordinal) + "// ==/UserScript==".Length;
        var connectLine = $"// @connect      {new Uri(expectedEndpoint).Host}\n";
        var expectedMetadata = Metadata.Replace(
            "// ==/UserScript==",
            $"// @updateURL {UpdateUrl(expectedEndpoint)}\n// @downloadURL {UpdateUrl(expectedEndpoint)}\n// ==/UserScript==");
        Assert.AreEqual(expectedMetadata,
            script[..metadataEnd].Replace(connectLine, string.Empty),
            "Identity, matching and grants stay intact while the installed server supplies updates.");
        StringAssert.Contains(script[..metadataEnd], connectLine);
        Assert.IsTrue(script.EndsWith("\n" + Bundle, StringComparison.Ordinal), "The compiled bundle must remain intact.");
        var beforeBundle = script[metadataEnd..^Bundle.Length];
        var guard = beforeBundle.IndexOf("if (!GM_getValue('api_base_url', ''))", StringComparison.Ordinal);
        var seed = Regex.Match(beforeBundle, @"GM_setValue\('api_base_url',\s*(""(?:\\.|[^""\\])*"")\);");
        Assert.IsTrue(guard >= 0 && seed.Success && guard < seed.Index,
            "Only an empty stored choice is seeded, before any bundled code reads it.");
        Assert.AreEqual(expectedEndpoint, JsonSerializer.Deserialize<string>(seed.Groups[1].Value));
        Assert.IsFalse(script.Contains("http://172.20.0.2:34567", StringComparison.Ordinal),
            "The caller's reachable endpoint must replace the container's listening address.");
    }

    [TestMethod]
    [DataRow("zh-CN", "zh")]
    [DataRow("cn", "zh")]
    [DataRow("en-US", "en")]
    [DataRow("en", "en")]
    public async Task InstallSeedsTheAppLanguageBeforeTheBundleWithoutOverwritingAnExplicitChoice(string language, string locale)
    {
        using var bundled = new BundledAsset(CompiledScript);

        var script = await Service(bundled.FilePath, language).GetScript("http://192.168.3.23:34567/", scriptFile: null);

        Assert.IsNotNull(script);
        var bootstrap = script[..^Bundle.Length];
        StringAssert.Contains(bootstrap, "if (!GM_getValue('locale', ''))");
        StringAssert.Contains(bootstrap, $"GM_setValue('locale', {JsonSerializer.Serialize(locale)});");
    }

    [TestMethod]
    [DataRow("http://192.168.3.23:34567", "192.168.3.23")]
    [DataRow("https://bakabase.example:8443", "bakabase.example")]
    [DataRow("http://[::1]:34568", "[::1]")]
    [DataRow("https://\u4f8b\u5b50.example:8443", "xn--fsqu00a.example")]
    public async Task InstallDeclaresTheServerHostAndLocalUpdatesWithoutRemovingWildcard(string endpoint, string host)
    {
        var template = CompiledScript.Replace("// ==/UserScript==", "// @connect *\n// ==/UserScript==");
        using var bundled = new BundledAsset(template);

        var script = await Service(bundled.FilePath).GetScript(endpoint, scriptFile: null);

        Assert.IsNotNull(script);
        var metadata = script[..script.IndexOf("// ==/UserScript==", StringComparison.Ordinal)];
        StringAssert.Contains(metadata, $"// @connect      {host}\n");
        StringAssert.Contains(metadata, "// @connect *\n");
        Assert.IsTrue(TampermonkeyService.TryNormalizeOrigin(endpoint, out var origin));
        StringAssert.Contains(metadata, $"// @updateURL {UpdateUrl(origin!)}");
        StringAssert.Contains(metadata, $"// @downloadURL {UpdateUrl(origin!)}");
    }

    [TestMethod]
    public async Task InstallDoesNotDuplicateAnAlreadyDeclaredHost()
    {
        var template = CompiledScript.Replace("// ==/UserScript==", "// @connect 192.168.3.23\n// ==/UserScript==");
        using var bundled = new BundledAsset(template);

        var script = await Service(bundled.FilePath).GetScript("http://192.168.3.23:34567", scriptFile: null);

        Assert.IsNotNull(script);
        Assert.AreEqual(1, Regex.Matches(script, @"@connect\s+192\.168\.3\.23").Count);
    }

    [TestMethod]
    [DataRow("")]
    [DataRow("<html>Gateway error</html>")]
    [DataRow("// ==UserScript==\n// @name incomplete")]
    [DataRow("alert('not a userscript');\n// ==/UserScript==")]
    public async Task InvalidBundledTemplateIsNotReturnedAsAnInstallableScript(string template)
    {
        using var bundled = new BundledAsset(template);

        Assert.IsNull(await Service(bundled.FilePath).GetScript("http://localhost:34567", scriptFile: null));
    }

    [TestMethod]
    [DataRow(false)]
    [DataRow(true)]
    public async Task MissingOrDirectoryBundledAssetReturnsNull(bool directoryInsteadOfFile)
    {
        var directory = Path.Combine(Path.GetTempPath(), $"BakabaseBundledUserscript_{Guid.NewGuid():N}");
        var path = Path.Combine(directory, "bakabase.user.js");
        Directory.CreateDirectory(directory);
        if (directoryInsteadOfFile) Directory.CreateDirectory(path);
        try
        {
            Assert.IsNull(await Service(path).GetScript("https://bakabase.example:8443", scriptFile: null));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [TestMethod]
    [DataRow("http://192.168.3.23:34567", "http://192.168.3.23:34567")]
    [DataRow("HTTPS://Bakabase.Example:443/", "https://bakabase.example")]
    [DataRow("http://localhost:34567/", "http://localhost:34567")]
    [DataRow("http://127.0.0.1:34568", "http://127.0.0.1:34568")]
    [DataRow("http://[::1]:34568/", "http://[::1]:34568")]
    [DataRow("https://[2001:db8::1234]:8443/", "https://[2001:db8::1234]:8443")]
    public void NativeRelayAndNetworkOriginsAreAccepted(string endpoint, string expected)
    {
        Assert.IsTrue(TampermonkeyService.TryNormalizeOrigin(endpoint, out var origin));
        Assert.AreEqual(expected, origin);
    }

    [TestMethod]
    [DataRow(null)]
    [DataRow("")]
    [DataRow(" ")]
    [DataRow("bakabase.example:34567")]
    [DataRow("ftp://bakabase.example")]
    [DataRow("javascript:alert(1)")]
    [DataRow("https://user:password@bakabase.example")]
    [DataRow("https://bakabase.example/api")]
    [DataRow("https://bakabase.example/a/../")]
    [DataRow("https://bakabase.example?token=secret")]
    [DataRow("https://bakabase.example#fragment")]
    [DataRow("http://0.0.0.0:34567")]
    [DataRow("http://[::]:34567")]
    [DataRow("http://*:34567")]
    [DataRow("http://+:34567")]
    [DataRow("http://localhost:0")]
    [DataRow("http://localhost:65536")]
    [DataRow("https://bakabase.example\n")]
    [DataRow("https://bakabase.example\\")]
    public void UnsupportedOriginsCannotBecomeScriptConfiguration(string? endpoint)
    {
        Assert.IsFalse(TampermonkeyService.TryNormalizeOrigin(endpoint, out var origin));
        Assert.IsNull(origin);
    }

    [TestMethod]
    public async Task InvalidEndpointIsRejectedBeforeReadingAsset()
    {
        var missingPath = Path.Combine(Path.GetTempPath(), $"missing-{Guid.NewGuid():N}.user.js");

        await Assert.ThrowsExactlyAsync<ArgumentException>(() =>
            Service(missingPath).GetScript("https://user:secret@other.example", scriptFile: null));
    }

    [TestMethod]
    public async Task ScriptFileOverrideServesTheExplicitBuildWithInstallConfigurationWithoutChangingTheAsset()
    {
        var overrideBuild = CompiledScript.Replace("// @version      2.1.0", "// @version      2.1.1");
        var path = Path.GetTempFileName();
        var missingBundled = Path.Combine(Path.GetTempPath(), $"missing-bundled-{Guid.NewGuid():N}.user.js");
        try
        {
            await File.WriteAllTextAsync(path, overrideBuild);

            var script = await Service(missingBundled).GetScript("http://192.168.3.23:34567/", path);

            Assert.IsNotNull(script);
            StringAssert.Contains(script, "// @version      2.1.1");
            StringAssert.Contains(script, "// @connect      192.168.3.23\n");
            StringAssert.Contains(script, "GM_setValue('api_base_url', \"http://192.168.3.23:34567\");");
            StringAssert.Contains(script, "if (!GM_getValue('api_base_url', ''))");
            StringAssert.Contains(script, "if (!GM_getValue('locale', ''))");
            StringAssert.Contains(script, "GM_setValue('locale', \"zh\");");
            StringAssert.Contains(script, $"// @updateURL {UpdateUrl("http://192.168.3.23:34567")}");
            StringAssert.Contains(script, $"// @downloadURL {UpdateUrl("http://192.168.3.23:34567")}");
            Assert.IsTrue(script.EndsWith("\n" + Bundle, StringComparison.Ordinal));
            Assert.AreEqual(overrideBuild, await File.ReadAllTextAsync(path), "Configuration is injected in memory; the asset stays read-only.");
        }
        finally
        {
            File.Delete(path);
        }
    }

    [TestMethod]
    [DataRow(null)]
    [DataRow("")]
    public async Task NoScriptFileOverrideUsesTheBundledLocalAsset(string? scriptFile)
    {
        using var bundled = new BundledAsset(CompiledScript);

        var script = await Service(bundled.FilePath).GetScript("http://localhost:34567", scriptFile);

        Assert.IsNotNull(script);
        StringAssert.Contains(script, "// @updateURL " + UpdateUrl("http://localhost:34567"));
    }

    [TestMethod]
    [DataRow(false)]
    [DataRow(true)]
    public async Task UnreadableScriptFileOverrideReturnsNullWithoutFallingBackToTheBundledAsset(bool directoryInsteadOfFile)
    {
        using var bundled = new BundledAsset(CompiledScript);
        var directory = Path.Combine(Path.GetTempPath(), $"BakabaseUserscript_{Guid.NewGuid():N}");
        var path = Path.Combine(directory, "bakabase.user.js");
        Directory.CreateDirectory(directory);
        if (directoryInsteadOfFile) Directory.CreateDirectory(path);
        try
        {
            Assert.IsNull(await Service(bundled.FilePath).GetScript("http://localhost:34567", path));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [TestMethod]
    [DataRow("<html>Invalid local asset</html>")]
    [DataRow("// ==UserScript==\n// @name incomplete")]
    public async Task InvalidLocalScriptMetadataIsRejectedWithoutBundledFallback(string template)
    {
        using var bundled = new BundledAsset(CompiledScript);
        var path = Path.GetTempFileName();
        try
        {
            await File.WriteAllTextAsync(path, template);

            Assert.IsNull(await Service(bundled.FilePath).GetScript("http://localhost:34567", path));
        }
        finally
        {
            File.Delete(path);
        }
    }

    [TestMethod]
    public async Task ExistingUpdateUrlsAreRewrittenOnlyInsideMetadataAndPreserveTheCompiledBody()
    {
        const string legacyPlaceholderUrl = "https://legacy.example/scripts/bakabase.user.js";
        var headerWithUrls = Metadata.Replace(
            "// ==/UserScript==",
            $"// @updateURL    {legacyPlaceholderUrl}\n// @downloadURL  {legacyPlaceholderUrl}\n// ==/UserScript==");
        var bundle = Bundle + $"\n// @updateURL {legacyPlaceholderUrl}\n" +
                     $"const sourceUrl = '{legacyPlaceholderUrl}';";
        using var bundled = new BundledAsset(headerWithUrls + "\n" + bundle);
        var script = await Service(bundled.FilePath).GetScript("https://bakabase.example:8443/", scriptFile: null);

        Assert.IsNotNull(script);
        Assert.IsTrue(script.EndsWith("\n" + bundle, StringComparison.Ordinal));
        var metadata = script[..script.IndexOf("// ==/UserScript==", StringComparison.Ordinal)];
        Assert.AreEqual(2, Regex.Matches(metadata, Regex.Escape(UpdateUrl("https://bakabase.example:8443"))).Count);
        Assert.IsFalse(metadata.Contains(legacyPlaceholderUrl, StringComparison.Ordinal));
        StringAssert.Contains(metadata, "// @namespace    https://bakabase.example/userscripts");
        StringAssert.Contains(metadata, "// @match        https://bakabase.invalid/*");
    }

    [TestMethod]
    public async Task UpdatedScriptKeepsTheSameIdentityAndOnlySeedsEmptyStoredChoices()
    {
        using var firstAsset = new BundledAsset(CompiledScript);
        using var nextAsset = new BundledAsset(CompiledScript.Replace("// @version      2.1.0", "// @version      2.1.4"));
        var first = await Service(firstAsset.FilePath, "zh-CN").GetScript("https://bakabase.example:8443", scriptFile: null);
        var next = await Service(nextAsset.FilePath, "en-US").GetScript("https://bakabase.example:8443", scriptFile: null);

        Assert.IsNotNull(first);
        Assert.IsNotNull(next);
        foreach (var field in new[] {"name", "namespace", "match", "grant", "updateURL", "downloadURL"})
            Assert.AreEqual(Regex.Match(first, @"(?m)^// @" + field + @"\s+[^\r\n]+").Value,
                Regex.Match(next, @"(?m)^// @" + field + @"\s+[^\r\n]+").Value);
        var bootstrap = next[next.IndexOf("// ==/UserScript==", StringComparison.Ordinal)..^Bundle.Length];
        foreach (var key in new[] {"api_base_url", "locale"})
        {
            var guard = bootstrap.IndexOf($"if (!GM_getValue('{key}', ''))", StringComparison.Ordinal);
            var writes = Regex.Matches(bootstrap, $@"GM_setValue\('{key}',");
            Assert.AreEqual(1, writes.Count);
            Assert.IsTrue(guard >= 0 && guard < writes[0].Index,
                "An update must retain a previously stored custom API address or language.");
        }
        Assert.IsTrue(next.EndsWith("\n" + Bundle, StringComparison.Ordinal));
    }

    private static string UpdateUrl(string origin) =>
        $"{origin}/Tampermonkey/script/bakabase.user.js?apiEndpoint={Uri.EscapeDataString(origin)}";

    private static TampermonkeyService Service(string bundledScriptFile, string language = "zh-CN") => new(
        new AppContext {ApiEndpoint = "http://172.20.0.2:34567"},
        new TestBOptionsManager<AppOptions>(new AppOptions {Language = language}),
        bundledScriptFile);

    private sealed class BundledAsset : IDisposable
    {
        public string FilePath { get; }

        public BundledAsset(string content)
        {
            FilePath = Path.Combine(Path.GetTempPath(), $"bakabase-bundled-{Guid.NewGuid():N}.user.js");
            File.WriteAllText(FilePath, content);
        }

        public void Dispose()
        {
            if (File.Exists(FilePath)) File.Delete(FilePath);
        }
    }
}
