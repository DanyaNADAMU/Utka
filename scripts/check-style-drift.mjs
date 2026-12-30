#!/usr/bin/env node
// Style-drift gate for the web panel.
//
// The token file exists so a colour decision is made once. This script keeps that
// true after the first busy day: application code may use semantic classes only,
// and any Tailwind palette class, hex literal or rgb() outside the copied token
// file fails the build.
//
// Two modes while the panel is migrated: `report` (default) prints the remaining
// literals and exits 0, `--enforce` fails on them. The report exists only until
// the sweep lands; it is not a permanent escape hatch.
//
// Usage:
//   node scripts/check-style-drift.mjs             # report remaining literals
//   node scripts/check-style-drift.mjs --enforce   # fail on any literal

import { readdirSync, readFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const enforce = process.argv.includes("--enforce");

const PALETTE =
  /\b(?:bg|text|border|ring|outline|from|via|to|fill|stroke|shadow|divide|placeholder|accent|caret|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;
// `&#039;` is an escape, not a colour.
const HEX = /(?<!&)#[0-9a-fA-F]{3,8}\b/;
const RGB = /\brgba?\(/;

const SOURCE = /\.(tsx?|jsx?|css)$/;
const SKIP = [
  /^src\/app\/styles\/tokens\.css$/,
  // Tests may assert on a class name on purpose (cn() precedence, for example).
  /^test\//,
  // The generated palette for the self-contained HTML surfaces: the value is
  // concrete there by design, and it is derived from tokens.css by
  // scripts/gen-sub-tokens.mjs, which the CI step verifies instead.
  /^src\/lib\/subTokens\.generated\.ts$/,
  // Vendored shadcn files this panel does not import. They are replaced by the
  // Design primitives when the panel adopts them, not restyled twice.
  /^src\/components\/ui\//,
  // Generated CLI bundle: an esbuild artifact of src/cli and src/lib, which
  // embeds a third-party QR renderer's default colours.
  /^bin\/utka\.js$/,
  /^\.next\//,
  /^node_modules\//,
];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === ".git" || entry === "public") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const hits = [];

for (const file of walk(root)) {
  const rel = relative(root, file).replaceAll("\\", "/");
  if (!SOURCE.test(rel) || SKIP.some((re) => re.test(rel))) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    // A test that asserts "no colour syntax here" has to name the syntax. The
    // marker is per-line on purpose: a file-wide escape would hide the next one.
    if (line.includes("design-gate: allow")) return;
    const where = `${rel}:${i + 1}`;
    if (PALETTE.test(line)) hits.push(`${where}  palette class  ${line.trim()}`);
    if (HEX.test(line) && !/name="theme-color"/.test(line))
      hits.push(`${where}  hex literal    ${line.trim()}`);
    if (RGB.test(line)) hits.push(`${where}  rgb()          ${line.trim()}`);
  });
}

const failures = [...hits];

// The copy must be exactly the bytes the Design repository published.
try {
  const pinned = readFileSync(join(root, "DESIGN_PIN"), "utf8").trim().split(/\s+/)[0];
  const actual = execFileSync("sha256sum", [join(root, "src/app/styles/tokens.css")], {
    encoding: "utf8",
  })
    .trim()
    .split(/\s+/)[0];
  if (pinned !== actual) {
    failures.push(
      `DESIGN_PIN mismatch: pinned ${pinned.slice(0, 12)}…, copied file is ${actual.slice(0, 12)}… ` +
        "— re-copy tokens.css from the Design repository and update the pin in the same commit",
    );
  }
} catch (err) {
  failures.push(`DESIGN_PIN could not be verified: ${err.message}`);
}

const pinOnly = failures.filter((f) => !hits.includes(f));

if (hits.length) {
  const verb = enforce ? "style drift" : "style drift (report only)";
  console.error(`${verb}: ${hits.length} literal(s) left to migrate`);
  for (const h of hits) console.error(`  ${h}`);
  if (!enforce) {
    console.error("\nNot failing yet: the sweep lands in the next pull request.");
  }
}

if (pinOnly.length) {
  console.error(`\n${pinOnly.length} blocking problem(s):`);
  for (const f of pinOnly) console.error(`  ${f}`);
  process.exit(1);
}

if (enforce && hits.length) {
  console.error(
    "\nUse the semantic tokens (bg-card, text-muted-foreground, border-border, …)." +
      "\nA genuinely new colour belongs in Design/tokens/tokens.css, not here.",
  );
  process.exit(1);
}

if (!hits.length) console.log("style drift: none — semantic tokens only, DESIGN_PIN matches");
