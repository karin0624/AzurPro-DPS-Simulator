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
import recommendedParties from "./recommended-parties.ts";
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

export const partyPresets: Readonly<Partial<Record<number, PartyPresets>>> =
  recommendedParties;

export type PresetMember = Pick<ConfiguredMember, "character" | "isMain"> &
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
    kibo: "froglemi",
    anima: "rebirth",
    equipment: "jihi-no-hikari",
  },
  {
    character: maple,
    rarity: 4,
    isMain: false,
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
    kibo: "dragblaze",
    anima: "gekka-no-higi",
    equipment: "hijin-no-hasei",
  },
  {
    character: hanYouyou,
    rarity: 4,
    isMain: false,
    kibo: "dream-nine-tail",
    anima: "bousou-kikanchou",
    equipment: "hajin-no-yushi",
  },
  {
    character: mitty,
    rarity: 4,
    isMain: false,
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
    kibo: "kibo-500070",
    anima: "kitchen-secrets",
    equipment: "seigetsu-no-waon",
  },
  {
    character: symphoria,
    rarity: 4,
    tuningStats: { 3: windTuning, 5: windTuning },
    isMain: true,
    kibo: "morphore",
    anima: "the-wind-speaks-of-wishes",
    equipment: "seigetsu-no-waon",
  },
  {
    character: terara,
    rarity: 4,
    tuningStats: { 3: fireTuning, 5: fireTuning },
    isMain: true,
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
