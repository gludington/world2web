// The world page's Browse panel, as a site can adjust it with its own
// override (src/lib/browse.ts in the site repo). Here it returns the panel's
// entries unchanged.
//
// A site's copy can add entries (a link to a page of its own, say), reorder
// them or drop some, while the world page itself stays in this package and
// keeps getting updates.
//
// Example, in a site repo:
//   import type { BrowseItem } from "@world2web/site/browse";
//   export async function customizeBrowse(world: string, items: BrowseItem[]) {
//     return [...items, { title: "Sessions", href: `/${world}/sessions/` }];
//   }

/** One entry in the Browse panel. */
export interface BrowseItem {
  title: string;
  href: string;
  /** "section" shows a "Section" label under the title. */
  metaType?: "section" | "journal" | "post";
  /** Small labels under the title. */
  subLabels?: string[];
}

/** The Browse panel's entries for `world`, given the ones World2Web would show. */
export async function customizeBrowse(world: string, items: BrowseItem[]): Promise<BrowseItem[]> {
  void world;
  return items;
}
