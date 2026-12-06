import {
  type AnimaName,
  animaMatchesRole,
  animaOptions,
  animaStages,
  defaultAnimaStage,
} from "./anima.ts";
import { lanXiangzi, woodenCoffin } from "./characters/lan-xiangzi.ts";
import {
  defaultMapleStage,
  maple,
  mapleStages,
  tunedMapleActor,
} from "./characters/maple.ts";
import { brambles, garden, metsa } from "./characters/metsa.ts";
import { tushanXiaoyu } from "./characters/tushan-xiaoyu.ts";
import { second } from "./combat.ts";
import { type EquipmentName, equipmentOptions } from "./equipment.ts";
import { type KiboId, kiboOptions } from "./kibo.ts";
import type { Bonuses, Member, Scenario } from "./types.ts";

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
  const base =
    characterStage === undefined
      ? character.actor
      : tunedMapleActor(characterStage);
  const selectedAnima = overrides?.anima ?? member.anima;
  const anima = animaMatchesRole(selectedAnima, base)
    ? selectedAnima
    : member.anima;
  const animaStage =
    anima === selectedAnima
      ? animaStages.find((stage) => stage === overrides?.animaStage)
      : undefined;
  const { kibo, supportPolicy } = kiboOptions[kiboId];
  const animaStats = animaOptions[anima];
  const bonuses: Bonuses = { ...base.bonuses };
  for (const bonus of [
    animaStats.bonus,
    equipmentOptions[equipment].bonus,
    { exStrength: 50 },
  ]) {
    if (!bonus) continue;
    for (const key of Object.keys(bonus) as (keyof Bonuses)[]) {
      bonuses[key] = (bonuses[key] ?? 0) + (bonus[key] ?? 0);
    }
  }
  const actor = {
    ...base,
    baseAttack: base.baseAttack + animaStats.attack,
    baseHp:
      ((base.baseHp ?? 0) + animaStats.hp) * (1 + (animaStats.hpRate ?? 0)),
    flatAttack: (base.flatAttack ?? 0) + 100,
    bonuses,
  };
  return {
    anima,
    animaStage: animaStage ?? defaultAnimaStage(anima),
    equipment,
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
          (actor.baseAttack + actor.flatAttack) * 0.18,
      },
    },
  };
}

const main: PresetMember = {
  character: tushanXiaoyu,
  policy: { kind: "main" },
  kibo: "morphore",
  anima: "花ノ舞",
  equipment: "大空の調べ",
};

const supports = [
  {
    character: metsa,
    policy: { kind: "maintainBuff", effects: [brambles, garden] },
    kibo: "froglemi",
    anima: "新生",
    equipment: "慈悲の光",
  },
  {
    character: maple,
    policy: { kind: "supplyMarks", supplies: ["light"] },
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
] satisfies PresetMember[];

export const supportMembers = supports.map((member) => equip(member));

export const battleDurations = [60 * second, 240 * second] as const;

export const preset = {
  enemy: { level: 100, defense: 1000 },
  duration: battleDurations[0],
  windCharge: { held: 0.004, consumed: 0.3 },
  members: [equip(main), ...supportMembers.slice(0, 2)],
} satisfies Scenario;

export function scenarioWithSupports(
  firstId: string,
  secondId: string,
  loadouts: readonly Partial<Loadout>[] = [],
): Scenario {
  const selected = [firstId, secondId].map((id) => {
    const member = supports.find(({ character }) => character.actor.id === id);
    if (!member) throw new Error("サポートキャラクターを選んでください。");
    return member;
  });
  return {
    ...preset,
    members: [main, ...selected].map((member, index) =>
      equip(member, loadouts[index]),
    ),
  };
}
