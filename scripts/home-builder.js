/**
 * The Home Page editor: choose a column layout, add blocks, and drag them into place. Opened from
 * the "Home Page" button in Configure Settings (GM only). Saves the `homeLayout` world setting,
 * which reaches the site on the next Publish to Web. The data model is in home-layout.js.
 */
import { isPageTypePublishable } from "./collector.js";
import {
  HOME_BLOCKS,
  HOME_TEMPLATES,
  MAX_HOME_BLOCKS,
  MAX_POST_COUNT,
  blockProblem,
  cleanHomeLayout,
  featureJournal,
  moveBlock,
  regionsOf,
  standardHomeLayout,
  stepTarget,
} from "./home-layout.js";

const MODULE_ID = "world2web";
const DIALOG_ID = "world2web-home-builder";

const isPublished = (doc) => !!doc?.flags?.[MODULE_ID]?.published;

/** A path's last part, readable: "worlds/x/My%20Map.png" -> "My Map.png". */
function fileName(path) {
  const name = path.split("/").pop().slice(0, 60);
  try {
    return decodeURIComponent(name);
  } catch {
    return name; // a "%" that isn't an escape
  }
}

/**
 * @param {{t: Function, openDialog: Function, escapeHtml: Function}} helpers main.js's own, passed
 *   in rather than imported since main.js imports this file.
 * @returns {Promise<void>}
 */
export async function openHomeBuilderDialog(helpers) {
  const saved = cleanHomeLayout(game.settings.get(MODULE_ID, "homeLayout"));
  const editor = new HomeBuilder(helpers, saved);

  // Saving closes the dialog, so one with problems reopens on the same
  // editor, everything as it was, with those blocks marked.
  while ((await editor.show()) === "save") {
    if (editor.hasProblems()) {
      editor.showProblems = true;
      continue;
    }
    await game.settings.set(MODULE_ID, "homeLayout", editor.toSetting());
    ui.notifications.info(`${helpers.t("Notify.Prefix")}: ${helpers.t("Notify.HomeLayoutSaved")}`);
    return;
  }
}

class HomeBuilder {
  constructor({ t, openDialog, escapeHtml }, saved) {
    this.t = (key, data) => t(`HomeBuilder.${key}`, data);
    this.esc = escapeHtml;
    this.openDialog = openDialog;
    /** False while the page is the standard one, which is saved as "no layout". */
    this.custom = !!saved;
    this.setLayout(saved ?? standardHomeLayout());
    this.openId = null;
    this.showProblems = false;
    this.drag = null;
  }

  // --- State ---------------------------------------------------------------

  /** Takes over `layout`, giving each block an id so it can be found again after it moves. */
  setLayout(layout) {
    this.layout = layout;
    for (const block of this.blocks()) this.identify(block);
  }

  identify(block) {
    this.lastId = (this.lastId ?? 0) + 1;
    block.id = String(this.lastId);
    return block;
  }

  blocks() {
    return Object.values(this.layout.regions).flat();
  }

  /** @returns {{region: string, index: number}|null} */
  locate(id) {
    for (const [region, blocks] of Object.entries(this.layout.regions)) {
      const index = blocks.findIndex((block) => block.id === id);
      if (index !== -1) return { region, index };
    }
    return null;
  }

  blockById(id) {
    return this.blocks().find((block) => block.id === id) ?? null;
  }

  hasProblems() {
    return this.custom && this.blocks().some(blockProblem);
  }

  /** What to store: `{}` for the standard page. cleanHomeLayout drops the editor's own ids. */
  toSetting() {
    return this.custom ? cleanHomeLayout(this.layout) : {};
  }

  // --- Dialog --------------------------------------------------------------

