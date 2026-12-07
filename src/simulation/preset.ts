import {
  type AnimaName,
  animaMatchesRole,
  animaOptions,
  animaStages,
  defaultAnimaStage,
} from "./anima.ts";
import {
  hanYouyou,
  scorchingFlames,
  starRain,
} from "./characters/han-youyou.ts";
import { lanXiangzi, woodenCoffin } from "./characters/lan-xiangzi.ts";
import {
  defaultMapleStage,
  maple,
  mapleStages,
  mapleTuningStats,
} from "./characters/maple.ts";
import { brambles, garden, metsa } from "./characters/metsa.ts";
import { mitty } from "./characters/mitty.ts";
import { rubina } from "./characters/rubina.ts";
import { tushanXiaoyu } from "./characters/tushan-xiaoyu.ts";
import { second } from "./combat.ts";
import { type EquipmentName, equipmentOptions } from "./equipment.ts";
import { fixedEquipment } from "./equipment-stats.ts";
import { type KiboId, kiboOptions, maxKiboBondStats } from "./kibo.ts";
import {
  equipActor,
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

type PresetMember = Pick<Member, "character" | "policy"> &
  Pick<Loadout, "kibo" | "anima" | "equipment">;

function equip(member: PresetMember, overrides?: Partial<Loadout>): Member {
  const { character, policy } = member;
  const equipment = overrides?.equipment ?? member.equipment;
  const kiboId = overrides?.kibo ?? member.kibo;
  const characterStage =
    character === maple
      ? (mapleStages.find((stage) => stage === overrides?.characterStage) ??
        defaultMapleStage)
      : undefined;
  const selectedAnima = overrides?.anima ?? member.anima;
  const anima = animaMatchesRole(selectedAnima, character.actor)
    ? selectedAnima
    : member.anima;
  const animaStage =
    anima === selectedAnima
      ? animaStages.find((stage) => stage === overrides?.animaStage)
      : undefined;
  const { kibo, supportPolicy } = kiboOptions[kiboId];
  const animaStats = animaOptions[anima];
  const gear = fixedEquipment.get(character.actor.id);
  if (!gear)
    throw new Error(`${character.actor.name}の装備データがありません。`);
  const actor = equipActor(character.actor, [
    maxAscensionStats,
    ...(character.starBlessings ? [character.starBlessings] : []),
    ...(characterStage === undefined ? [] : [mapleTuningStats(characterStage)]),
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
    policy:
      policy.kind === "maintainBuff" && anima === "新生"
        ? { ...policy, effects: [...policy.effects, anima] }
        : policy,
    kiboPolicy: policy.kind === "main" ? { kind: "main" } : supportPolicy,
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
    policy: { kind: "main" },
    kibo: "morphore",
    anima: "花ノ舞",
    equipment: "大空の調べ",
  },
  {
    character: metsa,
    policy: { kind: "maintainBuff", effects: [brambles, garden] },
    kibo: "froglemi",
    anima: "新生",
    equipment: "慈悲の光",
  },
  {
    character: maple,
    policy: { kind: "supplyMarks" },
    kibo: "mofline",
    anima: "未来のスター",
    equipment: "破陣の勇志",
  },
  {
    character: lanXiangzi,
    policy: { kind: "maintainBuff", effects: [woodenCoffin] },
    kibo: "froglemi",
    anima: "千朔の夢",
    equipment: "破陣の勇志",
  },
  {
    character: rubina,
    policy: { kind: "main" },
    kibo: "mofline",
    anima: "月下の秘儀",
    equipment: "反復の楽章",
  },
  {
    character: hanYouyou,
    policy: { kind: "maintainBuff", effects: [scorchingFlames, starRain] },
    kibo: "froglemi",
    anima: "暴走機関鳶",
    equipment: "破陣の勇志",
  },
  {
    character: mitty,
    policy: { kind: "supplyMarks" },
    kibo: "mofline",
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
        ({ character, policy }) =>
          character.actor.id === id && (policy.kind === "main") === isMain,
      );
      if (!member)
        throw new Error(
          `${isMain ? "主力" : "サポート"}キャラクターを選んでください。`,
        );
      return equip(member, loadouts[index]);
    }),
  };
}
