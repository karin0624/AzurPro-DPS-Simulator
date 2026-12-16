import type { Action, Hit } from "../types.ts";

export function normalSequence(
  name: string,
  stages: readonly (readonly Hit[])[],
): Action[] {
  return stages.map((hits, index) => ({
    id: `normal-${index + 1}`,
    name: `${name} ${index + 1}段目`,
    category: "通常攻撃",
    hits,
  }));
}
