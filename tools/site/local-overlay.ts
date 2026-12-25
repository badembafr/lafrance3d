import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** Development only: a file of `local/public/` stands in for the same one of `public/`, on this machine. The build never reads it. */
export function localOverlay(): Plugin {
  const root = path.resolve("local/public");
  return {
    name: "local-overlay",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = path.join(root, decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname));
        if (!file.startsWith(root + path.sep) || !existsSync(file) || !statSync(file).isFile()) return next();
        createReadStream(file).pipe(response);
      });
    },
  };
}
