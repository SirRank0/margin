import { createPortal } from "react-dom";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Link2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Plus,
  RotateCcw,
  Search,
  Star,
  ThumbsUp,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  heroOrders,
  loadAbilityOrdersIndex,
  loadHeroBand,
  type AbilityOrdersIndex,
} from "@/lib/ability-orders-data";
import { abilityCards } from "@/data/ability-cards";
import { shopItems, type ShopItem, type ShopSlot } from "@/data/shop-items";
import { HeroPortrait } from "@/components/hero-portrait";
import { ItemTip, money } from "@/components/item-tip";
import { ALL_RANKS, buildPath, type HeroOrders } from "@/lib/ability-path";
import {
  RANK_OF_TIER,
  TIERS,
  TOTAL_POINTS,
  UPGRADE_COST,
  replay,
  type AbilityInfo,
} from "@/lib/ability-rules";
import {
  decodeBase64,
  encodeBase64,
  encodeHeroBuild,
  extractCode,
  readHeroBuild,
  readPublicBuild,
  type DecodedBuild,
  type PublicHeroBuild,
  type SkillClick,
} from "@/lib/deadlock/build-codec";
import { HEROES } from "@/lib/deadlock/heroes";
import { compressBuild, decompressBuild } from "@/lib/deadlock/zstd";
import { compareHeroNames, heroSearchRank } from "@/lib/hero-order";
import {
  SHOP_FILTER_CATEGORIES,
  SHOP_FILTER_LABELS,
  categoryStats,
  DEFAULT_BUILD_TAGS,
  SHEET_GEOMETRY,
  SHOP_META,
  TIER_COSTS,
  cqw,
  itemMatchesShopFilters,
  popularItemsForHero,
  shopAsset,
  shopAssetVars,
  shopFontFaceCss,
  type AllItemsFilter,
  type ShopFilterCategory,
  type ShopFilterStat,
} from "@/lib/deadlock/shop-assets";

const STORAGE_KEY = "build-editor-draft";

/** Category widths are the protobuf `width` float (category field 4), in game canvas units. */
const FULL_CATEGORY_WIDTH = 1100;
const NEW_CATEGORY_WIDTH = 260;
const MIN_CATEGORY_WIDTH = 110;

/**
 * Category boxes use a 1px border, 10px grid padding, 74px cards and 7px gaps, so a
 * box that fits n item columns is 15 + 81n game units wide (1 ≈ 96, 2 ≈ 177, 3 ≈ 258…).
 * Game builds store widths like 175.5 and 257.25, which line up with this.
 */
const CATEGORY_COLUMN_BASE = 15;

function snapCategoryWidth(width: number): number {
  const columns = Math.max(1, Math.round((width - CATEGORY_COLUMN_BASE) / CARD_PITCH));
  return CATEGORY_COLUMN_BASE + columns * CARD_PITCH;
}

/** Card pitch in the Build canvas (74px card + 7px gap). */
const CARD_PITCH = 81;

type ViewId = "builds" | "popular" | "all" | ShopSlot;

const TAB_CONFIG: Array<{
  id: ViewId;
  label: string;
  color: string;
  rest: string;
  icon?: string;
}> = [
  { id: "builds", label: "Build", color: "#5ca9b5", rest: "#3d7d88" },
  { id: "popular", label: "Popular Items", color: "#d96840", rest: "#9e4426" },
  { id: "all", label: "All Items", color: "#b2b2af", rest: "#8b8980", icon: "tab-all.webp" },
  { id: "weapon", label: "Weapon", color: "#e4b20c", rest: "#a37406", icon: "tab-weapon.webp" },
  { id: "spirit", label: "Spirit", color: "#b866de", rest: "#762f97", icon: "tab-spirit.webp" },
  { id: "vitality", label: "Vitality", color: "#a5ce3c", rest: "#5e7b12", icon: "tab-vitality.webp" },
];

const SHOP_SLOTS_ORDER: ShopSlot[] = ["weapon", "spirit", "vitality"];
const TIER_LIST = [1, 2, 3, 4] as const;

type Mod = {
  id: number;
  annotation: string;
  flexSlots: number;
  sellPriority: number;
  imbueTarget: number;
};

type Category = {
  key: number;
  name: string;
  description: string;
  optional: boolean;
  width: number;
  height: number;
  mods: Mod[];
};

type Draft = {
  buildId?: number;
  originBuildId?: number;
  heroId: number;
  name: string;
  description: string;
  categories: Category[];
  clicks: SkillClick[];
  tags: number[];
};

type Tip = { id: number; pinned: boolean; anchor: HTMLElement };
type Pick = { key: number; index: number };

const byId = new Map(shopItems.map((item) => [item.id, item]));

let nextKey = 1;

function blankCategory(name: string): Category {
  nextKey += 1;
  return {
    key: nextKey,
    name,
    description: "",
    optional: false,
    width: name === "New Category" ? NEW_CATEGORY_WIDTH : FULL_CATEGORY_WIDTH,
    height: 88,
    mods: [],
  };
}

function emptyMod(id: number): Mod {
  return { id, annotation: "", flexSlots: 0, sellPriority: 0, imbueTarget: 0 };
}

function boxHeight(count: number, width: number) {
  const perRow = Math.max(1, Math.floor(((width || FULL_CATEGORY_WIDTH) - 20 + 7) / CARD_PITCH));
  const rows = Math.max(1, Math.ceil(Math.max(count, 1) / perRow));
  return Math.max(72, 28 + rows * 86);
}

function cleanMod(value: unknown): Mod | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Partial<Mod>;
  if (typeof source.id !== "number" || source.id <= 0) return null;
  return {
    id: source.id,
    annotation: typeof source.annotation === "string" ? source.annotation : "",
    flexSlots: typeof source.flexSlots === "number" ? source.flexSlots : 0,
    sellPriority: typeof source.sellPriority === "number" ? source.sellPriority : 0,
    imbueTarget: typeof source.imbueTarget === "number" ? source.imbueTarget : 0,
  };
}

function cleanCategories(value: unknown): Category[] {
  if (!Array.isArray(value)) return [];
  const categories: Category[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const source = entry as Partial<Category> & { itemIds?: number[] };
    const mods = Array.isArray(source.mods)
      ? source.mods.map(cleanMod).filter((mod): mod is Mod => mod !== null)
      : Array.isArray(source.itemIds)
        ? source.itemIds.filter((id): id is number => typeof id === "number" && id > 0).map(emptyMod)
        : [];
    nextKey += 1;
    categories.push({
      key: nextKey,
      name: typeof source.name === "string" && source.name.trim() ? source.name : "Category",
      description: typeof source.description === "string" ? source.description : "",
      optional: Boolean(source.optional),
      width: typeof source.width === "number" && source.width > 0 ? source.width : 1100,
      height:
        typeof source.height === "number" && source.height > 0
          ? source.height
          : boxHeight(mods.length, 1100),
      mods,
    });
  }
  return categories;
}

