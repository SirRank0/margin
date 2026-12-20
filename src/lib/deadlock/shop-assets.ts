import type { CSSProperties } from "react";
import type { ShopItem, ShopSlot } from "@/data/shop-items";
import { ITEM_SHOP_FILTERS } from "@/data/shop-item-filters";

const BASE = import.meta.env.BASE_URL;

export function shopAsset(file: string): string {
  return `${BASE}shop-assets/${file}`;
}

export function shopFont(file: string): string {
  return `${BASE}fonts/${file}`;
}

/**
 * Runtime @font-face declarations using Vite's BASE_URL so fonts resolve both
 * on local dev ("/") and GitHub Pages ("/margin/") without root-absolute CSS URLs.
 */
export function shopFontFaceCss(): string {
  return `
@font-face {
  font-family: "VALVEOracle";
  font-weight: 500;
  font-style: normal;
  font-display: swap;
  src: url("${shopFont("valveoracle-medium.woff2")}") format("woff2");
}
@font-face {
  font-family: "VALVEOracle";
  font-weight: 600;
  font-style: normal;
  font-display: swap;
  src: url("${shopFont("valveoracle-semibold.woff2")}") format("woff2");
}
@font-face {
  font-family: "VALVEPulp";
  font-weight: 700;
  font-style: normal;
  font-display: swap;
  src: url("${shopFont("valvepulp-bold.woff2")}") format("woff2");
}
@font-face {
  font-family: "Reaver";
  font-weight: 400;
  font-style: normal;
  font-display: swap;
  src: url("${shopFont("reaver-regular.woff2")}") format("woff2");
}
@font-face {
  font-family: "Reaver";
  font-weight: 700;
  font-style: normal;
  font-display: swap;
  src: url("${shopFont("reaver-bold.woff2")}") format("woff2");
}
@font-face {
  font-family: "Retail Demo";
  font-weight: 400;
  font-style: normal;
  font-display: swap;
  src: url("${shopFont("retaildemo-regular.woff2")}") format("woff2");
}
@font-face {
  font-family: "Retail Demo";
  font-weight: 700;
  font-style: normal;
  font-display: swap;
  src: url("${shopFont("retaildemo-bold.woff2")}") format("woff2");
}
`;
}

/** Shared CSS custom properties for shop textures, always BASE_URL-prefixed. */
export function shopAssetVars(): CSSProperties {
  return {
    "--dl-tab-shape": `url("${shopAsset("tab-shape.webp")}")`,
    "--dl-tab-edge": `url("${shopAsset("tab-edge.webp")}")`,
    "--dl-paper-1": `url("${shopAsset("paper-texture-1.webp")}")`,
    "--dl-paper-2": `url("${shopAsset("paper-texture-2.webp")}")`,
    "--dl-paper-3": `url("${shopAsset("paper-texture-3.webp")}")`,
    "--dl-wear-1": `url("${shopAsset("wear-1.webp")}")`,
    "--dl-wear-2": `url("${shopAsset("wear-2.webp")}")`,
    "--dl-wear-3": `url("${shopAsset("wear-3.webp")}")`,
    "--dl-wear-4": `url("${shopAsset("wear-4.webp")}")`,
    "--dl-mask-1": `url("${shopAsset("icon-mask-1.webp")}")`,
    "--dl-mask-2": `url("${shopAsset("icon-mask-2.webp")}")`,
    "--dl-mask-3": `url("${shopAsset("icon-mask-3.webp")}")`,
    "--dl-hover-star": `url("${shopAsset("hover-star.webp")}")`,
    "--dl-all-bg": `url("${shopAsset("all-bg.webp")}")`,
    "--dl-all-header": `url("${shopAsset("all-header.webp")}")`,
    "--dl-all-filter-bar": `url("${shopAsset("all-filter-bar.webp")}")`,
    "--dl-souls": `url("${shopAsset("souls.webp")}")`,
    "--dl-souls-tip": `url("${shopAsset("souls-tooltip.svg")}")`,
    "--dl-hover-weapon": `url("${shopAsset("tooltip-header-weapon.webp")}")`,
    "--dl-hover-spirit": `url("${shopAsset("tooltip-header-spirit.webp")}")`,
    "--dl-hover-vitality": `url("${shopAsset("tooltip-header-vitality.webp")}")`,
    "--dl-card-weapon-t1": `url("${shopAsset("weapon-t1.webp")}")`,
    "--dl-card-weapon-t2": `url("${shopAsset("weapon-t2.webp")}")`,
    "--dl-card-weapon-t3": `url("${shopAsset("weapon-t3.webp")}")`,
    "--dl-card-weapon-t4": `url("${shopAsset("weapon-t4.webp")}")`,
    "--dl-card-spirit-t1": `url("${shopAsset("spirit-t1.webp")}")`,
    "--dl-card-spirit-t2": `url("${shopAsset("spirit-t2.webp")}")`,
    "--dl-card-spirit-t3": `url("${shopAsset("spirit-t3.webp")}")`,
    "--dl-card-spirit-t4": `url("${shopAsset("spirit-t4.webp")}")`,
    "--dl-card-vitality-t1": `url("${shopAsset("vitality-t1.webp")}")`,
    "--dl-card-vitality-t2": `url("${shopAsset("vitality-t2.webp")}")`,
    "--dl-card-vitality-t3": `url("${shopAsset("vitality-t3.webp")}")`,
    "--dl-card-vitality-t4": `url("${shopAsset("vitality-t4.webp")}")`,
  } as CSSProperties;
}

