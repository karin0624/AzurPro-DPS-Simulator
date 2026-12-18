import { animaOptions } from "./anima.ts";
import { actorKey, actorLabel } from "./characters/identity.ts";
import type { DamageBonuses, DamageInput } from "./damage.ts";
import { equipmentOptions } from "./equipment.ts";
import { second } from "./timing.ts";
import {
  type Actor,
  type Bonuses,
  type Buff,
  type Enemy,
  elementNames,
  type Marks,
  partyTarget,
  type Scenario,
  type TimelineEntry,
} from "./types.ts";

export type EffectRecord = {
  id: number;
  name: string;
  source: string;
  target: string;
  targetId: string;
  startSeconds: number;
  endSeconds: number;
  scheduledEndSeconds: number | null;
  stacks: number;
  bonuses?: Bonuses;
  conditions: string[];
};

export type StateChange = {
  name: string;
  before: number | string;
  after: number | string;
  timeSeconds: number;
};

export type ActionRecord = {
  trigger?: string;
  effectIds: number[];
  grantedEffectIds: number[];
  damageEffectIds: number[][];
  stateChanges: StateChange[];
};

export type CombatTrace = {
  initialState: {
    enemy: Enemy;
    actors: Actor[];
    stance: number;
    marks: Marks;
    charges: Record<string, number>;
    resources: Record<string, number>;
    cooldownsSeconds: Record<string, number>;
    effectIds: number[];
    activeMemberId?: string;
  };
  effects: EffectRecord[];
  actions: ActionRecord[];
};

export function actorStats(actor: Actor): Actor {
  return Object.fromEntries(
    Object.entries(actor).filter(([, value]) => typeof value !== "function"),
  ) as Actor;
}

function conditions(buff: Buff): string[] {
  const values: string[] = [];
  if (buff.category) values.push(buff.category);
  if (buff.elements)
    values.push(`${buff.elements.map((e) => elementNames[e]).join("・")}属性`);
  if (buff.duringBreak) values.push("ブレイク中");
  if (buff.duringDamageOverTime) values.push("継続ダメージ中");
  if (buff.directOnly) values.push("継続ダメージを除く");
  return values;
}

function affectsDamage(key: string, input: DamageInput) {
  const defense = input.kind !== "true" && input.defense;
  switch (key) {
    case "chargeRecovery":
    case "cooldownReduction":
    case "resonanceCooldownReduction":
    case "breakEfficiency":
    case "breakTaken":
      return false;
    case "attackRate":
    case "flatAttack":
      return !defense;
    case "defenseRate":
      return !!defense;
    case "exStrength":
    case "exStrengthRate":
      return true;
    case "criticalRate":
    case "criticalDamageBonus":
      return input.kind === "normal";
    case "exCriticalRate":
    case "exDamageBonus":
      return input.kind === "ex";
    default:
      return input.kind !== "true";
  }
}

export class CombatRecorder {
  readonly trace: CombatTrace;
  private readonly names = new Map<string, string>([[partyTarget, "編成全体"]]);
  private readonly effects = new Map<string, EffectRecord>();
  private readonly applied = new WeakMap<DamageBonuses, number[]>();
  private readonly fieldSources = new WeakMap<Omit<Buff, "target">, string>();
  readonly cooldownNames = new Map<string, string>();
  private readonly duration: number;
  source?: string;
  entryIndex?: number;

  constructor(scenario: Scenario) {
    this.duration = scenario.duration / second;
    const actors = scenario.members.flatMap(
      ({ character, kibo, anima, equipment }) => {
        this.names.set(anima, animaOptions[anima].name);
        this.names.set(equipment, equipmentOptions[equipment].name);
        return [character.actor, kibo.actor].map((actor) => {
          this.names.set(actorKey(actor), actorLabel(actor));
          return actorStats(actor);
        });
      },
    );
    this.trace = {
      initialState: {
        enemy: scenario.enemy,
        actors,
        stance: scenario.enemy.stance?.max ?? 0,
        marks: {},
        charges: {},
        resources: {},
        cooldownsSeconds: {},
        effectIds: [],
      },
      effects: [],
      actions: [],
    };
  }

