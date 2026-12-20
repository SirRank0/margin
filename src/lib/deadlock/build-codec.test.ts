import assert from "node:assert/strict";
import test from "node:test";
import { encodeHeroBuild, readHeroBuild, readPublicBuild } from "./build-codec.ts";

test("a hero build round-trips the shop columns and the ability order", () => {
  const clicks = [
    { ability: 2206337006, rank: 0 as const },
    { ability: 2206337006, rank: 1 as const },
    { ability: 1656913918, rank: 2 as const },
    { ability: 2702908623, rank: 5 as const },
  ];
  const encoded = encodeHeroBuild({
    heroId: 25,
    name: "  Flask first  ",
    columns: [
      { name: "Weapon", itemIds: [3776945997] },
      { name: "Vitality", itemIds: [] },
      { name: "Spirit", itemIds: [968099481, 2462046703] },
    ],
    clicks,
  });
  const read = readHeroBuild(encoded);
  assert.equal(read.heroId, 25);
  assert.equal(read.name, "Flask first");
  assert.deepEqual(
    read.columns.map((column) => column.name),
    ["Weapon", "Vitality", "Spirit"],
  );
  assert.deepEqual(read.columns[0]?.itemIds, [3776945997]);
  assert.deepEqual(read.columns[1]?.itemIds, []);
  assert.deepEqual(read.columns[2]?.itemIds, [968099481, 2462046703]);
  assert.equal(read.columns[0]?.width, 300);
  assert.ok((read.columns[2]?.height ?? 0) > (read.columns[1]?.height ?? 0));
  assert.deepEqual(read.clicks, clicks);
});

test("category notes, item annotations, and ability notes survive a round trip", () => {
  const encoded = encodeHeroBuild({
    heroId: 15,
    name: "Gunbop",
    description: "Max 2 first",
    tags: [0, 4],
    columns: [
      {
        name: "Early",
        description: "Lane",
        optional: false,
        width: 1100,
        height: 140,
        mods: [
          { id: 1254091416, annotation: "Versus Vindicta", sellPriority: 2 },
          { id: 3696726732, flexSlots: 1, imbueTarget: 1928108461 },
        ],
      },
      { name: "Flex", description: "", optional: true, mods: [] },
    ],
    clicks: [{ ability: 1928108461, rank: 0, annotation: "Start here" }],
  });
  const read = readHeroBuild(encoded);
  assert.equal(read.description, "Max 2 first");
  assert.deepEqual(read.tags, [4]);
  assert.equal(read.columns[0]?.description, "Lane");
  assert.equal(read.columns[0]?.optional, false);
  assert.equal(read.columns[0]?.width, 1100);
  assert.equal(read.columns[0]?.mods[0]?.annotation, "Versus Vindicta");
  assert.equal(read.columns[0]?.mods[0]?.sellPriority, 2);
  assert.equal(read.columns[0]?.mods[1]?.flexSlots, 1);
  assert.equal(read.columns[0]?.mods[1]?.imbueTarget, 1928108461);
  assert.equal(read.columns[1]?.optional, true);
  assert.deepEqual(read.clicks, [{ ability: 1928108461, rank: 0, annotation: "Start here" }]);
});

test("a public build payload becomes the same canvas", () => {
  const read = readPublicBuild({
    hero_id: 15,
    name: "KING OF FIRE RATE",
    description: "Ultra GunBop",
    tags: [0, 0, 3],
    details: {
      mod_categories: [
        {
          name: "Early",
          description: "Core Items on Start",
          width: 1081,
          height: 147,
          mods: [{ ability_id: 1254091416, annotation: "Versus Vindicta\n", sell_priority: null }],
        },
      ],
      ability_order: {
        currency_changes: [
          { ability_id: 1928108461, currency_type: 2, delta: -1, annotation: null },
          { ability_id: 2521902222, currency_type: 1, delta: -5, annotation: "Max this" },
        ],
      },
    },
  });
  assert.equal(read.heroId, 15);
  assert.equal(read.columns[0]?.mods[0]?.annotation, "Versus Vindicta");
  assert.deepEqual(read.tags, [3]);
  assert.deepEqual(read.clicks, [
    { ability: 1928108461, rank: 0 },
    { ability: 2521902222, rank: 5, annotation: "Max this" },
  ]);
});

