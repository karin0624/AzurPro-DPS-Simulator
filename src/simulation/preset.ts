import {
  type AnimaName,
  animaMatchesRole,
  animaOptions,
  animaStages,
  defaultAnimaStage,
} from "./anima.ts";
import { hanYouyou } from "./characters/han-youyou.ts";
import { lanXiangzi } from "./characters/lan-xiangzi.ts";
import { maple } from "./characters/maple.ts";
import { metsa } from "./characters/metsa.ts";
import { mitty } from "./characters/mitty.ts";
import { rubina } from "./characters/rubina.ts";
import { tushanXiaoyu } from "./characters/tushan-xiaoyu.ts";
import { second } from "./combat.ts";
import { type EquipmentName, equipmentOptions } from "./equipment.ts";
import { fixedEquipment } from "./equipment-stats.ts";
import { type KiboId, kiboOptions, maxKiboBondStats } from "./kibo.ts";
import {
  equipActor,
  fourStarTuningStats,
  maxAscensionStats,
  maxFavorabilityStats,
} from "./stats.ts";
import type { Member, Scenario } from "./types.ts";

export type Loadout = {
  kibo: KiboId;
  anima: AnimaName;
  equipment: EquipmentName;
  characterStage?: number;
  animaStage?: number;
};

export const characterStages = [0, 1, 2, 3, 4, 5, 6] as const;

export type ConfiguredMember = Member & {
  actionGuide: { label: string; summary: string };
};

type PresetMember = Pick<
  ConfiguredMember,
  "character" | "isMain" | "actionGuide"
> &
  Pick<Loadout, "kibo" | "anima" | "equipment"> & {
    rarity: 4 | 5;
  };

function equip(
  member: PresetMember,
  overrides?: Partial<Loadout>,
): ConfiguredMember {
  const { character, isMain } = member;
  const equipment = overrides?.equipment ?? member.equipment;
  const kiboId = overrides?.kibo ?? member.kibo;
  const characterStage =
    member.rarity === 4
      ? (characterStages.find((stage) => stage === overrides?.characterStage) ??
        6)
      : undefined;
  const selectedAnima = overrides?.anima ?? member.anima;
  const anima = animaMatchesRole(selectedAnima, character.actor)
    ? selectedAnima
    : member.anima;
  const animaStage =
    anima === selectedAnima
      ? animaStages.find((stage) => stage === overrides?.animaStage)
      : undefined;
  const { kibo } = kiboOptions[kiboId];
  const animaStats = animaOptions[anima];
  const gear = fixedEquipment.get(character.actor.id);
  if (!gear)
    throw new Error(`${character.actor.name}の装備データがありません。`);
  const actor = equipActor(character.actor, [
    maxAscensionStats,
    ...(character.starBlessings ? [character.starBlessings] : []),
    ...(characterStage === undefined
      ? []
      : [fourStarTuningStats(characterStage)]),
    maxFavorabilityStats,
    ...gear.stats,
    { bonuses: equipmentOptions[equipment].bonus },
    {
      baseAttack: animaStats.attack,
      baseHp: animaStats.hp,
      hpRate: animaStats.hpRate,
      bonuses: animaStats.bonus,
    },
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
    kibo: {
      ...kibo,
      actor: {
        ...kibo.actor,
        id: `${actor.id}/${kiboId}`,
        flatAttack:
          (kibo.actor.flatAttack ?? 0) +
          (actor.baseAttack + (actor.flatAttack ?? 0)) * 0.18,
      },
    },
  };
}

const memberPresets = [
  {
    character: tushanXiaoyu,
    rarity: 5,
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "チャージ攻撃で縁結び値をため、縁結び中は星響から特殊チャージへ。星響の合間は、風の刻印があれば通常攻撃から強化特殊チャージにつなぐ。",
    },
    kibo: "morphore",
    anima: "花ノ舞",
    equipment: "大空の調べ",
  },
  {
    character: metsa,
    rarity: 5,
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "敵の防御低下と味方の木・風属性強化を維持する。疾る若葉からチャージ攻撃につなぎ、種を回収して主力に交代する。",
    },
    kibo: "froglemi",
    anima: "新生",
    equipment: "慈悲の光",
  },
  {
    character: maple,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "刻印供給",
      summary:
        "光の刻印が足りないときは、チャージ攻撃か星極からキラキラ旋風の2段目までつなぐ。退場星閃でも刻印を補う。",
    },
    kibo: "dream-nine-tail",
    anima: "未来のスター",
    equipment: "破陣の勇志",
  },
  {
    character: lanXiangzi,
    rarity: 5,
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "木棺が切れたら幽寒柩で召喚し直す。星極か通常攻撃4段目で木棺を強化し、退場星閃につなぐ。",
    },
    kibo: "mofline",
    anima: "千朔の夢",
    equipment: "破陣の勇志",
  },
  {
    character: rubina,
    rarity: 5,
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "火・雷の刻印で弾薬を確保し、強化通常攻撃を12段目までつなぐ。弾切れで星響・星極が使えないときは、雷の刻印を用意して登場星閃で補給する。",
    },
    kibo: "dragblaze",
    anima: "月下の秘儀",
    equipment: "秘刃の破勢",
  },
  {
    character: hanYouyou,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "花照る夜からチャージ攻撃を2段つなぎ、焔火を起爆して支援効果を更新する。主力への交代時は退場星閃で火の刻印を補う。",
    },
    kibo: "dream-nine-tail",
    anima: "暴走機関鳶",
    equipment: "破陣の勇志",
  },
  {
    character: mitty,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "刻印供給",
      summary:
        "迅風の矢と退場時の招雷の矢で雷の刻印を補い、早めに主力に交代する。雷電の強撃を挟む場合、4凸以降は短縮フルチャージにつなぐ。",
    },
    kibo: "lulunefi",
    anima: "飛行訓練",
    equipment: "破陣の勇志",
  },
] satisfies PresetMember[];

export const availableMembers = memberPresets.map((member) => equip(member));

export const battleDurations = [60 * second, 240 * second] as const;

export const preset = {
  enemy: { level: 100, defense: 1000 },
  duration: battleDurations[0],
  windCharge: { held: 0.004, consumed: 0.3 },
  members: availableMembers.slice(0, 3),
} satisfies Scenario;

export function scenarioWithParty(
  ids: readonly [main: string, firstSupport: string, secondSupport: string],
  loadouts: readonly Partial<Loadout>[] = [],
): Scenario {
  return {
    ...preset,
    members: ids.map((id, index) => {
      const isMain = index === 0;
      const member = memberPresets.find(
        (candidate) =>
          candidate.character.actor.id === id && candidate.isMain === isMain,
      );
      if (!member)
        throw new Error(
          `${isMain ? "主力" : "サポート"}キャラクターを選んでください。`,
        );
      return equip(member, loadouts[index]);
    }),
  };
}
