import {
  readSimulationQuery,
  scenarioFromSelection,
} from "../src/components/simulation-query.ts";
import { actorKey } from "../src/simulation/characters/identity.ts";
import {
  memberPresets,
  type PartyPreset,
} from "../src/simulation/characters/presets.ts";
import { second } from "../src/simulation/combat.ts";
import type { KiboId } from "../src/simulation/kibo-catalog.ts";
import {
  battleDurations,
  partyPresets,
  preset,
} from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";

// A single break can swing the ranking when its timing happens to line up
// with a burst. Keep the benefit of faster breaks, but favor parties that
// deal high damage across small changes in the enemy's stance.
const stanceValues = [19_000, 19_500, 20_000, 20_500, 21_000];

export function averagePartyDps(
  main: string,
  duration: number,
  party: PartyPreset,
) {
  const [first, secondSupport] = party.supports;
  const { selection } = readSimulationQuery(
    new URLSearchParams({
      main,
      support1: first.id,
      support2: secondSupport.id,
      "main.kibo": party.mainKibo,
      "support1.kibo": first.kibo,
      "support2.kibo": secondSupport.kibo,
    }),
    duration,
  );
  const scenario = scenarioFromSelection(selection);
  let total = 0;
  for (const max of stanceValues) {
    const enemy = { ...preset.enemy, stance: { ...preset.enemy.stance, max } };
    total += simulate({ ...scenario, enemy }).damagePerSecond;
  }
  return total / stanceValues.length;
}

// Keep former recommendations in contention even if a later run replaces them.
const sharedKibos: KiboId[] = ["kibo-500056", "kibo-500220", "kibo-500814"];
const mainKibos = new Set<KiboId>(["radiva", "kibo-500933", ...sharedKibos]);
const supportKibos = new Set(sharedKibos);
const supportIds: string[] = [];
for (const member of memberPresets) {
  if (member.isMain) {
    mainKibos.add(member.kibo);
    continue;
  }
  supportIds.push(actorKey(member.character.actor));
  supportKibos.add(member.kibo);
  for (const choices of Object.values(member.kibosByMain ?? {})) {
    for (const kibo of choices ?? []) supportKibos.add(kibo);
  }
}

export function partyCandidates(main: string, duration: number) {
  const current = partyPresets[duration]?.[main];
  if (!current)
    throw new Error(
      `推奨編成がありません（${main}、${duration / second}秒）。`,
    );
  const choices = new Map<string, PartyPreset>();
  function add(party: PartyPreset) {
    const [a, b] = party.supports;
    if (a.id === b.id || new Set([party.mainKibo, a.kibo, b.kibo]).size !== 3)
      return;
    choices.set(JSON.stringify(party), party);
  }
  add(current);
  for (const time of battleDurations) {
    const party = partyPresets[time]?.[main];
    if (party) add(party);
  }
  const {
    mainKibo,
    supports: [a, b],
  } = current;
  add({ mainKibo, supports: [b, a] });
  add({
    mainKibo,
    supports: [
      { ...a, kibo: b.kibo },
      { ...b, kibo: a.kibo },
    ],
  });
  for (const id of supportIds) {
    add({ mainKibo, supports: [{ ...a, id }, b] });
    add({ mainKibo, supports: [a, { ...b, id }] });
  }
  for (const kibo of mainKibos) add({ ...current, mainKibo: kibo });
  for (const kibo of supportKibos) {
    add({ mainKibo, supports: [{ ...a, kibo }, b] });
    add({ mainKibo, supports: [a, { ...b, kibo }] });
  }
  return choices.values();
}

if (import.meta.main) {
  for (const duration of battleDurations) {
    for (const main of Object.keys(partyPresets[duration] ?? {})) {
      let best: { dps: number; party: PartyPreset } | undefined;
      for (const party of partyCandidates(main, duration)) {
        const dps = averagePartyDps(main, duration, party);
        if (!best || dps > best.dps) best = { dps, party };
      }
      console.log(
        JSON.stringify({ main, seconds: duration / second, ...best }),
      );
    }
  }
}
