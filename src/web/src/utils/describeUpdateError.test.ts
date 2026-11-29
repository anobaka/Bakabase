import { describe, expect, it } from "vitest";

import { describeUpdateError } from "./describeUpdateError";

describe("describeUpdateError", () => {
  it("returns undefined when there is no error", () => {
    expect(describeUpdateError(undefined)).toBeUndefined();
    expect(describeUpdateError("")).toBeUndefined();
    expect(describeUpdateError("   ")).toBeUndefined();
  });

  it("classifies the .NET outer message for a TLS failure as a certificate problem", () => {
    // This exact string is what an expired certificate on the update endpoint
    // surfaces as, and why it gets mistaken for a bad connection.
    const d = describeUpdateError(
      "The SSL connection could not be established, see inner exception.",
    );

    expect(d?.kind).toBe("certificate");
    expect(d?.messageKey).toBe("appUpdate.error.certificate");
  });

  it.each([
    "The remote certificate is invalid because of errors in the certificate chain: NotTimeValid",
    "RemoteCertificateNameMismatch, RemoteCertificateChainErrors",
    "Authentication failed because the remote party has closed the transport stream.",
    "The certificate has expired",
    "UntrustedRoot",
    "PartialChain",
  ])("classifies %s as a certificate problem", (raw) => {
    expect(describeUpdateError(raw)?.kind).toBe("certificate");
  });

  it.each([
    "No such host is known.",
    "Name or service not known",
    "Connection refused",
    "No connection could be made because the target machine actively refused it",
    "The request timed out",
    "Network is unreachable",
    "A task was canceled.",
    "Temporary failure in name resolution",
  ])("classifies %s as a connectivity problem", (raw) => {
    expect(describeUpdateError(raw)?.kind).toBe("connectivity");
  });

  it("prefers the certificate classification when a message mentions both", () => {
    const d = describeUpdateError(
      "The SSL connection could not be established. Unable to connect to the remote server.",
    );

    expect(d?.kind).toBe("certificate");
  });

  it("falls back to the generic explanation for an unknown error", () => {
    const raw = "Something entirely unexpected went wrong";
    const d = describeUpdateError(raw);

    expect(d?.kind).toBe("unknown");
    expect(d?.messageKey).toBe("appUpdate.error.unknown");
  });

  it.each([
    ["Request timed out at http://private.lan:8777/feed", "connectivity"],
    [new Error("No such host is known (private.lan:8777)"), "connectivity"],
    [{ error: { detail: "The certificate has expired on private.lan" } }, "certificate"],
    ["Cannot load https://private.lan/releases.json", "unknown"],
  ])("returns only a safe category for exceptions with a private address", (raw, kind) => {
    expect(describeUpdateError(raw)).toEqual({ kind, messageKey: `appUpdate.error.${kind}` });
  });

  it("matches case-insensitively", () => {
    expect(describeUpdateError("NO SUCH HOST IS KNOWN.")?.kind).toBe("connectivity");
  });
});
