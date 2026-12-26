# World2Web

**Publish your Foundry VTT journals to a website**, so your players can read lore, quest notes and
session recaps any time, even when your Foundry server is offline.

- **You choose what goes public.** Nothing is published until you mark a journal as publishable
  and publish its pages one at a time. Passages marked as Secret stay out of the website until you
  reveal them, just as in Foundry.
- **Players can post too.** Session notes appear under each player's character name and portrait.
- **One click to update.** Write in Foundry, click **Publish to Web**, and your site updates a few
  minutes later.
- **Free to run, and yours.** Your content lives in your own GitHub repository and is served by a
  free hosting provider (Cloudflare, Netlify or Vercel). No World2Web server ever sees it.

**See it live:** the [World2Web documentation site](https://world2web.loodingdongs.com) is itself
a Foundry journal, published with World2Web's default settings.

![The Publish to Web button in Foundry's Journals sidebar](assets/publishtoweb.webp)

## Requirements

- Foundry VTT v13 or v14
- A free [GitHub](https://github.com/) account
- A free account at [Cloudflare](https://www.cloudflare.com/), [Netlify](https://www.netlify.com/)
  or [Vercel](https://vercel.com/) (or any host that serves plain HTML)

## Install

In Foundry's setup screen, go to **Add-on Modules → Install Module**, paste this manifest URL, and
click **Install**:

```
https://github.com/gludington/world2web/releases/latest/download/module.json
```

Then enable **World2Web** in your world under **Game Settings → Manage Modules**.

## Getting started

The full illustrated guide ships inside Foundry as the **World2Web Documentation** compendium, and
is also online at [world2web.loodingdongs.com](https://world2web.loodingdongs.com). In short:

1. **Set up your site** (about 10 minutes, once). In **Configure Settings → World2Web**, click
   **Setup Wizard**. It walks you through creating your site at your chosen host, creating a
   GitHub token, and connecting Foundry to it. It checks the connection before saving.
2. **Choose a journal.** Click the new gear icon in any journal's header and check **Publish this
   journal to the web**. You can also set its author, tags and where it appears on the site.
3. **Publish pages.** Click a page's publish control in the journal's page list.
4. **Click Publish to Web** at the top of the Journals sidebar. Your site rebuilds with the new
   posts a few minutes later.

### Arranging your home page

In the module settings, **Home Page → Arrange Home Page** lets you choose what your world's home
page shows and where. Pick a layout (a sidebar on either side, two or three equal columns, or one
column), then add blocks and drag them into place: recent posts, one journal's posts, a page's full
text, a short message, an image, or the Browse, Authors, Tags and Links lists. **Back to Standard**
undoes it all. The change goes live with your next **Publish to Web**.

### Timelines

Add a page to a journal and choose the **Timeline** type for a page of dated events that sort
themselves, with "3 Days Ago" kept up to date, moon phases, and tags on each event. Older dates can
be grouped into weeks, moons and years as time passes. A timeline you've
already written as headings and bullets can be imported: right-click it and choose **Make a Timeline**. On your site, visitors can filter it
by tag.

### Letting players publish

Turn on **Allow Player Self-Publish** in the module settings. Players can then publish journals
they own, and their posts appear under their character's name and portrait.

## What your site includes

A chronological list of posts on the homepage, a page per journal, per-author and per-tag archives,
a home page you can arrange yourself, sections that follow your Foundry folder structure, full-text search, links between posts (Foundry
`@UUID` links become real links), a choice of built-in themes, and optional homepage links (a
Discord invite, a wiki) set in the module settings.

## How your site stays up to date

Your site's GitHub repository holds only your content and a few lines of configuration. The
site's pages, styles and search come from the
[`@world2web/site`](https://www.npmjs.com/package/@world2web/site) package, released together
with this module under the same version number. Each **Publish to Web** sets your site to the
package version matching your installed module, so updating World2Web in Foundry also updates
your site. To stop that, turn off **Keep Site Up to Date** in the module settings.

## Customizing your site (advanced)

Most people never need this. Site name, theme and URL layout are all module settings in Foundry.

- **Preview locally before publishing.** Turn on **Enable Dev Mode** in the module settings to get
  a **Dev Sync** button. It downloads what would be published as a JSON file. In a local clone of
  your site repo, `npx world2web-ingest <file>` turns it into content, and `npm run dev` shows the
  result. No GitHub involved.
- **Add to the site without taking it over.** Two spots are left empty for your site to fill, and
  the rest of the site keeps updating as usual. Put a file at the same path in your site repo's
  `src/` folder:
  - `src/components/PostExtras.astro` is shown on every post, under its title, author and tags,
    and is included in search. It gets the post as `Astro.props.post`.
  - `src/lib/browse.ts` changes the Browse list on a world's page. Export
    `customizeBrowse(world, items)` and return the entries to show, for example to add a link to
    a page of your own:

    ```ts
    import type { BrowseItem } from "@world2web/site/browse";

    export async function customizeBrowse(world: string, items: BrowseItem[]): Promise<BrowseItem[]> {
      return [...items, { title: "Sessions", href: `/${world}/sessions/` }];
    }
    ```

  Pages of your own go in `src/pages/` as in any Astro site, and can use the site's layout and
  helpers through the same relative imports the site's own pages use (`../layouts/Layout.astro`,
  `../lib/posts`). The build log names each file of yours it uses, and `npm run dev` picks up a file
  added or removed without a restart.
- **Replace any part of the site.** The same works for any file in
  [`packages/site/src`](https://github.com/gludington/world2web/tree/main/packages/site/src): a
  file of yours at the same path replaces it, so `src/pages/index.astro` replaces the homepage.
  A replaced file no longer gets updates, so prefer the two spots above where they're enough. Your
  editor may flag the copy's imports of files you didn't copy; they still work when the site
  builds.
- **Take over the site's code.** Copy the source of
  [`packages/site`](https://github.com/gludington/world2web/tree/main/packages/site) into your
  site repo and turn off **Keep Site Up to Date**. From then on the site's code is yours to change,
  and updating it is up to you. World2Web keeps writing only `content/` (your posts) and
  `public/assets/` (their images).

You need some familiarity with Git, Node.js and Astro for any of these.

## Security note

The GitHub token is stored in your world's settings, and Foundry sends world settings to every
connected user, so a determined player could read it from their browser. That's why it matters to
create it as the Setup Wizard suggests: a fine-grained token with access to **only your site's
repository** and **Contents: Read and write**, so the most anyone could ever do with it is change
that one site (and git history lets you undo that). Don't reuse a broader token here.

## Support

Found a bug or have a question? [Open an issue](https://github.com/gludington/world2web/issues).

Contributors: see [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow and releases, and
[DEVELOPMENT.md](DEVELOPMENT.md) for architecture and the data format.
