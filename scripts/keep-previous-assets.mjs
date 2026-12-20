// Keeps the previously deployed hashed assets alongside the new build.
//
// GitHub Pages serves index.html with Cache-Control: max-age=600, and every
// deploy replaces the whole site. A browser holding a cached index.html from
// the previous deploy then asks for the previous bundle (e.g.
// /margin/assets/pages-<oldhash>.js), gets a 404, and shows a blank page.
// Copying the live site's assets into dist-pages/assets keeps those URLs alive
// so the stale page still boots (it loads the previous version, which works).
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const site = (process.env.PAGES_SITE_URL || "https://sirrank0.github.io/margin/").replace(/\/?$/, "/");
const outDir = join("dist-pages", "assets");
const ASSET_RE = /(?:^|["'`(\s,])(?:\/margin\/|\.\/|\/)?assets\/([A-Za-z0-9_.-]+\.(?:js|css|wasm|map))/g;
const REL_RE = /["'`]\.\/([A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.(?:js|css|wasm))["'`]/g;

async function get(url) {
  const res = await fetch(url, { headers: { "cache-control": "no-cache" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

async function main() {
  const queue = [];
  const seen = new Set();
  for (const page of ["", "index.html", "404.html"]) {
    try {
      const html = await (await get(site + page)).text();
      for (const m of html.matchAll(ASSET_RE)) queue.push(m[1]);
    } catch (err) {
      console.warn(`keep-previous-assets: could not read ${site + page}: ${err.message}`);
    }
  }
  if (queue.length === 0) {
    console.warn("keep-previous-assets: no live assets found; skipping");
    return;
  }
  mkdirSync(outDir, { recursive: true });
  let kept = 0;
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name) || name.includes("..")) continue;
    seen.add(name);
    let body;
    try {
      body = Buffer.from(await (await get(`${site}assets/${name}`)).arrayBuffer());
    } catch (err) {
      console.warn(`keep-previous-assets: ${name}: ${err.message}`);
      continue;
    }
    const dest = join(outDir, name);
    if (!existsSync(dest)) {
      writeFileSync(dest, body);
      kept++;
      console.log(`keep-previous-assets: kept previous ${name} (${body.length} bytes)`);
    }
    if (/\.(js|css)$/.test(name)) {
      const text = body.toString("utf8");
      for (const m of text.matchAll(REL_RE)) queue.push(m[1]);
      for (const m of text.matchAll(ASSET_RE)) queue.push(m[1]);
    }
  }
  console.log(`keep-previous-assets: kept ${kept} file(s) from the previous deploy`);
}

main().catch((err) => {
  // Never fail the deploy because the live site could not be read.
  console.warn(`keep-previous-assets: skipped: ${err.message}`);
});
