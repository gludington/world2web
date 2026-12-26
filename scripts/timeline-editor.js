/**
 * Timelines in Foundry. A timeline is a text page with `flags.world2web.timeline` (see timeline.js)
 * and its own sheet: reading it, anyone who can edit it gets buttons to add, change and order
 * events. Every change rewrites the page's text, so the page still reads normally in any other
 * sheet, or with this module turned off.
 */
import {
  DEFAULT_CALENDAR,
  addTags,
  calendarDate,
  changeCalendar,
  dateName,
  dayNumber,
  emptyTimeline,
  eventBeside,
  findEvents,
  findToday,
  hasTags,
  importTimeline,
  moveEvent,
  phaseOn,
  plainText,
  putEvent,
  putNote,
  relativeName,
  removeEvent,
  resolveTimeline,
  shownUnit,
  timelineTags,
  timelineToHtml,
  unwrapParagraph,
} from "./timeline.js";

const MODULE_ID = "world2web";
const SHEET_ID = `${MODULE_ID}.TimelineSheet`;

/** main.js's own helpers, given to {@link registerTimelines}. */
let t, esc, openDialog;

const getTimeline = (page) => page?.flags?.[MODULE_ID]?.timeline ?? null;
const pageHtml = (timeline) => timelineToHtml(resolveTimeline(timeline, { includeGmOnly: true }));
const splitTags = (text) => [...new Set(text.split(",").map((tag) => tag.trim()).filter(Boolean))];
const icon = (name) => `<i class="fa-solid ${name}" aria-hidden="true"></i>`;

/** What to save on a page for it to show `timeline`. */
function pageData(timeline) {
  return { "text.content": pageHtml(timeline), "text.markdown": "", [`flags.${MODULE_ID}.timeline`]: timeline };
}

/** Applies `change` to the timeline as it is now, which may be newer than when a dialog opened. */
async function changeTimeline(page, change) {
  await page.update(pageData(change(getTimeline(page))));
}

/** Called once, from the `init` hook. */
export function registerTimelines(helpers) {
  t = (key, data) => helpers.t(`Timeline.${key}`, data);
  esc = helpers.escapeHtml;
  openDialog = helpers.openDialog;

  const { DocumentSheetConfig } = foundry.applications.apps;
  DocumentSheetConfig.registerSheet(JournalEntryPage, MODULE_ID, createSheetClass(), {
    types: ["text"],
    label: "WORLD2WEB.Timeline.SheetName",
    makeDefault: false,
    canBeDefault: false, // of no use to a page that isn't a timeline
    canConfigure: false,
  });

  Hooks.on("getJournalEntryPageContextOptions", (app, options) => {
    const pageOf = (li) => app.document.pages.get(li.dataset.pageId);
    const visible = (li) => canMakeTimeline(pageOf(li));
    const label = "WORLD2WEB.Timeline.Make";
    // v14 renamed every one of these.
    options.push(
      game.release.generation >= 14
        ? { label, icon: "fa-solid fa-timeline", visible, onClick: (event, li) => openMakeTimelineDialog(pageOf(li)) }
        : { name: label, icon: icon("fa-timeline"), condition: visible, callback: (li) => openMakeTimelineDialog(pageOf(li)) },
    );
  });

  addToNewPageTypes();

  // The same, from the page's own editor window.
  Hooks.on("renderJournalEntryPageProseMirrorSheet", (app) => {
    const header = app.element?.querySelector?.(".window-header");
    if (!header || header.querySelector(".world2web-make-timeline") || !canMakeTimeline(app.document)) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "header-control icon fa-solid fa-timeline world2web-make-timeline";
    button.dataset.tooltip = t("Make");
    button.setAttribute("aria-label", t("Make"));
    button.addEventListener("click", () => openMakeTimelineDialog(app.document));
    header.querySelector('[data-action="close"]')?.before(button);
  });
}

/**
 * Adds "Timeline" to the types in Foundry's Add Page window. It isn't a page type of its own (a page
 * of one can't be opened without this module), so choosing it takes over from Foundry: ask for the
 * date, then make a text page that's a timeline. If Foundry's window ever changes too much for this,
 * the choice is just missing.
 */
