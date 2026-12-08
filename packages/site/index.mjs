// @world2web/site -- the World2Web site as an Astro integration.
//
// A user's site repo holds only its content (written by the Foundry module)
// plus a few lines of config; every page, component and style lives in this
// package. Updating the site means bumping this package's version, which the
// Foundry module can do on Publish to Web -- no more copying template files
// into every user's repo, where they could never be updated.
//
// Plain .mjs rather than TypeScript: Astro loads integrations through Node
// directly, and Node refuses to strip types from files under node_modules.
// The .astro/.ts files under src/ are fine -- Vite compiles those.
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, posix, sep } from "node:path";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Overrides: a site can replace any file under this package's src/ by putting
// its own file at the same path under the site's src/ -- src/pages/index.astro
// replaces the homepage, src/components/WorldIndex.astro the world index,
// src/styles/tokens.css the theme tokens, and so on. Everything not
// overridden still comes from this package, so updates keep flowing to the
// rest of the site.
//
//  - Pages: a package page the site has its own copy of isn't injected, so
//    the site's file-based route serves that URL with no collision.
//  - Everything else: a Vite resolver sends relative imports from this
//    package's files to the site's copy when one exists. Relative imports
//    from the site's own src/ that the site doesn't have fall back to this
//    package, so a file copied out of here keeps working unchanged.
//  - Dev: adding or deleting an override restarts the dev server so it takes
//    effect at once; editing one hot-reloads like any other file.
// ---------------------------------------------------------------------------

/** Forward-slash paths, so Windows paths compare with Vite's module ids. */
const toPosix = (p) => p.split(sep).join("/");

/** This package's src/, ending in "/". */
const PACKAGE_SRC = toPosix(fileURLToPath(new URL("./src/", import.meta.url)));

/** The site's src/content.config.ts re-exports this package's, so it can't stand in for it. */
const NOT_OVERRIDABLE = new Set(["content.config.ts"]);

/** Extensions tried for an extensionless import ("../lib/posts"), in order. */
const IMPORT_EXTENSIONS = ["", ".ts", ".js", ".mjs", ".astro", "/index.ts", "/index.js"];

/** Every file a site can override, as paths relative to src/ ("components/WorldIndex.astro"). */
function overridableFiles() {
  const files = new Set();
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix + entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), `${rel}/`);
      else if (!NOT_OVERRIDABLE.has(rel)) files.add(rel);
    }
  };
  walk(fileURLToPath(new URL("./src/", import.meta.url)), "");
  return files;
}

/** The file an import of `base + rel` means, trying IMPORT_EXTENSIONS, or null. */
function findFile(base, rel) {
  for (const ext of IMPORT_EXTENSIONS) {
    const file = base + rel + ext;
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

/** Vite plugin routing relative imports between this package's src/ and the site's (see above). */
function overrideResolver(siteSrc, overridable) {
  return {
    name: "world2web:overrides",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer || !(source.startsWith("./") || source.startsWith("../"))) return null;
      const importerPath = toPosix(importer.split("?")[0]);
      const base = importerPath.startsWith(PACKAGE_SRC)
        ? PACKAGE_SRC
        : importerPath.startsWith(siteSrc)
          ? siteSrc
          : null;
      if (!base) return null;

      const queryAt = source.indexOf("?");
      const request = queryAt === -1 ? source : source.slice(0, queryAt);
      const query = queryAt === -1 ? "" : source.slice(queryAt);
      const target = posix.join(posix.dirname(importerPath), request);
      if (!target.startsWith(base)) return null;
      const rel = target.slice(base.length);

      const siteFile = findFile(siteSrc, rel);
      if (siteFile && overridable.has(siteFile.slice(siteSrc.length))) return siteFile + query;
      if (base === siteSrc && !siteFile) {
        const packageFile = findFile(PACKAGE_SRC, rel);
        if (packageFile) return packageFile + query;
      }
      return null;
    },
  };
}

/** Every page this package provides, as [URL pattern, file under src/pages/]. */
const ROUTES = [
  ["/", "index.astro"],
  ["/search", "search/index.astro"],
  ["/worlds", "worlds/index.astro"],
  ["/[world]/authors/[author]/[...page]", "[world]/authors/[author]/[...page].astro"],
  ["/[world]/tags/[tag]/[...page]", "[world]/tags/[tag]/[...page].astro"],
  ["/[world]/[section]", "[world]/[section]/index.astro"],
  ["/[world]/[section]/[...journal]", "[world]/[section]/[...journal].astro"],
  ["/[world]/[section]/[...journal]/[slug]", "[world]/[section]/[...journal]/[slug]/index.astro"],
];

function* htmlFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(full);
    else if (entry.name.endsWith(".html")) yield full;
  }
}

// Matches Layout.astro: pages that shouldn't be searchable (every listing
// page) render <body data-pagefind-ignore="">.
const IGNORED_BODY_RE = /<body\b[^>]*\bdata-pagefind-ignore\b/;

/**
 * Builds the Pagefind search index over the finished site. Skipped while the
 * site has no searchable pages (a brand-new site before its first publish):
 * Pagefind treats "nothing to index" as an error, which used to fail the very
 * first host build. Any other indexing error still fails the build.
 */
