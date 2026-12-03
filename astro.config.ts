import netlify from "@astrojs/netlify";
import { defineConfig } from "astro/config";

export default defineConfig({
  output: "server",
  devToolbar: { enabled: false },
  adapter: netlify({
    imageCDN: false,
    cacheOnDemandPages: false,
  }),
  session: false,
  vite: {
    build: {
      sourcemap: false,
    },
  },
});
