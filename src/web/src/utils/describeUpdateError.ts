import { extractErrorMessage } from "@/components/utils";

// Backend errors may include a private feed URL or a bare host and port. Only
// these translation keys are safe to render in updater controls and notifications.
export type UpdateErrorKind = "certificate" | "connectivity" | "unknown";

export type UpdateErrorMessageKey = `appUpdate.error.${UpdateErrorKind}`;

export interface UpdateErrorDescription {
  kind: UpdateErrorKind;
  /** Translation key for the human-readable explanation. */
  messageKey: UpdateErrorMessageKey;
}

const certificateMarkers = [
  "ssl connection could not be established",
  "remotecertificate",
  "certificate is invalid",
  "certificate has expired",
  "nottimevalid",
  "untrustedroot",
  "partialchain",
  "authentication failed because the remote party",
];

const connectivityMarkers = [
  "no such host is known",
  "name or service not known",
  "connection refused",
  "actively refused",
  "timed out",
  "timeout",
  "network is unreachable",
  "unable to connect to the remote server",
  "a task was canceled",
  "temporary failure in name resolution",
  "proxy",
];

export function describeUpdateError(error?: unknown): UpdateErrorDescription | undefined {
  if (error == null) return undefined;

  const haystack = extractErrorMessage(error).trim().toLowerCase();

  if (!haystack) return undefined;

  // Certificate first: a TLS failure often also mentions "connection", so the more
  // specific classification has to win.
  if (certificateMarkers.some((m) => haystack.includes(m))) {
    return {
      kind: "certificate",
      messageKey: "appUpdate.error.certificate",
    };
  }

  if (connectivityMarkers.some((m) => haystack.includes(m))) {
    return {
      kind: "connectivity",
      messageKey: "appUpdate.error.connectivity",
    };
  }

  return {
    kind: "unknown",
    messageKey: "appUpdate.error.unknown",
  };
}
