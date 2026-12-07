import {
  availableMembers,
  defaultPartyLoadouts,
  type Loadout,
  scenarioWithParty,
} from "./preset.ts";
import { simulate } from "./simulate.ts";

type PartySelection = { id: string; loadout: Loadout };
export type OptimizationRequest = {
  main: PartySelection;
  supports: readonly [PartySelection, PartySelection];
  duration: number;
};
type OptimizedSupport = Pick<Loadout, "kibo" | "equipment"> & {
  id: string;
};
export type OptimizedSupports = readonly [OptimizedSupport, OptimizedSupport];
export type OptimizationResponse = number | OptimizedSupports;

self.addEventListener(
  "message",
  ({
    data: { main, supports, duration },
  }: MessageEvent<OptimizationRequest>) => {
    const supportIds = availableMembers
      .filter((member) => !member.isMain)
      .map(({ character }) => character.actor.id);
    const current = new Map(supports.map(({ id, loadout }) => [id, loadout]));
    let bestIds = [main.id, supports[0].id, supports[1].id] as const;
    let bestLoadouts: readonly Partial<Loadout>[] = [
      main.loadout,
      ...supports.map(({ loadout }) => loadout),
    ];
    let bestDamage = simulate({
      ...scenarioWithParty(bestIds, bestLoadouts),
      duration,
    }).totalDamage;

    for (const [index, first] of supportIds.entries()) {
      for (const second of supportIds) {
        if (first === second) continue;
        const ids = [main.id, first, second] as const;
        const loadouts = [
          main.loadout,
          ...[first, second].map((id) => ({
            ...current.get(id),
            kibo: undefined,
          })),
        ];
        const damage = simulate({
          ...scenarioWithParty(ids, loadouts),
          duration,
        }).totalDamage;
        if (damage <= bestDamage) continue;
        bestDamage = damage;
        bestIds = ids;
        bestLoadouts = loadouts;
      }
      self.postMessage((index + 1) / supportIds.length);
    }
    const [, firstLoadout, secondLoadout] = defaultPartyLoadouts(
      bestIds,
      bestLoadouts,
    );
    self.postMessage([
      { id: bestIds[1], ...firstLoadout },
      { id: bestIds[2], ...secondLoadout },
    ] satisfies OptimizedSupports);
  },
);
