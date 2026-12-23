// Run with: node --test scripts/home-layout.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  HOME_BLOCKS,
  HOME_TEMPLATES,
  MAX_HOME_BLOCKS,
  blockProblem,
  cleanHomeLayout,
  isSafeHref,
  featureJournal,
  moveBlock,
  publishableHomeLayout,
  regionsOf,
  standardHomeLayout,
  stepTarget,
} from "./home-layout.js";

const types = (blocks) => blocks.map((block) => block.type);

test("cleanHomeLayout: anything that isn't a layout means the standard page", () => {
  for (const junk of [null, undefined, {}, [], "x", { template: "single" }, { regions: "x" }]) {
    assert.equal(cleanHomeLayout(junk), null);
  }
});

test("cleanHomeLayout: drops unknown blocks and fields, and fixes values", () => {
  const { template, regions } = cleanHomeLayout({
    template: "constructor",
    regions: {
      main: [
        { type: "recent", count: "7", look: "sideways", id: "3" },
        { type: "recent", count: -2 },
        { type: "recent", count: 9999 },
        { type: "nope" },
        { type: "toString" },
        null,
      ],
    },
  });
  assert.equal(template, "sidebar-right");
  assert.deepEqual(regions.main[0], { type: "recent", title: "", count: 7, look: "list" });
  assert.equal(regions.main[1].count, 5);
  assert.equal(regions.main[2].count, 50);
  assert.equal(regions.main.length, 3);
});

test("cleanHomeLayout: changing to a template with fewer columns keeps every block", () => {
  const thirds = {
    template: "thirds",
    regions: { top: [], main: [{ type: "recent" }], side: [{ type: "tags" }], extra: [{ type: "authors" }], bottom: [] },
  };
  assert.deepEqual(types(cleanHomeLayout({ ...thirds, template: "halves" }).regions.side), ["tags", "authors"]);
  assert.deepEqual(types(cleanHomeLayout({ ...thirds, template: "sidebar-left" }).regions.side), ["tags", "authors"]);
  assert.deepEqual(types(cleanHomeLayout({ ...thirds, template: "single" }).regions.main), ["recent", "tags", "authors"]);
});

test("cleanHomeLayout: keeps at most MAX_HOME_BLOCKS blocks", () => {
  const main = Array.from({ length: MAX_HOME_BLOCKS + 5 }, () => ({ type: "tags" }));
  assert.equal(cleanHomeLayout({ template: "single", regions: { main } }).regions.main.length, MAX_HOME_BLOCKS);
});

test("blockProblem: missing choices and unsafe image links", () => {
  assert.equal(blockProblem({ type: "tags", title: "" }), null);
  assert.equal(blockProblem({ type: "journal", journal: " " }), "incomplete");
  assert.equal(blockProblem({ type: "image", src: "a.png", href: "" }), null);
  assert.equal(blockProblem({ type: "image", src: "a.png", href: "javascript:alert(1)" }), "badLink");
});

test("isSafeHref: http(s) and paths on the site only", () => {
  for (const href of ["https://a.example", "http://a.example/x", "/", "/w/journals/"]) assert.ok(isSafeHref(href), href);
  for (const href of ["", "a.example", "//a.example", "/\\a.example", "javascript:x", "data:text/html,x"]) {
    assert.ok(!isSafeHref(href), href);
  }
});

test("publishableHomeLayout: leaves out unusable blocks; nothing left means the standard page", () => {
  const regions = { main: [{ type: "journal" }, { type: "image", src: "a.png" }] };
  const layout = publishableHomeLayout({ template: "single", regions }, (src) => `http://f/${src}`);
  assert.deepEqual(types(layout.regions.main), ["image"]);
  assert.equal(layout.regions.main[0].src, "http://f/a.png");
  assert.equal(publishableHomeLayout({ template: "single", regions: { main: [{ type: "journal" }] } }), null);
});

test("featureJournal: takes Recent Posts' place in the main column, or goes first", () => {
  const types = (layout) => layout.regions.main.map((block) => block.type);
  const standard = standardHomeLayout();
  const block = featureJournal(standard);
  assert.deepEqual(types(standard), ["journal"]);
  assert.equal(standard.regions.main[0], block);
  assert.equal(blockProblem(block), "incomplete"); // the GM still has to choose which

  const own = cleanHomeLayout({ template: "single", regions: { main: [{ type: "text" }, { type: "recent" }, { type: "tags" }] } });
  featureJournal(own);
  assert.deepEqual(types(own), ["text", "journal", "tags"]);
  const without = cleanHomeLayout({ template: "single", regions: { main: [{ type: "tags" }] } });
  featureJournal(without);
  assert.deepEqual(types(without), ["journal", "tags"]);
});

test("standardHomeLayout can put a journal above Recent Posts, or in its place", () => {
  assert.deepEqual(types(standardHomeLayout().regions.main), ["recent"]);
  const above = standardHomeLayout({ uuid: "JournalEntry.a", mode: "above" }).regions.main;
  assert.deepEqual(types(above), ["journal", "recent"]);
  assert.equal(above[0].count, 10);
  const replace = standardHomeLayout({ uuid: "JournalEntry.a", mode: "replace" }).regions.main;
  assert.deepEqual(types(replace), ["journal"]);
  assert.equal(replace[0].count, 0);
});

test("moveBlock: drop positions count the block's old place", () => {
  const make = () => ({ template: "halves", regions: { top: [], main: ["a", "b", "c"], side: ["d"], bottom: [] } });
  const moved = (from, to) => {
    const layout = make();
    moveBlock(layout, { region: "main", index: from }, to);
    return layout.regions;
  };
  assert.deepEqual(moved(0, { region: "main", index: 3 }).main, ["b", "c", "a"]);
  assert.deepEqual(moved(2, { region: "main", index: 0 }).main, ["c", "a", "b"]);
  assert.deepEqual(moved(1, { region: "main", index: 1 }).main, ["a", "b", "c"]);
  assert.deepEqual(moved(1, { region: "main", index: 2 }).main, ["a", "b", "c"]);
  assert.deepEqual(moved(1, { region: "side", index: 1 }).side, ["d", "b"]);
});

test("stepTarget: the arrows can carry a block through every region and stop at the ends", () => {
  for (const template of Object.keys(HOME_TEMPLATES)) {
    const regions = Object.fromEntries(regionsOf(template).map((region) => [region, []]));
    regions.top.push("x");
    const layout = { template, regions };
    const visited = ["top"];
    for (let at = { region: "top", index: 0 }, to; (to = stepTarget(layout, at, 1)); at = to) {
      moveBlock(layout, at, to);
      visited.push(to.region);
    }
    assert.deepEqual(visited, regionsOf(template));
    assert.equal(stepTarget({ template, regions: { ...regions, top: ["y"] } }, { region: "top", index: 0 }, -1), null);
  }
});

test("every template, region, block and field has its text", () => {
  const en = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf-8")).WORLD2WEB.HomeBuilder;
  for (const template of Object.keys(HOME_TEMPLATES)) {
    assert.ok(en.Template[template], template);
    for (const region of regionsOf(template)) assert.ok(en.Region[region], region);
  }
  for (const [type, { fields, required }] of Object.entries(HOME_BLOCKS)) {
    assert.ok(en.Block[type] && en.BlockHint[type], type);
    for (const field of Object.keys(fields)) assert.ok(en.Field[field], field);
    if ("title" in fields) assert.ok(en.DefaultTitle[type], type);
    if (required) assert.ok(en.Problem.incomplete[type], type);
  }
});
