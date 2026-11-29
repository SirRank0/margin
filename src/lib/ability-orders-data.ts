import { ALL_RANKS, type AbilityInfo, type BandInfo, type BandTree, type HeroOrders } from "./ability-path.ts";

/** A hero in public/ability-orders/index.json: identity and abilities, no spend trees. */
export type AbilityHeroSummary = {
  id: number;
  name: string;
  wins: number;
  matches: number;
  abilities: AbilityInfo[];
};

/** Window, rank bands, and the hero list. Spend trees load per hero from JSON. */
export type AbilityOrdersIndex = {
  fetchedAt: string;
  window?: string;
  bands: BandInfo[];
  heroes: AbilityHeroSummary[];
};

export class AbilityOrdersLoadError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "AbilityOrdersLoadError";
    this.status = status;
  }
}

/** Public path for an ability-order file, including the site's BASE_URL prefix. */
export function abilityOrdersUrl(path: string): string {
  const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  const base = typeof env?.BASE_URL === "string" && env.BASE_URL.length > 0 ? env.BASE_URL : "/";
  const prefix = base.endsWith("/") ? base : `${base}/`;
  return `${prefix}ability-orders/${path.replace(/^\//, "")}`;
}

const cache = {
  index: null as Promise<AbilityOrdersIndex> | null,
  trees: new Map<string, Promise<BandTree>>(),
};

/** Drop cached fetches. Used by tests. */
export function resetAbilityOrdersCache() {
  cache.index = null;
  cache.trees.clear();
}

async function getJson<T>(path: string): Promise<T> {
  const url = abilityOrdersUrl(path);
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new AbilityOrdersLoadError("Couldn't load ability orders.");
  }
  if (!response.ok) {
    throw new AbilityOrdersLoadError("Couldn't load ability orders.", response.status);
  }
  return (await response.json()) as T;
}

/** Load the hero list and data window. Cached; a failed load is retried next time. */
export function loadAbilityOrdersIndex(): Promise<AbilityOrdersIndex> {
  if (!cache.index) {
    cache.index = getJson<AbilityOrdersIndex>("index.json").catch((error: unknown) => {
      cache.index = null;
      throw error;
    });
  }
  return cache.index;
}

/** Load one hero's spend tree for a rank band. Cached; a failed load is retried next time. */
export function loadHeroBand(heroId: number, bandId = ALL_RANKS): Promise<BandTree> {
  const key = `${bandId}/${heroId}`;
  let pending = cache.trees.get(key);
  if (!pending) {
    pending = getJson<BandTree>(`${bandId}/${heroId}.json`).catch((error: unknown) => {
      cache.trees.delete(key);
      throw error;
    });
    cache.trees.set(key, pending);
  }
  return pending;
}

/** Attach loaded band trees to a hero from the index. The all-ranks tree comes first. */
export function heroOrders(entry: AbilityHeroSummary, allTree: BandTree, extra?: BandTree): HeroOrders {
  return { ...entry, bands: extra ? [allTree, extra] : [allTree] };
}
