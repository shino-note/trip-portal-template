// Local demo server: runs the SAME fetch handler as the Cloudflare Worker
// (src/worker.ts) on plain node:http, backed by the local adapter.
//   npm run demo   ->  http://localhost:8787
// Startup always reseeds the fictional sample data (idempotent clean state).
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { LocalStore } from "./local-store.ts";
import { createApp, type StaticAssets } from "./worker.ts";
import { seed } from "./seed.ts";
import type { TripConfig } from "./types.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(root, "config", "trip.json"), "utf8")) as TripConfig;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".json": "application/json; charset=utf-8",
};

function loadAssets(): StaticAssets {
  // Serve everything under static/ recursively, mirroring how Workers
  // Assets serves the same directory in production (e.g. static/assets/
  // hero.png is available at /assets/hero.png in BOTH runtimes).
  const assets: StaticAssets = {};
  const staticDir = join(root, "static");
  const walk = (dir: string, prefix: string): void => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, f.name);
      if (f.isDirectory()) walk(p, `${prefix}/${f.name}`);
      else assets[`${prefix}/${f.name}`] = { bytes: new Uint8Array(readFileSync(p)), content_type: MIME[extname(f.name)] ?? "application/octet-stream" };
    }
  };
  walk(staticDir, "");
  return assets;
}

const dataDir = join(root, ".demo-data");
const store = new LocalStore(dataDir);
await seed(store, config);

const app = createApp(store, config, loadAssets());
const port = Number(process.env.PORT ?? 8787);

createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    const request = new Request(`http://localhost:${port}${req.url ?? "/"}`, {
      method: req.method, headers: req.headers as HeadersInit,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });
    const response = await app.fetch(request);
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (err) {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: String(err) }));
  }
}).listen(port, () => {
  console.log(`Trip Portal demo running: http://localhost:${port}`);
  console.log(`Seeded from config/trip.json: ${config.trip.title} (${config.members.length} members). Ctrl+C to stop.`);
});
