import { search } from "./search/search.mjs";
import type { Result, Scenario } from "./types.ts";
import type { SimulationOptions } from "./validation.ts";

export function simulate(
  scenario: Scenario,
  options?: SimulationOptions,
): Result {
  return search(scenario, options);
}
