import { readWorldConfig } from "./config";

// A world's home page layout: what the Home Page editor in the Foundry module
// saves, from content/worlds/<world>/world-config.json. The module's
// scripts/home-layout.js defines the same shape and has already cleaned it;
// this checks it again, since the file can be edited by hand, and a site can
// be older or newer than the module that wrote it. Keep the two in sync: a
// new block type or template needs both halves.

/** Column regions per template. "top" and "bottom" (full width) are in all of them. */
const TEMPLATES = {
  "sidebar-right": ["main", "side"],
  "sidebar-left": ["main", "side"],
  halves: ["main", "side"],
  thirds: ["main", "side", "extra"],
  single: ["main"],
} as const;

export type HomeTemplate = keyof typeof TEMPLATES;
export type HomeColumn = "main" | "side" | "extra";
export type PanelLook = "list" | "cards";

export type HomeBlock =
  | { type: "recent"; title: string; count: number; look: PanelLook }
  | { type: "journal"; journal: string; title: string; count: number; look: PanelLook }
  | { type: "page"; page: string; showTitle: boolean }
  | { type: "text"; title: string; text: string }
  | { type: "image"; src: string; alt: string; href: string }
  | { type: "browse" | "authors" | "tags" | "links"; title: string };

export interface HomeLayout {
  template: HomeTemplate;
  top: HomeBlock[];
  columns: { name: HomeColumn; blocks: HomeBlock[] }[];
  bottom: HomeBlock[];
}

const DEFAULT_RECENT_COUNT = 5;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const count = (value: unknown, fallback: number): number =>
  typeof value === "number" && value >= 1 ? Math.floor(value) : fallback;

/** `value` if it's an http(s) address or a path on this site, otherwise "". */
function safeUrl(value: unknown): string {
  const url = text(value);
  // "//host" and "/\host" are other sites, not paths on this one.
  if (/^\/(?![/\\])/.test(url)) return url;
  try {
    return ["http:", "https:"].includes(new URL(url).protocol) ? url : "";
  } catch {
    return "";
  }
}

/** One block with every field present, or [] if it's unusable or a type this version doesn't know. */
function readBlock(raw: any): HomeBlock[] {
  const title = text(raw?.title);
  const look: PanelLook = raw?.look === "cards" ? "cards" : "list";
  switch (raw?.type) {
    case "recent":
      return [{ type: "recent", title, count: count(raw.count, DEFAULT_RECENT_COUNT), look }];
    case "journal":
      return [{ type: "journal", journal: text(raw.journal), title, count: count(raw.count, 0), look }];
    case "page":
      return [{ type: "page", page: text(raw.page), showTitle: raw.showTitle !== false }];
    case "text":
      return [{ type: "text", title, text: text(raw.text) }];
    case "image": {
      const src = safeUrl(raw.src);
      return src ? [{ type: "image", src, alt: text(raw.alt), href: safeUrl(raw.href) }] : [];
    }
    case "browse":
    case "authors":
    case "tags":
    case "links":
      return [{ type: raw.type, title }];
    default:
      return [];
  }
}

const readBlocks = (raw: unknown): HomeBlock[] => (Array.isArray(raw) ? raw.flatMap(readBlock) : []);

/** The layout arranged for `world` in Foundry, or null for the standard home page. */
export function getHomeLayout(world: string): HomeLayout | null {
  const raw = readWorldConfig(world)?.homeLayout as any;
  if (!raw || typeof raw !== "object" || !raw.regions || typeof raw.regions !== "object") return null;
  const template: HomeTemplate = Object.hasOwn(TEMPLATES, raw.template) ? raw.template : "sidebar-right";
  const layout: HomeLayout = {
    template,
    top: readBlocks(raw.regions.top),
    // A column with nothing in it isn't kept, so it leaves no gap.
    columns: TEMPLATES[template]
      .map((name) => ({ name, blocks: readBlocks(raw.regions[name]) }))
      .filter(({ blocks }) => blocks.length > 0),
    bottom: readBlocks(raw.regions.bottom),
  };
  return layout.top.length || layout.columns.length || layout.bottom.length ? layout : null;
}

/** Whether `world`'s layout shows its Homepage Links in a block, so the footer shouldn't repeat them. */
export function homeShowsLinks(world: string): boolean {
  const layout = getHomeLayout(world);
  if (!layout) return false;
  return [layout.top, layout.bottom, ...layout.columns.map(({ blocks }) => blocks)]
    .flat()
    .some((block) => block.type === "links");
}

/** The home page when nothing has been arranged. `featured` is the journal whose Publishing
 * Settings put it on the home page: "above" Recent Posts (its first 10 posts, so a long journal
 * doesn't push everything else far down), or "replace" (all of it, since then the journal *is*
 * the home page). The module's standardHomeLayout() starts its editor from the same thing. */
export function standardHomeLayout(featured: { journal: string; mode: "above" | "replace" } | null): HomeLayout {
  const main: HomeBlock[] = [];
  if (featured) {
    main.push({
      type: "journal",
      journal: featured.journal,
      title: "",
      count: featured.mode === "above" ? 10 : 0,
      look: "list",
    });
  }
  if (featured?.mode !== "replace") {
    main.push({ type: "recent", title: "", count: DEFAULT_RECENT_COUNT, look: "list" });
  }
  return {
    template: "sidebar-right",
    top: [],
    columns: [
      { name: "main", blocks: main },
      {
        name: "side",
        blocks: [
          { type: "browse", title: "" },
          { type: "authors", title: "" },
          { type: "tags", title: "" },
        ],
      },
    ],
    bottom: [],
  };
}