  /** @returns {Promise<string|null>} The button pressed, or `null` if closed. */
  async show() {
    // DialogV2.wait() has no hook for wiring up its content, so a one-time
    // renderDialogV2 listener does it, matched by this dialog's own id.
    const hookId = Hooks.on("renderDialogV2", (app, element) => {
      if (app.id !== DIALOG_ID) return;
      Hooks.off("renderDialogV2", hookId);
      const dialog = element instanceof HTMLElement ? element : element?.[0];
      this.root = dialog?.querySelector(".w2w-home");
      if (!this.root) return;
      this.listen();
      this.render();
    });
    const result = await this.openDialog({
      id: DIALOG_ID,
      window: { title: this.t("Title") },
      position: { width: 860 },
      content: `<div class="w2w-home"></div>`,
      buttons: [
        { action: "save", label: "WORLD2WEB.Dialog.Save", icon: "fa-solid fa-check", default: true },
        { action: "cancel", label: "WORLD2WEB.Dialog.Cancel", icon: "fa-solid fa-xmark" },
      ],
      rejectClose: false,
    });
    Hooks.off("renderDialogV2", hookId); // in case the dialog never rendered
    return result ?? null;
  }

  // --- Markup --------------------------------------------------------------

  /** Redraws everything. `focus` is a selector to focus afterwards, since the old element is gone. */
  render(focus = null) {
    const { t, esc, layout } = this;
    const full = this.blocks().length >= MAX_HOME_BLOCKS;
    this.root.innerHTML = `
      <p>${t("Intro")}</p>
      ${this.showProblems && this.hasProblems() ? `<p class="notification error">${t("Problems")}</p>` : ""}
      <fieldset>
        <legend>${t("LayoutLegend")}</legend>
        <div class="w2w-home-templates">
          ${Object.entries(HOME_TEMPLATES)
            .map(
              ([template, columns]) => `
            <button type="button" data-act="template" data-template="${template}"
                    aria-pressed="${template === layout.template}">
              <span class="w2w-home-thumb" data-template="${template}" aria-hidden="true">${"<i></i>".repeat(columns.length)}</span>
              ${t(`Template.${template}`)}
            </button>`,
            )
            .join("")}
        </div>
      </fieldset>
      <fieldset>
        <legend>${t("AddLegend")}</legend>
        <div class="w2w-home-palette">
          ${Object.entries(HOME_BLOCKS)
            .map(
              ([type, { icon }]) => `
            <button type="button" data-act="add" data-type="${type}" draggable="${!full}" ${full ? "disabled" : ""}
                    title="${esc(t(`BlockHint.${type}`))}">
              <i class="fa-solid ${icon}" aria-hidden="true"></i> ${t(`Block.${type}`)}
            </button>`,
            )
            .join("")}
        </div>
        <p class="hint">${full ? t("Full", { max: MAX_HOME_BLOCKS }) : t("AddHint")}</p>
      </fieldset>
      <div class="w2w-home-canvas" data-template="${layout.template}">
        ${regionsOf(layout.template).map((region) => this.regionHtml(region)).join("")}
      </div>
      <div class="w2w-home-status">
        <span class="hint">${this.custom ? t("StatusCustom") : t("StatusStandard")}</span>
        ${
          full || this.blocks().some((block) => block.type === "journal")
            ? ""
            : `<button type="button" data-act="feature" title="${esc(t("FeatureHint"))}"><i class="fa-solid fa-book-open"></i> ${t("Feature")}</button>`
        }
        ${this.custom ? `<button type="button" data-act="standard"><i class="fa-solid fa-rotate-left"></i> ${t("UseStandard")}</button>` : ""}
      </div>`;
    if (focus) this.root.querySelector(focus)?.focus();
  }

  regionHtml(region) {
    const blocks = this.layout.regions[region];
    const label = this.t(`Region.${region}`);
    return `
      <section class="w2w-home-region" data-region="${region}" aria-label="${this.esc(label)}">
        <h4>${label}</h4>
        ${blocks.map((block, index) => this.blockHtml(block, { region, index })).join("")}
        ${blocks.length ? "" : `<p class="w2w-home-empty">${this.t("Empty")}</p>`}
      </section>`;
  }