function addToNewPageTypes() {
  // The window doesn't say which journal it's for, so note whose button opened it.
  let clickedIn = null;
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.('[data-action="createPage"]');
    if (button) clickedIn = foundry.applications.instances.get(button.closest(".application")?.id)?.document ?? null;
  }, true);

  Hooks.on("renderDialogV2", (app, rendered) => {
    const root = rendered instanceof HTMLElement ? rendered : rendered?.[0];
    const select = root?.querySelector('select[name="type"]');
    const name = root?.querySelector('input[name="name"]');
    // Only journal pages can be PDFs.
    if (!name || !select?.querySelector('option[value="text"]') || !select.querySelector('option[value="pdf"]')) return;
    if (select.querySelector("[data-w2w-timeline]")) return;
    const journal = clickedIn;
    clickedIn = null;
    if (journal?.documentName !== "JournalEntry" || !journal.isOwner || journal.pack) return;

    const option = new Option(t("PageType"), "text");
    option.dataset.w2wTimeline = "";
    const next = [...select.options].find((other) => other.text.localeCompare(option.text, game.i18n.lang) > 0);
    select.add(option, next ?? null);
    const isChosen = () => select.selectedOptions[0] === option;
    root.addEventListener("change", () => { // on the window, so after Foundry's own
      if (isChosen()) name.placeholder = t("NewName");
    });
    // Foundry acts on the click itself, not only on the form being submitted.
    const takeOver = (event) => {
      if (!isChosen()) return;
      if (event.type === "click" && !event.target.closest?.('button[type="submit"]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const category = root.querySelector('[name="category"]')?.value;
      app.close();
      openNewTimelineDialog(journal, { name: name.value.trim() || t("NewName"), ...(category && { category }) });
    };
    root.addEventListener("click", takeOver, true);
    root.addEventListener("submit", takeOver, true);
  });
}

function canMakeTimeline(page) {
  return page?.type === "text" && !getTimeline(page) && page.isOwner && page.parent.isOwner && !page.pack;
}

// --- The sheet ---------------------------------------------------------------

function createSheetClass() {
  const Base = foundry.applications.sheets.journal.JournalEntryPageProseMirrorSheet;
  return class TimelineSheet extends Base {
    static DEFAULT_OPTIONS = {
      window: { icon: "fa-solid fa-timeline" },
      position: { height: "auto" },
    };

    // No text editor: anything typed there would be lost at the next change.
    static EDIT_PARTS = { header: Base.EDIT_PARTS.header, footer: Base.EDIT_PARTS.footer };

    async _onRender(context, options) {
      await super._onRender(context, options);
      const timeline = getTimeline(this.page);
      if (!timeline || !this.page.isOwner || this.page.parent.pack) return;
      if (this.isView) decorateView(this.element, this.page, timeline);
      else {
        this.element.querySelector(".journal-footer")?.before(toolbar(this.page, timeline));
      }
    }
  };
}

function toolbar(page, timeline) {
  const bar = document.createElement("div");
  bar.className = "w2w-timeline-bar";
  const today = dateName(dayNumber(timeline.today, timeline.calendar), timeline.calendar);
  const step = (act, name, label) =>
    `<button type="button" class="icon fa-solid ${name}" data-act="${act}" aria-label="${label}" data-tooltip-text="${label}"></button>`;
  bar.innerHTML = `
    <button type="button" data-act="add">${icon("fa-plus")} ${t("Add")}</button>
    <button type="button" data-act="find">${icon("fa-tags")} ${t("Find")}</button>
    <button type="button" data-act="settings">${icon("fa-gear")} ${t("Settings")}</button>
    <span class="w2w-timeline-today">
      ${step("previous-day", "fa-chevron-left", t("PreviousDay"))}
      <span>${t("TodayIs", { date: esc(today) })}</span>
      ${step("next-day", "fa-chevron-right", t("NextDay"))}
    </span>`;
  bar.addEventListener("click", (event) => {
    const act = event.target.closest("[data-act]")?.dataset.act;
    if (act === "add") openEventDialog(page);
    if (act === "find") openFindDialog(page);
    if (act === "settings") openSettingsDialog(page);
    if (act === "previous-day") changeTimeline(page, (current) => withToday(current, -1));
    if (act === "next-day") changeTimeline(page, (current) => withToday(current, 1));
  });
  return bar;
}

function withToday(timeline, step) {
  const day = dayNumber(timeline.today, timeline.calendar) + step;
  return { ...timeline, today: calendarDate(day, timeline.calendar) };
}

function decorateView(root, page, timeline) {
  const content = root.querySelector(".journal-page-content");
  if (!content) return;
  content.classList.add("w2w-timeline");
  content.prepend(toolbar(page, timeline));

  // Typed over in another editor (or with the module off): the timeline is
  // what gets published, so say so rather than let the two drift apart.
  if (plainText(page.text?.content ?? "") !== plainText(pageHtml(timeline))) {
    content.insertAdjacentHTML("afterbegin", `
      <p class="notification warning">${t("ChangedByHand")}
        <button type="button" data-act="restore">${t("Restore")}</button></p>`);
    content.querySelector('[data-act="restore"]').addEventListener("click", () => changeTimeline(page, (same) => same));
  }

  // An arrow with nowhere to go is only marked as off: a disabled button would never show its tooltip.
  const button = (act, name, label, off = false) =>
    `<button type="button" class="icon fa-solid ${name}" data-act="${act}" aria-label="${esc(label)}" data-tooltip-text="${esc(label)}" ${off ? 'aria-disabled="true"' : ""}></button>`;
  const arrow = (event, act, name, label, step) => {
    const off = !eventBeside(timeline, event.id, step);
    const date = event.words || dateName(event.day, timeline.calendar);
    return button(act, name, off ? t(`${label}Off`, { date }) : t(label), off);
  };

  // Under a heading such as "3 Weeks Ago", the day an event sorts by. Only editors see it.
  const sortedBy = (event) => {
    if (event.words || shownUnit(event, timeline) === "day") return "";
    const { year } = calendarDate(event.day, timeline.calendar);
    const date = dateName(event.day, timeline.calendar);
    return `<span class="w2w-timeline-dated">${esc(year === timeline.today.year ? date : t("DateInYear", { date, year }))}</span>`;
  };

  for (const heading of content.querySelectorAll("[data-w2w-day]")) {
    const day = Number(heading.dataset.w2wDay);
    heading.insertAdjacentHTML("beforeend", `<span class="w2w-timeline-actions">${button("note", "fa-pen", t("EditNote"))}</span>`);
    heading.querySelector('[data-act="note"]').addEventListener("click", () => openNoteDialog(page, day));
  }

  for (const li of content.querySelectorAll("[data-w2w-event]")) {
    const id = li.dataset.w2wEvent;
    const event = timeline.events.find((e) => e.id === id);
    if (!event) {
      // A note on a line of its own, its day no longer having a date to show it beside.
      const day = Number(id.match(/^note-(-?\d+)$/)?.[1] ?? NaN);
      if (Number.isNaN(day)) continue;
      li.insertAdjacentHTML("beforeend", `<div class="w2w-timeline-event"><span class="w2w-timeline-actions">${button("note", "fa-pen", t("EditNote"))}</span></div>`);
      li.querySelector('[data-act="note"]').addEventListener("click", () => openNoteDialog(page, day));
      continue;
    }
    li.insertAdjacentHTML("beforeend", `
      <div class="w2w-timeline-event">
        <span class="w2w-timeline-tags">${event.tags.map((tag) => `<span>${esc(tag)}</span>`).join("")}</span>
        ${sortedBy(event)}
        <span class="w2w-timeline-actions">
          ${arrow(event, "up", "fa-arrow-up", "Earlier", -1)}
          ${arrow(event, "down", "fa-arrow-down", "Later", 1)}
          ${button("edit", "fa-pen", t("Edit"))}
        </span>
      </div>`);
    li.querySelector(".w2w-timeline-event").addEventListener("click", (e) => {
      const act = e.target.closest('[data-act]:not([aria-disabled="true"])')?.dataset.act;
      if (act === "edit") openEventDialog(page, event);
      if (act === "up" || act === "down") changeTimeline(page, (current) => moveEvent(current, id, act === "up" ? -1 : 1));
    });
  }
}

// --- Dialogs -----------------------------------------------------------------

/**
 * openDialog(), with `wire` run on the dialog once it's on screen.
 *
 * @returns {Promise<object|string|null>} What `read` made of the form if saved; otherwise the
 *   button's action, or null if closed.
 */
async function ask({ id, title, content, wire, read, buttons = [], width = 560, save = "WORLD2WEB.Dialog.Save", cancel = "WORLD2WEB.Dialog.Cancel" }) {
  const hookId = Hooks.on("renderDialogV2", (app, element) => {
    if (app.id !== id) return;
    Hooks.off("renderDialogV2", hookId);
    wire?.(element instanceof HTMLElement ? element : element[0]);
  });
  try {
    return await openDialog({
      id,
      window: { title },
      position: { width },
      content: `<div class="w2w-timeline-form">${content}</div>`,
      buttons: [
        { action: "save", label: save, icon: "fa-solid fa-check", default: true, callback: (event, button) => read(button.form) },
        ...buttons,
        { action: "cancel", label: cancel, icon: "fa-solid fa-xmark" },
      ],
      rejectClose: false,
    });
  } finally {
    Hooks.off("renderDialogV2", hookId); // in case it never rendered
  }
}

const isAnswer = (result) => !!result && typeof result === "object";
const errorHtml = (error) => (error ? `<p class="notification error">${error}</p>` : "");

/** Buttons for the tags already in use: ticked and filled in if chosen, a dashed outline if not. */
const tagButtons = (tags) =>
  tags.length
    ? `<div class="w2w-timeline-known">${tags
        .map((tag) => `<button type="button" data-tag="${esc(tag)}" aria-pressed="false">${icon("fa-plus")} ${esc(tag)}</button>`)
        .join("")}</div>`
    : "";

function markChosenTags(form, chosen) {
  const lower = new Set(chosen.map((tag) => tag.toLowerCase()));
  for (const button of form.querySelectorAll("[data-tag]")) {
    const on = lower.has(button.dataset.tag.toLowerCase());
    button.setAttribute("aria-pressed", String(on));
    button.querySelector("i").className = `fa-solid ${on ? "fa-check" : "fa-plus"}`;
  }
}

/** Foundry's text editor, put in place of `.w2w-timeline-text`. */
function addTextEditor(root, value, page, height) {
  const editor = foundry.applications.elements.HTMLProseMirrorElement.create({
    name: "html", value, height, compact: true, documentUUID: page.uuid,
  });
  root.querySelector(".w2w-timeline-text").replaceChildren(editor);
}

const numberField = (name, value, label, min) =>
  `<label>${label}<input type="number" name="${name}" value="${value ?? ""}" step="1" ${min === undefined ? "" : `min="${min}"`}></label>`;

const dateFields = (date, prefix = "") => `
  <span class="w2w-timeline-date">
    ${numberField(`${prefix}year`, date?.year, t("Year"))}
    ${numberField(`${prefix}moon`, date?.moon, t("Moon"), 1)}
    ${numberField(`${prefix}day`, date?.day, t("Day"), 1)}
  </span>`;

function readDate(root, prefix = "") {
  const read = (name) => root.querySelector(`[name="${prefix}${name}"]`).value.trim();
  const number = (text) => (/^-?\d+$/.test(text) ? Number(text) : NaN);
  return { year: number(read("year")), moon: number(read("moon")), day: number(read("day")) };
}

const isDate = ({ year, moon, day }, { daysPerMoon, moonsPerYear }) =>
  Number.isInteger(year) && moon >= 1 && moon <= moonsPerYear && day >= 1 && day <= daysPerMoon;

const badDate = ({ daysPerMoon, moonsPerYear }) => t("Problem.Date", { moons: moonsPerYear, days: daysPerMoon });

/** Adds an event, or changes `existing`. */
async function openEventDialog(page, existing = null) {
  const start = getTimeline(page);
  const { calendar } = start;
  let draft = existing
    ? { ...existing, date: calendarDate(existing.day, calendar), as: existing.words ? "words" : (existing.unit ?? "day") }
    : { html: "", tags: [], words: "", date: start.today, as: "day" };
  let error = "";

  const read = (form) => ({
    ...draft,
    date: readDate(form),
    as: form.elements.as.value,
    words: form.elements.words.value.trim(),
    html: unwrapParagraph(form.querySelector("prose-mirror").value ?? ""),
    tags: splitTags(form.elements.tags.value),
    unwitnessed: form.elements.unwitnessed.checked,
    gmOnly: form.elements.gmOnly.checked,
  });

  const wire = (root) => {
    addTextEditor(root, draft.html, page, 200);
    const form = root.querySelector("form");
    const tags = form.elements.tags;
    const update = () => {
      const { date, as, words } = { date: readDate(form), as: form.elements.as.value, words: form.elements.words.value.trim() };
      form.querySelector(".w2w-timeline-words").hidden = as !== "words";
      const day = dayNumber(date, calendar);
      const timeline = getTimeline(page);
      const now = dayNumber(timeline.today, calendar);
      const unit = as === "words" ? "year" : shownUnit({ day, unit: as }, timeline);
      form.querySelector(".w2w-timeline-preview").textContent = !isDate(date, calendar)
        ? badDate(calendar)
        : t("ShownAs", { date: as === "words" ? words || "…" : relativeName({ day, unit }, now, calendar, timeline.coarsen) + (unit === "day" ? ` · ${dateName(day, calendar)}` : "") });
      markChosenTags(form, splitTags(tags.value));
    };
    form.addEventListener("input", update);
    form.querySelector(".w2w-timeline-known")?.addEventListener("click", (event) => {
      const tag = event.target.closest("[data-tag]")?.dataset.tag;
      if (!tag) return;
      const current = splitTags(tags.value);
      const without = current.filter((other) => other.toLowerCase() !== tag.toLowerCase());
      tags.value = (without.length < current.length ? without : [...current, tag]).join(", ");
      update();
    });
    update();
  };

  for (;;) {
    const known = timelineTags(getTimeline(page));
    const result = await ask({
      id: "world2web-timeline-event",
      title: existing ? t("EditTitle") : t("Add"),
      wire,
      read,
      buttons: existing ? [{ action: "delete", label: "WORLD2WEB.Timeline.Delete", icon: "fa-solid fa-trash" }] : [],
      content: `
        ${errorHtml(error)}
        <div class="w2w-timeline-when">
          ${dateFields(draft.date)}
          <label>${t("ShowAs")}
            <select name="as">${["day", "week", "moon", "year", "words"]
              .map((as) => `<option value="${as}" ${as === draft.as ? "selected" : ""}>${t(`As.${as}`)}</option>`)
              .join("")}</select></label>
        </div>
        <label class="w2w-timeline-words" hidden>${t("Words")}<input type="text" name="words" value="${esc(draft.words)}" placeholder="${t("WordsExample")}"></label>
        <p class="hint w2w-timeline-preview"></p>
        <div class="w2w-timeline-text"></div>
        <label>${known.length ? t("TagsOrPick") : t("Tags")}<input type="text" name="tags" value="${esc(draft.tags.join(", "))}"></label>
        ${tagButtons(known)}
        <label class="checkbox"><input type="checkbox" name="unwitnessed" ${draft.unwitnessed ? "checked" : ""}> ${t("Unwitnessed")}</label>
        <label class="checkbox"><input type="checkbox" name="gmOnly" ${draft.gmOnly ? "checked" : ""}> ${t("GmOnly")}</label>`,
    });

    if (result === "delete") {
      const sure = await foundry.applications.api.DialogV2.confirm({
        window: { title: t("Delete") },
        content: `<p>${t("DeleteConfirm", { text: esc(plainText(existing.html).slice(0, 120)) })}</p>`,
      });
      if (sure) return changeTimeline(page, (current) => removeEvent(current, existing.id));
      continue;
    }
    if (!isAnswer(result)) return;

    draft = result;
    if (!isDate(draft.date, calendar)) error = badDate(calendar);
    else if (!plainText(draft.html) && !/<img\b/i.test(draft.html)) error = t("Problem.Text");
    else if (draft.as === "words" && !draft.words) error = t("Problem.Words");
    else {
      const { html, tags, as } = draft;
      const event = {
        id: existing?.id ?? foundry.utils.randomID(),
        day: dayNumber(draft.date, calendar),
        unit: as === "words" ? "year" : as,
        words: as === "words" ? draft.words : "",
        html,
        tags,
        unwitnessed: draft.unwitnessed,
        gmOnly: draft.gmOnly,
      };
      return changeTimeline(page, (current) => putEvent(current, event));
    }
  }
}

/**
 * Finds every event that mentions a name and tags the ones left ticked. Stays open afterwards, since
 * there's usually another name to do.
 */
async function openFindDialog(page) {
  let draft = { tags: "", words: "" };
  let notice = "";

  const wire = (root) => {
    const form = root.querySelector("form");
    const { tags, words } = form.elements;
    const list = form.querySelector(".w2w-timeline-found");
    const update = () => {
      words.placeholder = tags.value.trim() || t("FindWordsExample");
      const timeline = getTimeline(page);
      const now = dayNumber(timeline.today, timeline.calendar);
      const wanted = splitTags(tags.value);
      markChosenTags(form, wanted);
      const matches = findEvents(timeline, splitTags(words.value || tags.value));
      const untagged = matches.filter(({ event }) => !wanted.length || !hasTags(event, wanted));
      form.querySelector(".w2w-timeline-count").textContent = !(words.value || tags.value).trim()
        ? ""
        : t("FindCount", { count: untagged.length }) + (untagged.length < matches.length ? ` ${t("FindAlready", { count: matches.length - untagged.length })}` : "");
      list.innerHTML = untagged
        .map(({ event, before, match, after }) => `
          <label class="checkbox"><input type="checkbox" value="${esc(event.id)}" checked>
            <span><strong>${esc(event.words || relativeName({ ...event, unit: shownUnit(event, timeline) }, now, timeline.calendar, timeline.coarsen))}</strong>
              ${esc(before)}<mark>${esc(match)}</mark>${esc(after)}</span></label>`)
        .join("");
    };
    for (const input of [tags, words]) {
      input.addEventListener("input", update);
      // Enter would tag everything before anyone has looked through it.
      input.addEventListener("keydown", (event) => event.key === "Enter" && event.preventDefault());
    }
    form.addEventListener("click", (event) => {
      const tag = event.target.closest("[data-tag]")?.dataset.tag;
      if (tag) tags.value = tag;
      const all = event.target.closest("[data-check]")?.dataset.check;
      if (all) for (const box of list.querySelectorAll("input")) box.checked = all === "all";
      if (tag) update();
    });
    update();
    tags.focus();
  };

  for (;;) {
    const known = timelineTags(getTimeline(page));
    const result = await ask({
      id: "world2web-timeline-find",
      title: t("Find"),
      width: 680,
      save: "WORLD2WEB.Timeline.FindTag",
      cancel: "WORLD2WEB.Timeline.Done",
      wire,
      read: (form) => ({
        tags: form.elements.tags.value,
        words: form.elements.words.value,
        ids: [...form.querySelectorAll(".w2w-timeline-found input:checked")].map((box) => box.value),
      }),
      content: `
        ${notice}
        <label>${known.length ? t("FindTagsOrPick") : t("FindTags")}<input type="text" name="tags" value="${esc(draft.tags)}" autocomplete="off"></label>
        ${tagButtons(known)}
        <label>${t("FindWords")}<input type="text" name="words" value="${esc(draft.words)}" autocomplete="off"></label>
        <p class="hint">${t("FindWordsHint")}</p>
        <div class="w2w-timeline-bar">
          <strong class="w2w-timeline-count" aria-live="polite"></strong>
          <button type="button" data-check="all">${t("CheckAll")}</button>
          <button type="button" data-check="none">${t("CheckNone")}</button>
        </div>
        <div class="w2w-timeline-found"></div>`,
    });
    if (!isAnswer(result)) return;

    const tags = splitTags(result.tags);
    draft = result;
    if (!tags.length) notice = errorHtml(t("Problem.Tag"));
    else if (!result.ids.length) notice = errorHtml(t("Problem.NoneChosen"));
    else {
      await changeTimeline(page, (current) => addTags(current, result.ids, tags));
      notice = `<p class="notification info">${t("FindDone", { count: result.ids.length, tags: esc(tags.join(", ")) })}</p>`;
      draft = { tags: "", words: "" };
    }
  }
}

/** The note beside one day's date. */
async function openNoteDialog(page, day) {
  const timeline = getTimeline(page);
  const { notes, calendar } = timeline;
  const phase = phaseOn(day, timeline);
  const result = await ask({
    id: "world2web-timeline-note",
    title: dateName(day, calendar),
    width: 420,
    content: `
      <label>${t("Note")}<input type="text" name="note" value="${esc(notes.find((note) => note.day === day)?.text ?? "")}" placeholder="${t("NoteExample")}" autofocus></label>
      ${phase ? `<p class="hint">${t("NotePhase", { phase: esc(phase) })}</p>` : ""}
      <p class="hint">${t("NoteHint")}</p>`,
    read: (form) => ({ text: form.elements.note.value.trim() }),
  });
  if (isAnswer(result)) await changeTimeline(page, (current) => putNote(current, day, result.text));
}

function readCalendar(form) {
  return { daysPerMoon: Number(form.elements.daysPerMoon.value), moonsPerYear: Number(form.elements.moonsPerYear.value) };
}

const isCalendar = ({ daysPerMoon, moonsPerYear }) =>
  [daysPerMoon, moonsPerYear].every((n) => Number.isInteger(n) && n >= 1 && n <= 1000);

const calendarFields = (calendar) => `
  <span class="w2w-timeline-date">
    ${numberField("daysPerMoon", calendar.daysPerMoon, t("DaysPerMoon"), 1)}
    ${numberField("moonsPerYear", calendar.moonsPerYear, t("MoonsPerYear"), 1)}
  </span>`;

const COARSER = ["week", "moon", "year"];

/** Today's date, when older dates get less exact, the calendar, sections, notes on days, and the introduction. */
async function openSettingsDialog(page) {
  const start = getTimeline(page);
  const dated = (list, text) => list.map((item) => ({ text: item[text], date: calendarDate(item.day, start.calendar) }));
  let draft = {
    today: start.today,
    calendar: start.calendar,
    intro: start.intro,
    eras: dated(start.eras, "title"),
    notes: dated(start.notes, "text"),
    phases: start.phases ?? [],
    coarsen: start.coarsen ?? {},
  };
  let error = "";

  const row = ({ text = "", date = draft.today } = {}) => `
    <div class="w2w-timeline-row">
      <input type="text" name="text" value="${esc(text)}" aria-label="${t("Name")}">
      ${dateFields(date)}
      <button type="button" class="icon fa-solid fa-trash" data-act="remove" aria-label="${t("Remove")}"></button>
      <span class="hint w2w-timeline-until"></span>
    </div>`;
  const phaseRow = ({ name = "", from = "", to = "" } = {}) => `
    <div class="w2w-timeline-row">
      <input type="text" name="text" value="${esc(name)}" aria-label="${t("Name")}">
      <span class="w2w-timeline-date">${numberField("from", from, t("FirstDay"), 1)}${numberField("to", to, t("LastDay"), 1)}</span>
      <button type="button" class="icon fa-solid fa-trash" data-act="remove" aria-label="${t("Remove")}"></button>
    </div>`;
  const list = (name, rows, toRow = row) => `
    <fieldset data-list="${name}"><legend>${t(`List.${name}`)}</legend><p class="hint">${t(`ListHint.${name}`)}</p>
      <div>${rows.map((item) => toRow(item)).join("")}</div>
      <button type="button" data-act="add-row">${icon("fa-plus")} ${t(`ListAdd.${name}`)}</button></fieldset>`;
  const readList = (form, name) =>
    [...form.querySelectorAll(`[data-list="${name}"] .w2w-timeline-row`)]
      .map((el) => ({ text: el.querySelector('[name="text"]').value.trim(), date: readDate(el) }))
      .filter(({ text }) => text);

  const readPhases = (form) =>
    [...form.querySelectorAll('[data-list="phases"] .w2w-timeline-row')]
      .map((el) => ({
        name: el.querySelector('[name="text"]').value.trim(),
        from: Number(el.querySelector('[name="from"]').value),
        to: Number(el.querySelector('[name="to"]').value),
      }))
      .filter(({ name }) => name);

  for (;;) {
    const result = await ask({
      id: "world2web-timeline-settings",
      title: t("SettingsTitle"),
      width: 620,
      content: `
        ${errorHtml(error)}
        <fieldset><legend>${t("Today")}</legend>${dateFields(draft.today, "today-")}<p class="hint">${t("TodayHint")}</p></fieldset>
        <fieldset><legend>${t("Coarsen")}</legend><p class="hint">${t("CoarsenHint")}</p>
          <span class="w2w-timeline-date">${COARSER.map((unit) => numberField(`coarsen-${unit}`, draft.coarsen[unit], t(`CoarsenTo.${unit}`), 1)).join("")}</span></fieldset>
        ${list("eras", draft.eras)}
        ${list("phases", draft.phases, phaseRow)}
        ${list("notes", draft.notes)}
        <fieldset><legend>${t("Intro")}</legend><div class="w2w-timeline-text"></div></fieldset>
        <fieldset><legend>${t("Calendar")}</legend>${calendarFields(draft.calendar)}</fieldset>`,
      wire: (root) => {
        addTextEditor(root, draft.intro, page, 150);
        const form = root.querySelector("form");
        const showEnds = () => {
          const calendar = readCalendar(form);
          const rows = [...form.querySelectorAll('[data-list="eras"] .w2w-timeline-row')].map((el) => ({ el, date: readDate(el) }));
          const starts = isCalendar(calendar) ? rows.filter(({ date }) => isDate(date, calendar)) : [];
          for (const start of starts) start.day = dayNumber(start.date, calendar);
          starts.sort((a, b) => a.day - b.day);
          for (const { el } of rows) {
            const at = starts.findIndex((start) => start.el === el);
            const next = starts[at + 1]?.day;
            el.querySelector(".w2w-timeline-until").textContent =
              at < 0 ? ""
              : next === undefined ? t("NoEnd")
              : next === starts[at].day ? t("SameStart")
              : t("Until", { date: dateName(next - 1, calendar), year: calendarDate(next - 1, calendar).year });
          }
        };
        form.addEventListener("input", showEnds);
        showEnds();
        form.addEventListener("click", (event) => {
          const act = event.target.closest("[data-act]");
          if (act?.dataset.act === "remove") act.closest(".w2w-timeline-row").remove();
          if (act?.dataset.act === "add-row") {
            act.previousElementSibling.insertAdjacentHTML("beforeend", act.closest("[data-list]").dataset.list === "phases" ? phaseRow() : row());
            act.previousElementSibling.lastElementChild.querySelector("input").focus();
          }
          if (act) showEnds();
        });
      },
      read: (form) => ({
        today: readDate(form, "today-"),
        calendar: readCalendar(form),
        intro: form.querySelector("prose-mirror").value ?? "",
        eras: readList(form, "eras"),
        notes: readList(form, "notes"),
        phases: readPhases(form),
        // All three every time: Foundry merges flags, so one left out would keep its old value.
        coarsen: Object.fromEntries(COARSER.map((unit) => {
          const { value, validity } = form.elements[`coarsen-${unit}`];
          return [unit, validity.badInput ? NaN : value === "" ? null : Number(value)];
        })),
      }),
    });
    if (!isAnswer(result)) return;

    draft = result;
    const { today, calendar, intro } = draft;
    if (!isCalendar(calendar)) error = t("Problem.Calendar");
    else if (![{ date: today }, ...draft.eras, ...draft.notes].every(({ date }) => isDate(date, calendar))) error = badDate(calendar);
    else if (!draft.phases.flatMap(({ from, to }) => [from, to]).every((day) => Number.isInteger(day) && day >= 1 && day <= calendar.daysPerMoon)) {
      error = t("Problem.Phase", { days: calendar.daysPerMoon });
    } else if (!Object.values(draft.coarsen).every((limit) => limit === null || (Number.isInteger(limit) && limit >= 1))) {
      error = t("Problem.Coarsen");
    } else {
      const days = (rows, text) => rows.map((item) => ({ day: dayNumber(item.date, calendar), [text]: item.text }));
      // Two notes for one day become one, or the first would be lost.
      const notes = new Map();
      for (const { day, text } of days(draft.notes, "text")) notes.set(day, notes.has(day) ? `${notes.get(day)} - ${text}` : text);
      return changeTimeline(page, (current) => ({
        ...changeCalendar(current, calendar),
        today,
        intro: plainText(intro) || /<img\b/i.test(intro) ? intro : "",
        eras: days(draft.eras, "title").sort((a, b) => a.day - b.day),
        phases: draft.phases,
        coarsen: draft.coarsen,
        notes: [...notes].map(([day, text]) => ({ day, text })),
      }));
    }
  }
}

/** Asks for today's date, then adds an empty timeline to the end of a journal. */
async function openNewTimelineDialog(journal, data) {
  const answer = await askForDate(t("MakeNew"), { name: data.name, calendar: DEFAULT_CALENDAR, today: { year: "", moon: "", day: "" } });
  if (!answer) return;
  const { name, calendar, today } = answer;
  const last = Math.max(0, ...[...journal.pages].map((page) => page.sort));
  await createTimelinePage(journal, { ...data, name, sort: last + CONST.SORT_INTEGER_DENSITY }, emptyTimeline({ calendar, today }));
}

async function createTimelinePage(journal, data, timeline) {
  const [made] = await journal.createEmbeddedDocuments("JournalEntryPage", [{
    ...data,
    type: "text",
    text: { content: pageHtml(timeline), format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML },
    flags: { core: { sheetClass: SHEET_ID }, [MODULE_ID]: { timeline } },
  }]);
  journal.sheet.render(true, { pageId: made.id });
}

/**
 * Makes a timeline from a text page: beside it, leaving the original as it is, or in the page
 * itself if there's nothing on it yet.
 */
async function openMakeTimelineDialog(page) {
  const source = page.text?.content ?? "";
  const isEmpty = !plainText(source);
  const answer = await askForDate(
    isEmpty ? t("MakeEmpty") : t("MakeFrom", { name: esc(page.name) }),
    { name: isEmpty ? null : t("NewName"), calendar: DEFAULT_CALENDAR, today: { year: "", ...findToday(source) } },
  );
  if (!answer) return;

  const { name, today, calendar } = answer;
  if (isEmpty) {
    await page.update({ ...pageData(emptyTimeline({ calendar, today })), "flags.core.sheetClass": SHEET_ID });
    return;
  }
  const { timeline, problems } = importTimeline(source, {
    calendar, year: today.year, today, newId: () => foundry.utils.randomID(),
  });
  await createTimelinePage(page.parent, { name, title: { ...page.title }, sort: page.sort + 1 }, timeline);
  await showImportReport(timeline, problems);
}

/** Asks for a new timeline's date and calendar, and its name unless that's null. Null if cancelled. */
async function askForDate(intro, draft) {
  let error = "";
  for (;;) {
    const result = await ask({
      id: "world2web-timeline-make",
      title: t("Make"),
      save: "WORLD2WEB.Timeline.MakeButton",
      content: `
        ${errorHtml(error)}
        <p>${intro}</p>
        ${draft.name === null ? "" : `<label>${t("Name")}<input type="text" name="name" value="${esc(draft.name)}"></label>`}
        <fieldset><legend>${t("Today")}</legend>${dateFields(draft.today)}<p class="hint">${t("TodayHint")}</p></fieldset>
        <fieldset><legend>${t("Calendar")}</legend>${calendarFields(draft.calendar)}</fieldset>`,
      read: (form) => ({
        name: form.elements.name ? form.elements.name.value.trim() || draft.name : null,
        today: readDate(form),
        calendar: readCalendar(form),
      }),
    });
    if (!isAnswer(result)) return null;

    draft = result;
    if (!isCalendar(draft.calendar)) error = t("Problem.Calendar");
    else if (!isDate(draft.today, draft.calendar)) error = badDate(draft.calendar);
    else return draft;
  }
}

async function showImportReport(timeline, problems) {
  await openDialog({
    id: "world2web-timeline-report",
    window: { title: t("ReportTitle") },
    content: `
      <p>${t("ReportCount", { count: timeline.events.length })}</p>
      ${problems.length ? `<p>${t("ReportProblems")}</p><ul>${problems
        .map(({ text, reason }) => `<li><strong>${esc(text.slice(0, 160))}</strong>: ${t(`Reason.${reason}`)}</li>`)
        .join("")}</ul>` : ""}
      <p>${t("ReportOriginal")}</p>`,
    buttons: [{ action: "ok", label: "WORLD2WEB.Timeline.Ok", icon: "fa-solid fa-check", default: true }],
    rejectClose: false,
  });
}
