// Builds this fixture site against the local @world2web/site and checks the
// package's extension points: a site override of components/PostExtras.astro
// shows on post pages, one of lib/browse.ts changes the world page's Browse
// panel, and a page of the site's own can import package files it doesn't have.
//
//   pnpm site:test
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./", import.meta.url));
const page = (path) => readFileSync(new URL(`./dist/${path}`, import.meta.url), "utf-8");

before(() => {
  execFileSync("pnpm", ["exec", "astro", "build"], { cwd: root, stdio: "pipe" });
});

test("a PostExtras override renders inside the post's searchable header", () => {
  const html = page("test/journals/log/first-post/index.html");
  const at = html.indexOf('data-fixture="post-extras"');
  assert.ok(at > 0, "override rendered");
  assert.match(html, /Extras for First Post/);
  assert.ok(html.lastIndexOf("data-pagefind-body", at) !== -1, "inside the indexed area");
  assert.ok(html.indexOf("</header>", at) !== -1, "before the header closes");
});

test("a lib/browse.ts override adds to the world page's Browse panel", () => {
  // One world, so the world page is the homepage.
  const html = page("index.html");
  assert.match(html, /href="\/test\/fixture-sessions\/"/);
  assert.match(html, /Fixture Sessions/);
  // The default entries are still there, ahead of the added one.
  const journal = html.indexOf('href="/test/journals/log/"');
  assert.ok(journal !== -1 && journal < html.indexOf("/test/fixture-sessions/"));
});

test("a site page imports package files the site doesn't have", () => {
  const html = page("extra/index.html");
  assert.match(html, /data-fixture="extra-page"/);
  assert.match(html, /<title>Extra · Overrides Fixture<\/title>/);
});
