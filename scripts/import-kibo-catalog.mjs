import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { elementNames } from "../src/simulation/types.ts";

const kibodexRevision = "422dcd9eb776dc51868f4ca4764639eb600875c1";
const gameRevision = "629eb112976d309c0f288b7fa77594ff2ee618a3";
const root = fileURLToPath(new URL("../", import.meta.url));
const checkout = process.argv[2];
const detailDirectory = process.argv[3];
if (
  !checkout ||
  execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim() !== kibodexRevision
) {
  throw new Error(
    `キボ図鑑の ${kibodexRevision} のチェックアウトを指定してください。`,
  );
}

const json = (path) => JSON.parse(readFileSync(join(checkout, path), "utf8"));
const readings = json("data/kibo-name-search-aliases.json");
const nicknames = json("data/kibo-nicknames.json");
const portraitSources = json("data/kibo-image-sources.json");
const database = new DatabaseSync(join(checkout, "public/kibo.sqlite"), {
  readOnly: true,
});

const gamePetUrl = `https://raw.githubusercontent.com/X-Zero-L/AzurPromiliaData/${gameRevision}/CN/tables/pet.json`;
const gamePetResponse = await fetch(gamePetUrl, {
  signal: AbortSignal.timeout(30_000),
});
if (!gamePetResponse.ok)
  throw new Error(
    `キボの設定を取得できませんでした。HTTP ${gamePetResponse.status}`,
  );
const gamePets = new Map(
  (await gamePetResponse.json()).rows.map((row) => [String(row.id), row]),
);

const existing = {
  500042: ["giganshaura", "536028", "533815"],
  500134: ["gayaku", "532082", "533817"],
  500166: ["lulunefi", "532082", "533817"],
  500168: ["radiva", "532082", "533817"],
  500185: ["morphore", "536026", "533815"],
  500206: ["trango", "532103", "533825"],
  500260: ["cloneck", "532082", "533817"],
  500313: ["mofline", "536002", "533823"],
  500364: ["amaltheia", "536010", "533817"],
  500370: ["froglemi", "532085", "533817"],
  500558: ["black-white-wuan", "532070", "533817"],
  500611: ["dream-nine-tail", "536020", "533825"],
  500753: ["dying-light-starmie", "532051", "533817"],
  500766: ["dragblaze", "536024", "533815"],
  500818: ["karabird", "532052", "533825"],
};

const allFactors = Object.fromEntries(
  database
    .prepare(
      "SELECT id, name_ja, rarity, description_ja FROM kibo_factor ORDER BY id",
    )
    .all()
    .map(({ id, name_ja, rarity, description_ja }) => [
      id,
      { name: name_ja, rarity, description: description_ja },
    ]),
);
const innatePreference = [
  "532082",
  "532085",
  "532076",
  "532067",
  "532073",
  "532052",
  "532049",
  "532040",
  "532043",
  "532046",
  "532055",
  "532061",
  "532064",
  "532058",
  "532103",
  "532088",
  "532094",
  "532100",
  "532097",
  "532091",
  "532079",
  "532070",
];
const preferredShiny = {
  攻撃: ["533815", "533825", "533818"],
  一撃: ["533815", "533825", "533818"],
  支援: ["533817", "533823", "533809"],
  回復: ["533817", "533823", "533809"],
};
const elements = new Map(
  Object.entries(elementNames).map(([id, label]) => [label, id]),
);
const groups = new Map(
  ["刻印", "攻撃", "回復", "強化", "弱体・妨害", "特殊スタック", "その他"].map(
    (label) => [label, new Set()],
  ),
);