  private label(id: string) {
    const prefix = [...this.names.keys()].find(
      (key) => key.includes("/") && (id === key || id.startsWith(`${key}/`)),
    );
    return (prefix ? this.names.get(prefix) + id.slice(prefix.length) : id)
      .split("/")
      .map((token) => this.names.get(token) ?? token)
      .join(" ");
  }

  startAction(actor: Actor, time: number) {
    const effectIds: number[] = [];
    for (const effect of this.effects.values()) {
      if (
        effect.endSeconds > time / second &&
        (effect.targetId === partyTarget || effect.targetId === actorKey(actor))
      )
        effectIds.push(effect.id);
    }
    this.trace.actions.push({
      effectIds,
      grantedEffectIds: [],
      damageEffectIds: [],
      stateChanges: [],
    });
  }

  cooldown(
    index: number | undefined,
    at: number,
    id: string,
    before: number,
    after: number,
    full = false,
  ) {
    const skill = this.cooldownNames.get(id) ?? id;
    this.change(
      index,
      at,
      `${skill} ${full ? "全回復までの" : ""}残り時間（秒）`,
      Math.max(0, before) / second,
      Math.max(0, after) / second,
    );
  }

  trigger(reason: string) {
    this.trace.actions[this.trace.actions.length - 1].trigger = reason;
  }

  change(
    index: number | undefined,
    at: number,
    name: string,
    before: number | string,
    after: number | string,
  ) {
    index ??= this.entryIndex;
    if (index !== undefined && before !== after)
      this.trace.actions[index].stateChanges.push({
        timeSeconds: at / second,
        name: this.label(name),
        before,
        after,
      });
  }

  private origin(entry?: TimelineEntry) {
    return entry
      ? `${actorLabel(entry.actor)} ${entry.action}`
      : (this.source ?? "時間経過");
  }

  field(buff: Omit<Buff, "target">, entry?: TimelineEntry) {
    this.fieldSources.set(buff, this.origin(entry));
  }

  stop(key: string, at: number) {
    const effect = this.effects.get(key);
    if (effect) effect.endSeconds = Math.min(effect.endSeconds, at / second);
    this.effects.delete(key);
  }

  start(
    key: string,
    buff: Buff,
    stacks: number,
    at: number,
    entry?: TimelineEntry,
    field?: Omit<Buff, "target">,
    index = this.entryIndex,
  ) {
    this.stop(key, at);
    if (buff.duration <= 0) return;
    const deadline = (at + buff.duration * second) / second;
    const record: EffectRecord = {
      id: this.trace.effects.length,
      name: this.label(buff.id),
      source: (field && this.fieldSources.get(field)) || this.origin(entry),
      target: this.label(buff.target),
      targetId: buff.target,
      startSeconds: at / second,
      endSeconds: Math.min(this.duration, deadline),
      scheduledEndSeconds: Number.isFinite(deadline) ? deadline : null,
      stacks,
      bonuses: buff.bonuses,
      conditions: conditions(buff),
    };
    this.effects.set(key, record);
    this.trace.effects.push(record);
    if (index !== undefined)
      this.trace.actions[index].grantedEffectIds.push(record.id);
  }

  apply(bonuses: DamageBonuses, buff: Buff) {
    if (!buff.bonuses) return;
    const record = this.effects.get(`${buff.target}:${buff.id}`);
    if (!record) return;
    const ids = this.applied.get(bonuses);
    if (ids) ids.push(record.id);
    else this.applied.set(bonuses, [record.id]);
  }

  snapshot(
    bonuses: DamageBonuses,
    snapshot: DamageBonuses,
    current: DamageBonuses,
  ) {
    const keys = ["damageTaken", "elementDamageTaken", "defenseReduction"];
    const select = (values: DamageBonuses, actual: boolean) =>
      (this.applied.get(values) ?? []).filter((id) =>
        Object.keys(this.trace.effects[id].bonuses ?? {}).some(
          (k) => keys.includes(k) === actual,
        ),
      );
    this.applied.set(bonuses, [
      ...new Set([...select(snapshot, false), ...select(current, true)]),
    ]);
  }

  hit(index: number, input: DamageInput) {
    const ids = this.applied.get(input.bonuses) ?? [];
    this.trace.actions[index].damageEffectIds.push(
      ids.filter((id) =>
        Object.keys(this.trace.effects[id].bonuses ?? {}).some((key) =>
          affectsDamage(key, input),
        ),
      ),
    );
  }
}
