#!/usr/bin/env node
// Hand-rolled config validator (Node built-ins only, no dependencies).
// Checks config/trip.json against the required shape described by
// config/trip.schema.json (this script is the executable subset of it).
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const configPath = join(root, "config", "trip.json");
const errors = [];
const err = (m) => errors.push(m);
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v.length > 0;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isBool = (v) => typeof v === "boolean";

let cfg;
try {
  cfg = JSON.parse(readFileSync(configPath, "utf8"));
} catch (e) {
  console.error(`config validation FAILED: cannot parse ${configPath}: ${e.message}`);
  process.exit(1);
}

if (!isObj(cfg)) err("root must be an object");
if (isObj(cfg?.trip)) {
  for (const k of ["title", "subtitle", "destination", "timezone"]) if (!isStr(cfg.trip[k])) err(`trip.${k} must be a non-empty string`);
  if (!isObj(cfg.trip.dates) || !isStr(cfg.trip.dates.start) || !isStr(cfg.trip.dates.end)) err("trip.dates.start / trip.dates.end are required");
} else err("trip is required");

if (isObj(cfg?.currency)) {
  for (const side of ["home", "local"]) {
    const m = cfg.currency[side];
    if (!isObj(m) || !isStr(m.code) || !isStr(m.symbol) || !Number.isInteger(m.decimals) || m.decimals < 0) err(`currency.${side} needs {code, symbol, decimals>=0}`);
  }
  if (!isNum(cfg.currency.fx_rate_to_home) || cfg.currency.fx_rate_to_home <= 0) err("currency.fx_rate_to_home must be a positive number");
  if (cfg.currency.settlement_rounding !== undefined && (!isNum(cfg.currency.settlement_rounding) || cfg.currency.settlement_rounding < 1)) err("currency.settlement_rounding must be a number >= 1");
} else err("currency is required");

if (Array.isArray(cfg?.members) && cfg.members.length > 0) {
  const ids = new Set();
  cfg.members.forEach((m, i) => {
    if (!isObj(m) || !isStr(m.id) || !isStr(m.name)) err(`members[${i}] needs {id, name}`);
    else if (ids.has(m.id)) err(`duplicate member id: ${m.id}`); else ids.add(m.id);
  });
} else err("members must be a non-empty array");

if (isObj(cfg?.features)) {
  for (const k of ["settlement", "payment_tracking", "packing", "itinerary", "map", "llm_chat"]) if (!isBool(cfg.features[k])) err(`features.${k} must be a boolean`);
} else err("features is required");

if (!isObj(cfg?.chat) || !isStr(cfg.chat.byok_provider) || !isBool(cfg.chat.default_enabled)) err("chat needs {byok_provider, default_enabled:boolean}");

if (cfg?.design !== undefined) {
  if (!isObj(cfg.design)) err("design must be an object");
  else {
    if (cfg.design.accent !== undefined && !/^#[0-9a-fA-F]{6}$/.test(cfg.design.accent)) err("design.accent must be a hex color like #d9534f");
    if (cfg.design.hero_image_url !== undefined && typeof cfg.design.hero_image_url !== "string") err("design.hero_image_url must be a string");
    if (cfg.design.expense_example !== undefined && !isStr(cfg.design.expense_example)) err("design.expense_example must be a non-empty string");
  }
}

if (cfg?.packing !== undefined) {
  if (!Array.isArray(cfg.packing)) err("packing must be an array");
  else cfg.packing.forEach((c, i) => {
    if (!isObj(c) || !isStr(c.category) || !Array.isArray(c.items) || c.items.some((x) => !isStr(x))) err(`packing[${i}] needs {category, items: string[]}`);
  });
}
if (cfg?.missions !== undefined) {
  if (!Array.isArray(cfg.missions)) err("missions must be an array");
  else cfg.missions.forEach((m, i) => { if (!isObj(m) || !isStr(m.title)) err(`missions[${i}] needs {title}`); });
}

if (errors.length) {
  console.error("config validation FAILED:");
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}
console.log(`config OK: ${configPath}`);
console.log(`  trip: ${cfg.trip.title} (${cfg.trip.destination}, ${cfg.trip.dates.start}..${cfg.trip.dates.end})`);
console.log(`  members: ${cfg.members.length}, currency: ${cfg.currency.local.code} -> ${cfg.currency.home.code} @ ${cfg.currency.fx_rate_to_home}`);