  blockHtml(block, at) {
    const { t, esc } = this;
    const name = t(`Block.${block.type}`);
    const open = this.openId === block.id;
    const problem = this.showProblems && blockProblem(block);
    const button = (act, icon, label, attrs = "") =>
      `<button type="button" data-act="${act}" title="${esc(label)}" aria-label="${esc(`${label}: ${name}`)}" ${attrs}>
        <i class="fa-solid ${icon}" aria-hidden="true"></i></button>`;
    return `
      <div class="w2w-home-block${problem ? " w2w-home-problem" : ""}" data-id="${block.id}">
        <div class="w2w-home-bar" draggable="true">
          <i class="fa-solid ${HOME_BLOCKS[block.type].icon}" aria-hidden="true"></i>
          <span class="w2w-home-name">${name}<small>${esc(this.summary(block))}</small></span>
          ${button("up", "fa-chevron-up", t("MoveUp"), stepTarget(this.layout, at, -1) ? "" : "disabled")}
          ${button("down", "fa-chevron-down", t("MoveDown"), stepTarget(this.layout, at, 1) ? "" : "disabled")}
          ${button("edit", "fa-gear", t("Edit"), `aria-expanded="${open}"`)}
          ${button("remove", "fa-trash", t("Remove"))}
        </div>
        ${problem ? `<p class="w2w-home-error">${t(`Problem.${problem}.${block.type}`)}</p>` : ""}
        ${open ? `<div class="w2w-home-fields">${this.fieldsHtml(block)}</div>` : ""}
      </div>`;
  }

  /** The line under a block's name that tells two of a kind apart. */
  summary(block) {
    if (block.type === "journal") return block.title || this.documentName(block.journal);
    if (block.type === "page") return this.documentName(block.page);
    if (block.type === "text") return block.title || block.text.slice(0, 60);
    if (block.type === "image") return block.alt || fileName(block.src);
    return block.title ?? "";
  }

  documentName(uuid) {
    if (!uuid) return "";
    const doc = fromUuidSync(uuid);
    if (!doc) return this.t("Missing");
    return isPublished(doc) ? doc.name : this.t("NotPublished", { name: doc.name });
  }

  fieldsHtml(block) {
    const { t, esc } = this;
    const field = (name, control) =>
      `<label><span>${t(`Field.${name}`)}</span>${control}</label>`;
    const text = (name, placeholder = "") =>
      field(name, `<input type="text" data-field="${name}" value="${esc(block[name])}" placeholder="${esc(placeholder)}">`);
    const fields = {
      title: () => text("title", t(`DefaultTitle.${block.type}`)),
      count: () =>
        field(
          block.type === "journal" ? "countAll" : "count",
          `<input type="number" data-field="count" min="1" max="${MAX_POST_COUNT}" step="1"
                  value="${block.count || ""}" placeholder="${block.type === "journal" ? esc(t("All")) : HOME_BLOCKS[block.type].fields.count}">`,
        ),
      look: () =>
        field(
          "look",
          `<select data-field="look">${["list", "cards"]
            .map((look) => `<option value="${look}" ${block.look === look ? "selected" : ""}>${t(`Look.${look}`)}</option>`)
            .join("")}</select>`,
        ),
      journal: () => field("journal", `<select data-field="journal">${this.journalOptions(block.journal)}</select>`),
      page: () => field("page", `<select data-field="page">${this.pageOptions(block.page)}</select>`),
      showTitle: () =>
        `<label class="checkbox"><input type="checkbox" data-field="showTitle" ${block.showTitle ? "checked" : ""}> ${t("Field.showTitle")}</label>`,
      text: () => field("text", `<textarea data-field="text" rows="5">${esc(block.text)}</textarea>`),
      src: () =>
        field(
          "src",
          `<span class="w2w-home-file"><input type="text" data-field="src" value="${esc(block.src)}">
           <button type="button" data-act="browse-image" title="${esc(t("BrowseFiles"))}" aria-label="${esc(t("BrowseFiles"))}">
             <i class="fa-solid fa-file-import" aria-hidden="true"></i></button></span>`,
        ),
      alt: () => text("alt"),
      href: () => text("href", "https://..."),
    };
    return `<p class="hint">${t(`BlockHint.${block.type}`)}</p>${Object.keys(HOME_BLOCKS[block.type].fields)
      .map((name) => fields[name]())
      .join("")}`;
  }

