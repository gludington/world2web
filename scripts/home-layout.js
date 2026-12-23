/**
 * The home page layout: the data model behind the Home Page editor (home-builder.js) and what
 * Publish to Web writes to the world's world-config.json. Pure functions only -- no Foundry
 * globals, no DOM.
 *
 * A layout is `{ template, regions }`. The template decides the columns; each region holds an
 * ordered list of blocks. "top" and "bottom" span the full width and exist in every template.
 *
 *   { template: "sidebar-right",
 *     regions: { top: [], main: [{ type: "recent", count: 5 }], side: [{ type: "tags" }], bottom: [] } }
 *
 * The site package validates the same shape again when it builds (packages/site/src/lib/
 * home-layout.ts). Keep the two in sync by hand: a block type or template needs both halves.
 */

/** Every template's column regions, in the order they appear on screen. */
export const HOME_TEMPLATES = {
  "sidebar-right": ["main", "side"],
  "sidebar-left": ["side", "main"],
  halves: ["main", "side"],
  thirds: ["main", "side", "extra"],
  single: ["main"],
};

export const DEFAULT_TEMPLATE = "sidebar-right";

/** Most blocks kept on one home page. */
export const MAX_HOME_BLOCKS = 30;

/** Most posts one list block can be asked for. */
export const MAX_POST_COUNT = 50;

/**
 * Every block type and its fields, each with a default. `required` names the field a block is
 * useless without: the editor won't save it empty, and it's dropped on publish.
 */
export const HOME_BLOCKS = {
  recent: { icon: "fa-clock-rotate-left", fields: { title: "", count: 5, look: "list" } },
  journal: { icon: "fa-book-open", fields: { journal: "", title: "", count: 0, look: "list" }, required: "journal" },
  page: { icon: "fa-file-lines", fields: { page: "", showTitle: true }, required: "page" },
  text: { icon: "fa-align-left", fields: { title: "", text: "" }, required: "text" },
  image: { icon: "fa-image", fields: { src: "", alt: "", href: "" }, required: "src" },
  browse: { icon: "fa-folder-tree", fields: { title: "" } },
  authors: { icon: "fa-users", fields: { title: "" } },
  tags: { icon: "fa-tags", fields: { title: "" } },
  links: { icon: "fa-link", fields: { title: "" } },
};

/**
 * @param {string} template
 * @returns {string[]} The template's regions, top to bottom and left to right.
 */
export function regionsOf(template) {
  return ["top", ...(HOME_TEMPLATES[template] ?? HOME_TEMPLATES[DEFAULT_TEMPLATE]), "bottom"];
}

/**
 * Whether a link is safe to put on the site: an http(s) address, or a path on the site itself.
 *
 * @param {string} href
 * @returns {boolean}
 */