export function tooltipAssetVars(slot: ShopSlot): CSSProperties {
  const palette: Record<ShopSlot, { header: string; body: string }> = {
    weapon: { header: "#cb7e25", body: "#644827" },
    spirit: { header: "#bb64a9", body: "#5e3b58" },
    vitality: { header: "#728c28", body: "#46542a" },
  };
  return {
    "--dl-tip-head-color": palette[slot].header,
    "--dl-tip-body-color": palette[slot].body,
    "--dl-tip-header": `url("${shopAsset(`tooltip-header-${slot}.webp`)}")`,
    "--dl-tip-backer": `url("${shopAsset(`tooltip-backer-${slot}.webp`)}")`,
    "--dl-tip-mask": `url("${shopAsset(`tooltip-backer-mask-${slot}.webp`)}")`,
  } as CSSProperties;
}

export type TierLayout = {
  x: number;
  y: number;
  width: number;
  price: { x: number; y: number; width: number; size: number; lineHeight: number; color: string };
};

export const SHEET_W = 1110;
export const SHEET_H = 960;
export const CARD_W = 76;
export const CARD_H = 114;
export const CARD_GAP = 6;

export const SHOP_META: Record<
  ShopSlot,
  { brand: string; subtitle: string; ink: string; tab: string; rest: string; bg: string; paperBg: string }
> = {
  weapon: {
    brand: "Fairfax",
    subtitle: "Artillery bought and sold",
    ink: "#b78020",
    tab: "#e4b20c",
    rest: "#a37406",
    bg: "#746248",
    paperBg: "#836643",
  },
  spirit: {
    brand: "Curiosity Catalog",
    subtitle: "Nº 777",
    ink: "#6f4a84",
    tab: "#b866de",
    rest: "#762f97",
    bg: "#685b62",
    paperBg: "#6f5f59",
  },
  vitality: {
    brand: "MPS",
    subtitle: "Mystic Pharmaceutical Stores",
    ink: "#4f6b24",
    tab: "#a5ce3c",
    rest: "#5e7b12",
    bg: "#5d5e4b",
    paperBg: "#717655",
  },
};

export const TIER_COSTS: Record<1 | 2 | 3 | 4, number> = {
  1: 800,
  2: 1600,
  3: 3200,
  4: 6400,
};

/** Exact panel & price coordinates on the 1110x960 catalog sheets (matching in-game). */
export const SHEET_GEOMETRY: Record<ShopSlot, Record<1 | 2 | 3 | 4, TierLayout>> = {
  weapon: {
    1: { x: 70, y: 186.2, width: 472, price: { x: 52, y: 154, width: 80, size: 24, lineHeight: 26.4, color: "#99ffd6" } },
    2: { x: 556, y: 78.8, width: 512, price: { x: 538, y: 24, width: 80, size: 26, lineHeight: 28.6, color: "#99ffd6" } },
    3: { x: 70, y: 550.4, width: 572, price: { x: 54, y: 493, width: 80, size: 28, lineHeight: 30.8, color: "#99ffd6" } },
    4: { x: 720, y: 549.4, width: 372, price: { x: 722, y: 486, width: 80, size: 28, lineHeight: 30.8, color: "#99ffd6" } },
  },
  spirit: {
    1: { x: 70, y: 186.2, width: 472, price: { x: 52, y: 154, width: 80, size: 24, lineHeight: 26.4, color: "#99ffd6" } },
    2: { x: 556, y: 78.8, width: 512, price: { x: 538, y: 24, width: 80, size: 26, lineHeight: 28.6, color: "#99ffd6" } },
    3: { x: 70, y: 550.4, width: 472, price: { x: 54, y: 493, width: 80, size: 28, lineHeight: 30.8, color: "#99ffd6" } },
    4: { x: 556, y: 550.4, width: 532, price: { x: 543, y: 483, width: 80, size: 28, lineHeight: 30.8, color: "#99ffd6" } },
  },
  vitality: {
    1: { x: 70, y: 186.2, width: 472, price: { x: 52, y: 154, width: 80, size: 24, lineHeight: 26.4, color: "#99ffd6" } },
    2: { x: 556, y: 78.8, width: 512, price: { x: 538, y: 24, width: 80, size: 26, lineHeight: 28.6, color: "#99ffd6" } },
    3: { x: 70, y: 550.4, width: 472, price: { x: 54, y: 493, width: 80, size: 28, lineHeight: 30.8, color: "#99ffd6" } },
    4: { x: 556, y: 550.4, width: 522, price: { x: 543, y: 483, width: 80, size: 28, lineHeight: 30.8, color: "#99ffd6" } },
  },
};

