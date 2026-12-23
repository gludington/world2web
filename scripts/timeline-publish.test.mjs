// Run with: node --test scripts/timeline-publish.test.mjs
// A timeline page all the way from Foundry's documents to the site's files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { collectJournalData } from "./collector.js";
import { renderPayloadToFiles } from "./render.js";
import { rewriteAssetReferences } from "./assets.js";
import { dayNumber } from "./timeline.js";

const today = { year: 735, moon: 11, day: 8 };
const now = dayNumber(today);
const event = (id, day, html, extra) => ({ id, day, unit: "day", words: "", html, tags: [], unwitnessed: false, gmOnly: false, ...extra });

function collect({ published = true } = {}) {
  const page = {
    uuid: "JournalEntry.a.JournalEntryPage.p", name: "Timeline", type: "text", sort: 1,
    text: { content: "<p>Out of date text</p>" },
    flags: { world2web: { published, publishedAt: 1, updatedAt: 1, timeline: {
      calendar: { daysPerMoon: 28, moonsPerYear: 12 }, today, intro: "<p>Intro.</p>", eras: [{ title: "Act I", day: now - 2 }], notes: [],
      events: [
        event("late", now, 'With @UUID[.q]{a link}<img src="maps/a.png">', { tags: ["Ireena"] }),
        event("early", now - 2, "First"),
        event("gm", now - 1, "The butler did it", { gmOnly: true }),
        event("secret", now - 1, '<section class="secret" id="s"><p>Hidden passage</p></section>'),
      ],
    } } },
  };
  const entry = { uuid: "JournalEntry.a", name: "Notes", folder: null, ownership: {}, pages: { contents: [page] }, flags: { world2web: { published: true, publishedAt: 1 } } };
  globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } };
  globalThis.location = { href: "http://localhost:30000/game", origin: "http://localhost:30000" };
  globalThis.game = {
    world: { id: "w", title: "W" }, system: { id: "s", title: "S" }, users: { contents: [], get: () => null, find: () => null }, user: { isGM: true },
    journal: { contents: [entry], filter: (f) => [entry].filter(f) }, settings: { get: () => undefined }, modules: new Map(), actors: { get: () => null }, folders: { get: () => null },
  };
  return collectJournalData();
}

test("publishes a timeline sorted, with links made absolute and nothing meant for the GM", () => {
  const [{ content }] = renderPayloadToFiles(collect()).files;
  const { timeline } = JSON.parse(content.split("---")[1]);
  assert.deepEqual(timeline.eras.map((era) => [era.title, era.dates.map((date) => [date.label, date.events.map((e) => e.id)])]), [
    ["Act I", [["2 Days Ago", ["early"]], ["Today", ["late"]]]],
  ]);
  assert.match(timeline.eras[0].dates[1].events[0].html, /@UUID\[JournalEntry\.a\.JournalEntryPage\.q\]/);
  assert.match(content, /<h2>2 Days Ago<\/h2>/); // the fallback for older sites
  assert.doesNotMatch(content, /butler|Hidden passage|Out of date|Yesterday/);
});

test("an unpublished timeline leaves none of its events behind", () => {
  const [{ content, unpublished }] = renderPayloadToFiles(collect({ published: false })).files;
  assert.equal(unpublished, true);
  assert.doesNotMatch(content, /First|Ireena|Act I|Intro/);
});

test("pictures in events are swapped for the site's own copies", () => {
  const payload = collect();
  rewriteAssetReferences(payload, new Map([["http://localhost:30000/maps/a.png", "/assets/x.png"]]));
  const [{ content }] = renderPayloadToFiles(payload).files;
  assert.equal(content.split("/assets/x.png").length - 1, 2);
  assert.doesNotMatch(content, /localhost/);
});
