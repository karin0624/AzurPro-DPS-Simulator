import type { Combat, CombatObserver, CombatStop } from "./combat.ts";

type ExploreOptions = {
  observe?: CombatObserver;
  stopWhen?: CombatStop;
  trace?: boolean;
  suppressBreakHold?: boolean;
  omitReservedMarkGrants?: boolean;
  continueAfterDeadline?: boolean;
};

type SearchRequest = {
  combat: Combat;
  execute: (branch: Combat) => Operation<unknown>;
  options?: ExploreOptions;
};

export type Decision<T> = Generator<SearchRequest, T, unknown>;
export type Operation<T> = T | Decision<T>;

function isDecision<T>(value: Operation<T>): value is Decision<T> {
  return typeof value === "object" && value !== null && "next" in value;
}

export function* resolveDecision<T>(value: Operation<T>): Decision<T> {
  return isDecision(value) ? yield* value : value;
}

const breakHoldSuppressed = new WeakSet<Combat>();

export function isBreakHoldSuppressed(combat: Combat): boolean {
  return breakHoldSuppressed.has(combat);
}

export function* explore<T>(
  combat: Combat,
  execute: (branch: Combat) => Operation<T>,
  options?: ExploreOptions,
): Decision<T> {
  return (yield { combat, execute, options }) as T;
}

export function runDecision<T>(program: Operation<T>): T {
  if (!isDecision(program)) return program;
  let step = program.next();
  while (!step.done) {
    const { combat, execute, options } = step.value;
    const branch = combat.fork({
      observe: options?.observe,
      trace: options?.trace,
      omitReservedMarkGrants: options?.omitReservedMarkGrants,
      continueAfterDeadline: options?.continueAfterDeadline,
    });
    if (options?.suppressBreakHold || isBreakHoldSuppressed(combat))
      breakHoldSuppressed.add(branch);
    const result = branch.runUntil(options?.stopWhen, () =>
      runDecision(execute(branch)),
    );
    step = program.next(result);
  }
  return step.value;
}