export function cqw(px: number): string {
  return `${(px / SHEET_W) * 100}cqw`;
}

export type AllItemsFilter = "physical" | "spirit" | "defense" | "mobility" | "disruption" | "misc";

/** One stat checkbox inside a filter category's dropdown (game: EShopFilters_t). */
export type ShopFilterStat = { id: string; label: string };

export type ShopFilterEntry =
  | { kind: "stat"; stat: ShopFilterStat }
  | { kind: "group"; label: string; stats: ShopFilterStat[] };

export type ShopFilterCategory = {
  id: AllItemsFilter;
  label: string;
  entries: ShopFilterEntry[];
};

const stat = (id: string, label: string): ShopFilterEntry => ({ kind: "stat", stat: { id, label } });
const group = (label: string, stats: Array<[string, string]>): ShopFilterEntry => ({
  kind: "group",
  label,
  stats: stats.map(([id, l]) => ({ id, label: l })),
});

/**
 * The All Items filter bar, matching citadel_ui_shop_filters.xml and the
 * CitadelShopFilterCategory_* / EShopFilter* English strings in the game.
 */
export const SHOP_FILTER_CATEGORIES: ShopFilterCategory[] = [
  {
    id: "physical",
    label: "Physical",
    entries: [
      group("Gun Improvements", [
        ["weapon_damage", "Weapon Damage"],
        ["weapon_ammo", "Ammo"],
        ["weapon_fire_rate", "Fire Rate"],
        ["weapon_bullet_velocity", "Bullet Velocity"],
        ["weapon_range", "Range"],
      ]),
      stat("melee", "Melee"),
      stat("physical_additional_damage", "Additional Physical Damage"),
    ],
  },
  {
    id: "spirit",
    label: "Spirit",
    entries: [
      group("Ability Improvements", [
        ["spirit_damage", "Spirit Power"],
        ["spirit_cooldown_and_charges", "Cooldown & Charges"],
        ["spirit_duration", "Duration"],
        ["spirit_range", "Range"],
      ]),
      group("Additional Damage", [
        ["spirit_additional_damage", "Spirit Damage"],
        ["spirit_additional_damage_pct", "Health % Damage"],
      ]),
    ],
  },
  {
    id: "defense",
    label: "Defense",
    entries: [
      group("Health", [
        ["hp", "HP"],
        ["regen", "Regen"],
        ["out_of_combat_regen", "Out of Combat Regen"],
        ["barrier", "Barrier"],
        ["healing", "Healing"],
        ["lifesteal", "Lifesteal"],
      ]),
      group("Resistances", [
        ["physical_resist", "Physical Resistance"],
        ["spirit_resist", "Spirit Resistance"],
        ["melee_resist", "Melee Resistance"],
        ["debuff_resist", "Debuff Resistance"],
        ["slow_resist", "Slow Resistance"],
      ]),
      stat("anti_cc", "Anti-CC"),
      stat("invulnerability", "Invulnerability"),
    ],
  },
  {
    id: "mobility",
    label: "Mobility",
    entries: [
      group("Movement", [
        ["move_speed", "Move Speed"],
        ["sprint", "Sprint"],
        ["stamina", "Stamina"],
        ["jump_and_dash", "Jump/Dash/Slide"],
      ]),
      stat("teleport", "Teleport"),
      stat("stealth", "Stealth"),
    ],
  },
  {
    id: "disruption",
    label: "Disruption",
    entries: [
      stat("anti_heal", "Anti-Healing"),
      stat("bullet_vuln", "Physical Vulnerability"),
      stat("spirit_vuln", "Spirit Vulnerability"),
      group("Reductions", [
        ["bullet_damage_reduction", "Bullet Damage Reduction"],
        ["fire_rate_reduction", "Fire Rate Reduction"],
      ]),
      stat("spirit_damage_reduction", "Spirit Damage Reduction"),
      stat("mobility_reduction", "Slow"),
      group("Status Effects", [
        ["status_stun", "Stun"],
        ["status_disarm", "Disarm"],
        ["status_silence", "Silence"],
        ["status_curse", "Curse"],
        ["status_immobilize", "Immobilize"],
      ]),
    ],
  },
  {
    id: "misc",
    label: "Misc",
    entries: [stat("active", "Active Items"), stat("imbue", "Imbue Items")],
  },
];