function useFinePointer() {
  const [fine, setFine] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const apply = () => setFine(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  return fine;
}

function spentPoints(clicks: readonly SkillClick[]): number {
  let total = 0;
  for (const click of clicks) {
    if (click.rank === 1 || click.rank === 2 || click.rank === 5) total += click.rank;
  }
  return total;
}

function tiersByAbility(clicks: readonly SkillClick[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const click of clicks) {
    map.set(click.ability, (map.get(click.ability) ?? -1) + 1);
  }
  return map;
}

export function BuildEditor() {
  const heroes = useMemo(
    () => HEROES.filter((h) => h.released).sort((a, b) => compareHeroNames(a.name, b.name)),
    [],
  );
  const [buildId, setBuildId] = useState<number | undefined>(undefined);
  const [originBuildId, setOriginBuildId] = useState<number | undefined>(undefined);
  const [heroId, setHeroId] = useState(heroes[0]?.id ?? 0);
  const [name, setName] = useState("New Build");
  const [description, setDescription] = useState("");
  const [categories, setCategories] = useState<Category[]>(() => [blankCategory("Early Game")]);
  const [clicks, setClicks] = useState<SkillClick[]>([]);
  const [tags, setTags] = useState<number[]>([]);
  const [tagCatalog, setTagCatalog] = useState<Array<{ id: number; label: string }>>(DEFAULT_BUILD_TAGS);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);

  const [activeKey, setActiveKey] = useState<number | null>(null);
  const [compactAll, setCompactAll] = useState(false);
  const [collapsedKeys, setCollapsedKeys] = useState<Set<number>>(() => new Set());
  const [query, setQuery] = useState("");
  const [allFilters, setAllFilters] = useState<ReadonlySet<string>>(() => new Set());
  const [view, setView] = useState<ViewId>("builds");
  const [selected, setSelected] = useState<Pick | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [noteFocusTick, setNoteFocusTick] = useState(0);
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const toastTimer = useRef(0);
  const pendingScrollKey = useRef<number | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [source, setSource] = useState("");
  const [loaded, setLoaded] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [output, setOutput] = useState("");
  const [packing, setPacking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const [editingOrder, setEditingOrder] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const fine = useFinePointer();
  const hideTimer = useRef(0);

  const [orderIndex, setOrderIndex] = useState<AbilityOrdersIndex | null>(null);
  const [orderHero, setOrderHero] = useState<HeroOrders | null | undefined>(undefined);

  const assetVars = useMemo(() => shopAssetVars(), []);
  const fontCss = useMemo(() => shopFontFaceCss(), []);

  useEffect(() => {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const draft = JSON.parse(raw) as Partial<Draft> & {
          lists?: Partial<Record<ShopSlot, number[]>>;
        };
        if (typeof draft.buildId === "number" && draft.buildId > 0) setBuildId(draft.buildId);
        if (typeof draft.originBuildId === "number" && draft.originBuildId > 0) {
          setOriginBuildId(draft.originBuildId);
        }
        if (typeof draft.heroId === "number") setHeroId(draft.heroId);
        if (typeof draft.name === "string") setName(draft.name);
        if (typeof draft.description === "string") setDescription(draft.description);
        if (Array.isArray(draft.clicks)) setClicks(draft.clicks);
        if (Array.isArray(draft.tags)) {
          setTags(draft.tags.filter((tag) => typeof tag === "number" && tag > 0));
        }
        const restored = cleanCategories(draft.categories);
        if (restored.length > 0) {
          setCategories(restored);
          setActiveKey(restored[0]?.key ?? null);
        } else if (draft.lists) {
          const migrated = (["weapon", "vitality", "spirit"] as const).map((slot) => {
            const category = blankCategory(slot[0]?.toUpperCase() + slot.slice(1));
            const ids = draft.lists?.[slot];
            category.mods = Array.isArray(ids)
              ? ids.filter((id): id is number => typeof id === "number").map(emptyMod)
              : [];
            return category;
          });
          setCategories(migrated);
          setActiveKey(migrated[0]?.key ?? null);
        }
      } catch {
        // Bad localStorage draft starts clean.
      }
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const draft: Draft = {
      ...(buildId ? { buildId } : {}),
      ...(originBuildId ? { originBuildId } : {}),
      heroId,
      name,
      description,
      categories,
      clicks,
      tags,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  }, [buildId, originBuildId, heroId, name, description, categories, clicks, tags, ready]);

  useEffect(() => {
    let cancel = false;
    fetch("https://api.deadlock-api.com/v1/assets/build-tags")
      .then((res) => (res.ok ? res.json() : []))
      .then((rows: Array<{ id?: number; label?: string }>) => {
        if (cancel || !Array.isArray(rows) || rows.length === 0) return;
        const parsed = rows
          .filter((row): row is { id: number; label: string } => typeof row.id === "number" && Boolean(row.label))
          .map((row) => ({ id: row.id, label: row.label }));
        if (parsed.length > 0) setTagCatalog(parsed);
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    let live = true;
    void loadAbilityOrdersIndex()
      .then((data) => {
        if (live) setOrderIndex(data);
      })
      .catch(() => {
        if (live) setOrderIndex(null);
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!orderIndex) {
      setOrderHero(undefined);
      return;
    }
    const entry = orderIndex.heroes.find((item) => item.id === heroId);
    if (!entry) {
      setOrderHero(null);
      return;
    }
    let live = true;
    setOrderHero(undefined);
    void loadHeroBand(entry.id, ALL_RANKS)
      .then((tree) => {
        if (live) setOrderHero(heroOrders(entry, tree));
      })
      .catch(() => {
        if (live) setOrderHero(null);
      });
    return () => {
      live = false;
    };
  }, [heroId, orderIndex]);

  useEffect(() => {
    if (!tip || !tip.pinned) return;
    const pinned = tip;
    function onDoc(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (pinned.anchor.contains(target)) return;
      if (target instanceof Element && target.closest("[data-item-tip]")) return;
      setTip(null);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [tip]);

  const heroOptions = useMemo(() => {
    if (heroes.some((h) => h.id === heroId)) return heroes;
    return [...heroes, { id: heroId, name: `Hero ${heroId}`, released: true }];
  }, [heroes, heroId]);
  const hero = heroOptions.find((h) => h.id === heroId) ?? heroOptions[0];

  const heroEntry = useMemo(
    () => orderIndex?.heroes.find((item) => item.id === heroId) ?? null,
    [orderIndex, heroId],
  );
  const heroAbilities: AbilityInfo[] = useMemo(
    () =>
      (heroEntry?.abilities ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        slot: a.slot as 1 | 2 | 3 | 4,
      })),
    [heroEntry],
  );

  const recommended = useMemo(() => (orderHero ? buildPath(orderHero).clicks : []), [orderHero]);
  const shownClicks = clicks.length > 0 ? clicks : recommended;

  const orderMismatch = useMemo(() => {
    if (clicks.length === 0 || heroAbilities.length === 0) return false;
    const validIds = new Set(heroAbilities.map((a) => a.id));
    return clicks.some((c) => !validIds.has(c.ability));
  }, [clicks, heroAbilities]);

  const abilityById = useMemo(() => {
    const map = new Map<number, { name: string; icon?: string; slot?: number }>();
    for (const entry of orderIndex?.heroes ?? []) {
      for (const ability of entry.abilities) {
        map.set(ability.id, {
          name: ability.name,
          icon: abilityCards[ability.name]?.icon,
          slot: ability.slot,
        });
      }
    }
    return map;
  }, [orderIndex]);

  const tagNameMap = useMemo(() => new Map(tagCatalog.map((t) => [t.id, t.label])), [tagCatalog]);

  const active = categories.find((c) => c.key === activeKey) ?? categories[0];
  const inActiveCategory = useMemo(
    () => new Set(active?.mods.map((m) => m.id) ?? []),
    [active],
  );
  const inBuild = useMemo(
    () => new Set(categories.flatMap((c) => c.mods.map((m) => m.id))),
    [categories],
  );
  const listedSouls = categories.reduce(
    (sum, c) => sum + c.mods.reduce((inner, m) => inner + (byId.get(m.id)?.cost ?? 0), 0),
    0,
  );
  const tipItem = tip ? byId.get(tip.id) : undefined;

  const popularItems = useMemo(
    () => popularItemsForHero(shopItems, hero?.id ?? 0),
    [hero?.id],
  );

  function forgetCode() {
    setOutput("");
    setCopied(false);
    setError(null);
  }

  function resetToNewBuild() {
    const fresh = blankCategory("Early Game");
    setBuildId(undefined);
    setOriginBuildId(undefined);
    setName(hero ? `New ${hero.name} Build` : "New Build");
    setDescription("");
    setTags([]);
    setCategories([fresh]);
    setActiveKey(fresh.key);
    setClicks([]);
    setSelected(null);
    setCollapsedKeys(new Set());
    setLoaded(null);
    setView("builds");
    forgetCode();
  }

  function applyDecoded(build: DecodedBuild, note: string) {
    const next = build.columns.map((column) => {
      nextKey += 1;
      return {
        key: nextKey,
        name: column.name || "Category",
        description: column.description,
        optional: column.optional,
        width: column.width > 0 ? column.width : 1100,
        height: column.height > 0 ? column.height : boxHeight(column.mods.length, column.width || 1100),
        mods: column.mods.map((mod) => ({ ...mod })),
      };
    });
    const cats = next.length > 0 ? next : [blankCategory("Early Game")];
    setBuildId(build.buildId);
    setOriginBuildId(build.originBuildId);
    setHeroId(build.heroId);
    setName(build.name || "Imported Build");
    setDescription(build.description);
    setTags(build.tags);
    setCategories(cats);
    setActiveKey(cats[0]?.key ?? null);
    setClicks(build.clicks);
    setSelected(null);
    setCollapsedKeys(new Set());
    setView("builds");
    setLoaded(note);
    setImportOpen(false);
    setOutput("");
    setCopied(false);
    setError(
      heroes.some((h) => h.id === build.heroId)
        ? null
        : `Hero ${build.heroId} isn't in the hero list. The items are still shown.`,
    );
  }

  function addItem(item: ShopItem) {
    const key = active?.key;
    if (key === undefined) return;
    setCategories((current) =>
      current.map((category) => {
        if (category.key !== key) return category;
        if (category.mods.some((mod) => mod.id === item.id)) return category;
        const mods = [...category.mods, emptyMod(item.id)];
        return { ...category, mods, height: boxHeight(mods.length, category.width) };
      }),
    );
    setSelected(null);
    forgetCode();
  }

  function removeAt(key: number, index: number) {
    setCategories((current) =>
      current.map((category) => {
        if (category.key !== key) return category;
        const mods = category.mods.filter((_, modIndex) => modIndex !== index);
        return { ...category, mods, height: boxHeight(mods.length, category.width) };
      }),
    );
    setSelected((current) => (current?.key === key && current.index === index ? null : current));
    forgetCode();
  }

  function toggleItem(item: ShopItem) {
    const key = active?.key;
    const index =
      key === undefined
        ? -1
        : (categories.find((c) => c.key === key)?.mods.findIndex((m) => m.id === item.id) ?? -1);
    if (key !== undefined && index >= 0) removeAt(key, index);
    else addItem(item);
  }

  function moveMod(fromKey: number, fromIndex: number, toKey: number, toIndex: number) {
    setCategories((current) => {
      const sourceCat = current.find((c) => c.key === fromKey);
      const mod = sourceCat?.mods[fromIndex];
      if (!mod) return current;
      return current.map((category) => {
        if (category.key === fromKey && category.key === toKey) {
          const mods = category.mods.slice();
          const [moved] = mods.splice(fromIndex, 1);
          if (!moved) return category;
          const target = toIndex > fromIndex ? toIndex - 1 : toIndex;
          mods.splice(Math.max(0, Math.min(target, mods.length)), 0, moved);
          return { ...category, mods };
        }
        if (category.key === fromKey) {
          return { ...category, mods: category.mods.filter((_, i) => i !== fromIndex) };
        }
        if (category.key === toKey) {
          const mods = category.mods.slice();
          mods.splice(Math.max(0, Math.min(toIndex, mods.length)), 0, mod);
          return { ...category, mods, height: boxHeight(mods.length, category.width) };
        }
        return category;
      });
    });
    setSelected(null);
    forgetCode();
  }

  function patchCategory(key: number, recipe: (category: Category) => Category) {
    setCategories((current) => current.map((c) => (c.key === key ? recipe(c) : c)));
    forgetCode();
  }

  function moveCategory(key: number, direction: -1 | 1) {
    setCategories((current) => {
      const index = current.findIndex((c) => c.key === key);
      const swap = index + direction;
      if (index < 0 || swap < 0 || swap >= current.length) return current;
      const next = current.slice();
      const [moved] = next.splice(index, 1);
      if (!moved) return current;
      next.splice(swap, 0, moved);
      return next;
    });
    forgetCode();
  }

  /** Drop the dragged category onto another category: it takes that category's place. */
  function reorderCategory(fromKey: number, toKey: number) {
    if (fromKey === toKey) return;
    setCategories((current) => {
      const from = current.findIndex((c) => c.key === fromKey);
      const to = current.findIndex((c) => c.key === toKey);
      if (from < 0 || to < 0) return current;
      const next = current.slice();
      const [moved] = next.splice(from, 1);
      if (!moved) return current;
      next.splice(to, 0, moved);
      return next;
    });
    forgetCode();
  }

  function resizeCategory(key: number, width: number) {
    const clamped = Math.min(
      FULL_CATEGORY_WIDTH,
      Math.max(MIN_CATEGORY_WIDTH, snapCategoryWidth(width)),
    );
    setCategories((current) =>
      current.map((c) =>
        c.key === key ? { ...c, width: clamped, height: boxHeight(c.mods.length, clamped) } : c,
      ),
    );
    forgetCode();
  }

  function removeCategory(key: number) {
    setCategories((current) => {
      const next = current.filter((c) => c.key !== key);
      if (activeKey === key) setActiveKey(next[0]?.key ?? null);
      return next;
    });
    setSelected(null);
    forgetCode();
  }

  function toggleTag(tagId: number) {
    setTags((current) => {
      if (current.includes(tagId)) return current.filter((t) => t !== tagId);
      if (current.length >= 3) return [...current.slice(0, 2), tagId];
      return [...current, tagId];
    });
    forgetCode();
  }

  function tryQueueAbilityClick(abilityId: number) {
    if (heroAbilities.length === 0) return;
    const base = orderMismatch ? [] : clicks;
    const tiers = tiersByAbility(base);
    const nextTier = (tiers.get(abilityId) ?? -1) + 1;
    if (nextTier > TIERS) return;
    const rank = RANK_OF_TIER[nextTier];
    if (rank === undefined) return;
    const candidate: SkillClick[] = [...base, { ability: abilityId, rank }];
    if (!replay(candidate, heroAbilities).ok) return;
    setClicks(candidate);
    forgetCode();
  }

  /**
   * Remove one step from the ability order. Later steps of the same ability shift
   * down a tier (an upgrade after a removed unlock becomes the unlock), then the
   * result is checked against the game's rules.
   */
  function removeAbilityStep(index: number) {
    const base = clicks.length > 0 ? clicks : recommended;
    if (base.length === 0 || orderMismatch) return;
    const kept = base.filter((_, i) => i !== index);
    const seen = new Map<number, number>();
    const next: SkillClick[] = [];
    for (const click of kept) {
      const tier = seen.get(click.ability) ?? 0;
      const rank = RANK_OF_TIER[tier];
      if (rank === undefined) continue;
      seen.set(click.ability, tier + 1);
      next.push({ ability: click.ability, rank });
    }
    if (heroAbilities.length > 0 && !replay(next, heroAbilities).ok) {
      setError("Removing that step would break the ability order rules.");
      return;
    }
    setClicks(next);
    forgetCode();
  }

  function canQueueAbilityClick(abilityId: number): { ok: boolean; label: string } {
    if (heroAbilities.length === 0) return { ok: false, label: "" };
    const base = orderMismatch ? [] : clicks;
    const tiers = tiersByAbility(base);
    const nextTier = (tiers.get(abilityId) ?? -1) + 1;
    if (nextTier > TIERS) return { ok: false, label: "Max" };
    const rank = RANK_OF_TIER[nextTier];
    if (rank === undefined) return { ok: false, label: "Max" };
    const check = replay([...base, { ability: abilityId, rank }], heroAbilities);
    const label = nextTier === 0 ? "Unlock" : `+${UPGRADE_COST[nextTier - 1]} pt`;
    return { ok: check.ok, label };
  }

  function cancelHide() {
    window.clearTimeout(hideTimer.current);
  }

  function scheduleHide() {
    cancelHide();
    hideTimer.current = window.setTimeout(() => {
      setTip((current) => (current?.pinned ? current : null));
    }, 140);
  }

  function showTip(id: number, anchor: HTMLElement, pinned: boolean) {
    cancelHide();
    setTip({ id, anchor, pinned });
  }

  function showToast(message: string) {
    window.clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }

  useEffect(() => {
    if (noteFocusTick === 0) return;
    const node = noteInputRef.current;
    if (!node) return;
    node.focus();
    node.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [noteFocusTick]);

  useEffect(() => {
    const key = pendingScrollKey.current;
    if (key === null) return;
    pendingScrollKey.current = null;
    const node = document.querySelector<HTMLElement>(`[data-cat-key="${key}"]`);
    node?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [categories]);

  // Shop tabs: clicking an item adds it straight to the currently selected build category.
  function onShopClick(item: ShopItem) {
    addItem(item);
  }

  function onShopContextMenu(item: ShopItem, event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    const key = active?.key;
    if (key === undefined) return;
    const index = categories.find((c) => c.key === key)?.mods.findIndex((m) => m.id === item.id) ?? -1;
    if (index >= 0) removeAt(key, index);
  }

  async function loadSource() {
    const raw = source.trim();
    if (!raw) return;
    setLoading(true);
    setError(null);
    try {
      if (/^\d+$/.test(raw)) {
        const res = await fetch(
          `https://api.deadlock-api.com/v1/builds?build_id=${raw}&only_latest=true&limit=5`,
        );
        if (!res.ok) throw new Error("Couldn't load that public build.");
        const rows = (await res.json()) as Array<{
          hero_build?: PublicHeroBuild & { version?: number };
          num_favorites?: number | null;
        }>;
        const row = [...rows].sort((a, b) => (b.hero_build?.version ?? 0) - (a.hero_build?.version ?? 0))[0];
        if (!row?.hero_build) throw new Error("No public build uses that id.");
        const build = readPublicBuild(row.hero_build);
        const fav = row.num_favorites ? ` · ${row.num_favorites.toLocaleString()} favorites` : "";
        applyDecoded(build, `Public build ${raw}${fav}`);
      } else {
        const bytes = await decompressBuild(decodeBase64(extractCode(raw)));
        const build = readHeroBuild(bytes);
        applyDecoded(build, build.name ? `Imported “${build.name}”` : "Imported build");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't read that build.");
    } finally {
      setLoading(false);
    }
  }

  async function copyBuild() {
    if (!hero) return;
    setPacking(true);
    setError(null);
    try {
      // Preserve imported/edited ability order; only fall back to recommended for fresh builds with no clicks.
      const exportClicks = clicks.length > 0 ? clicks : recommended;
      const encoded = encodeHeroBuild({
        buildId,
        originBuildId,
        heroId: hero.id,
        name,
        description,
        tags,
        columns: categories.map((category) => ({
          name: category.name,
          description: category.description,
          optional: category.optional,
          width: category.width,
          height: category.height,
          mods: category.mods.map((mod) => ({
            id: mod.id,
            annotation: mod.annotation,
            flexSlots: mod.flexSlots,
            sellPriority: mod.sellPriority,
            imbueTarget: mod.imbueTarget,
          })),
        })),
        clicks: exportClicks,
      });
      const packed = encodeBase64(await compressBuild(encoded));
      setOutput(packed);
      try {
        await navigator.clipboard.writeText(packed);
        setCopied(true);
        showToast("Build Copied to Clipboard...");
      } catch {
        setCopied(false);
        setError("Couldn't copy automatically. Select the code below.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't pack that build.");
    } finally {
      setPacking(false);
    }
  }

  const selectedCategory = selected ? categories.find((c) => c.key === selected.key) : undefined;
  const selectedMod = selectedCategory && selected ? selectedCategory.mods[selected.index] : undefined;
  const selectedItem = selectedMod ? byId.get(selectedMod.id) : undefined;

  const activeCategoryIndex = active ? categories.findIndex((c) => c.key === active.key) : -1;
  const activeTiers = useMemo(() => tiersByAbility(shownClicks), [shownClicks]);
  const currentPoints = useMemo(() => spentPoints(shownClicks), [shownClicks]);

  return (
    <section className="dl-editor flex flex-col gap-3" style={assetVars}>
      <style>{fontCss}</style>

      <div className="dl-shell">
        {/* ── Dark Left Sidebar (matching in-game build editor) ──────── */}
        <aside className="dl-sidebar" aria-label="Build settings">
          {/* Top Hero + Import + New Build controls */}
          <div className="dl-sidebar-section">
            <div className="flex items-center gap-2.5">
              {hero ? <HeroPortrait id={hero.id} name={hero.name} /> : null}
              <div className="min-w-0 flex-1">
                <label className="dl-label block mb-1" htmlFor="builder-hero">
                  Hero
                </label>
                <select
                  id="builder-hero"
                  value={hero?.id ?? ""}
                  onChange={(event) => {
                    setHeroId(Number(event.target.value));
                    forgetCode();
                  }}
                  className="dl-select"
                >
                  {heroOptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setImportOpen((o) => !o)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded bg-[#233247] border border-[#ffefd7]/20 px-2.5 py-1.5 text-xs font-semibold text-[#ffefd7] hover:bg-[#2c3f5a]"
              >
                <Download className="size-3.5" aria-hidden="true" />
                {importOpen ? "Close Import" : "Import Code / ID"}
              </button>
              <button
                type="button"
                onClick={resetToNewBuild}
                className="inline-flex items-center justify-center gap-1 rounded bg-[#182232] border border-[#ffefd7]/15 px-2.5 py-1.5 text-xs font-semibold text-[#d4cbb8] hover:text-[#ffefd7]"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                New
              </button>
            </div>

            {importOpen ? (
              <form
                className="flex flex-col gap-2 pt-1"
                onSubmit={(event) => {
                  event.preventDefault();
                  void loadSource();
                }}
              >
                <textarea
                  value={source}
                  onChange={(event) => setSource(event.target.value)}
                  rows={2}
                  spellCheck={false}
                  placeholder="Paste KLUv/… build code or public build ID"
                  className="dl-textarea font-mono text-xs"
                />
                <button
                  type="submit"
                  disabled={loading || !source.trim()}
                  className="rounded bg-[#5ca9b5] px-3 py-1.5 text-xs font-bold text-[#10130d] disabled:opacity-40"
                >
                  {loading ? "Loading…" : "Load Build"}
                </button>
              </form>
            ) : null}

            {loaded ? (
              <p className="text-[11px] text-[#99ffd6] leading-snug">
                {loaded}
                {buildId ? ` · ID #${buildId}` : ""}
              </p>
            ) : null}
          </div>

          {/* Build Name, Description, Tags */}
          <div className="dl-sidebar-section">
            <div>
              <label className="dl-label block mb-1" htmlFor="builder-name">
                Build Name
              </label>
              <input
                id="builder-name"
                value={name}
                maxLength={64}
                onChange={(event) => {
                  setName(event.target.value);
                  forgetCode();
                }}
                className="dl-input"
              />
            </div>

            <div>
              <label className="dl-label block mb-1" htmlFor="builder-description">
                Build Description
              </label>
              <textarea
                id="builder-description"
                value={description}
                rows={3}
                placeholder="Describe playstyle, power spikes, matchups…"
                onChange={(event) => {
                  setDescription(event.target.value);
                  forgetCode();
                }}
                className="dl-textarea resize-y"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="dl-label">Assign Tags</span>
                <button
                  type="button"
                  onClick={() => setTagPickerOpen((o) => !o)}
                  aria-expanded={tagPickerOpen}
                  aria-haspopup="dialog"
                  aria-label={tagPickerOpen ? "Close tag picker" : "Add a tag"}
                  className="dl-tag-add"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[0, 1, 2].map((slotIdx) => {
                  const tagId = tags[slotIdx];
                  return (
                    <button
                      key={slotIdx}
                      type="button"
                      data-filled={tagId ? "true" : "false"}
                      onClick={() => setTagPickerOpen((o) => !o)}
                      className="dl-tag-slot"
                      title={tagId ? tagNameMap.get(tagId) ?? `Tag ${tagId}` : "Assign a build tag"}
                    >
                      {tagId ? tagNameMap.get(tagId) ?? `#${tagId}` : "?"}
                    </button>
                  );
                })}
              </div>
              {tagPickerOpen ? (
                <div className="dl-tag-popup" role="dialog" aria-label="Select Tag">
                  <div className="flex items-center justify-between">
                    <span className="dl-label">Select Tag</span>
                    <button
                      type="button"
                      onClick={() => setTagPickerOpen(false)}
                      className="text-[#b9b09f] hover:text-white"
                      aria-label="Close tag picker"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                  <span className="text-[10px] uppercase tracking-wider text-[#a79f8f]">Standard Tags</span>
                  <div className="flex flex-wrap gap-1">
                  {tagCatalog.map((tag) => {
                    const activeTag = tags.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => toggleTag(tag.id)}
                        className={
                          "rounded px-2 py-0.5 text-[11px] font-semibold transition " +
                          (activeTag
                            ? "bg-[#5ca9b5] text-[#10130d]"
                            : "bg-white/10 text-[#d8cfc0] hover:bg-white/20")
                        }
                      >
                        {tag.label}
                      </button>
                    );
                  })}
                  </div>
                  <span className="text-[10px] text-[#a79f8f]">Up to 3 tags.</span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Edit Category Panel */}
          <div className="dl-sidebar-section">
            <div className="flex items-center justify-between">
              <span className="dl-label">Edit Category</span>
              {active ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={activeCategoryIndex <= 0}
                    onClick={() => moveCategory(active.key, -1)}
                    className="rounded bg-white/10 p-1 text-[#ffefd7] disabled:opacity-30 hover:bg-white/20"
                    title="Move category up"
                  >
                    <ChevronUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={activeCategoryIndex < 0 || activeCategoryIndex >= categories.length - 1}
                    onClick={() => moveCategory(active.key, 1)}
                    className="rounded bg-white/10 p-1 text-[#ffefd7] disabled:opacity-30 hover:bg-white/20"
                    title="Move category down"
                  >
                    <ChevronDown className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={categories.length <= 1}
                    onClick={() => removeCategory(active.key)}
                    className="rounded bg-white/10 p-1 text-[#e88777] disabled:opacity-30 hover:bg-red-900/40"
                    title="Delete category"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ) : null}
            </div>

            {active ? (
              <>
                <div>
                  <label className="text-[11px] text-[#b9b09f] block mb-0.5" htmlFor="cat-name-input">
                    Name
                  </label>
                  <input
                    id="cat-name-input"
                    value={active.name}
                    onChange={(event) =>
                      patchCategory(active.key, (c) => ({ ...c, name: event.target.value }))
                    }
                    className="dl-input"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#b9b09f] block mb-0.5" htmlFor="cat-desc-input">
                    Description
                  </label>
                  <textarea
                    id="cat-desc-input"
                    rows={2}
                    value={active.description}
                    placeholder="Optional category notes…"
                    onChange={(event) =>
                      patchCategory(active.key, (c) => ({ ...c, description: event.target.value }))
                    }
                    className="dl-textarea resize-y"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-[#e3d9c6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active.optional}
                    onChange={(event) =>
                      patchCategory(active.key, (c) => ({ ...c, optional: event.target.checked }))
                    }
                  />
                  Optional
                </label>
              </>
            ) : (
              <p className="text-xs text-[#a8a090]">Select or add a category on the Build tab.</p>
            )}
          </div>

          {/* Selected Item Panel (in-category item click / speech bubble) */}
          {selectedMod && selectedCategory ? (
            <div className="dl-sidebar-section dl-selected-item" aria-label="Selected item">
              <div className="flex items-start gap-2.5">
                {selectedItem?.image ? (
                  <img
                    src={selectedItem.image}
                    alt=""
                    width={44}
                    height={44}
                    referrerPolicy="no-referrer"
                    className="size-11 shrink-0 rounded object-contain bg-black/40"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[#ffefd7] leading-tight">
                    {selectedItem?.name ?? `Item #${selectedMod.id}`}
                  </div>
                  <div className="text-[11px] text-[#99ffd6]">
                    {selectedItem ? `${money(selectedItem.cost)} souls · Tier ${selectedItem.tier}` : ""}
                    <span className="text-[#a79f8f]"> · in {selectedCategory.name}</span>
                  </div>
                  {selectedMod.imbueTarget > 0 ? (
                    <div className="text-[11px] text-[#e7c8ff]">
                      Imbue: {abilityById.get(selectedMod.imbueTarget)?.name ?? selectedMod.imbueTarget}
                    </div>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="text-[#b9b09f] hover:text-white"
                  aria-label="Close item details"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              {selectedItem && (selectedItem.innate.length > 0 || selectedItem.effects.length > 0) ? (
                <ul className="flex flex-col gap-0.5 text-[11px] text-[#e3d9c6]">
                  {[...selectedItem.innate, ...selectedItem.effects].slice(0, 8).map((stat, i) => (
                    <li key={i} className="flex gap-1.5">
                      {stat.v ? <span className="font-bold text-[#99ffd6]">{stat.v}</span> : null}
                      <span>{stat.n}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {selectedItem?.body ? (
                <p
                  className="text-[11px] leading-snug text-[#c7bfae]"
                  dangerouslySetInnerHTML={{ __html: selectedItem.body }}
                />
              ) : null}
              <label className="flex flex-col gap-1 text-[11px] text-[#c7daf2]">
                Custom Note <span className="text-[#a79f8f]">(Optional)</span>
                <textarea
                  ref={noteInputRef}
                  rows={2}
                  value={selectedMod.annotation}
                  placeholder="When to buy, matchup tip…"
                  onChange={(e) =>
                    patchCategory(selectedCategory.key, (cat) => ({
                      ...cat,
                      mods: cat.mods.map((m, i) =>
                        i === selected!.index ? { ...m, annotation: e.target.value } : m,
                      ),
                    }))
                  }
                  className="dl-textarea resize-y"
                />
              </label>
              {selectedItem?.imbue || selectedMod.imbueTarget > 0 ? (
                <label className="flex flex-col gap-1 text-[11px] text-[#e7c8ff]">
                  Imbue Ability Target
                  <select
                    value={selectedMod.imbueTarget}
                    onChange={(e) =>
                      patchCategory(selectedCategory.key, (cat) => ({
                        ...cat,
                        mods: cat.mods.map((m, i) =>
                          i === selected!.index ? { ...m, imbueTarget: Number(e.target.value) } : m,
                        ),
                      }))
                    }
                    className="dl-select"
                  >
                    <option value={0}>None</option>
                    {heroAbilities.map((ab) => (
                      <option key={ab.id} value={ab.id}>
                        {ab.slot}. {ab.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <button
                type="button"
                onClick={() => removeAt(selectedCategory.key, selected!.index)}
                className="self-start rounded bg-red-900/60 px-2 py-0.5 text-[11px] font-semibold text-[#ffd8d2] hover:bg-red-800/80"
              >
                Remove from {selectedCategory.name}
              </button>
            </div>
          ) : null}

          {/* Ability Point Order Panel */}
          <div className="dl-sidebar-section">
            <div className="flex items-center justify-between gap-2">
              <span className="dl-label">Ability Point Order</span>
              <button
                type="button"
                onClick={() => setEditingOrder((o) => !o)}
                className="rounded bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#ffefd7] hover:bg-white/25"
              >
                {editingOrder ? "Done" : "Edit"}
              </button>
            </div>

            {orderMismatch ? (
              <div className="rounded bg-amber-950/60 border border-amber-500/40 p-2 text-[11px] text-amber-100">
                <p>Ability order is from another hero. It is kept as-is until you change it.</p>
                {recommended.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setClicks(recommended);
                      forgetCode();
                    }}
                    className="mt-1.5 rounded bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-[#10130d]"
                  >
                    Use {hero?.name}&apos;s recommended order
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="flex items-center justify-between text-[11px] text-[#c5bcab]">
              <span>
                {clicks.length > 0
                  ? `Custom order · ${currentPoints}/${TOTAL_POINTS} pts`
                  : orderHero === undefined
                    ? "Loading recommended order…"
                    : `Recommended · ${currentPoints}/${TOTAL_POINTS} pts`}
              </span>
              {recommended.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setClicks(recommended);
                    forgetCode();
                  }}
                  className="text-[#99ffd6] hover:underline font-semibold"
                >
                  Fill Recommended
                </button>
              ) : null}
            </div>

            <ol className="dl-order-timeline" aria-label="Ability point order timeline">
              {shownClicks.length === 0 ? (
                <li className="text-[11px] text-[#a79f8f]">No ability steps yet.</li>
              ) : null}
              {shownClicks.map((click, idx) => {
                const info = abilityById.get(click.ability);
                const src = info?.icon ? `${import.meta.env.BASE_URL}abilities/${info.icon}` : null;
                const custom = (clicks.length > 0 || recommended.length > 0) && !orderMismatch;
                return (
                  <li
                    key={`${click.ability}-${idx}`}
                    className="dl-order-step"
                    data-editing={editingOrder && custom ? "true" : "false"}
                    title={`${idx + 1}. ${info?.name ?? `Ability ${click.ability}`} (${click.rank === 0 ? "Unlock" : `+${click.rank}`})`}
                  >
                    {src ? (
                      <img src={src} alt={info?.name ?? ""} width={22} height={22} className="size-[22px] object-contain" />
                    ) : (
                      <span className="text-[11px] font-bold">{info?.slot ?? "?"}</span>
                    )}
                    <span className="dl-order-rank">{click.rank === 0 ? "U" : `+${click.rank}`}</span>
                    {editingOrder && custom ? (
                      <button
                        type="button"
                        className="dl-order-remove"
                        aria-label={`Remove step ${idx + 1}`}
                        title="Remove this step"
                        onClick={() => removeAbilityStep(idx)}
                      >
                        <X className="size-2.5" strokeWidth={3} />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ol>

            {editingOrder ? (
              <div className="flex flex-col gap-2 pt-1">
                <p className="text-[11px] text-[#b9b09f] leading-snug">
                  {(clicks.length > 0 || recommended.length > 0) && !orderMismatch
                    ? "Click an ability below (or on the bottom bar) to add it to the order. Click the X on a step to remove it."
                    : "Click an ability below (or on the bottom bar) to start a custom order, or use Fill Recommended and then remove steps with X."}
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {heroAbilities.map((ab) => {
                    const next = canQueueAbilityClick(ab.id);
                    const meta = abilityById.get(ab.id);
                    const src = meta?.icon ? `${import.meta.env.BASE_URL}abilities/${meta.icon}` : null;
                    return (
                      <button
                        key={ab.id}
                        type="button"
                        disabled={!next.ok}
                        onClick={() => tryQueueAbilityClick(ab.id)}
                        title={`${ab.name} (${next.ok ? next.label : next.label})`}
                        aria-label={`Add ${ab.name} to ability order`}
                        className="dl-order-ability"
                      >
                        {src ? (
                          <img src={src} alt="" width={28} height={28} className="size-7 object-contain" />
                        ) : (
                          <span className="grid size-7 place-items-center rounded-full bg-black/40 text-[10px]">
                            {ab.slot}
                          </span>
                        )}
                        <span className="text-[9px] font-bold text-[#99ffd6]">{next.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clicks.length === 0}
                    onClick={() => {
                      setClicks((c) => c.slice(0, -1));
                      forgetCode();
                    }}
                    className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-[11px] text-[#ffefd7] disabled:opacity-35 hover:bg-white/20"
                  >
                    <Undo2 className="size-3" /> Undo
                  </button>
                  <button
                    type="button"
                    disabled={clicks.length === 0}
                    onClick={() => {
                      setClicks([]);
                      forgetCode();
                    }}
                    className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-[11px] text-[#e88777] disabled:opacity-35 hover:bg-red-900/35"
                  >
                    Clear
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[#a79f8f] leading-snug">
                To set the recommended Ability Upgrade order, hit Edit and skill each ability in the order you want.
              </p>
            )}
          </div>

          {/* Save / Copy & Cancel / Reset */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void copyBuild()}
              disabled={!hero || packing}
              className="dl-btn-save flex-1"
            >
              <Copy className="size-3.5" aria-hidden="true" />
              {packing ? "Packing…" : copied ? "Copied Code" : "Copy Build Code"}
            </button>
            <button type="button" onClick={resetToNewBuild} className="dl-btn-cancel" title="Reset build">
              <RotateCcw className="size-3.5 inline mr-1" aria-hidden="true" />
              Reset
            </button>
          </div>

          {error ? <p className="text-xs text-[#ff9b8a]">{error}</p> : null}
          {output ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="dl-label">Exported KLUv/ Code</span>
                <button
                  type="button"
                  onClick={() => setOutput("")}
                  className="text-[11px] text-[#b9b09f] hover:text-white"
                >
                  Hide
                </button>
              </div>
              <textarea
                readOnly
                value={output}
                rows={3}
                spellCheck={false}
                aria-label="Build code"
                className="dl-textarea font-mono text-[11px]"
              />
            </div>
          ) : null}
        </aside>

        {/* ── Right Pane: 6 Vertical Icon Tabs + Active Shop/Build Sheet ── */}
        <div className="dl-main-wrap">
          <div className="dl-shop-shell">
            <div className="dl-tabs" role="tablist" aria-label="Build editor tabs">
              {TAB_CONFIG.map((t) => {
                const isSelected = view === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    id={`dl-tab-${t.id}`}
                    aria-selected={isSelected}
                    aria-label={t.label}
                    title={t.label}
                    onClick={() => setView(t.id)}
                    className="dl-tab"
                    style={
                      {
                        "--tab-color": t.color,
                        "--tab-rest": t.rest,
                      } as CSSProperties
                    }
                  >
                    {t.id === "builds" ? (
                      <Star className="size-7 relative z-[1]" strokeWidth={2.2} aria-hidden="true" />
                    ) : t.id === "popular" ? (
                      <ThumbsUp className="size-7 relative z-[1]" strokeWidth={2.2} aria-hidden="true" />
                    ) : (
                      <img src={shopAsset(t.icon!)} alt="" width={40} height={40} aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>

            <div role="tabpanel" aria-labelledby={`dl-tab-${view}`} className="min-w-0">
              {view === "builds" ? (
                <BuildCanvasView
                  buildName={name}
                  listedSouls={listedSouls}
                  categories={categories}
                  activeKey={active?.key ?? null}
                  compactAll={compactAll}
                  collapsedKeys={collapsedKeys}
                  selected={selected}
                  fine={fine}
                  heroAbilities={heroAbilities}
                  abilityName={(id) => abilityById.get(id)?.name}
                  abilityIcon={(id) => {
                    const icon = abilityById.get(id)?.icon;
                    return icon ? `${import.meta.env.BASE_URL}abilities/${icon}` : undefined;
                  }}
                  onCopyBuild={() => void copyBuild()}
                  onToggleCompact={() => {
                    setCompactAll((c) => !c);
                    setCollapsedKeys(new Set());
                  }}
                  onAddCategory={() => {
                    const cat = blankCategory("New Category");
                    pendingScrollKey.current = cat.key;
                    setCategories((current) => [...current, cat]);
                    setActiveKey(cat.key);
                    setSelected(null);
                    setCompactAll(false);
                    forgetCode();
                  }}
                  onActivate={(key) => setActiveKey(key)}
                  onReorderCategory={reorderCategory}
                  onResizeCategory={resizeCategory}
                  onRemoveCategory={removeCategory}
                  onSelect={(key, index) => {
                    setSelected({ key, index });
                    setActiveKey(key);
                  }}
                  onEditNote={(key, index) => {
                    setSelected({ key, index });
                    setActiveKey(key);
                    setNoteFocusTick((t) => t + 1);
                  }}
                  onPatchMod={(key, index, patch) =>
                    patchCategory(key, (cat) => ({
                      ...cat,
                      mods: cat.mods.map((m, i) => (i === index ? { ...m, ...patch } : m)),
                    }))
                  }
                  onMoveMod={moveMod}
                  onRemoveMod={removeAt}
                  onShowTip={showTip}
                  onHideTip={scheduleHide}
                />
              ) : view === "popular" ? (
                <PopularItemsView
                  hero={hero}
                  items={popularItems}
                  query={query}
                  onQueryChange={setQuery}
                  activeCategoryName={active?.name ?? "Early Game"}
                  inActiveCategory={inActiveCategory}
                  inBuild={inBuild}
                  fine={fine}
                  onItemClick={onShopClick}
                  onItemContextMenu={onShopContextMenu}
                  onShowTip={showTip}
                  onHideTip={scheduleHide}
                />
              ) : view === "all" ? (
                <AllItemsView
                  items={shopItems}
                  filters={allFilters}
                  onFiltersChange={setAllFilters}
                  query={query}
                  onQueryChange={setQuery}
                  activeCategoryName={active?.name ?? "Early Game"}
                  inActiveCategory={inActiveCategory}
                  inBuild={inBuild}
                  fine={fine}
                  onItemClick={onShopClick}
                  onItemContextMenu={onShopContextMenu}
                  onShowTip={showTip}
                  onHideTip={scheduleHide}
                />
              ) : (
                <CatalogSheetView
                  slot={view}
                  items={shopItems}
                  query={query}
                  onQueryChange={setQuery}
                  activeCategoryName={active?.name ?? "Early Game"}
                  inActiveCategory={inActiveCategory}
                  inBuild={inBuild}
                  fine={fine}
                  onItemClick={onShopClick}
                  onItemContextMenu={onShopContextMenu}
                  onShowTip={showTip}
                  onHideTip={scheduleHide}
                />
              )}
            </div>
          </div>

          {/* ── Bottom 4-Ability Bar (matching all 6 in-game screenshots) ── */}
          {heroAbilities.length > 0 ? (
            <div className="dl-ability-bar" aria-label="Hero abilities">
              {heroAbilities.map((ab) => {
                const tier = activeTiers.get(ab.id) ?? -1;
                const meta = abilityById.get(ab.id);
                const src = meta?.icon ? `${import.meta.env.BASE_URL}abilities/${meta.icon}` : null;
                const next = canQueueAbilityClick(ab.id);
                return (
                  <button
                    key={ab.id}
                    type="button"
                    onClick={() => {
                      if (!editingOrder) setEditingOrder(true);
                      else tryQueueAbilityClick(ab.id);
                    }}
                    className="dl-ability-btn"
                    title={
                      editingOrder
                        ? `${ab.name} (${next.ok ? next.label : next.label})`
                        : `${ab.name} — click to edit ability order`
                    }
                  >
                    <span className="dl-ability-pips" aria-hidden="true">
                      {[1, 2, 3].map((pip) => (
                        <span key={pip} className="dl-ability-pip" data-on={tier >= pip ? "true" : "false"} />
                      ))}
                    </span>
                    <span className="dl-ability-disc">
                      {src ? (
                        <img
                          src={src}
                          alt={ab.name}
                          width={40}
                          height={40}
                          className="size-10 object-contain invert"
                        />
                      ) : (
                        <span className="text-sm font-bold text-[#141923]">{ab.name.slice(0, 2)}</span>
                      )}
                      <span className="dl-ability-key">{ab.slot}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      {tip && tipItem ? (
        <ItemTip
          item={tipItem}
          anchor={tip.anchor}
          pinned={tip.pinned}
          actionLabel={
            tip.pinned
              ? active?.mods.some((mod) => mod.id === tipItem.id)
                ? `Remove from ${active.name}`
                : `Add to ${active?.name ?? "Build"}`
              : undefined
          }
          onAction={
            tip.pinned
              ? () => {
                  toggleItem(tipItem);
                  setTip(null);
                }
              : undefined
          }
          onClose={() => setTip(null)}
          onEnter={cancelHide}
          onLeave={scheduleHide}
        />
      ) : null}
      {toast ? (
        <div className="dl-toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </section>
  );
}

/* ── Build Canvas View ──────────────────────────────────────────────── */
type ItemDrag = { kind: "item"; key: number; index: number };
type CategoryDrag = { kind: "category"; key: number };

function BuildCanvasView({
  buildName,
  listedSouls,
  categories,
  activeKey,
  compactAll,
  collapsedKeys,
  selected,
  fine,
  heroAbilities,
  abilityName,
  abilityIcon,
  onCopyBuild,
  onToggleCompact,
  onAddCategory,
  onActivate,
  onReorderCategory,
  onResizeCategory,
  onRemoveCategory,
  onSelect,
  onEditNote,
  onPatchMod,
  onMoveMod,
  onRemoveMod,
  onShowTip,
  onHideTip,
}: {
  buildName: string;
  listedSouls: number;
  categories: Category[];
  activeKey: number | null;
  compactAll: boolean;
  collapsedKeys: Set<number>;
  selected: Pick | null;
  fine: boolean;
  heroAbilities: AbilityInfo[];
  abilityName: (id: number) => string | undefined;
  abilityIcon: (id: number) => string | undefined;
  onCopyBuild: () => void;
  onToggleCompact: () => void;
  onAddCategory: () => void;
  onActivate: (key: number) => void;
  onReorderCategory: (fromKey: number, toKey: number) => void;
  onResizeCategory: (key: number, width: number) => void;
  onRemoveCategory: (key: number) => void;
  onSelect: (key: number, index: number) => void;
  onEditNote: (key: number, index: number) => void;
  onPatchMod: (key: number, index: number, patch: Partial<Mod>) => void;
  onMoveMod: (fromKey: number, fromIndex: number, toKey: number, toIndex: number) => void;
  onRemoveMod: (key: number, index: number) => void;
  onShowTip: (id: number, anchor: HTMLElement, pinned: boolean) => void;
  onHideTip: () => void;
}) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [canvasInner, setCanvasInner] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const style = window.getComputedStyle(canvas);
      setCanvasInner(
        Math.max(0, canvas.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  const dragRef = useRef<ItemDrag | CategoryDrag | null>(null);
  const [dragKind, setDragKind] = useState<"item" | "category" | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<number | null>(null);
  const [imbueMenu, setImbueMenu] = useState<{ key: number; index: number } | null>(null);
  const [descTip, setDescTip] = useState<{ key: number; x: number; y: number } | null>(null);
  const [resizing, setResizing] = useState<{ key: number; startX: number; startWidth: number; scale: number } | null>(
    null,
  );
  const [liveWidth, setLiveWidth] = useState<{ key: number; width: number } | null>(null);

  useEffect(() => {
    if (!imbueMenu) return;
    function onDoc(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-imbue-menu], [data-imbue-star]")) return;
      setImbueMenu(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setImbueMenu(null);
    }
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [imbueMenu]);

  useEffect(() => {
    if (!resizing) return;
    const current = resizing;
    function onMove(event: PointerEvent) {
      const next = current.startWidth + (event.clientX - current.startX) / current.scale;
      setLiveWidth({ key: current.key, width: next });
    }
    function onUp(event: PointerEvent) {
      const next = current.startWidth + (event.clientX - current.startX) / current.scale;
      onResizeCategory(current.key, next);
      setResizing(null);
      setLiveWidth(null);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [resizing, onResizeCategory]);

  /** Game width units → CSS px. Full width (1100) fills the canvas. */
  function unitScale() {
    const canvas = canvasRef.current;
    if (!canvas) return 1;
    const style = window.getComputedStyle(canvas);
    const inner = canvas.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return Math.max(0.2, inner / FULL_CATEGORY_WIDTH);
  }

  function readItemDrag(event: DragEvent): ItemDrag | null {
    const live = dragRef.current;
    if (live?.kind === "item") return live;
    const raw = event.dataTransfer.getData("text/plain");
    if (!raw.startsWith("item:")) return null;
    const [, keyRaw, indexRaw] = raw.split(":");
    const key = Number(keyRaw);
    const index = Number(indexRaw);
    if (!Number.isInteger(key) || !Number.isInteger(index)) return null;
    return { kind: "item", key, index };
  }

  function endDrag() {
    dragRef.current = null;
    setDragKind(null);
    setDropTargetKey(null);
  }

  const descCategory = descTip ? categories.find((c) => c.key === descTip.key) : undefined;

  return (
    <div className="dl-build-sheet">
      <div className="dl-build-header">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onCopyBuild}
            className="dl-header-copy"
            title="Copy build to clipboard"
            aria-label="Copy build to clipboard"
          >
            <Link2 className="size-4" aria-hidden="true" />
          </button>
          <h2 className="truncate">{buildName || "Untitled Build"}</h2>
          <span className="rounded bg-[#132024]/80 px-2 py-0.5 text-xs font-bold text-[#99ffd6]">
            {money(listedSouls)} souls
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-active={compactAll ? "true" : "false"}
            onClick={onToggleCompact}
            className="dl-header-pill"
          >
            {compactAll ? <Maximize2 className="size-3.5" /> : <Minimize2 className="size-3.5" />}
            {compactAll ? "Expand All" : "Compact All"}
          </button>
          <button type="button" onClick={onAddCategory} className="dl-header-pill dl-header-pill-add">
            <Plus className="size-3.5" />
            Add Category
          </button>
        </div>
      </div>

      <div className="dl-build-canvas" ref={canvasRef} data-resizing={resizing ? "true" : "false"}>
        {categories.map((category) => {
          const isActive = category.key === activeKey;
          const isCollapsed = compactAll || collapsedKeys.has(category.key);
          const widthUnits =
            liveWidth?.key === category.key ? liveWidth.width : category.width > 0 ? category.width : FULL_CATEGORY_WIDTH;
          const clampedUnits = Math.max(MIN_CATEGORY_WIDTH, Math.min(FULL_CATEGORY_WIDTH, widthUnits));
          const fullWidth = clampedUnits >= FULL_CATEGORY_WIDTH - 1;
          const selectedIdx = selected?.key === category.key ? selected.index : null;
          const menuOpen = imbueMenu?.key === category.key;

          return (
            <div
              key={category.key}
              data-cat-key={category.key}
              className="dl-cat-box"
              data-active={isActive ? "true" : "false"}
              data-collapsed={isCollapsed ? "true" : "false"}
              data-drop-target={dropTargetKey === category.key && dragKind === "category" ? "true" : "false"}
              data-menu-open={menuOpen ? "true" : "false"}
              data-width-units={Math.round(clampedUnits * 100) / 100}
              style={
                fullWidth || canvasInner <= 0
                  ? { flexBasis: "100%", width: "100%", maxWidth: "100%" }
                  : {
                      // Exact game units → px, so imported widths keep their proportions and
                      // neighbours wrap exactly when their widths (plus borders) exceed the row.
                      flexBasis: `${(clampedUnits / FULL_CATEGORY_WIDTH) * canvasInner}px`,
                      width: `${(clampedUnits / FULL_CATEGORY_WIDTH) * canvasInner}px`,
                      maxWidth: "100%",
                    }
              }
              onClick={() => onActivate(category.key)}
              onDragOver={(event) => {
                if (dragRef.current?.kind === "category") {
                  if (dragRef.current.key !== category.key) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDropTargetKey(category.key);
                  }
                  return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                setDropTargetKey((k) => (k === category.key ? null : k));
              }}
              onDrop={(event) => {
                event.preventDefault();
                const live = dragRef.current;
                if (live?.kind === "category") {
                  onReorderCategory(live.key, category.key);
                  endDrag();
                  return;
                }
                const from = readItemDrag(event);
                if (from) onMoveMod(from.key, from.index, category.key, category.mods.length);
                endDrag();
              }}
            >
              <div
                className="dl-cat-bar"
                draggable={fine && categories.length > 1}
                title={categories.length > 1 ? "Drag to move this category" : undefined}
                onDragStart={(event) => {
                  if ((event.target as Element).closest("button, input")) {
                    event.preventDefault();
                    return;
                  }
                  dragRef.current = { kind: "category", key: category.key };
                  setDragKind("category");
                  event.dataTransfer.setData("text/plain", `category:${category.key}`);
                  event.dataTransfer.effectAllowed = "move";
                  onActivate(category.key);
                }}
                onDragEnd={endDrag}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-sm text-[#ffefd7] truncate">{category.name}</span>
                  {category.optional ? (
                    <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#ffefd7]">
                      Optional
                    </span>
                  ) : null}
                  {isActive ? (
                    <span className="dl-cat-selected-pill" title="Shop items are added to this category">
                      Selected
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={categories.length <= 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveCategory(category.key);
                    }}
                    className="dl-cat-delete"
                    title="Delete category"
                    aria-label={`Delete category ${category.name}`}
                  >
                    <X className="size-3.5" strokeWidth={2.6} />
                  </button>
                </div>
              </div>

              {!isCollapsed ? (
                <>
                  {category.mods.length === 0 ? (
                    <div className="px-3 pt-4 pb-1 text-xs text-white/75">
                      Empty category. Pick items from Popular, All Items, Weapon, Spirit, or Vitality to add here.
                    </div>
                  ) : (
                    <div className="dl-cat-grid">
                      {category.mods.map((mod, idx) => {
                        const item = byId.get(mod.id);
                        const imbueCapable = Boolean(item?.imbue) || mod.imbueTarget > 0;
                        const stamped = mod.imbueTarget > 0 ? abilityIcon(mod.imbueTarget) : undefined;
                        const menuHere = imbueMenu?.key === category.key && imbueMenu.index === idx;
                        return (
                          <div
                            key={`${category.key}-${idx}-${mod.id}`}
                            className="dl-cat-item"
                            data-selected={selectedIdx === idx ? "true" : "false"}
                            data-menu-open={menuHere ? "true" : "false"}
                          >
                            <DeadlockCard
                              item={item}
                              fallbackId={mod.id}
                              selected={selectedIdx === idx}
                              draggable={fine}
                              onClick={(event) => {
                                event.stopPropagation();
                                onSelect(category.key, idx);
                              }}
                              onContextMenu={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                onRemoveMod(category.key, idx);
                              }}
                              onShow={(anchor) => {
                                if (fine && item) onShowTip(mod.id, anchor, false);
                              }}
                              onHide={onHideTip}
                              onDragStart={(event) => {
                                dragRef.current = { kind: "item", key: category.key, index: idx };
                                setDragKind("item");
                                event.dataTransfer.setData("text/plain", `item:${category.key}:${idx}`);
                                event.dataTransfer.effectAllowed = "move";
                              }}
                              onDragEnd={endDrag}
                              onDragOver={(event) => {
                                if (dragRef.current?.kind === "category") return;
                                event.preventDefault();
                              }}
                              onDrop={(event) => {
                                if (dragRef.current?.kind === "category") return;
                                event.preventDefault();
                                event.stopPropagation();
                                const from = readItemDrag(event);
                                if (from) {
                                  const rect = event.currentTarget.getBoundingClientRect();
                                  const after = event.clientX > rect.left + rect.width / 2;
                                  onMoveMod(from.key, from.index, category.key, after ? idx + 1 : idx);
                                }
                                endDrag();
                              }}
                            />

                            {stamped || mod.imbueTarget > 0 ? (
                              <span
                                className="dl-imbue-stamp"
                                title={`Imbue: ${abilityName(mod.imbueTarget) ?? mod.imbueTarget}`}
                              >
                                {stamped ? <img src={stamped} alt="" /> : <Star className="size-3" />}
                              </span>
                            ) : null}

                            <div className="dl-item-tools">
                              {imbueCapable ? (
                                <button
                                  type="button"
                                  data-imbue-star
                                  className="dl-item-tool dl-item-tool-star"
                                  data-on={mod.imbueTarget > 0 || menuHere ? "true" : "false"}
                                  title="Imbue: choose an ability"
                                  aria-label={`Choose imbue ability for ${item?.name ?? "item"}`}
                                  aria-expanded={menuHere}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelect(category.key, idx);
                                    setImbueMenu(menuHere ? null : { key: category.key, index: idx });
                                  }}
                                >
                                  <Star className="size-3" fill="currentColor" />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="dl-item-tool dl-item-tool-remove"
                                title="Remove from category"
                                aria-label={`Remove ${item?.name ?? "item"} from ${category.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveMod(category.key, idx);
                                }}
                              >
                                <X className="size-3" strokeWidth={3} />
                              </button>
                              <button
                                type="button"
                                className="dl-item-tool dl-item-tool-note"
                                data-on={mod.annotation ? "true" : "false"}
                                title={mod.annotation ? "Edit item note" : "Add item note"}
                                aria-label={`${mod.annotation ? "Edit" : "Add"} note for ${item?.name ?? "item"}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEditNote(category.key, idx);
                                }}
                              >
                                <MessageSquare className="size-3" fill={mod.annotation ? "currentColor" : "none"} />
                              </button>
                            </div>

                            {menuHere ? (
                              <div
                                className="dl-imbue-menu"
                                data-imbue-menu
                                role="menu"
                                aria-label="Imbue"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="dl-imbue-menu-title">Imbue</div>
                                {heroAbilities.map((ab) => {
                                  const icon = abilityIcon(ab.id);
                                  return (
                                    <button
                                      key={ab.id}
                                      type="button"
                                      role="menuitemradio"
                                      aria-checked={mod.imbueTarget === ab.id}
                                      data-on={mod.imbueTarget === ab.id ? "true" : "false"}
                                      onClick={() => {
                                        onPatchMod(category.key, idx, {
                                          imbueTarget: mod.imbueTarget === ab.id ? 0 : ab.id,
                                        });
                                        setImbueMenu(null);
                                      }}
                                    >
                                      <span className="dl-imbue-menu-icon">
                                        {icon ? <img src={icon} alt="" /> : ab.slot}
                                      </span>
                                      <span className="truncate">{ab.name}</span>
                                    </button>
                                  );
                                })}
                                {heroAbilities.length === 0 ? (
                                  <div className="px-2 py-1 text-[11px] text-[#d8cfc0]">Loading abilities…</div>
                                ) : null}
                                {mod.imbueTarget > 0 ? (
                                  <button
                                    type="button"
                                    className="dl-imbue-menu-clear"
                                    onClick={() => {
                                      onPatchMod(category.key, idx, { imbueTarget: 0 });
                                      setImbueMenu(null);
                                    }}
                                  >
                                    Clear imbue
                                  </button>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Empty blue space: hover shows the category description. */}
                  <div
                    className="dl-cat-empty"
                    onMouseMove={(e) => {
                      if (!category.description || !fine) return;
                      setDescTip({ key: category.key, x: e.clientX, y: e.clientY });
                    }}
                    onMouseLeave={() => setDescTip((t) => (t?.key === category.key ? null : t))}
                  />
                </>
              ) : null}

              <div
                className="dl-cat-resize"
                role="separator"
                aria-orientation="vertical"
                aria-label={`Resize category ${category.name}`}
                title="Drag to resize"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  onActivate(category.key);
                  const box = e.currentTarget.parentElement?.getBoundingClientRect();
                  const scale = unitScale();
                  const startWidth = box ? box.width / scale : clampedUnits;
                  setResizing({ key: category.key, startX: e.clientX, startWidth, scale });
                }}
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          );
        })}
      </div>

      {descTip && descCategory?.description ? (
        <div
          className="dl-cat-desc-tip"
          role="tooltip"
          style={{ left: descTip.x + 14, top: descTip.y + 16 }}
        >
          <strong>{descCategory.name}</strong>
          <span>{descCategory.description}</span>
        </div>
      ) : null}
    </div>
  );
}

/* ── 4-Panel Catalog Sheet (Fairfax / Curiosity Catalog / MPS) ──────── */
function CatalogSheetView({
  slot,
  items,
  query,
  onQueryChange,
  activeCategoryName,
  inActiveCategory,
  inBuild,
  fine,
  onItemClick,
  onItemContextMenu,
  onShowTip,
  onHideTip,
}: {
  slot: ShopSlot;
  items: readonly ShopItem[];
  query: string;
  onQueryChange: (q: string) => void;
  activeCategoryName: string;
  inActiveCategory: Set<number>;
  inBuild: Set<number>;
  fine: boolean;
  onItemClick: (item: ShopItem, event: MouseEvent<HTMLButtonElement>) => void;
  onItemContextMenu: (item: ShopItem, event: MouseEvent<HTMLButtonElement>) => void;
  onShowTip: (id: number, anchor: HTMLElement, pinned: boolean) => void;
  onHideTip: () => void;
}) {
  const meta = SHOP_META[slot];
  const geom = SHEET_GEOMETRY[slot];
  const slotItems = useMemo(
    () =>
      items
        .filter((item) => item.slot === slot)
        .sort((a, b) => a.tier - b.tier || a.cost - b.cost || compareHeroNames(a.name, b.name)),
    [items, slot],
  );
  const trimmed = query.trim();

  return (
    <div
      className={`dl-catalog-sheet dl-catalog-${slot}`}
      style={
        {
          "--catalog-art": `url("${shopAsset(`catalog-${slot}.webp`)}")`,
          "--catalog-paper": `url("${shopAsset(`paper-${slot}.webp`)}")`,
        } as CSSProperties
      }
    >
      <div className="dl-sheet-search" title={`Adding items to ${activeCategoryName}`}>
        <Search className="size-3.5 text-[#ffefd7]/75" aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={`Search ${slot}…`}
          aria-label={`Search ${slot} items`}
        />
        {query ? (
          <button type="button" onClick={() => onQueryChange("")} className="text-[#ffefd7]/70 hover:text-white">
            <X className="size-3" />
          </button>
        ) : null}
      </div>

      {TIER_LIST.map((tier) => {
        const t = geom[tier];
        const tierItems = slotItems.filter((item) => item.tier === tier);
        return (
          <section
            key={tier}
            className={`dl-catalog-tier dl-catalog-tier-${tier}`}
            style={
              {
                "--tier-x": cqw(t.x),
                "--tier-y": cqw(t.y),
                "--tier-width": cqw(t.width),
                "--price-x": cqw(t.price.x - t.x),
                "--price-y": cqw(t.price.y - t.y),
                "--price-width": cqw(t.price.width),
                "--price-size": cqw(t.price.size),
                "--price-line": cqw(t.price.lineHeight),
              } as CSSProperties
            }
            aria-label={`${meta.brand} Tier ${tier}, ${TIER_COSTS[tier]} souls`}
          >
            <div className="flex items-center">
              <span className="dl-catalog-price">{TIER_COSTS[tier]}</span>
              <span className="dl-catalog-tier-label">Tier {tier}</span>
            </div>
            <div className="dl-catalog-cards">
              {tierItems.map((item) => {
                const matches = !trimmed || heroSearchRank(item.name, trimmed, item.id) !== null;
                return (
                  <DeadlockCard
                    key={item.id}
                    item={item}
                    dimmed={!matches}
                    inCategory={inActiveCategory.has(item.id)}
                    inBuild={inBuild.has(item.id)}
                    onClick={(e) => onItemClick(item, e)}
                    onContextMenu={(e) => onItemContextMenu(item, e)}
                    onShow={(anchor) => {
                      if (fine) onShowTip(item.id, anchor, false);
                    }}
                    onHide={onHideTip}
                  />
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/* ── All Items View (Grid tab) ──────────────────────────────────────── */

/** Dropdown of stat checkboxes under one of the six filter categories. */
function ShopFilterMenu({
  category,
  anchor,
  selected,
  onToggle,
  onClose,
}: {
  category: ShopFilterCategory;
  anchor: HTMLElement;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    const rect = anchor.getBoundingClientRect();
    const width = ref.current?.offsetWidth ?? 220;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setPos({ left, top: rect.bottom + 4 });
  }, [anchor, category]);

  useEffect(() => {
    function onDoc(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (ref.current?.contains(target) || anchor.contains(target)) return;
      if (target instanceof Element && target.closest(".dl-filter-btn")) return;
      onClose();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
    };
  }, [anchor, onClose]);

  const row = (s: ShopFilterStat, nested: boolean) => (
    <label key={s.id} className={`dl-filter-option${nested ? " is-nested" : ""}`}>
      <input type="checkbox" checked={selected.has(s.id)} onChange={() => onToggle(s.id)} />
      <span>{s.label}</span>
    </label>
  );

  return createPortal(
    <div
      ref={ref}
      className="dl-filter-menu"
      role="group"
      aria-label={`${category.label} filters`}
      data-filter-menu={category.id}
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
    >
      <div className="dl-filter-menu-title">{category.label}</div>
      {category.entries.map((entry) =>
        entry.kind === "stat" ? (
          row(entry.stat, false)
        ) : (
          <div key={entry.label} className="dl-filter-group">
            <div className="dl-filter-group-label">{entry.label}</div>
            {entry.stats.map((s) => row(s, true))}
          </div>
        ),
      )}
    </div>,
    document.body,
  );
}

function AllItemsView({
  items,
  filters,
  onFiltersChange,
  query,
  onQueryChange,
  activeCategoryName,
  inActiveCategory,
  inBuild,
  fine,
  onItemClick,
  onItemContextMenu,
  onShowTip,
  onHideTip,
}: {
  items: readonly ShopItem[];
  filters: ReadonlySet<string>;
  onFiltersChange: (f: ReadonlySet<string>) => void;
  query: string;
  onQueryChange: (q: string) => void;
  activeCategoryName: string;
  inActiveCategory: Set<number>;
  inBuild: Set<number>;
  fine: boolean;
  onItemClick: (item: ShopItem, event: MouseEvent<HTMLButtonElement>) => void;
  onItemContextMenu: (item: ShopItem, event: MouseEvent<HTMLButtonElement>) => void;
  onShowTip: (id: number, anchor: HTMLElement, pinned: boolean) => void;
  onHideTip: () => void;
}) {
  const trimmed = query.trim();
  const [openMenu, setOpenMenu] = useState<{ id: AllItemsFilter; anchor: HTMLElement } | null>(null);
  const closeMenu = useMemo(() => () => setOpenMenu(null), []);
  // In-game, filters and search dim non-matching items in place instead of hiding them.
  const filtered = useMemo(
    () => items.slice().sort((a, b) => a.tier - b.tier || a.cost - b.cost || compareHeroNames(a.name, b.name)),
    [items],
  );
  function matches(item: ShopItem) {
    if (!itemMatchesShopFilters(item.id, filters)) return false;
    if (trimmed && heroSearchRank(item.name, trimmed, item.id) === null) return false;
    return true;
  }
  function toggleStat(id: string) {
    const next = new Set(filters);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onFiltersChange(next);
  }
  const matchCount = filtered.filter(matches).length;
  const filtering = filters.size > 0 || trimmed.length > 0;
  const openCategory = openMenu ? SHOP_FILTER_CATEGORIES.find((c) => c.id === openMenu.id) : undefined;

  return (
    <div className="dl-all-sheet">
      <div className="dl-all-bar">
        <div className="flex flex-wrap items-center gap-1.5">
          {SHOP_FILTER_CATEGORIES.map((f) => {
            const count = categoryStats(f).filter((s) => filters.has(s.id)).length;
            const open = openMenu?.id === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={count > 0}
                aria-expanded={open}
                aria-haspopup="true"
                data-filter-category={f.id}
                onClick={(event) =>
                  setOpenMenu(open ? null : { id: f.id, anchor: event.currentTarget })
                }
                className={"dl-filter-btn" + (open ? " is-open" : "")}
              >
                {f.label}
                {count > 0 ? <span className="dl-filter-count">{count}</span> : null}
                <ChevronDown className="dl-filter-caret" aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5 rounded bg-[#2a2824] border border-white/20 px-2.5 py-1">
          <Search className="size-3.5 text-[#ffefd7]/70" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search items…"
            aria-label="Search all items"
            className="w-36 bg-transparent text-xs text-[#ffefd7] outline-none"
          />
          {query ? (
            <button type="button" onClick={() => onQueryChange("")} className="text-[#ffefd7]/70 hover:text-white">
              <X className="size-3" />
            </button>
          ) : null}
        </div>
      </div>

      {openMenu && openCategory ? (
        <ShopFilterMenu
          category={openCategory}
          anchor={openMenu.anchor}
          selected={filters}
          onToggle={toggleStat}
          onClose={closeMenu}
        />
      ) : null}

      {filters.size > 0 ? (
        <div className="dl-filter-active" data-active-filters="true">
          <span className="dl-filter-active-label">Active Filters:</span>
          {[...filters].map((id) => (
            <button
              key={id}
              type="button"
              className="dl-filter-chip"
              onClick={() => toggleStat(id)}
              title="Remove this filter"
            >
              {SHOP_FILTER_LABELS[id] ?? id}
              <X className="size-3" aria-hidden="true" />
            </button>
          ))}
          <span className="dl-filter-active-count">
            {matchCount} of {filtered.length} items match
          </span>
          <button type="button" className="dl-filter-clear" onClick={() => onFiltersChange(new Set())}>
            Clear
          </button>
        </div>
      ) : null}

      <div className="dl-all-body">
        <div className="dl-all-header">
          <div className="dl-col-banner dl-col-banner-weapon">
            <span>WEAPON</span>
            <small>Stock up!</small>
          </div>
          <div className="dl-col-banner dl-col-banner-spirit">
            <span>SPIRIT</span>
            <small>Big deal!</small>
          </div>
          <div className="dl-col-banner dl-col-banner-vitality">
            <span>VITALITY</span>
            <small>Feel good!</small>
          </div>
        </div>

        <div className="px-3 py-1.5 text-[11px] font-semibold text-[#1c1a14] bg-black/10">
          Adding items to <span className="underline">{activeCategoryName}</span> · Left-click to add, right-click to
          remove
        </div>

        {TIER_LIST.map((tier) => {
          const tierItems = filtered.filter((item) => item.tier === tier);
          if (tierItems.length === 0) return null;
          return (
            <section key={tier} className="dl-all-tier" data-filtering={filtering ? "true" : "false"}>
              <h3 className="dl-all-price">{TIER_COSTS[tier]}</h3>
              <div className="dl-all-cols">
                {SHOP_SLOTS_ORDER.map((slot) => {
                  const colItems = tierItems.filter((item) => item.slot === slot);
                  return (
                    <div key={slot} className={`dl-all-col dl-all-col-${slot}`}>
                      <div className="dl-col-cards">
                        {colItems.map((item) => (
                          <DeadlockCard
                            key={item.id}
                            item={item}
                            dimmed={!matches(item)}
                            inCategory={inActiveCategory.has(item.id)}
                            inBuild={inBuild.has(item.id)}
                            onClick={(e) => onItemClick(item, e)}
                            onContextMenu={(e) => onItemContextMenu(item, e)}
                            onShow={(anchor) => {
                              if (fine) onShowTip(item.id, anchor, false);
                            }}
                            onHide={onHideTip}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* ── Popular Items View (Thumbs-Up tab) ─────────────────────────────── */
function PopularItemsView({
  hero,
  items,
  query,
  onQueryChange,
  activeCategoryName,
  inActiveCategory,
  inBuild,
  fine,
  onItemClick,
  onItemContextMenu,
  onShowTip,
  onHideTip,
}: {
  hero?: { id: number; name: string };
  items: readonly ShopItem[];
  query: string;
  onQueryChange: (q: string) => void;
  activeCategoryName: string;
  inActiveCategory: Set<number>;
  inBuild: Set<number>;
  fine: boolean;
  onItemClick: (item: ShopItem, event: MouseEvent<HTMLButtonElement>) => void;
  onItemContextMenu: (item: ShopItem, event: MouseEvent<HTMLButtonElement>) => void;
  onShowTip: (id: number, anchor: HTMLElement, pinned: boolean) => void;
  onHideTip: () => void;
}) {
  const trimmed = query.trim();
  const filtered = useMemo(
    () =>
      items
        .filter((item) => (!trimmed ? true : heroSearchRank(item.name, trimmed, item.id) !== null))
        .sort((a, b) => a.tier - b.tier || a.cost - b.cost || compareHeroNames(a.name, b.name)),
    [items, trimmed],
  );

  return (
    <div className="dl-all-sheet">
      <div className="dl-popular-banner">
        <div className="flex items-center gap-3">
          {hero ? <HeroPortrait id={hero.id} name={hero.name} /> : null}
          <div>
            <h2>POPULAR ITEMS</h2>
            <p className="text-xs italic text-[#ffe6c9]/90">
              grab &apos;em while they&apos;re hot! · Adding to <strong>{activeCategoryName}</strong>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 rounded bg-black/35 border border-white/25 px-2.5 py-1">
          <Search className="size-3.5 text-[#fff0d5]/80" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Filter popular…"
            aria-label="Filter popular items"
            className="w-32 bg-transparent text-xs text-[#fff0d5] outline-none placeholder:text-[#fff0d5]/60"
          />
        </div>
      </div>

      <div className="dl-all-body">
        <div className="dl-all-header">
          <div className="dl-col-banner dl-col-banner-weapon">
            <span>WEAPON</span>
            <small>Stock up!</small>
          </div>
          <div className="dl-col-banner dl-col-banner-spirit">
            <span>SPIRIT</span>
            <small>Big deal!</small>
          </div>
          <div className="dl-col-banner dl-col-banner-vitality">
            <span>VITALITY</span>
            <small>Feel good!</small>
          </div>
        </div>

        {TIER_LIST.map((tier) => {
          const tierItems = filtered.filter((item) => item.tier === tier);
          if (tierItems.length === 0) return null;
          return (
            <section key={tier} className="dl-all-tier">
              <h3 className="dl-all-price">{TIER_COSTS[tier]}</h3>
              <div className="dl-all-cols">
                {SHOP_SLOTS_ORDER.map((slot) => {
                  const colItems = tierItems.filter((item) => item.slot === slot);
                  return (
                    <div key={slot} className={`dl-all-col dl-all-col-${slot}`}>
                      <div className="dl-col-cards">
                        {colItems.map((item) => (
                          <DeadlockCard
                            key={item.id}
                            item={item}
                            inCategory={inActiveCategory.has(item.id)}
                            inBuild={inBuild.has(item.id)}
                            onClick={(e) => onItemClick(item, e)}
                            onContextMenu={(e) => onItemContextMenu(item, e)}
                            onShow={(anchor) => {
                              if (fine) onShowTip(item.id, anchor, false);
                            }}
                            onHide={onHideTip}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* ── Tall 76x114 Deadlock Item Card ─────────────────────────────────── */
function DeadlockCard({
  item,
  fallbackId,
  compact = false,
  dimmed = false,
  selected = false,
  inCategory = false,
  inBuild = false,
  draggable = false,
  onClick,
  onContextMenu,
  onShow,
  onHide,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: {
  item?: ShopItem;
  fallbackId?: number;
  compact?: boolean;
  dimmed?: boolean;
  selected?: boolean;
  inCategory?: boolean;
  inBuild?: boolean;
  draggable?: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  onShow: (anchor: HTMLButtonElement) => void;
  onHide: () => void;
  onDragStart?: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd?: (event: DragEvent<HTMLButtonElement>) => void;
  onDragOver?: (event: DragEvent<HTMLButtonElement>) => void;
  onDrop?: (event: DragEvent<HTMLButtonElement>) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const slot: ShopSlot = item?.slot ?? "weapon";
  const tier = Math.min(4, Math.max(1, item?.tier ?? 1));
  const label = item ? item.name : `Item ${fallbackId ?? ""}`;

  return (
    <button
      type="button"
      draggable={draggable}
      data-slot={slot}
      data-tier={tier}
      data-selected={selected ? "true" : "false"}
      className={`dl-card${item?.active ? " is-active" : ""}${compact ? " is-compact" : ""}${dimmed ? " is-dimmed" : ""}`}
      aria-label={`${label}${item ? `, ${money(item.cost)} souls` : ""}${inCategory ? ", in selected category" : inBuild ? ", in build" : ""}`}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onMouseEnter={(e) => onShow(e.currentTarget)}
      onMouseLeave={onHide}
      onFocus={(e) => onShow(e.currentTarget)}
      onBlur={onHide}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <span className="dl-hover-fx" aria-hidden="true">
        <i />
        <i />
      </span>

      <span className="dl-card-art">
        {item && item.image && !imgFailed ? (
          <img
            src={item.image}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span className="grid size-full place-items-center text-xs font-bold text-[#10130d]">
            {fallbackId ?? tier}
          </span>
        )}
        {item?.imbue ? <span className="dl-imbue">IMBUE</span> : null}
      </span>

      <span className="dl-card-name">
        <span>{label}</span>
      </span>

      {inBuild || inCategory ? (
        <span className="dl-card-inbuild" aria-hidden="true">
          Already in Build
        </span>
      ) : null}
    </button>
  );
}
