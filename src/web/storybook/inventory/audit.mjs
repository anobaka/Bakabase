import { readdirSync, readFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import ts from "typescript";

import { guide } from "./guide.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const legacy = "components/bakaui";
const next = "components/bakaui-next";
const moduleId = "virtual:bakaui-inventory";
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function fail(message) {
  throw new Error("BakaUI inventory — " + message);
}

function codeFiles(root) {
  return readdirSync(root, { recursive: true })
    .map((file) => file.replaceAll("\\", "/"))
    .filter(
      (file) =>
        /\.[jt]sx?$/.test(file) &&
        !file.startsWith(next + "/") &&
        !/(^|\/)(__tests__|sdk|tests?|__mocks__|__fixtures__|qa|storybook|stories|examples?|demos?|fixtures?)\//.test(
          file,
        ) &&
        !/\.(test|stories|story|example|demo|spec|d)\./.test(file),
    );
}

function scanSource(source, file) {
  const text = readFileSync(resolve(source, file), "utf8");
  // Avoid parsing the entire application during a Storybook build.
  if (!file.startsWith(legacy + "/") && !/bakaui|@heroui\/|antd/.test(text)) return;
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const imports = new Map();
  const exports = new Map();
  const aliases = new Map();
  const dependencies = new Set();
  const from = (name) =>
    name.startsWith("@/")
      ? name.slice(2)
      : name.startsWith(".")
        ? posix.normalize(posix.join(posix.dirname(file), name))
        : name;

  function binding(local, module, symbol) {
    imports.set(local, { module: from(module), symbol });
    dependencies.add(module);
  }

  for (const node of ast.statements) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
      const src = node.moduleSpecifier.text;
      const clause = node.importClause;
      if (!clause) dependencies.add(src);
      if (clause?.name) binding(clause.name.text, src, "default");
      if (clause?.namedBindings) {
        const names = clause.namedBindings;
        if (ts.isNamespaceImport(names)) binding(names.name.text, src, "*");
        else
          for (const entry of names.elements) {
            if (!entry.isTypeOnly)
              binding(entry.name.text, src, entry.propertyName?.text ?? entry.name.text);
          }
      }
    }
    if (ts.isExportDeclaration(node) && !node.isTypeOnly && file.startsWith(legacy + "/")) {
      if (!node.exportClause || !ts.isNamedExports(node.exportClause))
        fail("Review wildcard re-exports in " + file);
      for (const spec of node.exportClause.elements) {
        if (spec.isTypeOnly) continue;
        const name = spec.name.text,
          local = spec.propertyName?.text ?? name;
        if (node.moduleSpecifier) {
          binding("export:" + name, node.moduleSpecifier.text, local);
          exports.set(name, "export:" + name);
        } else exports.set(name, local);
      }
    }
    if (ts.isExportAssignment(node))
      exports.set("default", ts.isIdentifier(node.expression) ? node.expression.text : "default");
    const exported = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isVariableStatement(node)) {
      for (const d of node.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) continue;
        if (exported) exports.set(d.name.text, d.name.text);
        if (d.initializer && ts.isIdentifier(d.initializer))
          aliases.set(d.name.text, d.initializer.text);
      }
    }
    if (
      exported &&
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node))
    ) {
      const def = node.modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
      exports.set(def ? "default" : node.name.text, node.name?.text ?? "default");
    }
  }
  return { imports, exports, aliases, dependencies: [...dependencies].sort(compare) };
}

function resolveExport(files, name) {
  let file = legacy + "/index.ts",
    symbol = name;
  const seen = new Set();
  while (!seen.has(file)) {
    seen.add(file);
    const info = files.get(file);
    let local = info?.exports.get(symbol);
    if (!local) fail("Could not resolve " + name + " via " + file);
    local = info.aliases.get(local) ?? local;
    const imp = info.imports.get(local);
    if (!imp || !imp.module.startsWith(legacy + "/")) return { file, info, direct: imp };
    symbol = imp.symbol;
    file = [imp.module, imp.module + "/index"]
      .flatMap((x) => [x + ".tsx", x + ".ts"])
      .find((f) => files.has(f));
  }
  fail("Circular export " + name);
}

function review(files, notes) {
  const names = notes.flatMap((n) => n.names);
  if (new Set(names).size !== names.length) fail("Duplicate implementation notes");
  const actual = files.get(legacy + "/index.ts").exports;
  const unknown = [...actual.keys()].filter((name) => !names.includes(name));
  if (unknown.length) fail("Missing implementation notes for " + unknown.join(", "));
  const data = [];
  for (const group of notes) {
    const { directory, provider, kind, risk, note } = group;
    if (
      !["light", "direct", "deep", "custom", "external"].includes(kind) ||
      !["low", "medium", "high"].includes(risk) ||
      note.length !== 2 ||
      note.some((s) => !s.trim())
    )
      fail("Incomplete review for " + directory);
    for (const name of group.names) {
      if (!actual.has(name)) fail("Removed export " + name);
      const { file, info, direct } = resolveExport(files, name);
      const expected =
        legacy + "/components/" + directory + "/" + (group.nested ? name + "/" : "") + "index.tsx";
      if (file !== expected) fail("Source path changed for " + name + " to " + file);
      const bindings = group.symbols ?? [name];
      const imported = [...info.imports.values()];
      if (kind === "direct" || group.passthrough) {
        if (direct?.module !== provider || direct.symbol !== name)
          fail("Expected a direct export for " + name + " from " + provider);
      } else {
        if (direct) fail(name + " now directly re-exports " + direct.symbol);
        const base =
          provider === "BakaUI Input" ? legacy : provider === "React" ? "react" : provider;
        const found = imported.filter((x) => x.module === base).map((x) => x.symbol);
        if (provider !== "BakaUI" && (!found.length || !bindings.every((x) => found.includes(x))))
          fail("Provider changed for " + name);
        if (kind === "custom" && imported.some((x) => x.module.startsWith("@heroui/")))
          fail("Review new HeroUI dependency in " + file);
      }
      data.push({
        name,
        directory,
        file: "src/web/src/" + file,
        provider,
        kind,
        risk,
        note,
        bindings,
        imports: info.dependencies,
        consumers: 0,
      });
    }
  }
  return data;
}