export function isSafeHref(href) {
  // Browsers read "/\host" as "//host", so a backslash isn't a path on this site either.
  if (/^\/(?![/\\])/.test(href)) return true;
  try {
    return ["http:", "https:"].includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

/**
 * One block reduced to the fields its type has, each the right kind of value.
 *
 * @param {unknown} block
 * @returns {object|null} `null` for an unknown type.
 */
function cleanBlock(block) {
  if (!block || typeof block !== "object" || !Object.hasOwn(HOME_BLOCKS, block.type)) return null;
  const clean = { type: block.type };
  for (const [field, fallback] of Object.entries(HOME_BLOCKS[block.type].fields)) {
    const value = block[field] ?? fallback;
    if (typeof fallback === "boolean") clean[field] = !!value;
    else if (typeof fallback === "number") {
      const count = Math.floor(Number(value));
      clean[field] = count > 0 ? Math.min(count, MAX_POST_COUNT) : fallback;
    } else clean[field] = String(value).trim();
  }
  if ("look" in clean && clean.look !== "cards") clean.look = "list";
  return clean;
}

/**
 * What's wrong with a block, if anything.
 *
 * @param {object} block
 * @returns {"incomplete"|"badLink"|null}
 */
export function blockProblem(block) {
  const { required } = HOME_BLOCKS[block.type];
  if (required && !String(block[required] ?? "").trim()) return "incomplete";
  if (block.type === "image" && block.href?.trim() && !isSafeHref(block.href.trim())) return "badLink";
  return null;
}

/**
 * A stored layout, cleaned up for the editor. Blocks in a column the template doesn't have move to
 * its last column, so changing template never loses any.
 *
 * @param {unknown} value
 * @returns {{template: string, regions: Record<string, object[]>}|null} `null` when `value` isn't
 *   a layout, which means the standard home page.
 */
export function cleanHomeLayout(value) {
  if (!value || typeof value !== "object" || !value.regions || typeof value.regions !== "object") return null;
  const template = Object.hasOwn(HOME_TEMPLATES, value.template) ? value.template : DEFAULT_TEMPLATE;
  const regions = Object.fromEntries(regionsOf(template).map((region) => [region, []]));
  // On screen "side" can come before "main"; leftovers go after both, in the secondary column.
  const overflow = regions.side ?? regions.main;
  let total = 0;
  for (const region of ["top", "main", "side", "extra", "bottom"]) {
    const blocks = Array.isArray(value.regions[region]) ? value.regions[region] : [];
    for (const block of blocks) {
      const clean = cleanBlock(block);
      if (!clean || total >= MAX_HOME_BLOCKS) continue;
      (regions[region] ?? overflow).push(clean);
      total += 1;
    }
  }
  return { template, regions };
}

/**
 * The stored layout as the site gets it: {@link cleanHomeLayout} without unusable blocks, and with
 * image paths made absolute so assets.js can fetch them.
 *
 * @param {unknown} value
 * @param {(src: string) => string} [resolveImage]
 * @returns {object|null} `null` for the standard home page, including when nothing usable is left.
 */
export function publishableHomeLayout(value, resolveImage = (src) => src) {
  const layout = cleanHomeLayout(value);
  if (!layout) return null;
  let total = 0;
  for (const [region, blocks] of Object.entries(layout.regions)) {
    layout.regions[region] = blocks
      .filter((block) => !blockProblem(block))
      .map((block) => (block.type === "image" ? { ...block, src: resolveImage(block.src) } : block));
    total += layout.regions[region].length;
  }
  return total ? layout : null;
}

/**
 * The standard home page as a layout: where the editor starts. Matches what the site shows when
 * there's no layout (standardHomeLayout in packages/site/src/lib/home-layout.ts).
 *
 * @param {{uuid: string, mode: "above"|"replace"}|null} [featured] A journal to put on it, as the
 *   Homepage choice in Publishing Settings did before 0.26.0 (see main.js's migrateHomepageChoice()).
 * @returns {{template: string, regions: Record<string, object[]>}}
 */
export function standardHomeLayout(featured = null) {
  const main = [];
  if (featured) main.push({ type: "journal", journal: featured.uuid, count: featured.mode === "above" ? 10 : 0 });
  if (featured?.mode !== "replace") main.push({ type: "recent" });
  return cleanHomeLayout({
    template: DEFAULT_TEMPLATE,
    regions: { main, side: [{ type: "browse" }, { type: "authors" }, { type: "tags" }] },
  });
}

/**
 * Puts one journal first: a Journal block takes the place of the main column's Recent Posts, or
 * goes at the top of the column if there isn't one. Mutates `layout`.
 *
 * @param {object} layout
 * @returns {object} The new block, still needing its journal.
 */
export function featureJournal(layout) {
  const { main } = layout.regions;
  const recent = main.findIndex((block) => block.type === "recent");
  const block = { type: "journal", ...HOME_BLOCKS.journal.fields };
  main.splice(Math.max(recent, 0), recent === -1 ? 0 : 1, block);
  return block;
}

/**
 * Moves the block at `from` so it sits at `to.index` of `to.region`, counting positions as they
 * were before the move (which is what a drop position on screen means). Mutates `layout`.
 *
 * @param {object} layout
 * @param {{region: string, index: number}} from
 * @param {{region: string, index: number}} to
 * @returns {void}
 */
export function moveBlock(layout, from, to) {
  const [block] = layout.regions[from.region].splice(from.index, 1);
  if (!block) return;
  const shifted = from.region === to.region && from.index < to.index ? 1 : 0;
  layout.regions[to.region].splice(to.index - shifted, 0, block);
}

/**
 * Where the up/down buttons send a block: one place along, continuing into the neighbouring region
 * at either end, so they reach everywhere dragging does.
 *
 * @param {object} layout
 * @param {{region: string, index: number}} from
 * @param {-1|1} direction
 * @returns {{region: string, index: number}|null} A {@link moveBlock} target; `null` at the ends.
 */
export function stepTarget(layout, from, direction) {
  const { region, index } = from;
  if (direction < 0 && index > 0) return { region, index: index - 1 };
  if (direction > 0 && index < layout.regions[region].length - 1) return { region, index: index + 2 };
  const order = regionsOf(layout.template);
  const next = order[order.indexOf(region) + direction];
  if (!next) return null;
  return { region: next, index: direction < 0 ? layout.regions[next].length : 0 };
}
