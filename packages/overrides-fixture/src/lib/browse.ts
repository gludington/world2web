// Override of the package's lib/browse.ts: adds one entry to the Browse panel.
import type { BrowseItem } from "@world2web/site/browse";

export async function customizeBrowse(world: string, items: BrowseItem[]): Promise<BrowseItem[]> {
  return [...items, { title: "Fixture Sessions", href: `/${world}/fixture-sessions/` }];
}
