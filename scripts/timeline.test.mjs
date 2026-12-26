// Run with: node --test scripts/timeline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CALENDAR, calendarDate, dateName, dayNumber, importTimeline, parseDateName, parseWhen,
  relativeName, resolveTimeline, timelineToHtml, changeCalendar, eventBeside, moveEvent, putEvent, removeEvent, timelineTags, putNote, phaseOn, phasesFor, addTags, findEvents, shownUnit,
} from "./timeline.js";

const today = { year: 735, moon: 11, day: 8 };
const now = dayNumber(today);
const labels = (view) => view.eras.flatMap((era) => era.dates.map((date) => date.label));

test("day numbers and calendar dates convert both ways, before year 0 too", () => {
  for (const n of [-1, 0, 27, 28, 335, 336, now]) assert.equal(dayNumber(calendarDate(n)), n);
  assert.deepEqual(calendarDate(now - 8), { year: 735, moon: 10, day: 28 });
  assert.equal(dateName(now), "Eleventh Moon 8th Day");
  assert.equal(dateName(dayNumber({ year: 1, moon: 2, day: 22 })), "Second Moon 22nd Day");
  assert.equal(dateName(dayNumber({ year: 1, moon: 2, day: 12 })), "Second Moon 12th Day");
});

test("dates are worded relative to today, no more exactly than they're known", () => {
  const name = (ago, unit) => relativeName({ day: now - ago, unit }, now);
  assert.deepEqual([0, 1, -1, -3, 2, 7, 13, 14, 40, 700].map((ago) => name(ago)), [
    "Today", "Yesterday", "Tomorrow", "In 3 Days", "2 Days Ago", "1 Week Ago", "13 Days Ago", "2 Weeks Ago", "1 Moon Ago", "2 Years Ago",
  ]);
  assert.equal(name(43, "week"), "6 Weeks Ago");
  assert.equal(name(365 * 9, "year"), "10 Years Ago");
});

test("moving today forward rewords worked-out dates and leaves written ones", () => {
  const events = [{ id: "a", day: now - 1, html: "A" }, { id: "b", day: 340 * 336, words: "340s", unit: "year", html: "B" }];
  assert.deepEqual(labels(resolveTimeline({ today, events })), ["340s", "Yesterday"]);
  assert.deepEqual(labels(resolveTimeline({ today: { ...today, day: 11 }, events })), ["340s", "4 Days Ago"]);
});

test("events sort by day, keep their order within one, and GM-only ones are left out", () => {
  const events = [
    { id: "late", day: now, html: "" }, { id: "first", day: now - 5, html: "" },
    { id: "secret", day: now - 5, html: "", gmOnly: true }, { id: "second", day: now - 5, html: "" },
    { id: "hidden", day: now - 3, html: "", gmOnly: true },
  ];
  const view = resolveTimeline({ today, events });
  assert.deepEqual(view.eras[0].dates.map((date) => date.events.map((event) => event.id)), [["first", "second"], ["late"]]);
  assert.doesNotMatch(JSON.stringify(view), /secret|hidden|gmOnly/);
});

test("eras begin at their day; empty ones and noted empty days are handled", () => {
  const view = resolveTimeline({
    today,
    eras: [{ title: "Act II", day: now }, { title: "Act I", day: now - 9 }, { title: "Act III", day: now + 90 }],
    notes: [{ day: now + 1, text: "Deadline" }],
    events: [{ id: "a", day: now - 10, html: "" }, { id: "b", day: now - 9, html: "" }],
  });
  assert.deepEqual(view.eras.map((era) => [era.title, era.dates.length]), [["", 1], ["Act I", 1], ["Act II", 1]]);
  assert.equal(view.eras[2].dates[0].note, "Deadline");
});

