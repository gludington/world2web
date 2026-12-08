// A test site for @world2web/site's overrides; see test.mjs.
import { defineConfig } from "astro/config";
import world2web from "@world2web/site";

export default defineConfig({
  output: "static",
  integrations: [world2web()],
});