test("buildId and originBuildId round-trip, and new builds default buildId to 1", () => {
  const fromScratch = encodeHeroBuild({
    heroId: 19,
    name: "Fresh Shiv",
    columns: [{ name: "Early Game", mods: [{ id: 1342610602 }] }],
    clicks: [],
  });
  const readScratch = readHeroBuild(fromScratch);
  assert.equal(readScratch.buildId, 1);
  assert.equal(readScratch.originBuildId, undefined);

  const imported = encodeHeroBuild({
    buildId: 421987,
    originBuildId: 1084,
    heroId: 19,
    name: "Imported Shiv",
    columns: [{ name: "Early Game", mods: [{ id: 1342610602 }] }],
    clicks: [],
  });
  const readImported = readHeroBuild(imported);
  assert.equal(readImported.buildId, 421987);
  assert.equal(readImported.originBuildId, 1084);
});

test("long descriptions are preserved without 280-char truncation", () => {
  const longDesc = "Detailed build guide. ".repeat(25).trim();
  assert.ok(longDesc.length > 400);
  const encoded = encodeHeroBuild({
    buildId: 99,
    heroId: 19,
    name: "Long Desc Build",
    description: longDesc,
    columns: [{ name: "Early", mods: [] }],
    clicks: [],
  });
  const read = readHeroBuild(encoded);
  assert.equal(read.description, longDesc);
});

test("readPublicBuild preserves hero_build_id and origin_build_id", () => {
  const read = readPublicBuild({
    hero_build_id: 778560,
    origin_build_id: 1084,
    hero_id: 72,
    name: "Public Build",
    details: { mod_categories: [] },
  });
  assert.equal(read.buildId, 778560);
  assert.equal(read.originBuildId, 1084);
});

test("category width and height survive a base64 + zstd copy-paste round trip", async () => {
  const { compressBuild, decompressBuild } = await import("./zstd.ts");
  const { encodeBase64, decodeBase64 } = await import("./build-codec.ts");
  const encoded = encodeHeroBuild({
    heroId: 72,
    name: "Side by side",
    columns: [
      { name: "Early Game", width: 750, height: 165, itemIds: [1342610602] },
      { name: "Optional", width: 258, height: 165, optional: true, itemIds: [] },
      { name: "Lane Core", width: 423.75, height: 294, itemIds: [] },
      { name: "Egg", width: 100, height: 162.75, itemIds: [] },
    ],
    clicks: [],
  });
  const code = encodeBase64(await compressBuild(encoded));
  const read = readHeroBuild(await decompressBuild(decodeBase64(code)));
  assert.deepEqual(
    read.columns.map((column) => column.width),
    [750, 258, 423.75, 100],
  );
  assert.deepEqual(
    read.columns.map((column) => column.height),
    [165, 165, 294, 162.75],
  );
});

test("category width and height use Deadlock's float fields 4 and 5", () => {
  const encoded = encodeHeroBuild({
    heroId: 72,
    name: "Wire",
    columns: [{ name: "Lane Core", width: 423.75, height: 294, itemIds: [] }],
    clicks: [],
  });
  // Walk the protobuf wire format by hand: details (field 10, length-delimited) → category (field 1).
  function fields(buf: Uint8Array) {
    const out: Array<{ field: number; wire: number; bytes?: Uint8Array; value?: number }> = [];
    let i = 0;
    while (i < buf.length) {
      let key = 0;
      let shift = 0;
      for (;;) {
        const b = buf[i++]!;
        key |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) break;
        shift += 7;
      }
      const field = key >>> 3;
      const wire = key & 7;
      if (wire === 2) {
        let len = 0;
        let s = 0;
        for (;;) {
          const b = buf[i++]!;
          len |= (b & 0x7f) << s;
          if ((b & 0x80) === 0) break;
          s += 7;
        }
        out.push({ field, wire, bytes: buf.subarray(i, i + len) });
        i += len;
      } else if (wire === 5) {
        out.push({ field, wire, bytes: buf.subarray(i, i + 4) });
        i += 4;
      } else if (wire === 0) {
        let value = 0;
        let s = 0;
        for (;;) {
          const b = buf[i++]!;
          value |= (b & 0x7f) << s;
          if ((b & 0x80) === 0) break;
          s += 7;
        }
        out.push({ field, wire, value });
      } else {
        throw new Error(`unexpected wire ${wire}`);
      }
    }
    return out;
  }
  const details = fields(encoded).find((f) => f.field === 10 && f.wire === 2);
  assert.ok(details?.bytes);
  const category = fields(details.bytes).find((f) => f.field === 1 && f.wire === 2);
  assert.ok(category?.bytes);
  const inner = fields(category.bytes);
  const width = inner.find((f) => f.field === 4);
  const height = inner.find((f) => f.field === 5);
  assert.equal(width?.wire, 5);
  assert.equal(height?.wire, 5);
  const f32 = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, 4).getFloat32(0, true);
  assert.equal(f32(width!.bytes!), 423.75);
  assert.equal(f32(height!.bytes!), 294);
});
