import { startJointInput } from "./break-decisions.ts";
import {
  Combat,
  type CombatObserver,
  type CombatState,
  type CombatStop,
  type JointAttackInput,
  type ReadonlyData,
} from "./combat.ts";
import { enterMember, inputAction } from "./execution.ts";
import type { BattleInstruction } from "./simulate.ts";
import type { Action, Actor, Member, PlannedAction, Result } from "./types.ts";

type ProjectionOptions = {
  observe?: CombatObserver;
  stopWhen?: CombatStop;
  trace?: boolean;
  suppressBreakHold?: boolean;
  omitReservedMarkGrants?: boolean;
  continueAfterDeadline?: boolean;
};

type Projection = {
  kind: "projection";
  combat: CombatState;
  plan: Decision<unknown>;
  options?: ProjectionOptions;
};

type Instruction =
  | { kind: "state" }
  | { kind: "result" }
  | { kind: "advance"; until: number; stopWhen?: CombatStop }
  | { kind: "enter"; member: Member }
  | { kind: "action"; member: Member; action: Action }
  | { kind: "exactAction"; member: Member; actor: Actor; action: Action }
  | { kind: "special"; member: Member; next?: PlannedAction }
  | { kind: "joint"; input: JointAttackInput };

type Request = Projection | Instruction | BattleInstruction;
export type Decision<T> = Generator<Request, T, unknown>;
export type Operation<T> = T | Decision<T>;

function isDecision<T>(value: Operation<T>): value is Decision<T> {
  return typeof value === "object" && value !== null && "next" in value;
}

export function* resolveDecision<T>(value: Operation<T>): Decision<T> {
  return isDecision(value) ? yield* value : value;
}

const breakHoldSuppressed = new WeakSet<CombatState>();

export function isBreakHoldSuppressed(combat: CombatState): boolean {
  return breakHoldSuppressed.has(combat);
}

export function* project<T>(
  combat: CombatState,
  plan: Decision<T>,
  options?: ProjectionOptions,
): Decision<T> {
  return (yield { kind: "projection", combat, plan, options }) as T;
}

export function* projectedState(): Decision<CombatState> {
  return (yield { kind: "state" }) as CombatState;
}

export function* projectResult(): Decision<ReadonlyData<Result>> {
  return (yield { kind: "result" }) as ReadonlyData<Result>;
}

export function* advanceTo(
  until: number,
  stopWhen?: CombatStop,
): Decision<void> {
  yield { kind: "advance", until, stopWhen };
}

export function* enterProjection(member: Member): Decision<boolean> {
  return (yield { kind: "enter", member }) as boolean;
}

export function* projectAction(
  member: Member,
  action: Action,
): Decision<number | undefined> {
  return (yield { kind: "action", member, action }) as number | undefined;
}

export function* projectExactAction(
  member: Member,
  actor: Actor,
  action: Action,
): Decision<number | undefined> {
  return (yield { kind: "exactAction", member, actor, action }) as
    | number
    | undefined;
}

export function* projectSpecial(
  member: Member,
  next?: PlannedAction,
): Decision<number> {
  return (yield { kind: "special", member, next }) as number;
}

export function* projectJoint(input: JointAttackInput): Decision<void> {
  yield { kind: "joint", input };
}

function execute(combat: Combat, instruction: Instruction) {
  switch (instruction.kind) {
    case "state":
      return combat;
    case "result":
      return combat.result();
    case "advance":
      return combat.advanceUntil(instruction.until, instruction.stopWhen);
    case "enter":
      return enterMember(combat, instruction.member);
    case "action":
      return inputAction(combat, instruction.member, instruction.action);
    case "exactAction": {
      const { member, actor, action } = instruction;
      if (combat.stopped || combat.time >= combat.actionDeadline) return;
      const cast = combat.timeline.length;
      if (actor === member.character.actor) {
        if (
          combat.active !== member ||
          combat.specialResumeAt > combat.time ||
          !combat.inputReady({ category: "星響スキル" }) ||
          combat.inputRejection(actor, action)
        )
          return;
        combat.startAction(member, action);
      } else {
        if (
          actor !== member.kibo.actor ||
          action !== member.kibo.special ||
          !combat.canStartKiboSpecial(member) ||
          combat.actionRejection(actor, action)
        )
          return;
        combat.startKiboSpecial(member);
      }
      return cast;
    }
    case "special":
      return combat.startKiboSpecial(instruction.member, instruction.next);
    case "joint":
      return startJointInput(combat, instruction.input);
  }
}

type BattleExecutor = (
  combat: Combat,
  step: BattleInstruction,
) => Decision<unknown>;

type Frame = {
  program: Decision<unknown>;
  combat?: Combat;
  stopWhen?: CombatStop;
};

export function runDecision<T>(
  program: Operation<T>,
  executeBattle?: BattleExecutor,
): T {
  if (!isDecision(program)) return program;
  let frame: Frame = { program };
  const stack: Frame[] = [];
  let value: unknown;

  for (;;) {
    const { combat, stopWhen } = frame;
    const next = () => frame.program.next(value);
    const step = combat ? combat.runUntil(stopWhen, next) : next();
    if (step.done) {
      const parent = stack.pop();
      if (!parent) return step.value as T;
      frame = parent;
      value = step.value;
      continue;
    }
    const request = step.value;
    if (request.kind === "projection") {
      const { options, combat: source, plan } = request;
      if (!(source instanceof Combat))
        throw new TypeError("Unknown combat state");
      const branch = source.fork(options ?? {});
      if (options?.suppressBreakHold || isBreakHoldSuppressed(source))
        breakHoldSuppressed.add(branch);
      stack.push(frame);
      frame = { program: plan, combat: branch, stopWhen: options?.stopWhen };
      value = undefined;
      continue;
    }
    if (!combat) throw new Error("Input outside a search branch");
    const result = combat.runUntil(stopWhen, () => {
      if (request.kind !== "battle") return execute(combat, request);
      if (!executeBattle) throw new Error("Missing battle executor");
      return executeBattle(combat, request);
    });
    if (isDecision(result)) {
      stack.push(frame);
      frame = { ...frame, program: result };
      value = undefined;
    } else {
      value = result;
    }
  }
}
