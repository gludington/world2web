/**
 * Timelines: dated events that sort themselves. Pure functions only -- no Foundry globals, no DOM.
 *
 *   { calendar: { daysPerMoon: 28, moonsPerYear: 12 },
 *     today: { year: 735, moon: 11, day: 8 },
 *     intro: "<p>…</p>",
 *     eras: [{ title: "Act I", day: 247226 }],
 *     notes: { 247247: "Full Moon" },
 *     events: [{ id, day, unit, words, html, tags, unwitnessed, gmOnly }] }
 *
 * `day` is a day number (see {@link dayNumber}), and all that sorting looks at; events on the same
 * day keep the order they're stored in. How a date is worded is separate: `words` if given ("340s"),
 * otherwise worked out from today ("3 Days Ago"), in the event's own `unit`, so a date only known as
 * "6 weeks ago" isn't shown as an exact day.
 *
 * The site gets {@link resolveTimeline}'s result, already sorted and worded, so it needs none of the
 * calendar arithmetic (packages/site/src/content.config.ts has that shape).
 */

export const DEFAULT_CALENDAR = { daysPerMoon: 28, moonsPerYear: 12 };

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

/** @returns {string} "Today", "3 Days Ago", "2 Weeks Ago", "In 4 Days"… */
export function relativeName({ day, unit = "day" }, today, { daysPerMoon, moonsPerYear } = DEFAULT_CALENDAR) {
  const past = today - day;
  const distance = Math.abs(past);
  const size = { day: 1, week: 7, moon: daysPerMoon, year: daysPerMoon * moonsPerYear };
  let shown = unit;
  if (unit === "day") {
    if (past === 0) return "Today";
    if (past === 1) return "Yesterday";
    if (past === -1) return "Tomorrow";
    if (distance >= size.year) shown = "year";
    else if (distance >= size.moon) shown = "moon";
    else if (distance % size.week === 0) shown = "week";
  }
  const count = Math.max(1, Math.round(distance / size[shown]));
  const span = `${count} ${capitalize(shown)}${count === 1 ? "" : "s"}`;
  return past < 0 ? `In ${span}` : `${span} Ago`;
}

/**
 * A timeline as readers see it: sorted, grouped by date and era, dates worded, and without anything
 * marked GM only.
 *
 * @param {object} timeline
 * @returns {{intro: string, eras: {title: string, dates: {label: string, date: string, note: string,
 *   events: {id: string, html: string, tags: string[], unwitnessed: boolean}[]}[]}[]}}
 */
export function resolveTimeline({ calendar = DEFAULT_CALENDAR, today, intro = "", eras = [], notes = {}, events = [] }) {
  const now = dayNumber(today, calendar);
  const groups = new Map();
  const group = (day, unit, words) => {
    const key = `${day}|${unit}|${words}`;
    if (!groups.has(key)) {
      groups.set(key, {
        day,
        label: words || relativeName({ day, unit }, now, calendar),
        date: unit === "day" && !words ? dateName(day, calendar) : "",
        note: unit === "day" && !words ? (notes[day] ?? "") : "",
        events: [],
      });
    }
    return groups.get(key);
  };
  // Sorting is stable, so a day's events stay in their stored order.
  for (const event of [...events].filter((e) => !e.gmOnly).sort((a, b) => a.day - b.day)) {
    const { id, html, tags = [], unwitnessed = false } = event;
    group(event.day, event.unit ?? "day", event.words ?? "").events.push({ id, html, tags, unwitnessed });
  }
  // A noted day shows even with nothing on it yet, such as a deadline.
  for (const day of Object.keys(notes)) group(Number(day), "day", "");

  const dates = [...groups.values()].sort((a, b) => a.day - b.day);
  const starts = [...eras].sort((a, b) => a.day - b.day);
  const sections = [{ title: "", dates: [] }, ...starts.map(({ title }) => ({ title, dates: [] }))];
  for (const { day, ...date } of dates) {
    const era = starts.findLastIndex((start) => start.day <= day);
    sections[era + 1].dates.push(date);
  }
  return { intro, eras: sections.filter((section) => section.dates.length) };
}

const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * A resolved timeline as ordinary page text: for sites too old to know timelines, and as the way
 * out if someone stops using them. {@link importTimeline} can read it back.
 *
 * @param {ReturnType<typeof resolveTimeline>} view
 * @returns {string} HTML.
 */
