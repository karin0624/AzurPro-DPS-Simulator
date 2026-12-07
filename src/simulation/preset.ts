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
        "縁結び中に星響を待つ間、風の刻印がなければ強化チャージ攻撃。刻印があれば長押しで通常攻撃3段から強化特殊チャージ攻撃につなぐ。",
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
        "星極が使えるときは疾る若葉より先に使う。疾る若葉のあとは、チャージ攻撃で種をまとめて回収してから交代する。",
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
        "星極が使えないときも、チャージ攻撃からキラキラ旋風の2段目までつなげば光の刻印を補える。",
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
        "星極が使えないときは、幽寒柩から通常攻撃4段目、退場星閃までつなげて木棺を強化する。",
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
        "弾切れで星響・星極も使えないときは、雷の刻印を用意して登場星閃で補給する。弾が続く限り、交代は強化通常攻撃の12段目まで待つ。",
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
        "花照る夜からチャージ攻撃を2段つないで焔火を起爆する。6凸で沐星雨を使うなら、焔火が残っているうちに当てる。",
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
        "迅風の矢と退場星閃で雷の刻印が足りるならすぐ交代する。足りなければ雷電の強撃か、蓄電中のフルチャージで補う。",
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
