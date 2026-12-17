import type { KiboId } from "../kibo-catalog.ts";
import type { ConfiguredMember, Loadout } from "../preset.ts";
import type { TuningStats } from "../stats.ts";
import { second } from "../timing.ts";
import { abby } from "./abby.ts";
import { anais } from "./anais.ts";
import { cathbelle } from "./cathbelle.ts";
import { faridah } from "./faridah.ts";
import { hanYouyou } from "./han-youyou.ts";
import { katalua } from "./katalua.ts";
import { lanXiangzi } from "./lan-xiangzi.ts";
import { lily } from "./lily.ts";
import { luruka } from "./luruka.ts";
import { maple } from "./maple.ts";
import { metsa } from "./metsa.ts";
import { minamotoChiyo } from "./minamoto-chiyo.ts";
import { mitty } from "./mitty.ts";
import { morwyn } from "./morwyn.ts";
import { nono } from "./nono.ts";
import { peipei } from "./peipei.ts";
import { pengpeng } from "./pengpeng.ts";
import { rubina } from "./rubina.ts";
import { shalle } from "./shalle.ts";
import { starborn } from "./starborn.ts";
import { symphoria } from "./symphoria.ts";
import { terara } from "./terara.ts";
import { tushanXiaoyu } from "./tushan-xiaoyu.ts";

type SupportPreset = { id: string; kibo: KiboId };
export type PartyPreset = {
  mainKibo: KiboId;
  supports: readonly [SupportPreset, SupportPreset];
};
type PartyPresets = Readonly<Partial<Record<string, PartyPreset>>>;

export const oneMinute = 60 * second;
export const fourMinutes = 240 * second;
export const battleDurations = [oneMinute, fourMinutes] as const;

export const partyPresets: Readonly<Partial<Record<number, PartyPresets>>> = {
  [oneMinute]: {
    "tushan-xiaoyu": {
      mainKibo: "kibo-500056",
      supports: [
        { id: "starborn", kibo: "radiva" },
        { id: "faridah", kibo: "cloneck" },
      ],
    },
    rubina: {
      mainKibo: "dragblaze",
      supports: [
        { id: "nono", kibo: "kibo-500056" },
        { id: "faridah", kibo: "dream-nine-tail" },
      ],
    },
    shalle: {
      mainKibo: "kibo-500933",
      supports: [
        { id: "faridah", kibo: "kibo-500814" },
        { id: "luruka", kibo: "radiva" },
      ],
    },
    peipei: {
      mainKibo: "kibo-500056",
      supports: [
        { id: "luruka", kibo: "kibo-500220" },
        { id: "nono", kibo: "black-white-wuan" },
      ],
    },
    "minamoto-chiyo": {
      mainKibo: "kibo-500220",
      supports: [
        { id: "cathbelle", kibo: "black-white-wuan" },
        { id: "luruka", kibo: "cloneck" },
      ],
    },
    morwyn: {
      mainKibo: "kibo-500056",
      supports: [
        { id: "faridah", kibo: "radiva" },
        { id: "luruka", kibo: "kibo-500814" },
      ],
    },
    symphoria: {
      mainKibo: "kibo-500056",
      supports: [
        { id: "faridah", kibo: "kibo-500220" },
        { id: "luruka", kibo: "kibo-500814" },
      ],
    },
    terara: {
      mainKibo: "dragblaze",
      supports: [
        { id: "abby", kibo: "cloneck" },
        { id: "luruka", kibo: "dream-nine-tail" },
      ],
    },
  },
  [fourMinutes]: {
    "tushan-xiaoyu": {
      mainKibo: "morphore",
      supports: [
        { id: "luruka", kibo: "radiva" },
        { id: "faridah", kibo: "kibo-500056" },
      ],
    },
    rubina: {
      mainKibo: "dragblaze",
      supports: [
        { id: "luruka", kibo: "cloneck" },
        { id: "faridah", kibo: "kibo-500814" },
      ],
    },
    shalle: {
      mainKibo: "kibo-500056",
      supports: [
        { id: "luruka", kibo: "radiva" },
        { id: "faridah", kibo: "black-white-wuan" },
      ],
    },
    peipei: {
      mainKibo: "morphore",
      supports: [
        { id: "luruka", kibo: "radiva" },
        { id: "faridah", kibo: "kibo-500056" },
      ],
    },
    "minamoto-chiyo": {
      mainKibo: "kibo-500220",
      supports: [
        { id: "cathbelle", kibo: "dying-light-starmie" },
        { id: "luruka", kibo: "kibo-500056" },
      ],
    },
    morwyn: {
      mainKibo: "kibo-500056",
      supports: [
        { id: "faridah", kibo: "radiva" },
        { id: "luruka", kibo: "kibo-500814" },
      ],
    },
    symphoria: {
      mainKibo: "kibo-500814",
      supports: [
        { id: "faridah", kibo: "kibo-500056" },
        { id: "luruka", kibo: "radiva" },
      ],
    },
    terara: {
      mainKibo: "radiva",
      supports: [
        { id: "faridah", kibo: "dream-nine-tail" },
        { id: "luruka", kibo: "kibo-500056" },
      ],
    },
  },
};

export type PresetMember = Pick<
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