  /** `<option>`s for a saved choice that's no longer on offer, so opening the editor can't change it. */
  extraOption(uuid, offered) {
    const blank = `<option value="">${this.t("Choose")}</option>`;
    if (!uuid || offered.includes(uuid)) return blank;
    return `${blank}<option value="${this.esc(uuid)}" selected>${this.esc(this.documentName(uuid))}</option>`;
  }

  option(doc, selected) {
    return `<option value="${this.esc(doc.uuid)}" ${doc.uuid === selected ? "selected" : ""}>${this.esc(doc.name)}</option>`;
  }

  journalOptions(selected) {
    const entries = game.journal.contents.filter(isPublished).sort((a, b) => a.name.localeCompare(b.name));
    return (
      this.extraOption(selected, entries.map((entry) => entry.uuid)) +
      entries.map((entry) => this.option(entry, selected)).join("")
    );
  }

  pageOptions(selected) {
    const groups = game.journal.contents
      .filter(isPublished)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((entry) => ({
        entry,
        pages: entry.pages.contents
          .filter((page) => isPublished(page) && isPageTypePublishable(page))
          .sort((a, b) => a.sort - b.sort),
      }))
      .filter(({ pages }) => pages.length);
    return (
      this.extraOption(selected, groups.flatMap(({ pages }) => pages.map((page) => page.uuid))) +
      groups
        .map(
          ({ entry, pages }) =>
            `<optgroup label="${this.esc(entry.name)}">${pages.map((page) => this.option(page, selected)).join("")}</optgroup>`,
        )
        .join("")
    );
  }

  // --- Events --------------------------------------------------------------

