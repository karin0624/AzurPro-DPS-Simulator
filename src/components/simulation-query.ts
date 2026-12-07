import {
  animaMatchesRole,
  animaOptions,
  animaStages,
  defaultAnimaStage,
} from "../simulation/anima.ts";
import { second } from "../simulation/combat.ts";
import { equipmentOptions } from "../simulation/equipment.ts";
import { type KiboId, kiboOptions } from "../simulation/kibo.ts";
import {
  availableMembers,
  battleDurations,
  type ConfiguredMember,
  characterStages,
  type Loadout,
  preset,
} from "../simulation/preset.ts";

type PartyMember = { id: string; loadout: Required<Loadout> };

export type SimulationSelection = {
  members: readonly [PartyMember, PartyMember, PartyMember];
  duration: number;
};

const slots = ["main", "support1", "support2"] as const;
const loadoutFields = [
  "characterStage",
  "kibo",
  "anima",
  "animaStage",
  "equipment",
] as const;
const membersById = new Map(
  availableMembers.map((member) => [member.character.actor.id, member]),
);

function option<T extends string>(
  value: string | null,
  options: Record<T, unknown>,
): T | undefined {
  return value !== null && Object.hasOwn(options, value)
    ? (value as T)
    : undefined;
}

export function readSimulationQuery(query: URLSearchParams) {
  const [defaultMain, defaultFirst, defaultSecond] = preset.members;
  const [main, first, secondSupport] = slots.map((slot, index) => {
    const member = membersById.get(query.get(slot) ?? "");
    return member?.isMain === (index === 0) ? member : undefined;
  });
  const firstFallback =
    secondSupport?.character.actor.id === defaultFirst.character.actor.id
      ? defaultSecond
      : defaultFirst;
  const firstMember = first ?? firstFallback;
  const secondFallback =
    firstMember.character.actor.id === defaultSecond.character.actor.id
      ? defaultFirst
      : defaultSecond;
  const secondMember =
    secondSupport &&
    secondSupport.character.actor.id !== firstMember.character.actor.id
      ? secondSupport
      : secondFallback;

  function readMember(
    slot: (typeof slots)[number],
    member: ConfiguredMember,
  ): PartyMember {
    const { character } = member;
    const id = character.actor.id;
    const defaults =
      preset.members.find((entry) => entry.character.actor.id === id) ?? member;
    const read = (field: keyof Loadout) => query.get(`${slot}.${field}`);
    const selectedAnima = option(read("anima"), animaOptions);
    const anima =
      selectedAnima && animaMatchesRole(selectedAnima, character.actor)
        ? selectedAnima
        : defaults.anima;
    const characterStage = read("characterStage");
    const animaStage = read("animaStage");
    return {
      id,
      loadout: {
        characterStage:
          characterStages.find((stage) => String(stage) === characterStage) ??
          defaults.characterStage,
        kibo:
          option(read("kibo"), kiboOptions) ??
          (defaults.kibo.actor.id.split("/").at(-1) as KiboId),
        anima,
        animaStage:
          animaStages.find((stage) => String(stage) === animaStage) ??
          defaultAnimaStage(anima),
        equipment:
          option(read("equipment"), equipmentOptions) ?? defaults.equipment,
      },
    };
  }

  const duration = query.get("duration");
  const selection: SimulationSelection = {
    members: [
      readMember("main", main ?? defaultMain),
      readMember("support1", firstMember),
      readMember("support2", secondMember),
    ],
    duration:
      battleDurations.find((value) => String(value / second) === duration) ??
      preset.duration,
  };
  return { selection, calculated: query.get("result") === "1" };
}

export function writeSimulationQuery(
  query: URLSearchParams,
  selection: SimulationSelection,
  calculated: boolean,
): void {
  query.set("duration", String(selection.duration / second));
  for (const [index, slot] of slots.entries()) {
    const { id, loadout } = selection.members[index];
    query.set(slot, id);
    for (const field of loadoutFields) {
      query.set(`${slot}.${field}`, String(loadout[field]));
    }
  }
  if (calculated) query.set("result", "1");
  else query.delete("result");
}