const windTuning = { baseExStrength: 40, elementBonuses: { wind: 0.06 } };
const fireTuning = { baseExStrength: 40, elementBonuses: { fire: 0.06 } };

export const memberPresets: readonly PresetMember[] = [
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
        "チャージ攻撃で縁結び値をためる。風の刻印を補うなら通常攻撃を5段目まで当て、特殊チャージ攻撃につなぐ。縁結び中は通常攻撃から強化特殊チャージ攻撃につなぐ連携も使える。",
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
      5: { baseDefense: 60, baseHp: 800 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "星響スキルで風の刻印を補い、チャージ攻撃で種を回収する。星響スキルと星極スキルを両方使う連携では、1凸までは星極スキル、2凸以降は星響スキルから始める。",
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
        "光の刻印を補う。星極スキルやチャージ攻撃から星響スキルの2段目までつなぐ連携と、それぞれの技を単独で使う連携がある。",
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
      5: { baseDefense: 60, baseHp: 800, elementBonuses: { ice: 0.08 } },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "星響スキルで木棺を召喚し、星極スキルで第三形態まで強化する。4凸以降は退場時の星閃スキルでも第三形態にできる。",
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
        "弾が続くうちは強化通常攻撃を12段目までつなぐ。1凸以降は刻印消費から15秒以内なら7段目から始められる。チャージ攻撃で1発補給できる。",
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
        "星響スキルや退場時の星閃スキルで雷の刻印を補う。4凸以降は星極スキルから短縮フルチャージにつなげられる。",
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
        "星響スキルや星極スキル、通常攻撃6段目からチャージ攻撃の第二形態につなぐ。水か光の刻印が2つ以上あると強化される。",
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
        "地か光の刻印が2つ以上あるとチャージ攻撃が強化される。星極スキルは強化チャージ攻撃の前に使う連携と、4段目の後に使う連携がある。",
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
        "星響スキルから通常攻撃の追撃をつなぎ、風・雷の刻印を消費して追い打ちをためる。",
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
        "星響スキルとチャージ攻撃をつないで体勢を削る。星極スキルで敵の被ダメージを増やす。",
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
        "星響スキルでチームが直前に獲得した刻印を補う。星極スキルまでつなぐ連携もある。",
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
  {
    character: lily,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "刻印供給",
      summary:
        "星響スキルで味方の風属性ダメージを上げ、風の刻印を1つ獲得する。星極スキルでは風の刻印を3つ獲得する。",
    },
    kibo: "froglemi",
    anima: "sweet-time",
    equipment: "hajin-no-yushi",
  },
  {
    character: minamotoChiyo,
    rarity: 5,
    tuningStats: {
      3: {
        baseAttack: 50,
        bonuses: { criticalDamageBonus: 0.08 },
        elementBonuses: { dark: 0.08 },
      },
      5: {
        baseAttack: 50,
        bonuses: { criticalDamageBonus: 0.08, defensePenetration: 0.04 },
      },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "星響・星極スキルや2段階チャージで「業火」をため、通常攻撃の3〜5段目で「鬼手」の連携攻撃を出す。闇の刻印が2つ以上あると「鬼手」のダメージが50%増える。",
    },
    kibo: "kibo-500360",
    anima: "spiritshadow-slash",
    equipment: "hijin-no-hasei",
  },
  {
    character: morwyn,
    rarity: 5,
    tuningStats: {
      3: {
        baseExStrength: 50,
        bonuses: { exCriticalRate: 0.05 },
        elementBonuses: { lightning: 0.08 },
      },
      5: { baseExStrength: 50, elementBonuses: { wind: 0.08 } },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "星閃スキルか星響スキルから追撃を出し、通常攻撃の4・5段目につなぐ。星極スキルで雷と風の刻印を消費し、星響スキルと星閃スキルを再使用できるようにする。",
    },
    kibo: "kibo-500070",
    anima: "kitchen-secrets",
    equipment: "seigetsu-no-waon",
  },
  {
    character: symphoria,
    rarity: 4,
    tuningStats: { 3: windTuning, 5: windTuning },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "通常攻撃で「風語」を10スタックため、「風の息吹」を発動する。チャージ攻撃で「開花」を重ねて風か木の刻印を消費する。",
    },
    kibo: "morphore",
    anima: "the-wind-speaks-of-wishes",
    equipment: "seigetsu-no-waon",
  },
  {
    character: terara,
    rarity: 4,
    tuningStats: { 3: fireTuning, 5: fireTuning },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "星閃・星響・星極スキルや通常攻撃5段目で「燃焼」を獲得し、派生チャージ攻撃につなぐ。星極スキルでは火と風の刻印を消費する。",
    },
    kibo: "dragblaze",
    anima: "hunter-s-code",
    equipment: "ozora-no-shirabe",
  },
];

export const supportKibosByMain: Readonly<
  Partial<Record<string, readonly KiboId[]>>
> = {
  "tushan-xiaoyu": ["mofline", "froglemi"],
  shalle: ["trango", "black-white-wuan"],
  rubina: ["dream-nine-tail", "radiva"],
  peipei: ["cloneck", "black-white-wuan"],
};

export const alternativeEquipment = [
  [luruka, "tabiji-no-renma"],
  [anais, "tabiji-no-renma"],
  [nono, "hokosudaki"],
] as const;
