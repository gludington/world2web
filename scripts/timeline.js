/**
 * Timelines: dated events that sort themselves. Pure functions only -- no Foundry globals, no DOM.
 *
 *   { calendar: { daysPerMoon: 28, moonsPerYear: 12 },
 *     today: { year: 735, moon: 11, day: 8 },
 *     intro: "<p>…</p>",
 *     eras: [{ title: "Act I", day: 247226 }],
 *     phases: [{ name: "Full Moon", from: 1, to: 3 }],
 *     notes: [{ day: 247247, text: "Full Moon" }],
 *     coarsen: { week: 14, moon: 8, year: null },
 *     events: [{ id, day, unit, words, html, tags, unwitnessed, gmOnly }] }
 *
 * `day` is a day number (see {@link dayNumber}), and all that sorting looks at; events on the same
 * day keep the order they're stored in. How a date is worded is separate: `words` if given ("340s"),
 * otherwise worked out from today ("3 Days Ago"), in the event's own `unit`, so a date only known as
 * "6 weeks ago" isn't shown as an exact day. `coarsen` is when older dates are shown less exactly
 * (see {@link shownUnit}); it only changes how they're shown, never what's stored.
 *
 * It's stored on an ordinary text page, in `flags.world2web.timeline`, and the page's own text is
 * written from it ({@link timelineToHtml}) -- so the page still reads normally without the module.
 *
 * The site gets {@link resolveTimeline}'s result, already sorted and worded, so it needs none of the
 * calendar arithmetic (packages/site/src/content.config.ts has that shape).
 */

import { isUnrevealedSecret } from "./secrets.js";

export const DEFAULT_CALENDAR = { daysPerMoon: 28, moonsPerYear: 12 };

/** For the default calendar's 28-day moons: a moon begins full. */
const DEFAULT_PHASES = [
  { name: "Full Moon", from: 1, to: 3 },
  { name: "Waning Half Moon", from: 8, to: 10 },
  { name: "New Moon", from: 15, to: 17 },
  { name: "Waxing Half Moon", from: 22, to: 24 },
];

/** The moon phases a new timeline starts with: none if its moons aren't the usual length. */
export function phasesFor({ daysPerMoon }) {
  return daysPerMoon === DEFAULT_CALENDAR.daysPerMoon ? DEFAULT_PHASES.map((phase) => ({ ...phase })) : [];
}

/** @returns {string} The moon's phase on a day, or "". A phase can run past the end of a moon (27 to 2). */
export function phaseOn(number, { phases = [], calendar = DEFAULT_CALENDAR }) {
  const { day } = calendarDate(number, calendar);
  const phase = phases.find(({ from, to }) => (from <= to ? day >= from && day <= to : day >= from || day <= to));
  return phase?.name ?? "";
}

const ORDINALS = [
  "first", "second", "third", "fourth", "fifth", "sixth", "seventh",
  "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth",
];
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

const capitalize = (word) => word[0].toUpperCase() + word.slice(1);

function ordinal(n) {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
}

/** @returns {number} Days since the calendar began; negative before it. */
export function dayNumber({ year, moon, day }, { daysPerMoon, moonsPerYear } = DEFAULT_CALENDAR) {
  return (year * moonsPerYear + moon - 1) * daysPerMoon + day - 1;
}

/** The reverse of {@link dayNumber}. */
export function calendarDate(number, { daysPerMoon, moonsPerYear } = DEFAULT_CALENDAR) {
  const moons = Math.floor(number / daysPerMoon);
  const year = Math.floor(moons / moonsPerYear);
  return { year, moon: moons - year * moonsPerYear + 1, day: number - moons * daysPerMoon + 1 };
}

/** @returns {string} "Tenth Moon 16th Day" */
export function dateName(number, calendar = DEFAULT_CALENDAR) {
  const { moon, day } = calendarDate(number, calendar);
  return `${ORDINALS[moon - 1] ? capitalize(ORDINALS[moon - 1]) : ordinal(moon)} Moon ${ordinal(day)} Day`;
}

