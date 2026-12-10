import {
  type AnimaId,
  animaMatchesRole,
  animaOptions,
  animaStages,
  defaultAnimaStage,
} from "./anima.ts";
import { abby } from "./characters/abby.ts";
import { anais } from "./characters/anais.ts";
import { cathbelle } from "./characters/cathbelle.ts";
import { faridah } from "./characters/faridah.ts";
import { hanYouyou } from "./characters/han-youyou.ts";
import { katalua } from "./characters/katalua.ts";
import { lanXiangzi } from "./characters/lan-xiangzi.ts";
import { luruka } from "./characters/luruka.ts";
import { maple } from "./characters/maple.ts";
import { metsa } from "./characters/metsa.ts";
import { mitty } from "./characters/mitty.ts";
import { nono } from "./characters/nono.ts";
import { peipei } from "./characters/peipei.ts";
import { pengpeng } from "./characters/pengpeng.ts";
import { rubina } from "./characters/rubina.ts";
import { shalle } from "./characters/shalle.ts";
import { starborn } from "./characters/starborn.ts";
import { tushanXiaoyu } from "./characters/tushan-xiaoyu.ts";
import { second } from "./combat.ts";
import { type EquipmentId, equipmentOptions } from "./equipment.ts";
import { fixedEquipment } from "./equipment-stats.ts";
import {
  equipKibo,
  type KiboId,
  maxKiboBondStats,
  resolveKiboShiny,
} from "./kibo.ts";
import type { KiboFactorId } from "./kibo-catalog.ts";
import {
  equipActor,
  fourStarTuningStats,
  maxAscensionStats,
  maxFavorabilityStats,
  type StatSource,
  type TuningStats,
} from "./stats.ts";
import type { Member, Scenario } from "./types.ts";

export type Loadout = {
  kibo: KiboId;
  kiboShiny?: KiboFactorId;
  anima: AnimaId;
  equipment: EquipmentId;
  characterStage?: number;
  animaStage?: number;
};

type PartyIds = readonly [
  main: string,
  firstSupport: string,
  secondSupport: string,
];
type PartyLoadout = Pick<Loadout, "kibo" | "equipment">;

type SupportPreset = { id: string; kibo: KiboId };
type PartyPreset = {
  mainKibo: KiboId;
  supports: readonly [SupportPreset, SupportPreset];
};
type PartyPresets = Readonly<Partial<Record<string, PartyPreset>>>;

const oneMinute = 60 * second;
export const fourMinutes = 240 * second;
export const battleDurations = [oneMinute, fourMinutes] as const;

export const partyPresets: Readonly<Partial<Record<number, PartyPresets>>> = {
  [oneMinute]: {
    "tushan-xiaoyu": {
      mainKibo: "morphore",
      supports: [
        { id: "faridah", kibo: "cloneck" },
        { id: "metsa", kibo: "radiva" },
      ],
    },
    rubina: {
      mainKibo: "dragblaze",
      supports: [
        { id: "luruka", kibo: "radiva" },
        { id: "nono", kibo: "dream-nine-tail" },
      ],
    },
    shalle: {
      mainKibo: "morphore",
      supports: [
        { id: "faridah", kibo: "radiva" },
        { id: "luruka", kibo: "cloneck" },
      ],
    },
    peipei: {
      mainKibo: "giganshaura",
      supports: [
        { id: "faridah", kibo: "cloneck" },
        { id: "starborn", kibo: "radiva" },
      ],
    },
  },
  [fourMinutes]: {
    "tushan-xiaoyu": {
      mainKibo: "morphore",
      supports: [
        { id: "cathbelle", kibo: "mofline" },
        { id: "starborn", kibo: "radiva" },
      ],
    },
    rubina: {
      mainKibo: "dragblaze",
      supports: [
        { id: "nono", kibo: "dream-nine-tail" },
        { id: "luruka", kibo: "radiva" },
      ],
    },
    shalle: {
      mainKibo: "morphore",
      supports: [
        { id: "luruka", kibo: "black-white-wuan" },
        { id: "faridah", kibo: "radiva" },
      ],
    },
    peipei: {
      mainKibo: "morphore",
      supports: [
        { id: "luruka", kibo: "lulunefi" },
        { id: "faridah", kibo: "black-white-wuan" },
      ],
    },
  },
};

