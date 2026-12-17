// Check the review boundary without evaluating app code or starting Storybook.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import ts from "typescript";

const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const key = (node) => node.name?.text;
function parse(file) {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
}

// Story metadata and registry entries are static literals, sometimes assigned
// to a local constant or wrapped with "as const" or "satisfies".
function literal(file) {
  const constants = new Map();
  for (const line of file.statements)
    if (ts.isVariableStatement(line)) {
      for (const d of line.declarationList.declarations) constants.set(key(d), d.initializer);
    }
  function read(n) {
    if (!n) return;
    if (ts.isStringLiteralLike(n)) return n.text;
    if (ts.isIdentifier(n) && n.text) return read(constants.get(n.text));
    if (ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isParenthesizedExpression(n))
      return read(n.expression);
    if (ts.isArrayLiteralExpression(n)) return n.elements.map(read);
    if (ts.isObjectLiteralExpression(n))
      return Object.fromEntries(
        n.properties.filter(ts.isPropertyAssignment).map((p) => [key(p), read(p.initializer)]),
      );
  }
  return (expr) => read(typeof expr === "string" ? constants.get(expr) : expr);
}

function controls(declaration, names) {
  const bindings = new Map();
  for (const line of declaration.getSourceFile().statements) {
    if (!ts.isImportDeclaration(line) || line.importClause?.isTypeOnly) continue;
    const source = line.moduleSpecifier.text;
    const clause = line.importClause;
    if (clause?.name) bindings.set(clause.name.text, [source, clause.name.text]);
    for (const item of clause?.namedBindings?.elements ?? []) {
      if (!item.isTypeOnly) bindings.set(key(item), [source, item.propertyName?.text ?? key(item)]);
    }
  }
  const hero = new Set(),
    parts = new Set(),
    visited = new Set([declaration]);
  const helpers = new Map(
    declaration
      .getSourceFile()
      .statements.filter(ts.isFunctionDeclaration)
      .map((d) => [key(d), d]),
  );
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const local = node.tagName.getText();
      const [source, symbol] = bindings.get(local) ?? ["", local];
      if (source.startsWith("@heroui/")) hero.add(symbol);
      else if (
        source &&
        !source.startsWith(".") &&
        !source.startsWith("@/components/bakaui-next") &&
        source !== "react" &&
        !source.startsWith("react-icons/")
      ) {
        assert.fail(
          "Review new control dependency " + source + " in " + declaration.getSourceFile().fileName,
        );
      } else if (names.has(symbol)) parts.add(symbol);
      else if (helpers.has(symbol) && !visited.has(helpers.get(symbol))) {
        const helper = helpers.get(symbol);
        visited.add(helper);
        visit(helper);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(declaration);
  return { hero, parts };
}

export function checkNext(root = defaultRoot) {
  const folder = join(root, "src/components/bakaui-next").replaceAll("\\", "/");
  const entry = folder + "/index.ts";
  // Resolve local barrels and aliases only. Imported packages cannot extend the
  // list of candidates with their own runtime or type-only exports.
  const opts = {
    moduleResolution: ts.ModuleResolutionKind.Node10,
    types: [],
    noLib: true,
    jsx: ts.JsxEmit.ReactJSX,
  };
  const host = ts.createCompilerHost(opts);
  host.fileExists = (file) =>
    file.replaceAll("\\", "/").startsWith(folder + "/") && existsSync(file);
  const program = ts.createProgram([entry], opts, host);
  for (const file of program.getSourceFiles()) {
    for (const statement of file.statements) {
      if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && statement.moduleSpecifier) {
        assert(
          statement.moduleSpecifier.text.startsWith("."),
          "Review external re-export in " + file.fileName,
        );
      }
    }
  }
  const checker = program.getTypeChecker();
  const exported = checker.getExportsOfModule(
    checker.getSymbolAtLocation(program.getSourceFile(entry)),
  );
  const components = new Map();
  for (const symbol of exported) {
    if (
      symbol.name === "useBakaUI" ||
      symbol.declarations?.some(
        (d) => ts.isExportSpecifier(d) && (d.isTypeOnly || d.parent.parent.isTypeOnly),
      )
    )
      continue;
    const actual = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    if (actual.flags & ts.SymbolFlags.Value) components.set(symbol.name, actual.valueDeclaration);
  }
  const stories = join(root, "storybook");
  const file = parse(join(stories, "implementation.ts"));
  const registry = literal(file)("implementations");
  assert.deepEqual(
    [...components.keys()].sort(),
    Object.keys(registry).sort(),
    "Public components and implementation registry differ",
  );
  const covered = new Set();
  for (const path of readdirSync(stories, { recursive: true }).filter((p) =>
    p.endsWith(".stories.tsx"),
  )) {
    const story = parse(join(stories, path));
    const meta = literal(story)(story.statements.find(ts.isExportAssignment)?.expression);
    if (!meta) continue;
    const label = meta.title?.split("/").at(-1);
    const items = meta.parameters?.implementation ?? [];
    assert(Array.isArray(items), path + " needs a literal implementation list");
    for (const name of items)
      assert(components.has(name), path + " references unknown component " + name);
    if (!components.has(label)) continue;
    assert(
      items.includes(label),
      path + " must identify " + label + " in parameters.implementation",
    );
    assert(
      story.statements.some(
        (n) =>
          ts.isVariableStatement(n) &&
          n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
      ),
      path + " has no named story",
    );
    covered.add(label);
  }
  for (const [name, decl] of components) {
    assert(covered.has(name), name + " needs a dedicated story titled …/" + name);
    const { source, strategy, uses, note } = registry[name];
    assert(decl, name + " must resolve to a local implementation");
    assert.equal(
      source,
      relative(folder, decl.getSourceFile().fileName).replaceAll("\\", "/"),
      name + " implementation path changed",
    );
    assert(
      uses?.trim() && note?.length === 2 && note.every((s) => s?.trim()),
      name + " needs implementation and bilingual notes",
    );
    const { hero, parts } = controls(decl, components);
    assert.equal(
      strategy,
      hero.size ? "adapter" : parts.size ? "compound" : "custom",
      name + " control strategy changed",
    );
    if (hero.size) {
      const primary = name === "BakaUIProvider" ? "HeroUIProvider" : name;
      assert(
        hero.has(primary) && uses.includes("HeroUI") && uses.includes(primary),
        name + " HeroUI control changed",
      );
      for (const part of hero)
        assert(
          part.startsWith(primary) || uses.includes(part),
          name + " should document HeroUI " + part,
        );
    }
    for (const component of parts)
      assert(uses.includes(component), name + " should document " + component);
  }
  return components.size;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write("BakaUI Next implementations and stories checked: " + checkNext() + "\n");
}
