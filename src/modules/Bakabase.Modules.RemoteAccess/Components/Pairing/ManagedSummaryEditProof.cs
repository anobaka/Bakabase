namespace Bakabase.Modules.RemoteAccess.Components.Pairing;

/// <summary>Bind a backend-issued edit to its signed body, version, epoch and one-time nonce.
/// Ordinary desktop relay requests also carry a device signature, but cannot mint this proof.</summary>
public static class ManagedSummaryEditProof
{
    public const string OwnerPath = "/management/library/summary-edits";
    public const string Header = "X-Bakabase-Summary-Edit-Proof";
    private static string Payload(string authorization) => "Bakabase managed summary edit v1\n" + authorization;
    public static string Create(byte[] key, string authorization) => RemoteRequestSignature.Sign(key, Payload(authorization));
    public static bool Verify(byte[] key, string authorization, string proof) =>
        RemoteRequestSignature.Verify(key, Payload(authorization), proof);
}