export const characterStages = [0, 1, 2, 3, 4, 5, 6] as const;

export type ConfiguredMember = Member & {
  characterStage: (typeof characterStages)[number];
  kiboId: KiboId;
  kiboShiny: KiboFactorId;
  actionGuide: { label: string; summary: string };
};

type PresetMember = Pick<
  ConfiguredMember,
  "character" | "isMain" | "actionGuide"
> &
  Pick<Loadout, "kibo" | "anima" | "equipment"> & {
    hasFavorability?: false;
    kibosByMain?: Readonly<Partial<Record<string, readonly KiboId[]>>>;
  } & (
    | { rarity: 4; tuningStats?: TuningStats }
    | { rarity: 5; tuningStats: TuningStats }
  );

export function animaStatsFor(id: AnimaId): StatSource {
  const anima = animaOptions[id];
  return {
    baseAttack: anima.attack,
    baseDefense: anima.defense,
    baseHp: anima.hp,
    breakValue: anima.breakValue,
    defenseRate: anima.defenseRate,
    hpRate: anima.hpRate,
    bonuses: anima.bonus,
  };
}

function equip(
  member: PresetMember,
  overrides?: Partial<Loadout>,
): ConfiguredMember {
  const { character, isMain } = member;
  const equipment = overrides?.equipment ?? member.equipment;
  const kiboId = overrides?.kibo ?? member.kibo;
  const kiboShiny = resolveKiboShiny(kiboId, overrides?.kiboShiny).id;
  const characterStage =
    characterStages.find((stage) => stage === overrides?.characterStage) ??
    (member.rarity === 4 ? 6 : 0);
  const tuningStats = member.tuningStats ?? fourStarTuningStats;
  const selectedAnima = overrides?.anima ?? member.anima;
  const anima = animaMatchesRole(selectedAnima, character.actor)
    ? selectedAnima
    : member.anima;
  const animaStage =
    anima === selectedAnima
      ? animaStages.find((stage) => stage === overrides?.animaStage)
      : undefined;
  const gear = fixedEquipment.get(character.actor.id);
  if (!gear)
    throw new Error(`${character.actor.name}の装備データがありません。`);
  const actor = equipActor(character.actor, [
    maxAscensionStats,
    ...(character.starBlessings ? [character.starBlessings] : []),
    ...(characterStage >= 3 ? [tuningStats[3]] : []),
    ...(characterStage >= 5 ? [tuningStats[5]] : []),
    ...(member.hasFavorability === false ? [] : [maxFavorabilityStats]),
    ...gear.stats,
    { bonuses: equipmentOptions[equipment].bonus },
    animaStatsFor(anima),
    maxKiboBondStats,
  ]);
  return {
    anima,
    animaStage: animaStage ?? defaultAnimaStage(anima),
    equipment,
    equipmentAffixes: gear.affixes,
    character: { ...character, actor },
    characterStage,
    isMain,
    actionGuide: member.actionGuide,
    kibo: equipKibo(kiboId, actor, kiboShiny),
    kiboId,
    kiboShiny,
  };
}