async function preciseAttributes({ game_id, number, source_build }) {
  const url = `https://promilia.wiki/content/v2/details/pet/${game_id}.json.gz`;
  let bytes;
  if (detailDirectory) {
    bytes = readFileSync(join(detailDirectory, `${game_id}.gz`));
  } else {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  const detail = JSON.parse(bytes[0] === 0x1f ? gunzipSync(bytes) : bytes);
  if (
    detail.schemaVersion !== "azpr-content/2" ||
    detail.module !== "pet" ||
    detail.id !== game_id ||
    detail.iconographyNumber.replace(/^0+/u, "") !==
      number.replace(/^0+/u, "") ||
    detail.petAcquisition?.sourcePackageVersion !== source_build ||
    !detail.petAttributeModel?.preciseBaseAttributes?.length
  )
    throw new Error(`キボ ${game_id} の基礎能力値の版を照合できません。`);
  return detail.petAttributeModel.preciseBaseAttributes;
}

function stat(stats, precise, id, isRatio = false) {
  const row = stats.find((entry) => entry.id === id);
  const value = precise.find((entry) => entry.id === id)?.values[99];
  if (
    !Number.isFinite(value) ||
    row?.values[99] !== Math.floor(value) ||
    row.isRatio !== isRatio
  )
    throw new Error(`レベル100のステータス ${id} を確認できません。`);
  return isRatio ? value / 10_000 : value;
}

function development({ stages, manual }) {
  const manualBonuses = ({ levels }) => levels.map(({ bonuses }) => bonuses);
  const rewards = manualBonuses(manual[0]);
  if (
    manual.some(
      (group) =>
        JSON.stringify(manualBonuses(group)) !== JSON.stringify(rewards),
    )
  )
    throw new Error("図鑑の強化報酬を照合できません。");
  const totals = {};
  const bonuses = [
    ...stages.flatMap(({ nodes }) => nodes.flatMap(({ bonuses }) => bonuses)),
    ...rewards.flat(),
  ];
  for (const { id, value, isRatio } of bonuses) {
    if (!Number.isFinite(value))
      throw new Error(`育成のステータス ${id} が不正です。`);
    totals[id] =
      (totals[id] ?? 0) + (isRatio ? Math.round(value * 100) : value);
  }
  return {
    flatAttack: totals["2001"] ?? 0,
    flatDefense: totals["2003"] ?? 0,
    flatHp: totals["2005"] ?? 0,
    breakValue: totals["230"] ?? 0,
    criticalRate: (totals["7"] ?? 0) / 10_000,
    exCriticalRate: (totals["231"] ?? 0) / 10_000,
    exStrength: totals["229"] ?? 0,
  };
}

function text(value) {
  if (typeof value !== "string" || !value.trim() || /\{\d+\}/u.test(value))
    throw new Error(`キボ図鑑の日本語原文を確認できません。${value}`);
  return value;
}

function battleEffects(skills) {
  const tags = new Set();
  const effects = skills.flatMap(({ variants }) =>
    variants.flatMap(({ levels }) => levels.flatMap(({ effects }) => effects)),
  );
  for (const { tag, category } of effects) {
    const group = groups.get(category);
    if (!group)
      throw new Error(`戦闘効果の種類「${category}」を確認できません。`);
    tags.add(text(tag));
    group.add(tag);
  }
  return [...tags];
}

const query = database.prepare(`
  SELECT number, name_ja, type, elements, game_id, facts_json, growth_stage, source_build
  FROM kibo
  WHERE growth_stage IN ('成熟期', '超限体')
    AND NOT EXISTS (
      SELECT 1 FROM kibo AS source, json_each(source.facts_json, '$.evolutionSteps') AS step
      WHERE step.value ->> '$.from' = kibo.game_id
    )
  ORDER BY number
`);
const candidates = database.prepare(`
  SELECT factor_id, kind FROM kibo_factor_candidate WHERE game_id = ? ORDER BY factor_id
`);
const entries = {};
const activeFactors = new Set();
const portraits = [];
const catalogRows = query.all();
const preciseStats = {};
for (let index = 0; index < catalogRows.length; index += 8) {
  await Promise.all(
    catalogRows.slice(index, index + 8).map(async (row) => {
      preciseStats[row.game_id] = await preciseAttributes(row);
    }),
  );
}
for (const row of catalogRows) {
  const gameId = text(row.game_id);
  const name = text(row.name_ja);
  const number = text(row.number);
  const role = text(row.type);
  const gamePet = gamePets.get(gameId);
  const [id, defaultInnate, defaultShiny] = existing[gameId] ?? [
    `kibo-${gameId}`,
  ];
  const stage = row.growth_stage === "超限体" ? 4 : 3;
  if (
    !Object.hasOwn(preferredShiny, role) ||
    !gamePet?.isBattle ||
    gamePet.petStage !== stage
  )
    throw new Error(`キボ ${gameId} の戦闘設定と成長段階を照合できません。`);
  if (portraitSources[gameId]?.sourceBuild !== `CN_PC_${row.source_build}`)
    throw new Error(`キボ ${gameId} の画像の版を照合できません。`);
  const petElements = JSON.parse(row.elements).map((label) =>
    elements.get(label),
  );
  if (
    !petElements.length ||
    petElements.some((element) => !element || element === "neutral")
  )
    throw new Error(`キボ ${gameId} の属性を確認できません。`);

  const candidateRows = candidates.all(gameId);
  const innateChoices = candidateRows
    .filter(({ kind }) => kind === "innate")
    .map(({ factor_id }) => factor_id);
  const shinyChoices = candidateRows
    .filter(({ kind }) => kind === "shiny")
    .map(({ factor_id }) => factor_id);
  if (
    gamePet.petTalentDna.split("|").sort().join("|") !==
      innateChoices.join("|") ||
    gamePet.specialDna.split("|").sort().join("|") !== shinyChoices.join("|")
  )
    throw new Error(`キボ ${gameId} の因子候補を照合できません。`);
  const highestRarity = Math.max(
    ...innateChoices.map((id) => allFactors[id].rarity),
  );
  const bestInnate = innateChoices.filter(
    (id) => allFactors[id].rarity === highestRarity,
  );
  const innate =
    defaultInnate ??
    innatePreference.find((id) => bestInnate.includes(id)) ??
    bestInnate[0];
  const shiny =
    defaultShiny ??
    preferredShiny[role].find((id) => shinyChoices.includes(id)) ??
    shinyChoices[0];
  if (!innateChoices.includes(innate) || !shinyChoices.includes(shiny))
    throw new Error(`キボ ${gameId} の初期因子が候補にありません。`);
  for (const factor of [innate, ...shinyChoices]) activeFactors.add(factor);

  const { stats, progress, battle } = JSON.parse(row.facts_json);
  const precise = preciseStats[gameId];
  const aliases = [
    ...(readings[name] ?? []),
    ...nicknames
      .filter(
        (group) =>
          group.names?.includes(name) || group.numbers?.includes(number),
      )
      .flatMap(({ aliases }) => aliases),
  ];
  entries[id] = {
    gameId,
    number,
    name,
    aliases: [...new Set(aliases.map(text))],
    elements: petElements,
    role,
    battleEffects: battleEffects(battle),
    innate,
    shiny,
    shinyChoices,
    growth: {
      baseAttack: stat(stats, precise, "1"),
      baseDefense: stat(stats, precise, "3"),
      baseHp: stat(stats, precise, "5"),
      baseExStrength: stat(stats, precise, "229"),
      breakValue: stat(stats, precise, "230"),
      criticalRate: stat(stats, precise, "7", true),
    },
    development: development(progress),
  };
  if (!Object.hasOwn(existing, gameId)) portraits.push([gameId, id]);
}

if (
  Object.keys(entries).length === 0 ||
  Object.values(existing).some(([id]) => !Object.hasOwn(entries, id))
)
  throw new Error("キボ図鑑に必要な個体が見つかりません。");
const factors = Object.fromEntries(
  [...activeFactors].sort().map((id) => {
    const { name, description } = allFactors[id];
    return [id, { name: text(name), description: text(description) }];
  }),
);
const effectCategories = Object.fromEntries(
  [...groups]
    .filter(([, tags]) => tags.size)
    .map(([category, tags]) => [category, [...tags].sort()]),
);

const dataPath = "src/simulation/kibo-catalog-data.json";
const formattedData = execFileSync(
  join(root, "node_modules/.bin/biome"),
  ["format", "--stdin-file-path", dataPath],
  { cwd: root, input: JSON.stringify({ entries, factors, effectCategories }) },
);
writeFileSync(join(root, dataPath), formattedData);
for (const [gameId, id] of portraits)
  copyFileSync(
    join(checkout, "public/kibo-images", `${gameId}.webp`),
    join(root, "public/images/party", `${id}.webp`),
  );