// Partition by source directory, never by inferred route or provider ancestry.
// Each file contributes at most once per library, even when it mixes APIs.
function byDirectory(legacyFiles, nextFiles, heroFiles) {
  const groups = new Map();
  for (const file of new Set([...legacyFiles, ...nextFiles, ...heroFiles])) {
    const [folder, child, leaf] = file.split("/");
    const path = folder === "pages" && leaf ? "pages/" + child : child ? folder : ".";
    if (!groups.has(path)) groups.set(path, { path, files: 0, legacy: 0, next: 0, hero: 0 });
    const row = groups.get(path);
    row.files++;
    if (legacyFiles.has(file)) row.legacy++;
    if (nextFiles.has(file)) row.next++;
    if (heroFiles.has(file)) row.hero++;
  }
  return [...groups.values()].sort((a, b) => b.files - a.files || compare(a.path, b.path));
}

export function inventory(root = web, notes = guide) {
  const source = resolve(root, "src");
  const directories = readdirSync(resolve(source, legacy, "components"), { withFileTypes: true })
    .filter((x) => x.isDirectory())
    .map((x) => x.name);
  const missing = directories.filter((d) => !notes.some((n) => n.directory === d));
  if (missing.length) fail("Missing module reviews for " + missing.join(", "));
  const files = new Map();
  for (const file of codeFiles(source)) {
    const parsed = scanSource(source, file);
    if (parsed) files.set(file, parsed);
  }
  const components = review(files, notes);
  const consumers = new Set(),
    nextConsumers = new Set(),
    nextComponents = new Set(),
    nextUnspecified = new Set(),
    nextUsage = new Map(),
    directHero = new Set(),
    directAnt = new Set();
  const usage = new Map(components.map((r) => [r.name, new Set()]));
  const heroUsage = new Map(
    components.filter((r) => r.provider === "@heroui/react").map((r) => [r.name, new Set()]),
  );
  for (const [file, info] of files) {
    if (file.startsWith(legacy + "/")) continue;
    for (const { module: spec, symbol } of info.imports.values()) {
      if (spec.startsWith("@heroui/")) {
        directHero.add(file);
        heroUsage.get(symbol === "addToast" ? "toast" : symbol)?.add(file);
      }
      if (spec === "antd" || spec.startsWith("antd/")) directAnt.add(file);
      const origin = spec.replace(/\.[jt]sx?$/, "").replace(/\/index$/, "");
      if (origin === next || origin.startsWith(next + "/")) {
        if (/\.(css|less|sass|scss|svg|json)(\?|$)/.test(origin)) continue;
        nextConsumers.add(file);
        // Keep namespace imports in the file totals without guessing which
        // components they use. The breakdown only includes named bindings.
        if (symbol === "*" || symbol === "default") {
          nextUnspecified.add(file);
          continue;
        }
        if (!nextUsage.has(symbol)) nextUsage.set(symbol, new Set());
        nextUsage.get(symbol).add(file);
        if (symbol !== "BakaUIProvider" && symbol !== "useBakaUI") nextComponents.add(file);
        continue;
      }
      if (origin !== legacy && !origin.startsWith(legacy + "/")) continue;
      consumers.add(file);
      if (origin === legacy) usage.get(symbol)?.add(file);
      else {
        const name = symbol === "default" ? posix.basename(origin) : symbol;
        const item = components.find(
          (r) =>
            r.directory === origin.split("/")[3] &&
            (r.name === name || (r.name === "toast" && name === "Toast")),
        );
        if (item) usage.get(item.name).add(file);
      }
    }
  }
  for (const row of components) {
    row.consumers = usage.get(row.name).size;
    row.heroConsumers = heroUsage.get(row.name)?.size ?? 0;
  }
  const areas = byDirectory(consumers, nextConsumers, directHero);
  return {
    components: components.sort((a, b) => b.consumers - a.consumers || compare(a.name, b.name)),
    modules: directories.length,
    bakauiFiles: consumers.size,
    nextFiles: nextConsumers.size,
    nextComponentFiles: nextComponents.size,
    nextContextOnly: [...nextConsumers].filter(
      (file) => !nextComponents.has(file) && !nextUnspecified.has(file),
    ).length,
    nextExports: [...nextUsage]
      .map(([name, set]) => ({ name, files: set.size }))
      .sort((a, b) => b.files - a.files || compare(a.name, b.name)),
    areas,
    distinctFiles: areas.reduce((total, row) => total + row.files, 0),
    heroFiles: directHero.size,
    antFiles: directAnt.size,
    overlap: [...consumers].filter((file) => directHero.has(file)).length,
  };
}

export function inventoryPlugin() {
  return {
    name: "bakaui-inventory",
    resolveId(id) {
      return id === moduleId ? "\0" + moduleId : null;
    },
    load(id) {
      if (id !== "\0" + moduleId) return null;
      return "export default " + JSON.stringify(inventory()) + ";";
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { components, areas, ...summary } = inventory();
  process.stdout.write(
    JSON.stringify({
      ...summary,
      exports: components.length,
      ...(process.argv.includes("--areas") && { areas }),
    }) + "\n",
  );
}