/**
 * An exact day is worded in weeks when it's a whole number of them, unless `coarsen` says when weeks
 * begin: until then it stays in days, so "21 Days Ago" sits between 22 and 20.
 *
 * @returns {string} "Today", "3 Days Ago", "2 Weeks Ago", "In 4 Days"…
 */
export function relativeName({ day, unit = "day" }, today, { daysPerMoon, moonsPerYear } = DEFAULT_CALENDAR, coarsen = undefined) {
  const past = today - day;
  const distance = Math.abs(past);
  const size = { day: 1, week: 7, moon: daysPerMoon, year: daysPerMoon * moonsPerYear };
  let shown = unit;
  if (unit === "day") {
    if (past === 0) return "Today";
    if (past === 1) return "Yesterday";
    if (past === -1) return "Tomorrow";
    if (distance < coarsen?.week) shown = "day";
    else if (distance >= size.year) shown = "year";
    else if (distance >= size.moon) shown = "moon";
    else if (distance % size.week === 0) shown = "week";
  }
  const count = Math.max(1, Math.round(distance / size[shown]));
  const span = `${count} ${capitalize(shown)}${count === 1 ? "" : "s"}`;
  return past < 0 ? `In ${span}` : `${span} Ago`;
}

const UNITS = ["day", "week", "moon", "year"];

/**
 * The unit an event's date is shown in: its own, or a coarser one once it's old enough. Each limit
 * in `coarsen` is counted in the unit before it (weeks after so many days, moons after so many
 * weeks, years after so many moons); one that isn't set never applies.
 *
 * @returns {string} "day", "week", "moon" or "year".
 */
export function shownUnit({ day, unit = "day", words = "" }, { today, calendar = DEFAULT_CALENDAR, coarsen }) {
  if (words || !coarsen) return unit;
  const age = dayNumber(today, calendar) - day;
  const step = { week: 1, moon: 7, year: calendar.daysPerMoon };
  const reached = UNITS.findLastIndex((name) => coarsen[name] > 0 && age >= coarsen[name] * step[name]);
  return UNITS[Math.max(reached, UNITS.indexOf(unit))];
}

/** Puts `lead` in bold at the start of an event's text, inside its first paragraph if it has one. */
function withLead(lead, html) {
  const bold = `<strong>${escapeHtml(lead)}:</strong>`;
  if (/^\s*<p\b/i.test(html)) return html.replace(/^\s*<p\b[^>]*>/i, (tag) => `${tag}${bold} `);
  return /^\s*<(?:ul|ol|div|h[1-6]|table|blockquote|figure|section)\b/i.test(html) ? `<p>${bold}</p>${html}` : `${bold} ${html}`;
}

/**
 * A timeline as readers see it: sorted, grouped by date and era, dates worded, and without anything
 * marked GM only.
 *
 * A day shown less exactly because of its age has no date of its own to put its moon phase and note
 * beside, so they start its first event instead; a note with no event to go on gets its own line.
 *
 * @param {object} timeline
 * @param {{includeGmOnly?: boolean}} [options] True only for the page's text in Foundry, where such
 *   events become secret blocks.
 * @returns {{intro: string, eras: {title: string, dates: {label: string, date: string, phase: string, note: string,
 *   events: {id: string, html: string, tags: string[], unwitnessed: boolean}[]}[]}[]}}
 */
