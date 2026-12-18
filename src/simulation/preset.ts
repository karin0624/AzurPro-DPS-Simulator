import {
  type AnimaId,
  animaMatchesRole,
  animaOptions,
  animaStages,
  defaultAnimaStage,
} from "./anima.ts";
import { actorKey, actorLabel } from "./characters/identity.ts";
import {
  alternativeEquipment,
  memberPresets,
  oneMinute,
  type PresetMember,
  supportKibosByMain,
} from "./characters/presets.ts";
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
} from "./stats.ts";
import type { Member, Scenario } from "./types.ts";

export {
  battleDurations,
  fourMinutes,
  partyPresets,
} from "./characters/presets.ts";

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

export const characterStages = [0, 1, 2, 3, 4, 5, 6] as const;

export type ConfiguredMember = Member & {
  characterStage: (typeof characterStages)[number];
  kiboId: KiboId;
  kiboShiny: KiboFactorId;
  actionGuide: { label: string; summary: string };
};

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
  const gear = fixedEquipment.get(actorKey(character.actor));
  if (!gear)
    throw new Error(`${actorLabel(character.actor)}の装備データがありません。`);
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

export function characterModel(id: string) {
  const member = memberPresets.find(
    ({ character }) => actorKey(character.actor) === id,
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
      actorKey(candidate.character.actor) === id && candidate.isMain === isMain,
  );
  if (!member)
    throw new Error(
      `${isMain ? "主力" : "サポート"}キャラクターを選んでください。`,
    );
  return member;
}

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

export function resolvePartyLoadouts(
  members: readonly [PresetMember, PresetMember, PresetMember],
  overrides: readonly Partial<PartyLoadout>[],
): PartyLoadout[] {
  const [main, firstSupport, secondSupport] = members;
  const [mainOverride, firstOverride, secondOverride] = overrides;
  const mainId = actorKey(main.character.actor);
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
  for (const [character, alternative] of alternativeEquipment) {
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
  /** @see [Boss parameters](../../docs/specs/mechanics.md#体勢と星極チャージ) */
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
  /** @see [Wind marks](../../docs/specs/mechanics.md#刻印の効果) */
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