test("reads the ways people write dates", () => {
  const day = (text) => { const when = parseWhen(text, now); return when && [(now - when.day), when.unit, when.words]; };
  assert.deepEqual(day("3 Weeks Ago"), [21, "week", ""]);
  assert.deepEqual(day("A Moon Ago"), [28, "moon", ""]);
  assert.deepEqual(day("Tomorrow"), [-1, "day", ""]);
  assert.deepEqual(day("100ish Years Ago"), [33600, "year", "100ish Years Ago"]);
  assert.deepEqual(day("16-17 Years Ago"), [17 * 336, "year", "16-17 Years Ago"]);
  assert.deepEqual(day("Four Centuries Ago"), [400 * 336, "year", "Four Centuries Ago"]);
  assert.equal(parseWhen("340s", now).day, 340 * 336);
  assert.equal(parseWhen("Thousands of Years Ago", now).guess, true);
  assert.equal(parseWhen("Unknown Time Ago", now), null);
  assert.deepEqual(parseDateName("Tenth Moon 22nd Day - Waxing Half Moon"), { moon: 10, day: 22, note: "Waxing Half Moon" });
  assert.deepEqual(parseDateName("11th Moon, 8th Day"), { moon: 11, day: 8, note: "" });
  assert.equal(parseDateName("Current Days - Act II"), null);
});

const PAGE = `<p><em>Italics were not witnessed.</em></p>
<h1>Long Ago</h1><h2>340s</h2><ul><li><p><em>A war &amp; a </em><span style="color:red"><em>crown.</em></span></p></li></ul>
<h2>Unknown Time Ago</h2><ul><li><p>A <em>wounded</em> prince.</p><ul><li><p>He had a sister.</p></li></ul></li></ul>
<h1>Act I</h1><h2>2 Days Ago</h2><h4>Tenth Moon 6th Day - Full Moon</h4><ul><li>One</li></ul><ul><li>Two</li></ul>
<h2>Today</h2><h4>Tenth Moon 8th Day</h4><ul><li>Three</li></ul>`;

test("imports an ordinary page", () => {
  const { timeline, problems } = importTimeline(PAGE, { year: 735 });
  assert.deepEqual(timeline.today, { year: 735, moon: 10, day: 8 });
  assert.equal(timeline.intro, "<p><em>Italics were not witnessed.</em></p>");
  assert.deepEqual(timeline.events.map((e) => [e.html, e.unwitnessed]), [
    ["A war &amp; a crown.", true],
    ["<p>A <em>wounded</em> prince.</p><ul><li><p>He had a sister.</p></li></ul>", false],
    ["One", false], ["Two", false], ["Three", false],
  ]);
  assert.deepEqual(problems, [{ text: "Unknown Time Ago", reason: "unknown" }]);
  const view = resolveTimeline(timeline);
  assert.deepEqual(view.eras.map((era) => era.title), ["Long Ago", "Act I"]);
  assert.deepEqual(labels(view), ["340s", "Unknown Time Ago", "2 Days Ago", "Today"]);
  assert.equal(view.eras[1].dates[0].note, "Full Moon");
});

test("a timeline written out as page text imports back the same", () => {
  const { timeline } = importTimeline(PAGE, { year: 735 });
  const html = timelineToHtml(resolveTimeline(timeline));
  assert.deepEqual(importTimeline(html, { year: 735 }).timeline, timeline);
});

test("reports a date that disagrees with its heading, and text it can't place", () => {
  const html = `<h1>Now</h1><h2>5 Days Ago</h2><h4>Tenth Moon 6th Day</h4><ul><li>One</li></ul><p>Stray.</p>
<h2>Today</h2><h4>Tenth Moon 8th Day</h4><ul><li>Two</li></ul>`;
  const { timeline, problems } = importTimeline(html, { year: 735 });
  assert.deepEqual(problems.map((problem) => problem.reason), ["mismatch", "leftover"]);
  assert.deepEqual(calendarDate(timeline.events[0].day), { year: 735, moon: 10, day: 6 });
  assert.throws(() => importTimeline("<h1>X</h1>", { year: 1 }), /Today/);
});