export function resolveTimeline({ calendar = DEFAULT_CALENDAR, today, intro = "", eras = [], phases = [], notes = [], events = [], coarsen }, { includeGmOnly = false } = {}) {
  const noteOn = new Map(notes.map(({ day, text }) => [day, text]));
  const now = dayNumber(today, calendar);
  const groups = new Map();
  const group = (day, unit, words) => {
    const key = `${day}|${unit}|${words}`;
    if (!groups.has(key)) {
      groups.set(key, {
        day,
        label: words || relativeName({ day, unit }, now, calendar, coarsen),
        date: unit === "day" && !words ? dateName(day, calendar) : "",
        ...(unit === "day" && !words && { exactDay: day }),
        phase: unit === "day" && !words ? phaseOn(day, { phases, calendar }) : "",
        note: unit === "day" && !words ? (noteOn.get(day) ?? "") : "",
        events: [],
      });
    }
    return groups.get(key);
  };
  const unitOf = (event) => shownUnit(event, { today, calendar, coarsen });
  // Sorting is stable, so a day's events stay in their stored order.
  const shown = [...events].filter((e) => includeGmOnly || !e.gmOnly).sort((a, b) => a.day - b.day);

  // What starts an event's text, for days that have lost their exact date. Only events that had one:
  // the phase of a day only known as "6 weeks ago" would be made up.
  const leads = new Map();
  const exactOn = new Map();
  for (const event of shown) {
    if (!event.words && (event.unit ?? "day") === "day") exactOn.set(event.day, [...(exactOn.get(event.day) ?? []), event]);
  }
  for (const day of new Set([...exactOn.keys(), ...noteOn.keys()])) {
    const unit = unitOf({ day });
    const note = noteOn.get(day);
    const lead = [phaseOn(day, { phases, calendar }), note].filter(Boolean).join(" - ");
    if (unit === "day" || !lead) continue;
    const onDay = exactOn.get(day) ?? [];
    // Everyone can see a note, so it mustn't disappear into a GM-only event.
    const first = onDay.find((e) => !e.gmOnly) ?? (note ? undefined : onDay[0]);
    if (first) leads.set(first, lead);
    else group(day, unit, "").events.push({ id: `note-${day}`, html: `<strong>${escapeHtml(lead)}</strong>`, tags: [], unwitnessed: false });
  }

  for (const event of shown) {
    const { id, html, tags = [], unwitnessed = false } = event;
    group(event.day, unitOf(event), event.words ?? "").events.push({
      id, html: leads.has(event) ? withLead(leads.get(event), html) : html, tags, unwitnessed, ...(event.gmOnly && { gmOnly: true }),
    });
  }
  // A noted day shows even with nothing on it yet, such as a deadline.
  for (const day of noteOn.keys()) if (unitOf({ day }) === "day") group(day, "day", "");

  const dates = [...groups.values()].sort((a, b) => a.day - b.day);
  const starts = [...eras].sort((a, b) => a.day - b.day);
  const sections = [{ title: "", dates: [] }, ...starts.map(({ title }) => ({ title, dates: [] }))];
  for (const { day, ...date } of dates) {
    const era = starts.findLastIndex((start) => start.day <= day);
    // Rough dates can be worded alike without being the same day ("10 Years
    // Ago" twice over): those read as one.
    const last = sections[era + 1].dates.at(-1);
    if (last && last.label === date.label && last.date === date.date) last.events.push(...date.events);
    else sections[era + 1].dates.push(date);
  }
  return { intro, eras: sections.filter((section) => section.dates.length) };
}

const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * A resolved timeline as ordinary page text: the page's own text in Foundry, and what sites from
 * before timelines show. {@link importTimeline} can read it back. GM-only events, if the timeline
 * was resolved with them, go in Foundry's own secret blocks, along with any date that would
 * otherwise give away that something is there.
 *
 * @param {ReturnType<typeof resolveTimeline>} view
 * @returns {string} HTML.
 */
export function timelineToHtml({ intro, eras }) {
  const secret = (id, html) => `<section class="secret" id="secret-${id}">${html}</section>`;
  const item = ({ id, html, unwitnessed }) => {
    const text = unwitnessed ? `<em>${html}</em>` : html;
    const isBlock = /<(?:p|ul|ol|div|h[1-6]|table|blockquote)\b/i.test(html);
    return `<li data-w2w-event="${escapeHtml(id)}">${isBlock ? text : `<p>${text}</p>`}</li>`;
  };
  // A secret block can't sit inside a list, so each one gets a list of its own.
  const lists = (events) => {
    const runs = [];
    for (const event of events) {
      const run = runs.at(-1);
      if (run && !run[0].gmOnly && !event.gmOnly) run.push(event);
      else runs.push([event]);
    }
    return runs.map((run) => {
      const list = `<ul>${run.map(item).join("")}</ul>`;
      return run[0].gmOnly ? secret(run[0].id, list) : list;
    });
  };
  const date = ({ label, date: name, exactDay, phase, note, events }) => {
    const heading = `<h2>${escapeHtml(label)}</h2>` +
      (name ? `<h4 data-w2w-day="${exactDay}">${escapeHtml([name, phase, note].filter(Boolean).join(" - "))}</h4>` : "");
    if (!note && events.length && events.every((event) => event.gmOnly)) {
      return secret(events[0].id, heading + `<ul>${events.map(item).join("")}</ul>`);
    }
    return heading + lists(events).join("");
  };
  const era = ({ title, dates }) => {
    const hidden = dates.every(({ note, events }) => !note && events.length && events.every((event) => event.gmOnly));
    const heading = title ? `<h1>${escapeHtml(title)}</h1>` : "";
    return (hidden && heading ? secret(`era-${dates[0].events[0].id}`, heading) : heading) + dates.map(date).join("");
  };
  return intro + eras.map(era).join("");
}

