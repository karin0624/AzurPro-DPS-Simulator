import {
  type AnimaId,
  animaMatchesRole,
  animaOptions,
  animaStages,
  defaultAnimaStage,
} from "../simulation/anima.ts";
import { actorKey } from "../simulation/characters/identity.ts";
import { second } from "../simulation/combat.ts";
import { type EquipmentId, equipmentOptions } from "../simulation/equipment.ts";
import { kiboOptions, resolveKiboShiny } from "../simulation/kibo.ts";
import {
  availableMembers,
  battleDurations,
  type ConfiguredMember,
  characterStages,
  type Loadout,
  preset,
  scenarioWithParty,
} from "../simulation/preset.ts";

type PartyMember = { id: string; loadout: Required<Loadout> };

export type SimulationSelection = {
  members: readonly [PartyMember, PartyMember, PartyMember];
  duration: number;
};

export function scenarioFromSelection({
  members: [main, first, secondSupport],
  duration,
}: SimulationSelection) {
  return {
    ...scenarioWithParty(
      [main.id, first.id, secondSupport.id],
      [main.loadout, first.loadout, secondSupport.loadout],
    ),
    duration,
  };
}

const slots = ["main", "support1", "support2"] as const;
const loadoutFields = [
  "characterStage",
  "kibo",
  "kiboShiny",
  "anima",
  "animaStage",
  "equipment",
] as const;
const membersById = new Map(
  availableMembers.map((member) => [actorKey(member.character.actor), member]),
);

const legacyAnimaIds: Readonly<Record<string, AnimaId>> = {
  花ノ舞: "hana-no-mai",
  桃花の御札: "momohana-no-ofuda",
  月下の秘儀: "gekka-no-higi",
  千朔の夢: "dream",
  未来のスター: "future-star",
  暴走機関鳶: "bousou-kikanchou",
  飛行訓練: "hikou-kunren",
  新生: "rebirth",
  "痛くな～い♪": "itakunai",
  夜に羽ばたく想い: "wishes-take-wing-at-night",
  修行中: "in-training",
  碧水の激浪: "jade-torrent",
  "徹底掃除！": "clean-every-corner",
  碧き空の下で: "under-blue-skies",
  破壊大王: "king-of-destruction",
  エネルギー補給: "energy-refill",
  チシキは力なり: "knowledge-is-power",
  はむはむするの: "time-for-a-nibble",
  霊の呼び声: "call-of-the-spirits",
  籠いっぱいの薬草: "a-basketful-of-herbs",
  星の意志: "will-of-the-stars",
  カンフーの極意: "secrets-of-kung-fu",
  かわいい木登り: "cute-tree-climber",
};

const legacyEquipmentIds: Readonly<Record<string, EquipmentId>> = {
  大空の調べ: "ozora-no-shirabe",
  星月の和音: "seigetsu-no-waon",
  秘刃の破勢: "hijin-no-hasei",
  反復の楽章: "hanpuku-no-gakusho",
  旅路の錬磨: "tabiji-no-renma",
  破陣の勇志: "hajin-no-yushi",
  鋒砕き: "hokosudaki",
  隙をつく影: "suki-o-tsuku-kage",
  慈悲の光: "jihi-no-hikari",
  反復の奏で: "hanpuku-no-kanade",
};

export function migrateSimulationQuery(query: URLSearchParams): boolean {
  let changed = false;
  for (const [field, aliases] of Object.entries({
    anima: legacyAnimaIds,
    equipment: legacyEquipmentIds,
  })) {
    for (const slot of slots) {
      const key = `${slot}.${field}`;
      const name = query.get(key);
      if (name === null || !Object.hasOwn(aliases, name)) continue;
      query.set(key, aliases[name]);
      changed = true;
    }
  }
  return changed;
}

function option<T extends string>(
  value: string | null,
  options: Record<T, unknown>,
): T | undefined {
  return value !== null && Object.hasOwn(options, value)
    ? (value as T)
    : undefined;
}

export function readSimulationQuery(
  query: URLSearchParams,
  defaultDuration = preset.duration,
) {
  const [defaultMain, defaultFirst, defaultSecond] = preset.members;
  const [main, first, secondSupport] = slots.map((slot, index) => {
    const member = membersById.get(query.get(slot) ?? "");
    return member?.isMain === (index === 0) ? member : undefined;
  });
  const firstFallback =
    actorKey(secondSupport?.character.actor) ===
    actorKey(defaultFirst.character.actor)
      ? defaultSecond
      : defaultFirst;
  const firstMember = first ?? firstFallback;
  const secondFallback =
    actorKey(firstMember.character.actor) ===
    actorKey(defaultSecond.character.actor)
      ? defaultFirst
      : defaultSecond;
  const secondMember =
    secondSupport &&
    actorKey(secondSupport.character.actor) !==
      actorKey(firstMember.character.actor)
      ? secondSupport
      : secondFallback;

  function readMember(
    slot: (typeof slots)[number],
    member: ConfiguredMember,
  ): PartyMember {
    const { character } = member;
    const id = actorKey(character.actor);
    const defaults =
      preset.members.find((entry) => actorKey(entry.character.actor) === id) ??
      member;
    const read = (field: keyof Loadout) => query.get(`${slot}.${field}`);
    const selectedAnima = option(read("anima"), animaOptions);
    const anima =
      selectedAnima && animaMatchesRole(selectedAnima, character.actor)
        ? selectedAnima
        : defaults.anima;
    const characterStage = read("characterStage");
    const animaStage = read("animaStage");
    const selectedKibo = option(read("kibo"), kiboOptions);
    const kibo = selectedKibo ?? defaults.kiboId;
    const kiboShiny = resolveKiboShiny(
      kibo,
      selectedKibo ? read("kiboShiny") : undefined,
    );
    return {
      id,
      loadout: {
        characterStage:
          characterStages.find((stage) => String(stage) === characterStage) ??
          defaults.characterStage,
        kibo,
        kiboShiny: kiboShiny.id,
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
      defaultDuration,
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
