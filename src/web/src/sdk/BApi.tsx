import { Api } from "@/sdk/Api";
import envConfig from "@/config/env";
import { isAccessChallenge, refreshAccessSession } from "@/features/access/session";
import { analyticsRequestHeaders } from "@/services/analyticsContext";

const BApi = new Api({
  baseUrl: envConfig.apiEndpoint,
  customFetch: async (input, init) => {
    const headers = new Headers(init?.headers);

    for (const [name, value] of Object.entries(
      analyticsRequestHeaders(input, envConfig.apiEndpoint),
    )) {
      headers.set(name, value);
    }
    const configuredApi =
      envConfig.apiEndpoint && new URL(envConfig.apiEndpoint, window.location.href);
    const url = input instanceof Request ? input.url : String(input);
    const credentials =
      configuredApi && new URL(url, window.location.href).origin === configuredApi.origin
        ? "include"
        : init?.credentials;
    const response = await fetch(input, { ...init, headers, credentials });

    if (isAccessChallenge(response)) {
      void refreshAccessSession();
      // The root gate handles this once, outside per-request error toasts.
      throw new DOMException("Instance locked", "AbortError");
    }

    return response;
  },
});

export default BApi;
