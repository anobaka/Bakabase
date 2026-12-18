// Usage: node storybook/checks/browser.mjs [port] with the static Storybook running locally.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(
  new URL("../../../tests/federation-browser-smoke/package.json", import.meta.url),
)("playwright");
const port = process.argv[2] ?? "6006";
assert(/^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535, "Expected a loopback port");
const origin = "http://127.0.0.1:" + port;
const story = "06-qa-isolation--compare";

async function check(browser, theme, density, width) {
  const context = await browser.newContext({
    viewport: { width, height: width < 500 ? 844 : 920 },
    serviceWorkers: "block",
    acceptDownloads: false,
    reducedMotion: "reduce",
  });
  const errors = [];
  try {
    // No external requests, service workers, downloads or dev-server sockets.
    await context.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if ((url.origin === origin || url.protocol === "data:") && request.method() === "GET")
        return route.continue();
      errors.push("Blocked request to " + url.origin);
      return route.abort();
    });
    await context.routeWebSocket(/.*/, (ws) => {
      errors.push("Unexpected WebSocket");
      ws.close();
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("download", () => errors.push("Unexpected download"));
    page.setDefaultTimeout(5000);
    const query = new URLSearchParams({
      viewMode: "story",
      id: story,
      globals: `bkTheme:${theme};bkDensity:${density};bkLocale:en`,
    });
    await page.goto(origin + "/iframe.html?" + query);
    const lab = page.locator(".bk-lab-isolation");
    await lab.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const measure = lab.locator(".bk-measure");
    const input = measure.getByRole("textbox").first();
    const select = measure.locator(".bk-select-trigger").first();
    const opener = measure.getByRole("button", { name: "Test overlays", exact: true });
    const toggle = lab.locator(".bk-switch").first();

    async function verifyScope() {
      const result = await lab.evaluate((element) => {
        const root = element.closest(".bk-root");
        const other = element.querySelector(".bk-measure .bk-root");
        const token = (node) => getComputedStyle(node).getPropertyValue("--bk-accent").trim();
        return {
          theme: root.dataset.bkTheme,
          density: root.dataset.bkDensity,
          outside: [document.documentElement, document.body, root.parentElement].flatMap((node) =>
            Array.from(getComputedStyle(node)).filter((k) => k.startsWith("--bk-")),
          ),
          accent: token(root),
          other: token(other),
          overflow: document.documentElement.scrollWidth - innerWidth,
        };
      });
      assert.equal(result.theme, theme);
      assert.equal(result.density, density);
      assert.deepEqual(result.outside, [], "Unexpected BakaUI tokens outside provider");
      assert(result.accent && result.other && result.accent !== result.other, "Theme leakage");
      assert(result.overflow <= 1, "Horizontal overflow");
    }

    async function verifyFocus() {
      await input.focus();
      await page.keyboard.type("Film");
      for (const target of [measure.locator(".bk-control").first(), select]) {
        const focus = await target.evaluate((el) => {
          const css = getComputedStyle(el);
          return (
            el.contains(document.activeElement) &&
            css.outlineStyle === "solid" &&
            parseFloat(css.outlineWidth) >= 2 &&
            css.outlineColor !== "transparent"
          );
        });
        assert(focus, "Missing keyboard focus on " + (await target.getAttribute("class")));
        await page.keyboard.press("Tab");
      }
      await input.fill("");
      await opener.focus();
      assert(
        await opener.evaluate((el) => {
          const css = getComputedStyle(el);
          return css.outlineStyle === "solid" && parseFloat(css.outlineWidth) >= 2;
        }),
        "Missing button focus ring",
      );
    }

    await verifyScope();
    await verifyFocus();
    await toggle.click();
    const host = page.locator("style[data-bk-host-test]");
    await host.waitFor({ state: "attached" });
    assert(
      await page.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        return ["--scrollbar-size", "--heroui-primary", "--bakaui-overlap-background"].every(
          (token) => css.getPropertyValue(token).trim(),
        );
      }),
      "Missing application, HeroUI or legacy BakaUI styles",
    );
    const diff = lab.locator("[data-differences]");
    assert.equal(
      await diff.getAttribute("data-differences"),
      "0",
      await lab
        .locator("li code")
        .allTextContents()
        .then((v) => v.join("\n")),
    );
    await verifyScope();
    await verifyFocus();

    await opener.focus();
    await page.keyboard.press("Enter");
    const modal = page.getByRole("dialog", { name: "Test in the dialog" });
    const nested = modal.locator(".bk-select-trigger");
    await nested.waitFor();
    for (const action of ["Escape", "Enter"]) {
      await nested.focus();
      await page.keyboard.press("Space");
      const list = modal.getByRole("listbox");
      await list.waitFor();
      assert.equal(
        await list.evaluate(
          (el) => el.closest("[data-bk-portal]")?.closest(".bk-root")?.dataset.bkTheme,
        ),
        theme,
      );
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press(action);
      await list.waitFor({ state: "detached" });
      await page.waitForFunction(() =>
        document.activeElement?.matches(".bk-dialog .bk-select-trigger"),
      );
      assert.equal(await nested.innerText(), action === "Escape" ? "Animated films" : "Audio");
    }
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "detached" });
    await page.waitForFunction(() =>
      document.activeElement?.matches(".bk-measure [data-bk-intent=primary]"),
    );
    assert(
      await opener.evaluate((el) => el === document.activeElement),
      "Focus did not return to the opener",
    );
    assert.equal(await select.innerText(), "Audio");
    assert.equal(await diff.getAttribute("data-differences"), "0");
    await toggle.click();
    await host.waitFor({ state: "detached" });
    await verifyScope();
    assert.deepEqual(errors, []);
    console.log("PASS", theme, density, width + "px");
  } catch (error) {
    console.error(theme, density, errors);
    throw error;
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({
  args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
});
try {
  for (const theme of ["light", "dark"]) {
    for (const [density, width] of [
      ["compact", 390],
      ["standard", 1100],
      ["comfortable", 1440],
    ])
      await check(browser, theme, density, width);
  }
} finally {
  await browser.close();
}
