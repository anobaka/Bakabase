export function mcpEndpoint(address: string, language: string): string | undefined {
  try {
    const url = new URL(address.trim());

    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
    url.hash = "";
    url.search = "";
    const base = url.pathname.replace(/\/index\.html\/?$/i, "").replace(/\/+$/, "");

    url.pathname = base.endsWith("/mcp") ? base : `${base}/mcp`;
    url.searchParams.set("lang", /^(zh|cn)(-|$)/i.test(language) ? "zh-CN" : "en");

    return url.href;
  } catch {
    return undefined;
  }
}
