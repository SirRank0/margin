import assert from "node:assert/strict";
import test from "node:test";
import {
  AbilityOrdersLoadError,
  abilityOrdersUrl,
  heroOrders,
  loadAbilityOrdersIndex,
  loadHeroBand,
  resetAbilityOrdersCache,
  type AbilityOrdersIndex,
} from "./ability-orders-data.ts";
import { ALL_RANKS, buildPath, type AbilityInfo, type BandTree } from "./ability-path.ts";

const abilities: AbilityInfo[] = [
  { id: 10, name: "Alpha", slot: 1 },
  { id: 11, name: "Beta", slot: 2 },
  { id: 12, name: "Gamma", slot: 3 },
  { id: 13, name: "Ult", slot: 4 },
];

const index: AbilityOrdersIndex = {
  fetchedAt: "2026-11-28T12:00:00Z",
  window: "Since the November 26, 2026 patch",
  bands: [
    { band: "all", label: "All ranks" },
    { band: "high", label: "High" },
  ],
  heroes: [{ id: 1, name: "Fixture", wins: 80, matches: 100, abilities }],
};

const tree: BandTree = {
  band: ALL_RANKS,
  label: "All ranks",
  wins: 80,
  matches: 100,
  unlocks: [[123, 80, 100]],
  ult: { "123": [[300, 80, 100]] },
  strategies: { "123": [[120, 80, 100]] },
  spend: {},
  states: {},
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function withFetch<T>(
  handler: (url: string) => Response | Promise<Response>,
  run: () => Promise<T>,
): Promise<T & { calls: string[] }> {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    return handler(url);
  };
  resetAbilityOrdersCache();
  try {
    const result = await run();
    return { ...result, calls };
  } finally {
    globalThis.fetch = original;
    resetAbilityOrdersCache();
  }
}

test("abilityOrdersUrl is BASE_URL-aware and points at public/ability-orders", () => {
  const indexUrl = abilityOrdersUrl("index.json");
  const heroUrl = abilityOrdersUrl("all/1.json");
  assert.match(indexUrl, /ability-orders\/index\.json$/);
  assert.match(heroUrl, /ability-orders\/all\/1\.json$/);
  assert.equal(indexUrl.includes("://") || indexUrl.startsWith("/"), true);
  // Default in node tests is "/", so the site prefix is present either way.
  assert.equal(abilityOrdersUrl("/all/1.json"), heroUrl);
});

test("loadAbilityOrdersIndex fetches index.json once and reuses the result", async () => {
  const result = await withFetch(
    (url) => {
      assert.match(url, /ability-orders\/index\.json$/);
      return jsonResponse(index);
    },
    async () => {
      const first = await loadAbilityOrdersIndex();
      const second = await loadAbilityOrdersIndex();
      return { first, second };
    },
  );
  assert.equal(result.first.heroes[0].name, "Fixture");
  assert.equal(result.first.fetchedAt, "2026-11-28T12:00:00Z");
  assert.equal(result.first, result.second);
  assert.equal(result.calls.length, 1);
});

test("a failed index load is not cached, so the next call retries", async () => {
  let attempts = 0;
  const result = await withFetch(
    () => {
      attempts += 1;
      if (attempts === 1) return new Response("missing", { status: 404 });
      return jsonResponse(index);
    },
    async () => {
      await assert.rejects(() => loadAbilityOrdersIndex(), (error: unknown) => {
        assert.ok(error instanceof AbilityOrdersLoadError);
        assert.equal(error.status, 404);
        return true;
      });
      const loaded = await loadAbilityOrdersIndex();
      return { loaded };
    },
  );
  assert.equal(result.loaded.heroes.length, 1);
  assert.equal(attempts, 2);
});

test("loadHeroBand fetches one hero file and assembles a path the board can use", async () => {
  const result = await withFetch(
    (url) => {
      assert.match(url, /ability-orders\/all\/1\.json$/);
      return jsonResponse(tree);
    },
    async () => {
      const first = await loadHeroBand(1, ALL_RANKS);
      const second = await loadHeroBand(1);
      return { first, second };
    },
  );
  assert.equal(result.first, result.second);
  assert.equal(result.calls.length, 1);
  const hero = heroOrders(index.heroes[0], result.first);
  assert.equal(hero.bands[0].band, ALL_RANKS);
  const path = buildPath(hero);
  assert.equal(path.band, ALL_RANKS);
  assert.ok(path.clicks.length > 0);
});

test("a missing hero file surfaces a load error and is retried", async () => {
  let attempts = 0;
  await withFetch(
    () => {
      attempts += 1;
      if (attempts === 1) return new Response("missing", { status: 404 });
      return jsonResponse(tree);
    },
    async () => {
      await assert.rejects(() => loadHeroBand(1, ALL_RANKS), AbilityOrdersLoadError);
      const treeAgain = await loadHeroBand(1, ALL_RANKS);
      assert.equal(treeAgain.matches, 100);
      return {};
    },
  );
  assert.equal(attempts, 2);
});
