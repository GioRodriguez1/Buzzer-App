#!/usr/bin/env node
// T9 UI-token guard. Rejects raw Tailwind palette utilities, colour literals,
// `dark:` variants, per-element focus rings and removed radius keys in the
// frontend sources. Dependency-free so it behaves the same on macOS, Linux and CI.
//
//   node scripts/check_ui_tokens.mjs              # all three apps + shared/theme/theme.ts
//   node scripts/check_ui_tokens.mjs host         # one app's src only
//
// Not scanned: frontend/shared/theme/tokens.css (the only place literals live)
// and frontend/shared/theme/tailwind-preset.ts. Spec: docs/plans/t9-ui-theming.md §9.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APPS = ['host', 'player', 'admin'];
const EXTENSIONS = ['.ts', '.tsx', '.css'];

const RULES = [
  {
    id: 'palette',
    re: /\b(bg|text|border|ring|ring-offset|from|via|to|divide|placeholder|outline|fill|stroke|accent|decoration|shadow|caret)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)\b/g,
  },
  { id: 'hex', re: /#[0-9a-fA-F]{3,8}\b/g },
  { id: 'colour-fn', re: /\b(rgba?|hsla?)\(/g },
  { id: 'dark-variant', re: /(^|[\s"'\x60{:])dark:/g },
  { id: 'focus-ring', re: /\bfocus(-visible)?:(ring|outline-none)\b|\bring-offset-|\boutline-(none|0)\b/g },
  { id: 'radius-removed', re: /\brounded(-[a-z]{1,2})?-3xl\b/g },
];

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && EXTENSIONS.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

const arg = process.argv[2];
if (arg !== undefined && !APPS.includes(arg)) {
  console.error(`usage: node scripts/check_ui_tokens.mjs [${APPS.join('|')}]`);
  process.exit(2);
}

const files = [];
for (const app of arg ? [arg] : APPS) walk(path.join(ROOT, 'frontend', app, 'src'), files);
if (!arg) files.push(path.join(ROOT, 'frontend', 'shared', 'theme', 'theme.ts'));

let hits = 0;
for (const file of files) {
  const rel = path.relative(ROOT, file);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const { id, re } of RULES) {
      re.lastIndex = 0;
      for (const m of line.matchAll(re)) {
        hits++;
        console.log(`${rel}:${i + 1}: [${id}] ${m[0].trim()}`);
      }
    }
  });
}

if (hits > 0) {
  console.log(`\ncheck:ui FAILED: ${hits} hit(s) in ${files.length} files`);
  process.exit(1);
}
console.log(`check:ui OK (${files.length} files)`);