// --- Changes -----------------------------------------------------------------
// Each returns a new timeline and leaves the given one alone.

const dateKey = (event) => `${event.day}|${event.unit ?? "day"}|${event.words ?? ""}`;

/** Adds an event as the last of its day, or replaces the one with its id. */
export function putEvent(timeline, event) {
  const at = timeline.events.findIndex((e) => e.id === event.id);
  const events = at < 0 ? [...timeline.events, event] : timeline.events.with(at, event);
  return { ...timeline, events };
}

export function removeEvent(timeline, id) {
  return { ...timeline, events: timeline.events.filter((event) => event.id !== id) };
}

/** The event `step` places from this one on the same date, or undefined at the end. */
export function eventBeside(timeline, id, step) {
  const event = timeline.events.find((e) => e.id === id);
  if (!event) return undefined;
  const sameDate = timeline.events.filter((e) => dateKey(e) === dateKey(event));
  return sameDate[sameDate.indexOf(event) + step];
}

/** Swaps an event with the one before (-1) or after (1) it on the same date. */
export function moveEvent(timeline, id, step) {
  const other = eventBeside(timeline, id, step);
  if (!other) return timeline;
  const event = timeline.events.find((e) => e.id === id);
  const swap = new Map([[event, other], [other, event]]);
  return { ...timeline, events: timeline.events.map((e) => swap.get(e) ?? e) };
}

/** Sets the note shown beside a day's date, or removes it if `text` is empty. */
export function putNote(timeline, day, text) {
  const notes = timeline.notes.filter((note) => note.day !== day);
  return { ...timeline, notes: text ? [...notes, { day, text }].sort((a, b) => a.day - b.day) : notes };
}

/** Changes the length of moons or years, keeping every date's year, moon and day where they fit. */
export function changeCalendar(timeline, calendar) {
  const { daysPerMoon, moonsPerYear } = calendar;
  const move = (item) => {
    const { year, moon, day } = calendarDate(item.day, timeline.calendar);
    return { ...item, day: dayNumber({ year, moon: Math.min(moon, moonsPerYear), day: Math.min(day, daysPerMoon) }, calendar) };
  };
  return { ...timeline, calendar, eras: timeline.eras.map(move), notes: timeline.notes.map(move), events: timeline.events.map(move) };
}

/** @returns {string[]} Every tag in use, each once, A to Z. */
export function timelineTags({ events }) {
  const tags = new Map(events.flatMap((event) => event.tags ?? []).map((tag) => [tag.toLowerCase(), tag]));
  return [...tags.values()].sort((a, b) => a.localeCompare(b));
}

const hasTag = (event, tag) => (event.tags ?? []).some((other) => other.toLowerCase() === tag.toLowerCase());

export const hasTags = (event, tags) => tags.every((tag) => hasTag(event, tag));

/** Adds tags to the events with these ids, spelled as they already are elsewhere in the timeline. */
export function addTags(timeline, ids, tags) {
  const known = timelineTags(timeline);
  const spelled = tags.map((tag) => known.find((other) => other.toLowerCase() === tag.toLowerCase()) ?? tag);
  const chosen = new Set(ids);
  const add = (event) => ({ ...event, tags: [...(event.tags ?? []), ...spelled.filter((tag) => !hasTag(event, tag))] });
  return { ...timeline, events: timeline.events.map((event) => (chosen.has(event.id) ? add(event) : event)) };
}

