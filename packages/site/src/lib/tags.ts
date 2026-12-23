import type { CollectionEntry } from "astro:content";

// Matches the slugify() in foundry-module/scripts/render.js and
// scripts/ingest.js, but tags aren't pre-slugged in frontmatter (unlike
// journalSlug/authorSlug) since they're a freeform, editable list -- slugify
// on the site side instead, at both the link-out (post page) and
// link-target (tag archive's getStaticPaths) ends, so they always agree.
export function slugifyTag(tag: string): string {
  const slug = tag
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "tag";
}

export interface PostTag {
  slug: string;
  name: string;
  /** Whether the post itself has the tag, rather than only events in it. */
  onPost: boolean;
  /** Events with the tag, on a timeline page, each with its date. */
  events: { id: string; html: string; dateLabel: string }[];
}

/** Every tag used in a post: its own, and on a timeline page its events' too. Each tag once. */
export function tagsInPost(post: CollectionEntry<"posts">): PostTag[] {
  const tags = new Map<string, PostTag>();
  const get = (name: string) => {
    const slug = slugifyTag(name);
    if (!tags.has(slug)) tags.set(slug, { slug, name, onPost: false, events: [] });
    return tags.get(slug)!;
  };
  for (const name of post.data.tags) get(name).onPost = true;
  for (const date of post.data.timeline?.eras.flatMap((era) => era.dates) ?? []) {
    for (const { id, html, tags: names } of date.events) {
      for (const tag of new Set(names.map(get))) tag.events.push({ id, html, dateLabel: date.label });
    }
  }
  return [...tags.values()];
}

/** How many things a tag is on: the post counts as one, and so does each event. */
export function tagCount({ onPost, events }: PostTag): number {
  return Number(onPost) + events.length;
}
