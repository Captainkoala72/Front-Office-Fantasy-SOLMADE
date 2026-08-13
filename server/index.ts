import "dotenv/config";
import express, { type Express } from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApiRouter } from "./router.js";

export { MODEL_CATALOG, API_KEY_ENV } from "./catalog.js";
export { buildCanonicalContext } from "./context.js";
export { createApiRouter } from "./router.js";
export { parseSse } from "./sse.js";
export { validateChatRequest, validateRosterExtractRequest } from "./validation.js";

export function createApp(options: { staticDir?: string } = {}): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use("/api", createApiRouter());

  const staticDir = options.staticDir ? resolve(options.staticDir) : resolve(process.cwd(), "dist");
  if (existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get("/{*splat}", (request, response, next) => {
      if (request.path.startsWith("/api/")) return next();
      response.sendFile(resolve(staticDir, "index.html"), (error) => {
        if (error) next(error);
      });
    });
  }
  return app;
}

async function createDevelopmentApp(): Promise<Express> {
  const app = express();
  app.disable("x-powered-by");
  app.use("/api", createApiRouter());
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
  return app;
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const portValue = Number(process.env.PORT ?? 3000);
  const port = Number.isInteger(portValue) && portValue > 0 && portValue < 65_536 ? portValue : 3000;
  const isDevelopment = process.argv.includes("--dev");
  const app = isDevelopment ? await createDevelopmentApp() : createApp();
  app.listen(port, () => {
    console.log(`Fantasy football AI hub listening on http://localhost:${port}`);
  });
}