async function buildSearchIndex(siteDir, logger) {
  const hasSearchablePage = [...htmlFiles(siteDir)].some(
    (file) => !IGNORED_BODY_RE.test(readFileSync(file, "utf-8")),
  );
  if (!hasSearchablePage) {
    logger.info("No published posts yet -- skipping the search index.");
    return;
  }

  const pagefind = await import("pagefind");
  const { index, errors } = await pagefind.createIndex();
  if (!index) throw new Error(`Pagefind couldn't start: ${errors.join("; ")}`);
  try {
    const added = await index.addDirectory({ path: siteDir });
    if (added.errors.length) throw new Error(`Pagefind indexing failed: ${added.errors.join("; ")}`);
    const written = await index.writeFiles({ outputPath: join(siteDir, "pagefind") });
    if (written.errors.length) throw new Error(`Pagefind couldn't write its index: ${written.errors.join("; ")}`);
    logger.info("Search index built.");
  } finally {
    await pagefind.close();
  }
}

const PAGEFIND_CONTENT_TYPES = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
};

/**
 * Dev-server middleware serving the last build's search index at /pagefind/. Pagefind can only
 * index built HTML, so `astro dev` has no index of its own; after an `astro build`, this lets
 * search work in dev too, against the content as of that build. Everything else still hot-reloads
 * as usual. Without a build, /pagefind/ requests fall through and search shows nothing, as before.
 */
function servePagefindFromBuild(pagefindDir) {
  return (req, res, next) => {
    const url = (req.url ?? "").split("?")[0];
    if (!url.startsWith("/pagefind/")) return next();
    const file = normalize(join(pagefindDir, decodeURIComponent(url.slice("/pagefind/".length))));
    // Stay inside the index directory, whatever the URL says.
    if (!file.startsWith(pagefindDir + sep) || !existsSync(file) || !statSync(file).isFile()) return next();
    res.setHeader("Content-Type", PAGEFIND_CONTENT_TYPES[extname(file)] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    createReadStream(file).pipe(res);
  };
}

/**
 * @param {object} [options] Reserved for future site options; none yet.
 * @returns {import("astro").AstroIntegration}
 */
export default function world2web(options = {}) {
  void options;
  let outDir;
  let siteSrc;
  const overridable = overridableFiles();
  // Astro restarts the dev server when a file passed to addWatchFile changes.
  // This one (inside node_modules, which Vite doesn't watch) is only ever
  // "changed" by the override watcher below, to restart on demand.
  const restartTrigger = fileURLToPath(import.meta.url);
  return {
    name: "@world2web/site",
    hooks: {
      "astro:config:done": ({ config }) => {
        outDir = fileURLToPath(config.outDir);
      },

      "astro:server:setup": ({ server, logger }) => {
        const pagefindDir = normalize(join(outDir, "pagefind"));
        server.middlewares.use(servePagefindFromBuild(pagefindDir));
        if (existsSync(pagefindDir)) {
          logger.info("Search uses the index from your last build. Rebuild to refresh it.");
        }

        // An override added or deleted changes which file a route or import
        // uses, which Vite only re-decides on a restart.
        const onOverrideAddedOrRemoved = (verb) => (file) => {
          const path = toPosix(file);
          if (!path.startsWith(siteSrc) || !overridable.has(path.slice(siteSrc.length))) return;
          logger.info(`Override src/${path.slice(siteSrc.length)} ${verb}; restarting.`);
          server.watcher.emit("change", restartTrigger);
        };
        server.watcher.on("add", onOverrideAddedOrRemoved("added"));
        server.watcher.on("unlink", onOverrideAddedOrRemoved("removed"));
      },

      "astro:config:setup": ({ config, injectRoute, updateConfig, addWatchFile, logger }) => {
        // config.srcDir: src/ unless the site's Astro config moves it.
        siteSrc = toPosix(fileURLToPath(config.srcDir));
        addWatchFile(restartTrigger);

        for (const [pattern, file] of ROUTES) {
          if (existsSync(`${siteSrc}pages/${file}`)) {
            logger.info(`Using the site's src/pages/${file} for ${pattern}.`);
            continue;
          }
          injectRoute({ pattern, entrypoint: new URL(`./src/pages/${file}`, import.meta.url) });
        }
        const overridden = [...overridable].filter((rel) => !rel.startsWith("pages/") && existsSync(siteSrc + rel));
        for (const rel of overridden) logger.info(`Using the site's src/${rel}.`);

        // The user's content/ folder, resolved against their project root.
        // Baked in at build time (Vite `define`) because neither
        // process.cwd() nor a bundled module's own import.meta.url reliably
        // points at the project at runtime -- see src/lib/config.ts.
        const contentDir = fileURLToPath(new URL("./content/", config.root));
        updateConfig({
          vite: {
            define: { __WORLD2WEB_CONTENT_DIR__: JSON.stringify(contentDir) },
            plugins: [overrideResolver(siteSrc, overridable)],
          },
        });
      },

      "astro:build:done": async ({ dir, logger }) => {
        const siteDir = fileURLToPath(dir);
        if (!existsSync(siteDir)) return;
        await buildSearchIndex(siteDir, logger);
      },
    },
  };
}