test("GM-only events are secret blocks in the page's text, and stay GM only when imported", async () => {
  const { stripUnrevealedSecrets } = await import("./secrets.js");
  const events = [
    { id: "a", day: now - 3, html: "Seen", unit: "day", words: "" },
    { id: "b", day: now - 3, html: "Hidden plan", unit: "day", words: "", gmOnly: true },
    { id: "c", day: now - 3, html: "Seen too", unit: "day", words: "" },
    { id: "d", day: now - 1, html: "Hidden day", unit: "day", words: "", gmOnly: true },
  ];
  const timeline = { today, events, eras: [{ title: "Act I", day: now - 3 }, { title: "The Betrayal", day: now - 1 }], notes: [{ day: now, text: "Full Moon" }] };
  timeline.eras.push({ title: "Now", day: now });
  const html = timelineToHtml(resolveTimeline(timeline, { includeGmOnly: true }));
  const seen = stripUnrevealedSecrets(html);
  assert.match(seen, /Seen.*Seen too/s);
  assert.doesNotMatch(seen, /Hidden|Yesterday|Betrayal/);
  const back = importTimeline(html, { year: 735 });
  assert.deepEqual(back.timeline.events.map((e) => [e.html, e.gmOnly]), [["Seen", false], ["Hidden plan", true], ["Seen too", false], ["Hidden day", true]]);
  assert.deepEqual(back.problems, [{ text: "The Betrayal", reason: "secret" }]);
});

test("a hand-written secret stays GM only, and its headings aren't carried over", () => {
  const html = `<section class="secret"><p>Plot notes.</p></section><h1>Now</h1>
<h2>Today</h2><h4>Tenth Moon 8th Day</h4><ul><li>One</li></ul>
<section class="secret" id="x"><h4>Tenth Moon 9th Day - The Trap</h4><ul><li>Two</li></ul></section>`;
  const { timeline, problems } = importTimeline(html, { year: 735 });
  assert.equal(timeline.intro, "");
  assert.deepEqual(timeline.events.map((e) => e.gmOnly), [false, true]);
  assert.deepEqual(problems.map((p) => p.reason), ["leftover", "secret"]);
  assert.doesNotMatch(JSON.stringify(resolveTimeline(timeline)), /Trap|Two|Plot/);
});

test("adds, changes, removes and orders events without touching the original", () => {
  const timeline = { events: [{ id: "a", day: 1 }, { id: "b", day: 2 }, { id: "c", day: 1, tags: ["Elves"] }, { id: "d", day: 1, tags: ["elves", "Bell"] }] };
  const ids = (value) => value.events.map((event) => event.id).join("");
  assert.equal(ids(moveEvent(timeline, "a", 1)), "cbad");
  assert.equal(ids(moveEvent(timeline, "a", -1)), "abcd");
  assert.equal(eventBeside(timeline, "b", 1), undefined);
  assert.equal(ids(putEvent(timeline, { id: "e", day: 1 })), "abcde");
  assert.equal(putEvent(timeline, { id: "b", day: 9 }).events[1].day, 9);
  assert.equal(ids(removeEvent(timeline, "c")), "abd");
  assert.equal(ids(timeline), "abcd");
  assert.deepEqual(timelineTags(timeline), ["Bell", "elves"]);
});

test("changing the calendar keeps each date's year, moon and day", () => {
  const { timeline } = importTimeline(PAGE, { year: 735 });
  const calendar = { daysPerMoon: 30, moonsPerYear: 13 };
  const changed = changeCalendar(timeline, calendar);
  timeline.events.forEach((event, i) => {
    assert.deepEqual(calendarDate(changed.events[i].day, calendar), calendarDate(event.day, timeline.calendar));
  });
});

test("rough dates worded alike share a heading, unless a section starts between them", () => {
  const year = (n, moon) => dayNumber({ year: n, moon, day: 1 });
  const events = [
    { id: "a", day: year(725, 11), unit: "year", html: "" }, { id: "b", day: year(725, 9), unit: "year", html: "" },
    { id: "c", day: year(340, 1), unit: "year", words: "340s", html: "" }, { id: "d", day: year(345, 1), unit: "year", words: "340s", html: "" },
  ];
  const outline = (view) => view.eras.flatMap((era) => era.dates.map((date) => `${date.label}:${date.events.map((e) => e.id).join("")}`));
  assert.deepEqual(outline(resolveTimeline({ today, events })), ["340s:cd", "10 Years Ago:ba"]);
  const eras = [{ title: "Later", day: year(725, 10) }];
  assert.deepEqual(outline(resolveTimeline({ today, events, eras })), ["340s:cd", "10 Years Ago:b", "10 Years Ago:a"]);
});

test("a day's note can be set, changed and removed", () => {
  const timeline = { notes: [{ day: 5, text: "Full Moon" }] };
  assert.deepEqual(putNote(timeline, 2, "Feast").notes, [{ day: 2, text: "Feast" }, { day: 5, text: "Full Moon" }]);
  assert.deepEqual(putNote(timeline, 5, "New Moon").notes, [{ day: 5, text: "New Moon" }]);
  assert.deepEqual(putNote(timeline, 5, "").notes, []);
});

