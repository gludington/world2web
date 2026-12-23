// Builds this fixture site against the local @world2web/site and checks the
// package's extension points: a site override of components/PostExtras.astro
// shows on post pages, one of lib/browse.ts changes the world page's Browse
// panel, and a page of the site's own can import package files it doesn't have.
// The "arranged" world checks a home page laid out in the Home Page editor.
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
  const html = page("test/journals/index.html");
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

/** Asserts that each string appears, in this order. */
function assertInOrder(html, strings) {
  let from = 0;
  for (const string of strings) {
    const at = html.indexOf(string, from);
    assert.ok(at !== -1, `"${string}" ${html.includes(string) ? "is out of order" : "is missing"}`);
    from = at;
  }
}

test("an arranged home page shows its blocks where they were put", () => {
  const html = page("arranged/journals/index.html");
  assert.match(html, /data-template="sidebar-left"/);
  assertInOrder(html, [
    ">Hail<",
    "/assets/banner.png",
    ">Welcome Page<",
    ">Session Log<",
    ">Session 1<",
    ">Session 2<",
    "All 3 posts in Session Log",
    ">Topics<",
    ">Links<",
    ">Latest<",
    ">Welcome Page<",
  ]);
  assert.match(html, /class="entry-list entry-cards"/);
  assert.doesNotMatch(html, />Browse<|>Recent Posts<|>Authors</);
});

test("an arranged home page resolves page links, escapes text and drops unsafe or unknown blocks", () => {
  const html = page("arranged/journals/index.html");
  assert.match(html, /<a href="\/arranged\/journals\/log\/session-1\/">the first session<\/a>/);
  assert.match(html, /&lt;b&gt;Second&lt;\/b&gt; paragraph\./);
  assert.doesNotMatch(html, /javascript:|Gone journal|from-the-future/);
});

test("a Links block replaces the footer's Homepage Links", () => {
  const html = page("arranged/journals/index.html");
  assert.equal(html.split("https://discord.example/abc").length - 1, 1);
  assert.doesNotMatch(html, /<footer/);
});

test("a world with no arrangement keeps the standard home page", () => {
  const html = page("test/journals/index.html");
  assertInOrder(html, [">Recent Posts<", ">Browse<", ">Authors<"]);
  assert.match(html, /<div class="world-home"/);
});

test("a timeline page shows its events by date, with a tag filter", () => {
  const html = page("test/journals/chronicle/timeline/index.html");
  assertInOrder(html, ["What has happened so far.", ">340s<", ">Act I<", ">2 Days Ago<", "Tenth Moon 6th Day · Full Moon · Harvest Feast", ">Tomorrow<", "Deadline"]);
  assert.match(html, /<button[^>]*data-tag="elves"[^>]*>\s*<span[^>]*>Elves<\/span>\s*<span[^>]*>\(2\)</);
  assert.match(html, /<li id="bell"[^>]*data-tags="the-bell elves"/);
  assert.match(html, /<a href="\/test\/journals\/log\/first-post\/">the first post<\/a>/);
  assert.doesNotMatch(html, /Older sites show this/);
  assert.match(html, /data-several/);
  assert.match(html, /data-match="all"/);
});

test("events' tags reach the tag cloud and tag pages, listed under their timeline", () => {
  const cloud = page("test/journals/index.html");
  assert.match(cloud, /href="\/test\/tags\/elves\/"[^>]*>\s*<span[^>]*>Elves<\/span>\s*<span[^>]*>\(2\)/);
  const elves = page("test/tags/elves/index.html");
  assert.match(elves, /href="\/test\/journals\/chronicle\/timeline\/\?tag=elves"/);
  assertInOrder(elves, ["(2)", 'timeline/#war"', ">340s<", "The war of the elves.", 'timeline/#bell"', "The bell rings in the first post."]);
  assert.match(page("test/tags/the-bell/index.html"), /#bell"/);
});