  listen() {
    const { root } = this;
    root.addEventListener("click", (event) => {
      const button = event.target.closest("[data-act]");
      if (button) this.act(button.dataset.act, button);
    });
    // "change" as well as "input": selects and checkboxes, and browsers'
    // autofill, don't all send both.
    for (const type of ["input", "change"]) root.addEventListener(type, (event) => this.edit(event.target));
    // Enter in a one-line field would press Save.
    root.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.matches("input")) event.preventDefault();
    });

    root.addEventListener("dragstart", (event) => this.dragStart(event));
    root.addEventListener("dragover", (event) => {
      const target = this.drag && this.dropTarget(event);
      this.showDropMark(target);
      if (target) event.preventDefault(); // allows the drop
    });
    root.addEventListener("drop", (event) => {
      const target = this.drag && this.dropTarget(event);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation(); // not a drop onto Foundry itself
      this.drop(target);
    });
    root.addEventListener("dragend", () => {
      this.drag = null;
      this.showDropMark(null);
    });
  }

  act(action, button) {
    const id = button.closest("[data-id]")?.dataset.id;
    const at = id ? this.locate(id) : null;
    switch (action) {
      case "template": {
        const { template } = button.dataset;
        if (template === this.layout.template) return;
        this.setLayout(cleanHomeLayout({ ...this.layout, template }));
        this.openId = null;
        this.custom = true;
        return this.render(`[data-act="template"][data-template="${template}"]`);
      }
      case "add":
        return this.add(button.dataset.type, { region: "main", index: this.layout.regions.main.length });
      case "up":
      case "down": {
        const target = stepTarget(this.layout, at, action === "up" ? -1 : 1);
        if (!target) return;
        moveBlock(this.layout, at, target);
        this.custom = true;
        this.render(`[data-id="${id}"] [data-act="${action}"]`);
        // At the very end that button is disabled and can't take focus.
        if (!this.root.contains(document.activeElement)) {
          this.root.querySelector(`[data-id="${id}"] [data-act="${action === "up" ? "down" : "up"}"]`)?.focus();
        }
        return;
      }
      case "edit":
        this.openId = this.openId === id ? null : id;
        return this.render(`[data-id="${id}"] [data-act="edit"]`);
      case "remove":
        this.layout.regions[at.region].splice(at.index, 1);
        this.custom = true;
        return this.render(`[data-act="add"]`);
      case "feature": {
        const block = this.identify(featureJournal(this.layout));
        this.openId = block.id;
        this.custom = true;
        this.render(`[data-id="${block.id}"] [data-field]`);
        this.root.querySelector(`[data-id="${block.id}"]`)?.scrollIntoView({ block: "nearest" });
        return;
      }
      case "standard":
        this.setLayout(standardHomeLayout());
        this.openId = null;
        this.custom = false;
        return this.render(`[data-act="template"][aria-pressed="true"]`);
      case "browse-image":
        return this.pickImage(id);
    }
  }

  add(type, target) {
    if (this.blocks().length >= MAX_HOME_BLOCKS) return;
    const block = this.identify({ type, ...HOME_BLOCKS[type].fields });
    this.layout.regions[target.region].splice(target.index, 0, block);
    // Something to fill in: open it straight away.
    if (HOME_BLOCKS[type].required) this.openId = block.id;
    this.custom = true;
    this.render(`[data-id="${block.id}"] ${HOME_BLOCKS[type].required ? "[data-field]" : '[data-act="edit"]'}`);
    this.root.querySelector(`[data-id="${block.id}"]`)?.scrollIntoView({ block: "nearest" });
  }

  /** Stores a field as it's typed. Only the block's summary is redrawn, so the field keeps focus. */
  edit(input) {
    const { field } = input.dataset;
    const element = input.closest("[data-id]");
    const block = field && element ? this.blockById(element.dataset.id) : null;
    if (!block) return;
    const value = input.type === "checkbox" ? input.checked : input.value;
    if (String(block[field]) === String(value)) return;
    block[field] = value;
    element.querySelector(".w2w-home-name small").textContent = this.summary(block);
    if (!this.custom) {
      this.custom = true;
      this.root.querySelector(".w2w-home-status .hint").textContent = this.t("StatusCustom");
    }
  }

  pickImage(id) {
    const block = this.blockById(id);
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    new FilePicker({
      type: "image",
      current: block.src,
      callback: (path) => {
        block.src = path;
        this.custom = true;
        this.render(`[data-id="${id}"] [data-act="browse-image"]`);
      },
    }).render({ force: true });
  }

  // --- Drag and drop -------------------------------------------------------

  dragStart(event) {
    const source = event.target.closest?.('[draggable="true"]');
    if (!source) return;
    const id = source.closest("[data-id]")?.dataset.id;
    this.drag = id ? { id } : { type: source.dataset.type };
    event.stopPropagation();
    event.dataTransfer.effectAllowed = id ? "move" : "copy";
    // Firefox only starts a drag that carries data.
    event.dataTransfer.setData("text/plain", "");
  }

  /** @returns {{region: string, index: number}|null} Where a drop at the pointer would land. */
  dropTarget(event) {
    const region = event.target.closest?.(".w2w-home-region");
    if (!region) return null;
    const blocks = [...region.querySelectorAll(".w2w-home-block")];
    const before = blocks.findIndex((element) => {
      const { top, height } = element.getBoundingClientRect();
      return event.clientY < top + height / 2;
    });
    return { region: region.dataset.region, index: before === -1 ? blocks.length : before };
  }

  showDropMark(target) {
    for (const element of this.root.querySelectorAll(".w2w-drop, .w2w-drop-before, .w2w-drop-after")) {
      element.classList.remove("w2w-drop", "w2w-drop-before", "w2w-drop-after");
    }
    if (!target) return;
    const region = this.root.querySelector(`.w2w-home-region[data-region="${target.region}"]`);
    region.classList.add("w2w-drop");
    const blocks = region.querySelectorAll(".w2w-home-block");
    if (blocks[target.index]) blocks[target.index].classList.add("w2w-drop-before");
    else blocks[blocks.length - 1]?.classList.add("w2w-drop-after");
  }

  drop(target) {
    const { id, type } = this.drag;
    this.drag = null;
    if (type) return this.add(type, target);
    moveBlock(this.layout, this.locate(id), target);
    this.custom = true;
    this.render(`[data-id="${id}"] [data-act="edit"]`);
  }
}