test("moon phases come from the day of the moon, beside any note", () => {
  const on = (day, phases = phasesFor(DEFAULT_CALENDAR)) => phaseOn(dayNumber({ year: 735, moon: 10, day }), { phases });
  assert.deepEqual([1, 3, 4, 7, 8, 10, 11, 15, 17, 18, 22, 24, 25, 28].map((day) => on(day)), [
    "Full Moon", "Full Moon", "", "", "Waning Half Moon", "Waning Half Moon", "", "New Moon", "New Moon", "", "Waxing Half Moon", "Waxing Half Moon", "", "",
  ]);
  const wrapping = [{ name: "Dark", from: 27, to: 2 }];
  assert.deepEqual([26, 27, 1, 2, 3].map((day) => on(day, wrapping)), ["", "Dark", "Dark", "Dark", ""]);
  assert.deepEqual(phasesFor({ daysPerMoon: 30 }), []);

  const day = dayNumber({ year: 735, moon: 10, day: 23 });
  const timeline = { today, phases: phasesFor(DEFAULT_CALENDAR), notes: [{ day, text: "Feast" }], events: [{ id: "a", day, html: "" }, { id: "b", day, unit: "week", html: "" }] };
  const [exact, rough] = resolveTimeline(timeline).eras[0].dates;
  assert.deepEqual([exact.phase, exact.note, rough.phase], ["Waxing Half Moon", "Feast", ""]);
  assert.match(timelineToHtml(resolveTimeline(timeline)), />Tenth Moon 23rd Day - Waxing Half Moon - Feast</);
});

test("importing leaves out phases that are now automatic, and keeps the rest of a note", () => {
  const note = (day, text) => importTimeline(`<h2>Today</h2><h4>Tenth Moon ${day} Day${text}</h4><ul><li>One</li></ul>`, { year: 735 }).timeline.notes.map((n) => n.text);
  assert.deepEqual(note("16th", " - New Moon"), []);
  assert.deepEqual(note("9th", " - Waning Half Moon - Abbot's Deadline"), ["Abbot's Deadline"]);
  assert.deepEqual(note("25th", " - Festival / Feast"), ["Festival / Feast"]);
  assert.deepEqual(note("16th", " - Full Moon"), ["Full Moon"]); // disagrees: kept, to be seen
});

test("a day with only GM events stays secret even when it has a moon phase", () => {
  const day = dayNumber({ year: 735, moon: 11, day: 1 });
  const html = timelineToHtml(resolveTimeline({ today, phases: phasesFor(DEFAULT_CALENDAR), events: [{ id: "a", day, html: "x", gmOnly: true }] }, { includeGmOnly: true }));
  assert.match(html, /^<section class="secret"[^>]*><h2>1 Week Ago<\/h2><h4[^>]*>Eleventh Moon 1st Day - Full Moon</);
});

test("finds events that mention a word, in date order, with the text around it", () => {
  const events = [
    { id: "b", day: 2, html: "Two <em>Hags</em> &amp; a raven." }, { id: "a", day: 1, html: "<p>They freeze.</p><p>Ez waits for Lirnë’s call.</p>" },
    { id: "c", day: 3, html: `${"x ".repeat(80)}Strahd ${"y ".repeat(80)}` },
  ];
  const ids = (...words) => findEvents({ events }, words).map((found) => found.event.id).join("");
  assert.deepEqual([ids("hag"), ids("ez"), ids("LIRNE"), ids("Lirnë's"), ids("strahd", "hag"), ids("ave"), ids("a.b"), ids("(")], ["b", "a", "a", "a", "bc", "", "", ""]);
  assert.deepEqual([ids(), ids("  ", "")], ["", ""]);
  const [{ before, match, after }] = findEvents({ events }, ["strahd"]);
  assert.equal(match, "Strahd");
  assert.ok(before.startsWith("…") && before.length === 61 && after.endsWith("…") && after.length === 101);
  assert.deepEqual(findEvents({ events }, ["hag"])[0], { event: events[0], before: "Two ", match: "Hag", after: "s & a raven." });
});

