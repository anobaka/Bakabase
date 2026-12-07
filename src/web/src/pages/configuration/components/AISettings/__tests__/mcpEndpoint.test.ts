import { describe, expect, it } from "vitest";

import { mcpEndpoint } from "../mcpEndpoint";

describe("MCP connection URL", () => {
  it("keeps the server and proxy prefix and drops browser-only state", () => {
    expect(
      mcpEndpoint(
        "https://media.example:9443/baka/index.html?session=x#/ai/configuration",
        "zh-CN",
      ),
    ).toBe("https://media.example:9443/baka/mcp?lang=zh-CN");
    expect(mcpEndpoint("http://[::1]:34567/mcp/", "en-US")).toBe("http://[::1]:34567/mcp?lang=en");
  });

  it("validates custom addresses before offering to copy them", () => {
    for (const address of [
      "",
      "server.example",
      "file:///media",
      "https://user:password@media.example",
    ]) {
      expect(mcpEndpoint(address, "en")).toBeUndefined();
    }
  });
});
