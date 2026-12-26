import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/** Every .tsx file with a table that turns into cards on a phone. */
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.name.endsWith(".tsx") && readFileSync(path, "utf8").includes("phone-cards") ? [path] : [];
  });
}

const name = (node: ts.Node) =>
  ts.isJsxElement(node) ? node.openingElement.tagName.getText() : ts.isJsxSelfClosingElement(node) ? node.tagName.getText() : "";
const attribute = (node: ts.Node, key: string) => {
  const opening = ts.isJsxElement(node) ? node.openingElement : (node as ts.JsxSelfClosingElement);
  return opening.attributes.properties.find((item): item is ts.JsxAttribute => ts.isJsxAttribute(item) && item.name.getText() === key);
};

/** Cells after a row's first that would show on a phone without their column's name. */
function unlabelled(path: string): string[] {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const missing: string[] = [];
  const inRow = (row: ts.Node) => {
    const cells: ts.Node[] = [];
    const walk = (node: ts.Node): void => {
      if (["td", "th"].includes(name(node))) cells.push(node);
      else ts.forEachChild(node, walk);
    };
    ts.forEachChild(row, walk);
    for (const cell of cells.slice(1)) {
      // An empty cell is hidden, and a person's number and name head the card wherever they stand.
      const text = cell.getText();
      if (attribute(cell, "data-label") || ts.isJsxSelfClosingElement(cell) || /[eE]mployee(Name|Number)|line\.surname/.test(text)) continue;
      missing.push(`${path}:${source.getLineAndCharacterOfPosition(cell.getStart()).line + 1}`);
    }
  };
  // A row outside any table belongs to a row component of this file's cards.
  const walk = (node: ts.Node, cards: boolean): void => {
    if (name(node) === "thead") return;
    if (cards && /^tr$|Row$/.test(name(node))) return inRow(node);
    const inside = name(node) === "table" ? (attribute(node, "className")?.getText().includes("phone-cards") ?? false) : cards;
    ts.forEachChild(node, (child) => walk(child, inside));
  };
  walk(source, true);
  return missing;
}

describe("tables on a phone", () => {
  const all = ["app", "src"].flatMap(files).filter((path) => !path.endsWith(".test.ts"));

  it("names every value on every card", () => {
    expect(all.length).toBeGreaterThan(50);
    expect(all.flatMap(unlabelled)).toEqual([]);
  });
});
