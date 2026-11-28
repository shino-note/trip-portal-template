#!/usr/bin/env node
// Idempotent setup helper: validates the config, checks local prerequisites,
// and prints the exact next steps. It never touches your Cloudflare account
// and never writes secrets anywhere.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (cmd, args) => {
  try { return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); }
  catch { return null; }
};

console.log("== Trip Portal Template setup ==\n");

// 1. Config validation (always safe to re-run)
const v = run(process.execPath, [join(root, "scripts", "validate-config.mjs")]);
console.log(v ? v : "config validation FAILED — fix config/trip.json first (see errors above via: npm run validate)");

// 2. Node version (package.json engines: >=22.18; 24 recommended)
const [nMajor, nMinor] = process.versions.node.split(".").map(Number);
const nodeOk = nMajor > 22 || (nMajor === 22 && nMinor >= 18);
const nodeNote = !nodeOk
  ? "(TOO OLD — install Node 22.18+, 24 recommended)"
  : nMajor >= 24 ? "(OK)" : "(OK — 22.18+; Node 24 recommended)";
console.log(`\nNode: ${process.version} ${nodeNote}`);

// 3. Wrangler presence (production only; the demo does not need it).
// --no-install: only report wrangler if it is already available locally;
// never download it silently (that can hang on slow networks).
const wrangler = run("npx", ["--no-install", "wrangler", "--version"]);
console.log(wrangler ? `wrangler: ${wrangler}` : "wrangler: not installed locally yet (only needed for production deploy)");

console.log(`
Next steps:
  Local demo (no accounts, no secrets):
    npm run demo            -> http://localhost:8787

  Production (Cloudflare): follow AGENT_SETUP.md from Step 1.
  wrangler.toml present: ${existsSync(join(root, "wrangler.toml")) ? "yes" : "no — copy wrangler.toml.example to wrangler.toml and fill in the bindings"}`);
