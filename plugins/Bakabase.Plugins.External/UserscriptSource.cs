namespace Bakabase.Plugins.External;

internal static class UserscriptSource
{
    public static string Value { get; } = ReadModule();

    private static string ReadModule()
    {
        using var stream = typeof(UserscriptSource).Assembly.GetManifestResourceStream("userscript.js")
                           ?? throw new InvalidDataException("The userscript module is missing from the plugin.");
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }
}