const memberPresets: readonly PresetMember[] = [
  {
    character: tushanXiaoyu,
    rarity: 5,
    tuningStats: {
      3: {
        baseExStrength: 50,
        bonuses: { damageBonus: 0.03 },
        elementBonuses: { wind: 0.08 },
      },
      5: {
        baseExStrength: 50,
        bonuses: { exCriticalRate: 0.05 },
        elementBonuses: { light: 0.08 },
      },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "縁結び前はチャージ攻撃で縁結び値をため、風の刻印を補うなら通常攻撃を5段目まで当てる。星響スキルや星極スキルからは特殊チャージ攻撃へ。縁結び中に星響スキルが使えるまでは、風の刻印がなければ強化チャージ攻撃、あれば長押しで通常攻撃3段から強化特殊チャージ攻撃へ。6凸では縁結び値が60以上、風の刻印が2つ以上なら縁結び前でも星響スキルからつなぐ。",
    },
    kibo: "morphore",
    anima: "hana-no-mai",
    equipment: "ozora-no-shirabe",
  },
  {
    character: metsa,
    rarity: 5,
    tuningStats: {
      3: { baseHp: 800, bonuses: { chargeRecovery: 0.05 } },
      5: { baseHp: 800 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "星響スキルで風の刻印を補い、チャージ攻撃で種を回収する。1凸以降は茨が2スタックになるよう重ねる。星極スキルも使う場合、2凸以降は星響スキルから星極スキル、短縮チャージ攻撃の順につなぐ。1凸までは星極スキルから始める。星響スキルが再使用待ちでも、次の攻撃に木・風属性強化が必要なら星極スキルで補う。",
    },
    kibo: "froglemi",
    anima: "rebirth",
    equipment: "jihi-no-hikari",
  },
  {
    character: maple,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "刻印供給",
      summary:
        "光の刻印は星極スキルから星響スキルの2段目までつないで補う。星極スキルが使えなければチャージ攻撃から始める。星響スキルが再使用待ちでも、星極スキルだけで次の攻撃に必要な刻印や強化を補える場合は使う。",
    },
    kibo: "mofline",
    anima: "future-star",
    equipment: "hajin-no-yushi",
  },
  {
    character: lanXiangzi,
    rarity: 5,
    tuningStats: {
      3: {
        baseAttack: 50,
        bonuses: { chargeRecovery: 0.05 },
        elementBonuses: { ice: 0.08 },
      },
      5: { baseHp: 800, elementBonuses: { ice: 0.08 } },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "木棺が切れたら星響スキルで召喚し、星極スキルで第三形態まで強化する。4凸以降は、星極スキルが使えなくても、退場時の星閃スキルが使えれば第三形態にできる。通常攻撃4段目でも形態を進められる。",
    },
    kibo: "black-white-wuan",
    kibosByMain: { rubina: ["dream-nine-tail", "cloneck"] },
    anima: "dream",
    equipment: "hajin-no-yushi",
  },
  {
    character: rubina,
    rarity: 5,
    tuningStats: {
      3: {
        baseAttack: 50,
        bonuses: { criticalDamageBonus: 0.08 },
        elementBonuses: { fire: 0.08 },
      },
      5: {
        baseAttack: 50,
        bonuses: { defensePenetration: 0.04, damageBonus: 0.03 },
      },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "弾が続くうちは強化通常攻撃を12段目まで。1凸以降は刻印消費から15秒以内に始める連撃を7段目からつなぐ。弾切れで星響スキルも星極スキルも使えないなら、雷の刻印を用意して登場時の星閃スキルで補給する。再登場できない間はチャージ攻撃で1発補給できる。",
    },
    kibo: "dragblaze",
    anima: "gekka-no-higi",
    equipment: "hijin-no-hasei",
  },
  {
    character: hanYouyou,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "星響スキルからチャージ攻撃を2段つないで焔火を起爆し、支援効果を更新する。6凸で火属性の攻撃を強化するときは、焔火が残っているうちに星極スキルを当てる。星極スキル単独でも味方のEX強度を上げられる。退場時の星閃スキルでも火の刻印を補える。",
    },
    kibo: "dream-nine-tail",
    anima: "bousou-kikanchou",
    equipment: "hajin-no-yushi",
  },
  {
    character: mitty,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "刻印供給",
      summary:
        "星響スキルと退場時の星閃スキルで雷の刻印が足りるなら主力に交代する。足りなければ星極スキルを使い、使えないときは蓄電中のフルチャージで補う。4凸以降は星極スキルから短縮フルチャージにつなぐ。",
    },
    kibo: "lulunefi",
    anima: "hikou-kunren",
    equipment: "hajin-no-yushi",
  },
  {
    character: shalle,
    rarity: 5,
    tuningStats: {
      3: {
        baseAttack: 50,
        bonuses: { criticalRate: 0.04 },
        elementBonuses: { light: 0.08 },
      },
      5: { baseAttack: 50, bonuses: { criticalDamageBonus: 0.08 } },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "水か光の刻印が2つ以上ある状態で、星響スキルや星極スキルからチャージ攻撃の第二形態へ。合間は通常攻撃5・6段目で勇毅と水の刻印を補う。ブレイクが近ければ星極スキルを温存する。",
    },
    kibo: "amaltheia",
    anima: "wishes-take-wing-at-night",
    equipment: "hijin-no-hasei",
  },
  {
    character: peipei,
    rarity: 5,
    tuningStats: {
      3: { baseAttack: 50, elementBonuses: { earth: 0.08 } },
      5: {
        baseAttack: 50,
        bonuses: { criticalRate: 0.04 },
        elementBonuses: { light: 0.08 },
      },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "地か光の刻印が2つ以上ある状態で星響スキルを使い、強化チャージ攻撃を4段つなぐ。ブレイク中や、戦闘終了までに4段のあとから星極スキルを当てきれない場合は、星極スキルを先に使う。",
    },
    kibo: "giganshaura",
    anima: "in-training",
    equipment: "hanpuku-no-gakusho",
  },
  {
    character: cathbelle,
    rarity: 5,
    tuningStats: {
      3: { baseAttack: 50, breakValue: 50, bonuses: { breakEfficiency: 0.08 } },
      5: { baseAttack: 50, elementBonuses: { lightning: 0.08 } },
    },
    isMain: false,
    actionGuide: {
      label: "体勢削り",
      summary:
        "星響スキルとチャージ攻撃をつなぎ、刻印消費の追い打ちをためる。星極スキルが使えるときは体勢削りとチームの強化に使う。",
    },
    kibo: "lulunefi",
    kibosByMain: {
      shalle: ["trango", "black-white-wuan"],
      rubina: ["dream-nine-tail", "radiva"],
      peipei: ["cloneck", "black-white-wuan"],
    },
    anima: "clean-every-corner",
    equipment: "hokosudaki",
  },
  {
    character: faridah,
    rarity: 5,
    tuningStats: {
      3: { baseAttack: 50, breakValue: 50, bonuses: { breakEfficiency: 0.08 } },
      5: {
        baseAttack: 50,
        bonuses: { defensePenetration: 0.04 },
        elementBonuses: { wind: 0.08 },
      },
    },
    isMain: false,
    actionGuide: {
      label: "体勢削り",
      summary:
        "星響スキルから通常攻撃の追撃をつなぎ、風・雷の刻印を消費して追い打ちをためる。ブレイク中は主力に交代する。",
    },
    kibo: "cloneck",
    kibosByMain: { rubina: ["dream-nine-tail", "cloneck", "radiva"] },
    anima: "under-blue-skies",
    equipment: "hokosudaki",
  },
  {
    character: abby,
    rarity: 5,
    tuningStats: {
      3: { baseAttack: 50, breakValue: 50, bonuses: { breakEfficiency: 0.08 } },
      5: {
        baseAttack: 50,
        bonuses: { chargeRecovery: 0.05 },
        elementBonuses: { water: 0.08 },
      },
    },
    isMain: false,
    actionGuide: {
      label: "体勢削り",
      summary:
        "星響スキルとチャージ攻撃をつないで体勢を削る。星極スキルが使えるときはブレイク前に使い、敵の被ダメージを増やす。",
    },
    kibo: "cloneck",
    kibosByMain: {
      shalle: ["black-white-wuan", "trango"],
      rubina: ["dream-nine-tail", "cloneck"],
      peipei: ["black-white-wuan", "cloneck"],
    },
    anima: "energy-refill",
    equipment: "suki-o-tsuku-kage",
  },
  {
    character: nono,
    rarity: 4,
    tuningStats: {
      3: { breakValue: 40, bonuses: { breakEfficiency: 0.06 } },
      5: { baseAttack: 40, bonuses: { chargeRecovery: 0.04 } },
    },
    isMain: false,
    actionGuide: {
      label: "体勢削り",
      summary:
        "星響スキルや星極スキルからチャージ攻撃の3段階目につなぎ、地の刻印を消費して体勢を削りながらチームの攻撃力を上げる。",
    },
    kibo: "gayaku",
    kibosByMain: {
      "tushan-xiaoyu": ["mofline", "cloneck"],
      shalle: ["trango", "black-white-wuan", "cloneck"],
      rubina: ["dream-nine-tail", "cloneck"],
      peipei: ["cloneck", "gayaku"],
    },
    anima: "king-of-destruction",
    equipment: "suki-o-tsuku-kage",
  },
  {
    character: starborn,
    rarity: 4,
    hasFavorability: false,
    tuningStats: {
      3: { baseAttack: 50, baseDefense: 60, baseHp: 800 },
      5: { baseAttack: 50, baseDefense: 60, baseHp: 800 },
    },
    isMain: false,
    actionGuide: {
      label: "刻印供給",
      summary:
        "チームが直前に獲得した刻印を星響スキルで補う。主力に必要な刻印を獲得してから交代し、星極スキルが使えるときはあわせて使う。",
    },
    kibo: "cloneck",
    kibosByMain: {
      "tushan-xiaoyu": ["froglemi", "mofline"],
      shalle: ["black-white-wuan", "cloneck"],
      rubina: ["radiva", "cloneck"],
      peipei: ["black-white-wuan", "gayaku", "cloneck"],
    },
    anima: "will-of-the-stars",
    equipment: "hajin-no-yushi",
  },
  {
    character: luruka,
    rarity: 5,
    tuningStats: {
      3: { baseHp: 800, bonuses: { chargeRecovery: 0.05 } },
      5: { baseDefense: 60, baseHp: 800 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "星響スキルからチャージ攻撃につなぎ、水の刻印を獲得して敵の防御力を下げる。星極スキルで勇気のアウラを召喚し、退場後は星閃スキルで味方を回復する。",
    },
    kibo: "amaltheia",
    kibosByMain: {
      "tushan-xiaoyu": ["cloneck", "froglemi"],
      shalle: ["trango", "black-white-wuan", "cloneck"],
      rubina: ["dream-nine-tail", "dying-light-starmie", "radiva"],
      peipei: ["cloneck", "black-white-wuan"],
    },
    anima: "call-of-the-spirits",
    equipment: "jihi-no-hikari",
  },
  {
    character: anais,
    rarity: 4,
    tuningStats: {
      3: { bonuses: { chargeRecovery: 0.04 } },
      5: { baseHp: 600 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "星響スキルと星極スキルで味方を回復し、回復を条件とする装備の効果を維持する。交代時にも味方を支援する。",
    },
    kibo: "gayaku",
    kibosByMain: {
      "tushan-xiaoyu": ["mofline", "trango"],
      shalle: ["trango", "black-white-wuan"],
      peipei: ["gayaku", "cloneck"],
    },
    anima: "itakunai",
    equipment: "jihi-no-hikari",
  },
  {
    character: katalua,
    rarity: 4,
    tuningStats: {
      3: { baseDefense: 50, bonuses: { chargeRecovery: 0.04 } },
      5: { baseDefense: 50, baseHp: 600 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "チャージ攻撃か星極スキルでシールドを張り、星響スキルで敵の被ダメージを増やす。退場時の星閃スキルで操作キャラクターの攻撃力を補う。",
    },
    kibo: "cloneck",
    kibosByMain: {
      shalle: ["trango", "cloneck"],
      rubina: ["karabird", "dream-nine-tail", "cloneck"],
      peipei: ["black-white-wuan", "cloneck"],
    },
    anima: "cute-tree-climber",
    equipment: "tabiji-no-renma",
  },
  {
    character: pengpeng,
    rarity: 4,
    tuningStats: {
      3: fourStarTuningStats[3],
      5: { ...fourStarTuningStats[5], baseDefense: 50 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "通常攻撃4段目でチャージ攻撃の強化を重ね、派生チャージ攻撃から星響スキルへ。星極スキルが使えれば発動し、星閃スキルで地の刻印を補う。",
    },
    kibo: "giganshaura",
    kibosByMain: {
      rubina: ["dream-nine-tail", "karabird"],
      peipei: ["black-white-wuan", "gayaku"],
    },
    anima: "secrets-of-kung-fu",
    equipment: "hajin-no-yushi",
  },
];

export function characterModel(id: string) {
  const member = memberPresets.find(
    ({ character }) => character.actor.id === id,
  );
  if (!member) return undefined;
  return {
    character: member.character,
    tuningStats: member.tuningStats ?? fourStarTuningStats,
  };
}

function partyMember(id: string, isMain: boolean): PresetMember {
  const member = memberPresets.find(
    (candidate) =>
      candidate.character.actor.id === id && candidate.isMain === isMain,
  );
  if (!member)
    throw new Error(
      `${isMain ? "主力" : "サポート"}キャラクターを選んでください。`,
    );
  return member;
}

const supportKibosByMain: Readonly<Partial<Record<string, readonly KiboId[]>>> =
  {
    "tushan-xiaoyu": ["mofline", "froglemi"],
    shalle: ["trango", "black-white-wuan"],
    rubina: ["dream-nine-tail", "radiva"],
    peipei: ["cloneck", "black-white-wuan"],
  };

function supportKiboChoices(
  member: PresetMember,
  mainId: string,
  selected?: KiboId,
) {
  if (selected) return [{ kibo: selected, rank: 0 }];
  const preferred = new Set([
    ...(member.kibosByMain?.[mainId] ?? []),
    member.kibo,
  ]);
  const alternatives: readonly KiboId[] = [
    ...(supportKibosByMain[mainId] ?? []),
    "cloneck",
    "black-white-wuan",
    "radiva",
  ];
  const candidates = [...new Set([...preferred, ...alternatives])];
  return candidates.map((kibo, index) => ({
    kibo,
    rank: index + (preferred.has(kibo) ? 0 : candidates.length),
  }));
}

function resolvePartyLoadouts(
  members: readonly [PresetMember, PresetMember, PresetMember],
  overrides: readonly Partial<PartyLoadout>[],
): PartyLoadout[] {
  const [main, firstSupport, secondSupport] = members;
  const [mainOverride, firstOverride, secondOverride] = overrides;
  const mainId = main.character.actor.id;
  const mainKibo = mainOverride?.kibo ?? main.kibo;
  const first = supportKiboChoices(firstSupport, mainId, firstOverride?.kibo);
  const second = supportKiboChoices(
    secondSupport,
    mainId,
    secondOverride?.kibo,
  );
  let kibos = [mainKibo, first[0].kibo, second[0].kibo];
  let mostDistinct = 0;
  let bestRank = Infinity;
  for (const firstChoice of first) {
    for (const secondChoice of second) {
      const pair = [mainKibo, firstChoice.kibo, secondChoice.kibo];
      const distinct = new Set(pair).size;
      const rank = firstChoice.rank + secondChoice.rank;
      if (
        distinct < mostDistinct ||
        (distinct === mostDistinct && rank >= bestRank)
      )
        continue;
      mostDistinct = distinct;
      bestRank = rank;
      kibos = pair;
    }
  }

  const equipment = members.map(
    (member, index) => overrides[index]?.equipment ?? member.equipment,
  );
  for (const [character, alternative] of [
    [luruka, "tabiji-no-renma"],
    [anais, "tabiji-no-renma"],
    [nono, "hokosudaki"],
  ] as const) {
    const index = members.findIndex((member) => member.character === character);
    if (
      index >= 0 &&
      !overrides[index]?.equipment &&
      !equipment.includes(alternative) &&
      equipment.some(
        (set, other) => other !== index && set === equipment[index],
      )
    )
      equipment[index] = alternative;
  }
  return kibos.map((kibo, index) => ({ kibo, equipment: equipment[index] }));
}

function partyMembers([main, firstSupport, secondSupport]: PartyIds) {
  return [
    partyMember(main, true),
    partyMember(firstSupport, false),
    partyMember(secondSupport, false),
  ] as const;
}

export const availableMembers = memberPresets.map((member) => equip(member));

const initialMembers = [
  memberPresets[0],
  memberPresets[1],
  memberPresets[2],
] as const;
const initialLoadouts = resolvePartyLoadouts(initialMembers, []);

export const preset = {
  enemy: {
    level: 100,
    defense: 1_000,
    stance: {
      max: 20_000,
      breakDuration: 11 * second,
      breakEndDuration: second,
      damageMultiplier: 1.5,
      recoveryDelay: 60 * second,
      recoveryPerSecond: 1_000,
      jointAttackPoints: [0.7, 0.275],
    },
  },
  duration: oneMinute,
  windCharge: { held: 0.004, consumed: 0.3 },
  members: initialMembers.map((member, index) =>
    equip(member, initialLoadouts[index]),
  ),
} satisfies Scenario;

export function scenarioWithParty(
  ids: PartyIds,
  loadouts: readonly Partial<Loadout>[] = [],
): Scenario {
  const members = partyMembers(ids);
  const equipped = resolvePartyLoadouts(members, loadouts);
  return {
    ...preset,
    members: members.map((member, index) =>
      equip(member, { ...loadouts[index], ...equipped[index] }),
    ),
  };
}