const foldLetter = (letter) => letter.normalize("NFD").replace(/\p{M}/gu, "").replace(/[\u2018\u2019]/g, "'").toLowerCase();

/**
 * Finds events that mention any of `words`, in the order they're shown. Capitals and accents don't
 * matter, and a word only has to start the same: "hag" finds "hags", but "ez" doesn't find "freeze".
 *
 * @param {object} timeline
 * @param {string[]} words
 * @returns {{event: object, before: string, match: string, after: string}[]} With the text around
 *   the first mention, all of it plain text.
 */
export function findEvents(timeline, words) {
  const wanted = words.map((word) => [...word.trim()].map(foldLetter).join("")).filter(Boolean);
  if (!wanted.length) return [];
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${wanted.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "u",
  );
  const found = [];
  for (const event of [...timeline.events].sort((a, b) => a.day - b.day)) {
    const letters = [...plainText(event.html.replace(/<\/(?:p|li|h[1-6]|div)>/gi, " "))];
    // Folding can change a letter's length, so remember which one each came from.
    const from = letters.flatMap((letter, i) => Array(foldLetter(letter).length).fill(i));
    const match = letters.map(foldLetter).join("").match(pattern);
    if (!match) continue;
    const start = from[match.index];
    const end = from[match.index + match[0].length - 1] + 1;
    const text = (a, b) => letters.slice(Math.max(0, a), b).join("");
    found.push({
      event,
      before: (start > 60 ? "…" : "") + text(start - 60, start),
      match: text(start, end),
      after: text(end, end + 100) + (end + 100 < letters.length ? "…" : ""),
    });
  }
  return found;
}

/** A new, empty timeline. */
export function emptyTimeline({ calendar = DEFAULT_CALENDAR, today, intro = "" }) {
  return { calendar, today, intro, eras: [], phases: phasesFor(calendar), notes: [], events: [] };
}

// --- Import ------------------------------------------------------------------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function plainText(html) {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
      dec || hex ? String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)) : (ENTITIES[name] ?? all),
    )
    .replace(/\s+/g, " ")
    .trim();
}

/** "Tenth Moon 16th Day - New Moon" -> { moon: 10, day: 16, note: "New Moon" }, or null. */
export function parseDateName(text) {
  const match = text.match(/^(?:the )?(\w+?)(?:st|nd|rd|th)? moon,? (?:the )?(\d+)(?:st|nd|rd|th)?(?: day)?\s*(?:[-–—:,]\s*(.*))?$/i);
  if (!match) return null;
  const word = match[0].match(/^(?:the )?(\w+)/i)[1].toLowerCase();
  const moon = ORDINALS.indexOf(word) + 1 || parseInt(word, 10);
  return moon ? { moon, day: Number(match[2]), note: match[3] ?? "" } : null;
}

/**
 * Reads a heading such as "3 Weeks Ago", "340s" or "Tomorrow".
 *
 * @param {string} text
 * @param {number} today Day number.
 * @param {typeof DEFAULT_CALENDAR} calendar
 * @returns {{day: number, unit: string, words: string, guess?: boolean}|null} `words` is set when
 *   the date isn't one that can be worked out from today; `guess` when even its place is a guess.
 */