test("tags several events at once, once each, spelled as the tag already is", () => {
  const timeline = { events: [{ id: "a", tags: ["Ireena"] }, { id: "b", tags: ["Vallaki"] }, { id: "c" }, { id: "d", tags: [] }] };
  assert.deepEqual(addTags(timeline, ["a", "b", "c"], ["ireena", "New"]).events.map((e) => e.tags), [["Ireena", "New"], ["Vallaki", "Ireena", "New"], ["Ireena", "New"], []]);
  assert.deepEqual(timeline.events[1].tags, ["Vallaki"]);
});

test("older dates get coarser at each limit, never finer, and not in the future", () => {
  const coarsen = { week: 14, moon: 8, year: 12 };
  const unit = (ago, event) => shownUnit({ day: now - ago, ...event }, { today, coarsen });
  assert.deepEqual([13, 14, 55, 56, 335, 336].map((ago) => unit(ago)), ["day", "week", "week", "moon", "moon", "year"]);
  assert.equal(unit(20, { unit: "moon" }), "moon");
  assert.equal(unit(-400), "day");
  assert.equal(unit(400, { unit: "week", words: "Long Ago" }), "week");
  assert.equal(shownUnit({ day: now - 400 }, { today }), "day");
  assert.equal(shownUnit({ day: now - 400 }, { today, coarsen: { week: null, moon: null, year: null } }), "day");
  assert.equal(shownUnit({ day: now - 60 }, { today, coarsen: { week: 14, moon: null, year: null } }), "week");
});

test("coarser days group together, their phase and note in bold on the day's first event", () => {
  const event = (id, ago, extra) => ({ id, day: now - ago, html: id, ...extra });
  const timeline = {
    today, coarsen: { week: 14, moon: null, year: null }, phases: [{ name: "New Moon", from: 20, to: 20 }], // 16 days ago
    notes: [{ day: now - 16, text: "Feast & Fire" }, { day: now - 15, text: "Alone" }, { day: now - 14, text: "Public" }, { day: now - 3, text: "Recent" }],
    events: [event("a", 17), event("rough", 16, { unit: "week" }), event("hidden", 16, { gmOnly: true }), event("b", 16, { html: "<p>b</p><p>more</p>" }),
      event("c", 16), event("plot", 14, { gmOnly: true }), event("d", 3)],
  };
  const view = resolveTimeline(timeline);
  assert.deepEqual(labels(view), ["2 Weeks Ago", "3 Days Ago"]);
  const [old, recent] = view.eras[0].dates;
  assert.deepEqual([old.date, old.phase, old.note, recent.note], ["", "", "", "Recent"]);
  assert.deepEqual(old.events.map((e) => e.html), [
    "a", "rough", "<p><strong>New Moon - Feast &amp; Fire:</strong> b</p><p>more</p>", "c", "<strong>Alone</strong>", "<strong>Public</strong>",
  ]);
  // In Foundry too, a note stays outside the GM-only event it shares a day with.
  const all = resolveTimeline(timeline, { includeGmOnly: true }).eras[0].dates[0].events;
  assert.deepEqual(all.filter((e) => e.gmOnly).map((e) => e.html), ["hidden", "plot"]);
  assert.ok(all.some((e) => e.html === "<strong>Public</strong>" && !e.gmOnly));
  assert.equal(timeline.events[3].html, "<p>b</p><p>more</p>"); // stored text is untouched
});

test("with a limit for weeks, exact days are worded in days until they reach it", () => {
  const events = [35, 28, 22, 21, 20, 7, -7].map((ago) => ({ id: `${ago}`, day: now - ago, html: "x" }));
  assert.deepEqual(labels(resolveTimeline({ today, events, coarsen: { week: 28, moon: 8, year: null } })),
    ["5 Weeks Ago", "4 Weeks Ago", "22 Days Ago", "21 Days Ago", "20 Days Ago", "7 Days Ago", "In 7 Days"]);
  assert.deepEqual(labels(resolveTimeline({ today, events, coarsen: { week: null, moon: 8, year: null } })),
    ["1 Moon Ago", "1 Moon Ago", "22 Days Ago", "3 Weeks Ago", "20 Days Ago", "1 Week Ago", "In 1 Week"]);
});