export const ALL_ITEM_FILTERS: Array<{ id: AllItemsFilter; label: string }> = SHOP_FILTER_CATEGORIES.map(
  ({ id, label }) => ({ id, label }),
);

export function categoryStats(category: ShopFilterCategory): ShopFilterStat[] {
  return category.entries.flatMap((entry) => (entry.kind === "stat" ? [entry.stat] : entry.stats));
}

export const SHOP_FILTER_LABELS: Record<string, string> = Object.fromEntries(
  SHOP_FILTER_CATEGORIES.flatMap((category) => categoryStats(category).map((s) => [s.id, s.label])),
);

/**
 * An item matches the checked stat filters when it carries ANY of them
 * (the game's OR mode). With nothing checked every item matches.
 */
export function itemMatchesShopFilters(itemId: number, selected: ReadonlySet<string>): boolean {
  if (selected.size === 0) return true;
  const tags = ITEM_SHOP_FILTERS[itemId];
  if (!tags) return false;
  return tags.some((tag) => selected.has(tag));
}

/**
 * Curated staple popular items across slots & tiers (matching the in-game
 * Popular Items 3-column layout without making live Deadlock API requests).
 */
const POPULAR_STAPLES = new Set<string>([
  // Weapon
  "Close Quarters",
  "High-Velocity Rounds",
  "Restorative Shot",
  "Headshot Booster",
  "Monster Rounds",
  "Kinetic Dash",
  "Active Reload",
  "Fleetfoot",
  "Mystic Shot",
  "Opening Rounds",
  "Berserker",
  "Express Shot",
  "Hunter's Aura",
  "Point Blank",
  "Burst Fire",
  "Hollow Point",
  "Headhunter",
  "Crippling Headshot",
  "Glass Cannon",
  "Lucky Shot",
  "Frenzy",
  "Ricochet",
  // Spirit
  "Extra Charge",
  "Mystic Regeneration",
  "Spirit Strike",
  "Extra Spirit",
  "Mystic Burst",
  "Bullet Resist Shredder",
  "Compress Cooldown",
  "Mystic Vulnerability",
  "Improved Spirit",
  "Cold Front",
  "Slowing Hex",
  "Decay",
  "Radiant Regeneration",
  "Rapid Recharge",
  "Superior Cooldown",
  "Torment Pulse",
  "Surge of Power",
  "Knockdown",
  "Boundless Spirit",
  "Escalating Exposure",
  "Echo Shard",
  "Mystic Reverb",
  "Transcendent Cooldown",
  // Vitality
  "Extra Regen",
  "Extra Health",
  "Extra Stamina",
  "Healing Rite",
  "Sprint Boots",
  "Battle Vest",
  "Debuff Reducer",
  "Enchanter's Emblem",
  "Healbane",
  "Healing Booster",
  "Spirit Lifesteal",
  "Enduring Speed",
  "Bullet Lifesteal",
  "Counterspell",
  "Dispel Magic",
  "Spirit Resilience",
  "Bullet Resilience",
  "Fortitude",
  "Warp Stone",
  "Leech",
  "Unstoppable",
  "Colossus",
  "Inhibitor",
]);

export function popularItemsForHero(items: readonly ShopItem[], heroId: number): ShopItem[] {
  // Deterministic slight variation by heroId while prioritizing core staples
  const staples = items.filter((item) => POPULAR_STAPLES.has(item.name));
  if (staples.length >= 24) return staples;
  // Fallback if item names shift in a future patch
  return items.filter((_, i) => (i + heroId) % 3 !== 0);
}

/** Fallback Deadlock build tag catalog when /v1/assets/build-tags isn't loaded yet. */
export const DEFAULT_BUILD_TAGS: Array<{ id: number; label: string }> = [
  { id: 1, label: "Weapon" },
  { id: 2, label: "Spirit" },
  { id: 3, label: "Vitality" },
  { id: 4, label: "Melee" },
  { id: 5, label: "Support" },
  { id: 6, label: "Tank" },
  { id: 7, label: "Carry" },
  { id: 8, label: "Ganker" },
  { id: 9, label: "Pusher" },
  { id: 10, label: "Beginner" },
];