export function parseWhen(text, today, calendar = DEFAULT_CALENDAR) {
  const yearLength = calendar.daysPerMoon * calendar.moonsPerYear;
  const lower = text.toLowerCase().trim();
  const near = { today: 0, yesterday: -1, tomorrow: 1 }[lower];
  if (near !== undefined) return { day: today + near, unit: "day", words: "" };

  const year = lower.match(/^(?:year )?(\d+)(s?)$/);
  if (year) return { day: Number(year[1]) * yearLength, unit: "year", words: text };

  const ago = lower.match(/^(?:about |around |approx\.? |~)?([\w-]+?)(ish|\+)? (day|week|moon|month|year|decade|centur|millenni)\w*(?:\(?ish\)?)? ago$/);
  if (ago) {
    const range = ago[1].match(/^(\d+)-(\d+)$/);
    const count = range
      ? Math.max(range[1], range[2])
      : /^\d+$/.test(ago[1]) ? Number(ago[1]) : ago[1] === "a" || ago[1] === "an" ? 1 : NUMBERS.indexOf(ago[1]);
    const [unit, size] = {
      day: ["day", 1], week: ["week", 7], moon: ["moon", calendar.daysPerMoon], month: ["moon", calendar.daysPerMoon],
      year: ["year", yearLength], decade: ["year", yearLength * 10], centur: ["year", yearLength * 100], millenni: ["year", yearLength * 1000],
    }[ago[3]];
    if (count > 0) {
      const plain = !range && !ago[2] && !/^(about|around|approx|~)|ish\)? ago$/.test(lower) && !["decade", "centur", "millenni"].includes(ago[3]);
      return { day: today - count * size, unit, words: plain ? "" : text };
    }
  }
  const many = lower.match(/^(tens|hundreds|thousands) of years ago$/);
  if (many) {
    const years = { tens: 50, hundreds: 500, thousands: 2000 }[many[1]];
    return { day: today - years * yearLength, unit: "year", words: text, guess: true };
  }
  return null;
}

/**
 * The top-level blocks of `html`: headings, list items, and whatever else is there. `secret` marks
 * those in one of Foundry's secret blocks that hasn't been revealed.
 */
function* blocks(html) {
  const TAG = /<(\/?)(h[1-6]|ul|ol|li|section)\b[^>]*>/gi;
  const sections = []; // for each one open, whether it's secret
  const secret = () => sections.includes(true);
  let from = 0; // start of what hasn't been handed out yet
  let lists = 0;
  let item = -1;
  for (let m; (m = TAG.exec(html)); ) {
    const [tag, close, name] = [m[0], m[1], m[2].toLowerCase()];
    const end = m.index + tag.length;
    if (name === "section" && !lists) {
      yield { type: "other", secret: secret(), html: html.slice(from, m.index) };
      from = end;
      if (close) sections.pop();
      else sections.push(isUnrevealedSecret(tag));
    } else if (name[0] === "h" && !lists) {
      if (!close) {
        yield { type: "other", secret: secret(), html: html.slice(from, m.index) };
        from = end;
      } else {
        yield { type: "heading", secret: secret(), level: Number(name[1]), html: html.slice(from, m.index) };
        from = end;
      }
    } else if (name === "ul" || name === "ol") {
      if (!close && lists++ === 0) yield { type: "other", secret: secret(), html: html.slice(from, m.index) };
      if (close && lists && --lists === 0) from = end;
    } else if (name === "li" && lists === 1) {
      if (!close) item = end;
      else if (item >= 0) {
        yield { type: "item", secret: secret(), html: html.slice(item, m.index) };
        item = -1;
      }
    }
  }
  yield { type: "other", secret: secret(), html: html.slice(from) };
}

/** An event's text without the paragraph around it, if that's all there is. */
export function unwrapParagraph(html) {
  const text = html.trim();
  return (text.match(/<p\b/gi) ?? []).length === 1 ? text.replace(/^<p\b[^>]*>([\s\S]*?)<\/p>/i, "$1").trim() : text;
}

/** One bullet's text: no wrapper paragraph or pasted-in styling, and whether it was all italics. */
function eventText(html) {
  let text = unwrapParagraph(html.replace(/<\/?span\b[^>]*>/gi, ""));
  const unwitnessed = !!plainText(text) && !plainText(text.replace(/<(em|i)\b[^>]*>[\s\S]*?<\/\1>/gi, ""));
  if (unwitnessed) text = text.replace(/<\/?(?:em|i)\b[^>]*>/gi, "");
  return { html: text.trim(), unwitnessed };
}

/** @returns {{moon: number, day: number, note: string}|null} The calendar date under a "Today" heading. */
export function findToday(html) {
  const headings = [...blocks(html)].filter((part) => part.type === "heading").map((part) => plainText(part.html));
  const at = headings.findIndex((text) => /^today$/i.test(text));
  return at < 0 ? null : parseDateName(headings[at + 1] ?? "");
}

