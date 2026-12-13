// Size budgets, run after `npm run build`:
// 1. Initial load: the gzipped JS and CSS that index.html loads up front (scripts, stylesheets and
//    modulepreload links) must stay at or under BUDGET bytes.
// 2. Scene art: the lazy chunk of the run screens' art (screenArt-*.js) plus every chunk it
//    imports that is not already part of the initial load must stay at or under ART_BUDGET.
// 3. Station: the lazy station chunk (stationPage-*.js and what it imports beyond the initial load) must
//    stay at or under STATION_BUDGET.
// The battle chunk (PixiJS + the battle scene) is reported for information.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

// Raised from 30_546 for the console layout (layout driver, sheets, HUD, rail screens and their CSS: +5.7 KB gzipped, measured 36_249).
// Raised from 37_000 for the game hub (registry, hub strings es+en, hub screen, last-game storage, routing and the hub CSS:
// measured 37_508 with the screen and routing, 37_771 with the hub console layout and the live-region fix).
// Raised from 38_000 for the lazy station entry (the Play route and its Loading / failure strings, the
// `?game=simulator` entry, the station and shift layout ids; everything else of the station is in its own chunk):
// measured 38_198, i.e. 331 B over the 37_867 that the registry flip left, and 430 B over the 0.4.0 measurement.
// Raised again to 38_350 for the visible load-failure notice, the busy Play button and the single in-flight load
// (measured 38_311).
// Raised to 38_400 for the review fixes (busy state that survives a hub re-render, show() failure handling,
// notice ownership): measured 38_363.
// Lowered to 38_300 after the final review: registerStrings moved out of i18n.ts into the station chunk (-109 from
// 38_388), so the saving does not become the next feature's headroom. Measured 38_298, with the busy style of the hub's
// Play button (+19). Two bytes of headroom: a change of lazy chunk hashes or of zlib can move the figure by that much.
// Raised to 38_440 for the shared guard of confirmInline against a double activation (arming delay, longer on the
// trigger's former spot, multiple clicks): measured 38_436 (+138).
const BUDGET = 38_440;
// The plan allows the station to grow the initial load by 150 B over the 0.4.0 measurement. Reported on every
// run; the line says so when the allowance is exceeded.
const BASE_0_4_0 = 37_768;
const MAX_GROWTH = 150;
// Measured at 22_349 B gzipped (engine, content, strings es+en, screens and their CSS, the compact console
// variant included), rounded up with a short headroom. From 21_366: registerStrings moving in from the initial load
// (+130, to 21_496) and the final review's features (+853: the named event and its default, accepted-order
// announcements, the unstaffed note, legend and hint, abandon with confirm, rail focus, the portrait rail CSS; es+en).
// Then 22_570 (+221): the abandon question guarded against a double activation (arming delay, stacked buttons ordered
// away from the spot that was activated). Now 22_540 (-30): the arming delay lives in the shared confirmInline.
// Then 22_714 (+75): hull expansions cost credits and supplies (a second order string es+en, the content shape and
// its validation). Then 26_249 (+3535): the daily challenge (date and code, panel, result card and end actions, its
// strings es+en and CSS). Then 26_265 (+16): the daily review fixes (confirm decided at the press, stale
// continue buttons, focus on open). Then 26_345 (+80): a second tap on Abandon campaign no longer reaches the
// button that scrolls under it. Set to the measured size.
const STATION_BUDGET = 26_345;
const ART_BUDGET = 60_000;
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const indexPath = join(dist, 'index.html');

if (!existsSync(indexPath)) {
  console.error('dist/index.html not found; run `npm run build` first');
  process.exit(2);
}

const gz = (file) => gzipSync(readFileSync(file), { level: 9 }).length;

const html = readFileSync(indexPath, 'utf8');
const refs = new Set();
for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) ?? []) {
  const attrs = Object.fromEntries(
    [...tag.matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1].toLowerCase(), m[2]]),
  );
  const url = attrs.src ?? attrs.href;
  const isScript = /^<script/i.test(tag);
  const rel = (attrs.rel ?? '').toLowerCase();
  if (!url || /^(?:[a-z]+:|\/\/)/i.test(url)) continue;
  if (isScript || rel === 'modulepreload' || (rel === 'stylesheet')) {
    if (/\.(?:m?js|css)$/i.test(url.split('?')[0])) refs.add(url.split('?')[0]);
  }
}

if (refs.size === 0) {
  console.error('no JS or CSS referenced by dist/index.html');
  process.exit(2);
}

let failed = false;
let total = 0;
const initial = new Set();
for (const ref of [...refs].sort()) {
  const file = normalize(join(dist, ref.replace(/^\.?\//, '')));
  initial.add(file);
  const size = gz(file);
  total += size;
  console.log(`${String(size).padStart(10)}  ${ref}`);
}
console.log(`${String(total).padStart(10)}  initial load, gzipped (budget ${BUDGET})`);
const growth = total - BASE_0_4_0;
console.log(`${String(growth).padStart(10)}  initial load growth over 0.4.0 (${BASE_0_4_0}), allowance ${MAX_GROWTH}${growth > MAX_GROWTH ? ' EXCEEDED' : ''}`);
if (total > BUDGET) {
  console.error(`initial load over budget by ${total - BUDGET} bytes`);
  failed = true;
}

/** A lazy chunk and the chunks it imports statically, minus the initial load. */
function closure(entry) {
  const seen = new Set();
  const stack = [entry];
  while (stack.length > 0) {
    const file = stack.pop();
    if (seen.has(file) || initial.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, 'utf8');
    for (const m of code.matchAll(/(?:import|from)\s*["'`](\.\/[^"'`]+\.js)["'`]/g)) {
      stack.push(normalize(join(dirname(file), m[1])));
    }
  }
  return [...seen];
}

const assets = join(dist, 'assets');
const chunk = (prefix) => {
  const name = readdirSync(assets).find((f) => f.startsWith(`${prefix}-`) && f.endsWith('.js'));
  return name ? join(assets, name) : null;
};

const report = (label, entry, budget) => {
  if (!entry) {
    console.error(`${label}: chunk not found`);
    failed = true;
    return;
  }
  const files = closure(entry);
  const size = files.reduce((sum, f) => sum + gz(f), 0);
  console.log(`${String(size).padStart(10)}  ${label}, lazy, gzipped (${files.length} files${budget ? `, budget ${budget}` : ''})`);
  if (budget && size > budget) {
    console.error(`${label} over budget by ${size - budget} bytes`);
    failed = true;
  }
};

report('scene art (run screens)', chunk('screenArt'), ART_BUDGET);
report('station (engine, content, strings, page)', chunk('stationPage'), STATION_BUDGET);
report('battle scene (PixiJS + art)', chunk('battleView'), 0);

if (failed) process.exit(1);
console.log('within budget');
