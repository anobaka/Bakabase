import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { inventory } from "./audit.mjs";
import { checkNext } from "./check-next.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "bakaui-inventory-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const put = (file, content) => {
    const dest = join(root, "src", file);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  };
  const barrel = "components/bakaui/index.ts";
  const source = "components/bakaui/components/Example/index.tsx";
  const run = () =>
    inventory(root, [
      {
        directory: "Example",
        names: ["Example"],
        provider: "@heroui/react",
        kind: "direct",
        risk: "low",
        note: ["说明", "Details"],
      },
    ]);
  put(
    barrel,
    'import { Example as Alias } from "./components/Example"; export { Alias as Example }; export type LocalProps = {};',
  );
  put(source, 'import { Example as Vendor } from "@heroui/react"; export { Vendor as Example };');
  return { root, put, run, barrel, source };
}

test("count distinct consumers including aliases and direct paths, without type imports or preview code", (t) => {
  const { put, run } = fixture(t);
  put(
    "pages/use.tsx",
    'import { Example as One, type LocalProps } from "@/components/bakaui"; import { Example as Two } from "../components/bakaui"; import { Example as Direct } from "@heroui/react";',
  );
  put("pages/direct.tsx", 'import { Example } from "../components/bakaui/components/Example";');
  put(
    "pages/types.ts",
    'import type { Example } from "@/components/bakaui"; import {type ExampleProps} from "@heroui/react";',
  );
  for (const name of [
    "sdk/a.ts",
    "components/bakaui-next/Initial.tsx",
    "pages/Fake.test.tsx",
    "pages/__tests__/Mock.tsx",
    "pages/Preview.stories.tsx",
  ]) {
    put(name, 'import {Example} from "@/components/bakaui"; import {Action} from "@heroui/react";');
  }
  const r = run();
  assert.equal(r.components[0].consumers, 2);
  assert.equal(r.components[0].heroConsumers, 1);
  assert.equal(r.bakauiFiles, 2);
  assert.equal(r.heroFiles, 1);
  assert.equal(r.overlap, 1);
});

test("track overlapping production imports by area and by original Next export", (t) => {
  const { put, run } = fixture(t);
  put(
    "pages/media/main.tsx",
    `
    import { Button as Add, type InputProps } from "@/components/bakaui-next";
    import { Button as Save, Chip } from "../../components/bakaui-next/base.tsx";
    import { Example } from "@/components/bakaui";
    import { Button } from "@heroui/button";
  `,
  );
  put(
    "pages/media/panel/index.tsx",
    'import { Button } from "../../../components/bakaui-next/base";',
  );
  put(
    "pages/other/index.tsx",
    'import { BakaUIProvider as Root, useBakaUI } from "@/components/bakaui-next/provider";',
  );
  put("pages/other/child.tsx", 'import { Example } from "@/components/bakaui";');
  put("components/Dialog.tsx", 'import * as UI from "./bakaui-next/advanced/index";');
  put(
    "pages/ignored.ts",
    `
    import type { BakaUIProviderProps } from "@/components/bakaui-next/provider";
    import { type InputProps } from "@/components/bakaui-next/base";
    import "@/components/bakaui-next/tokens.css";
    import css from "@/components/bakaui-next/test.module.css";
    import { Button } from "@/components/bakaui-next-fork";
  `,
  );
  for (const path of [
    "components/bakaui/helper.ts",
    "components/bakaui-next/base.tsx",
    "sdk/generated.ts",
    "qa/mock.tsx",
    "stories/Card.tsx",
    "examples/Card.tsx",
    "pages/Card.test.tsx",
    "pages/Card.stories.tsx",
    "pages/tests/Card.tsx",
  ])
    put(path, 'import { Button } from "@/components/bakaui-next/base";');
  const result = run();
  assert.equal(result.nextFiles, 4);
  assert.equal(result.nextComponentFiles, 2);
  assert.equal(result.nextContextOnly, 1);
  assert.equal(result.distinctFiles, 5);
  assert.equal(result.overlap, 1);
  assert.deepEqual(result.nextExports, [
    { name: "Button", files: 2 },
    { name: "BakaUIProvider", files: 1 },
    { name: "Chip", files: 1 },
    { name: "useBakaUI", files: 1 },
  ]);
  assert.deepEqual(result.areas, [
    { path: "pages/media", files: 2, legacy: 1, next: 2, hero: 1 },
    { path: "pages/other", files: 2, legacy: 1, next: 1, hero: 0 },
    { path: "components", files: 1, legacy: 0, next: 1, hero: 0 },
  ]);
});

test("reject new modules and exports without implementation notes", (t) => {
  const { put, run, barrel } = fixture(t);
  put(barrel, 'export { Example } from "./components/Example"; export const Fresh = () => null;');
  assert.throws(run, /Missing implementation notes for Fresh/);
  put("components/bakaui/components/Unlisted/index.tsx", "export default 1;");
  assert.throws(run, /Missing module reviews for Unlisted/);
});

test("reject removed exports, changed providers and direct exports that acquired a wrapper", (t) => {
  const { put, run, barrel, source } = fixture(t);
  put(source, 'export { Example } from "antd";');
  assert.throws(run, /Expected a direct export/);
  put(
    source,
    'import { Example as Vendor } from "@heroui/react"; export const Example = () => <Vendor/>;',
  );
  assert.throws(run, /Expected a direct export/);
  put(barrel, "export type LocalProps = {};");
  assert.throws(run, /Removed export Example/);
});

test("enforce registration, dedicated examples and real UI providers for new components", (t) => {
  const { root, put } = fixture(t);
  put("components/bakaui-next/index.ts", 'export * from "./base";');
  const base = "components/bakaui-next/base.tsx";
  put(
    base,
    'import { Button as Vendor } from "@heroui/react";export interface Props {} export function Button(){return <Vendor/>}; export function useBakaUI(){}',
  );
  const registry = join(root, "storybook");
  mkdirSync(registry);
  const example = join(registry, "Button.stories.tsx");
  writeFileSync(
    join(registry, "implementation.ts"),
    'const file="base.tsx";export const implementations={Button:{source:file,uses:"HeroUI Button",strategy:"adapter",note:["测试","Test"]}} as const;',
  );
  assert.throws(() => checkNext(root), /dedicated story/);
  const csf = (items) =>
    'const meta={title:"Case/Button",parameters:{implementation:' +
    JSON.stringify(items) +
    "}} satisfies Meta; export default meta;export const Demo={};";
  writeFileSync(example, csf([]));
  assert.throws(() => checkNext(root), /must identify/);
  writeFileSync(example, csf(["Button", "Unknown"]));
  assert.throws(() => checkNext(root), /unknown component/);
  writeFileSync(example, csf(["Button"]));
  assert.equal(checkNext(root), 1);
  put(base, "export const Button=()=>null;export const NewButton=()=>null;");
  assert.throws(() => checkNext(root), /registry differ/);
  put(base, 'import { Input } from "@heroui/react";export const Button=()=> <Input/>;');
  assert.throws(() => checkNext(root), /HeroUI control changed/);
  put(base, 'import { Button as Vendor } from "antd";export const Button = ()=><Vendor/>;');
  assert.throws(() => checkNext(root), /Review new control dependency/);
});