/**
 * Turns an ordinary timeline page into a timeline: top headings are eras, the headings below them
 * dates (a calendar date under one, such as "Tenth Moon 16th Day - New Moon", makes it exact), and
 * bullets events. Bullets all in italics become "not witnessed", and those in a secret block GM only.
 *
 * @param {string} html
 * @param {{calendar?: typeof DEFAULT_CALENDAR, year: number, today?: {moon: number, day: number},
 *   phases?: {name: string, from: number, to: number}[], newId?: (index: number) => string}} options `year` is the current year. `today` is found on the
 *   page (the calendar date under "Today") if not given. A moon phase written beside a date is
 *   left out if `phases` already gives it.
 * @returns {{timeline: object, problems: {text: string, reason: "guess"|"unknown"|"mismatch"|"leftover"|"undated"|"secret"}[]}}
 *   Everything that needs a person to check it is in `problems`; no text is ever dropped silently.
 */
export function importTimeline(html, { calendar = DEFAULT_CALENDAR, year, today, phases = phasesFor(calendar), newId = (i) => `event-${i + 1}` }) {
  const parts = [...blocks(html)].filter((part) => plainText(part.html) || /<img\b/i.test(part.html));
  today ??= findToday(html);
  if (!today) throw new Error("No calendar date under a \"Today\" heading");
  const timeline = { calendar, today: { year, moon: today.moon, day: today.day }, intro: "", eras: [], phases, notes: [], events: [] };
  const now = dayNumber(timeline.today, calendar);
  const problems = [];
  if (!parts.some((part) => part.type !== "other")) return { timeline: { ...timeline, intro: html.trim() }, problems };
  const top = Math.min(...parts.filter((part) => part.type === "heading").map((part) => part.level));
  const hasEras = parts.some((part) => part.type === "heading" && part.level > top && !parseDateName(plainText(part.html)));

  let era = null; // waiting for its first date
  let when = null;
  const startEra = () => {
    if (era && when) timeline.eras.push({ title: era, day: when.day });
    if (when) era = null;
  };
  for (const part of parts) {
    const text = plainText(part.html);
    if (part.type === "heading") {
      const exact = parseDateName(text);
      if (exact) {
        // The year isn't written down: the latest that isn't far in the future.
        let day = dayNumber({ year, moon: exact.moon, day: exact.day }, calendar);
        if (day - now > (calendar.daysPerMoon * calendar.moonsPerYear) / 2) day -= calendar.daysPerMoon * calendar.moonsPerYear;
        if (when && !when.dated && when.day !== day) problems.push({ text: `${when.text} / ${text}`, reason: "mismatch" });
        when = { day, unit: "day", words: "", text, dated: true };
        // Notes and era titles are shown to everyone, so a secret one isn't carried over.
        const phase = phaseOn(day, timeline).toLowerCase();
        const note = exact.note.split(" - ").filter((piece) => piece.trim().toLowerCase() !== phase).join(" - ");
        if (note && part.secret) problems.push({ text, reason: "secret" });
        else if (note) timeline.notes.push({ day, text: note });
      } else if (hasEras && part.level === top) {
        era = part.secret ? null : text;
        if (part.secret) problems.push({ text, reason: "secret" });
        when = null;
      } else {
        const parsed = parseWhen(text, now, calendar);
        if (parsed?.guess) problems.push({ text, reason: "guess" });
        if (!parsed) problems.push({ text, reason: "unknown" });
        // A date that can't be read stays where it was, right after the one before it.
        const last = timeline.events.at(-1)?.day ?? 0;
        when = { ...(parsed ?? { day: last + (timeline.events.length ? 1 : 0), unit: "year", words: text }), text };
        startEra();
      }
    } else if (part.type === "item") {
      if (!when) {
        problems.push({ text, reason: "undated" });
        when = { day: timeline.events.at(-1)?.day ?? now, unit: "year", words: era ?? "Undated", text: "" }; // under an era, but no date
        startEra();
      }
      const { day, unit, words } = when;
      timeline.events.push({ id: newId(timeline.events.length), day, unit, words, ...eventText(part.html), tags: [], gmOnly: part.secret });
    } else if (!timeline.events.length && !when && !era && !part.secret) {
      timeline.intro += part.html.trim();
    } else {
      problems.push({ text, reason: "leftover" });
    }
  }
  return { timeline, problems };
}