export function timelineToHtml({ intro, eras }) {
  const event = ({ html, unwitnessed }) => {
    const text = unwitnessed ? `<em>${html}</em>` : html;
    return `<li>${/<(?:p|ul|ol|div|h[1-6]|table|blockquote)\b/i.test(html) ? text : `<p>${text}</p>`}</li>`;
  };
  const date = ({ label, date: name, note, events }) =>
    `<h2>${escapeHtml(label)}</h2>` +
    (name ? `<h4>${escapeHtml([name, note].filter(Boolean).join(" - "))}</h4>` : "") +
    (events.length ? `<ul>${events.map(event).join("")}</ul>` : "");
  return intro + eras.map(({ title, dates }) => (title ? `<h1>${escapeHtml(title)}</h1>` : "") + dates.map(date).join("")).join("");
}

// --- Import ------------------------------------------------------------------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function plainText(html) {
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

/** The top-level blocks of `html`: headings, list items, and whatever else is there. */
function* blocks(html) {
  const TAG = /<(\/?)(h[1-6]|ul|ol|li)\b[^>]*>/gi;
  let from = 0; // start of what hasn't been handed out yet
  let lists = 0;
  let item = -1;
  for (let m; (m = TAG.exec(html)); ) {
    const [tag, close, name] = [m[0], m[1], m[2].toLowerCase()];
    const end = m.index + tag.length;
    if (name[0] === "h" && !lists) {
      if (!close) {
        yield { type: "other", html: html.slice(from, m.index) };
        from = end;
      } else {
        yield { type: "heading", level: Number(name[1]), html: html.slice(from, m.index) };
        from = end;
      }
    } else if (name === "ul" || name === "ol") {
      if (!close && lists++ === 0) yield { type: "other", html: html.slice(from, m.index) };
      if (close && lists && --lists === 0) from = end;
    } else if (name === "li" && lists === 1) {
      if (!close) item = end;
      else if (item >= 0) {
        yield { type: "item", html: html.slice(item, m.index) };
        item = -1;
      }
    }
  }
  yield { type: "other", html: html.slice(from) };
}

/** One bullet's text: no wrapper paragraph or pasted-in styling, and whether it was all italics. */
function eventText(html) {
  let text = html.replace(/<\/?span\b[^>]*>/gi, "").trim();
  if ((text.match(/<p\b/gi) ?? []).length === 1) text = text.replace(/^<p\b[^>]*>([\s\S]*?)<\/p>/i, "$1").trim();
  const unwitnessed = !!plainText(text) && !plainText(text.replace(/<(em|i)\b[^>]*>[\s\S]*?<\/\1>/gi, ""));
  if (unwitnessed) text = text.replace(/<\/?(?:em|i)\b[^>]*>/gi, "");
  return { html: text.trim(), unwitnessed };
}

/**
 * Turns an ordinary timeline page into a timeline: top headings are eras, the headings below them
 * dates (a calendar date under one, such as "Tenth Moon 16th Day - New Moon", makes it exact), and
 * bullets events. Bullets all in italics become "not witnessed".
 *
 * @param {string} html
 * @param {{calendar?: typeof DEFAULT_CALENDAR, year: number, today?: {moon: number, day: number},
 *   newId?: (index: number) => string}} options `year` is the current year. `today` is found on the
 *   page (the calendar date under "Today") if not given.
 * @returns {{timeline: object, problems: {text: string, reason: "guess"|"unknown"|"mismatch"|"leftover"|"undated"}[]}}
 *   Everything that needs a person to check it is in `problems`; no text is ever dropped silently.
 */
export function importTimeline(html, { calendar = DEFAULT_CALENDAR, year, today, newId = (i) => `event-${i + 1}` }) {
  const parts = [...blocks(html)].filter((part) => plainText(part.html) || /<img\b/i.test(part.html));
  if (!today) {
    const at = parts.findIndex((part) => part.type === "heading" && /^today$/i.test(plainText(part.html)));
    today = at >= 0 && parts[at + 1] ? parseDateName(plainText(parts[at + 1].html)) : null;
    if (!today) throw new Error("No calendar date under a \"Today\" heading");
  }
  const timeline = { calendar, today: { year, moon: today.moon, day: today.day }, intro: "", eras: [], notes: {}, events: [] };
  const now = dayNumber(timeline.today, calendar);
  const problems = [];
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
        if (exact.note) timeline.notes[day] = exact.note;
      } else if (hasEras && part.level === top) {
        era = text;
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
        when = { day: timeline.events.at(-1)?.day ?? now, unit: "year", words: era ?? "Undated", text: "" };
        startEra();
      }
      const { day, unit, words } = when;
      timeline.events.push({ id: newId(timeline.events.length), day, unit, words, ...eventText(part.html), tags: [], gmOnly: false });
    } else if (!timeline.events.length && !when && !era) {
      timeline.intro += part.html.trim();
    } else {
      problems.push({ text, reason: "leftover" });
    }
  }
  return { timeline, problems };
}
