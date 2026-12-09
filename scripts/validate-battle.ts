import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { sameInput } from "../src/simulation/validation.ts";
import {
  type BattleCaseOptions,
  type BattleCaseRun,
  experimentReference,
  readBattleTimeline,
  readInputChoice,
  resolveBattleCase,
  runBattleCase,
  runResolvedBattleCase,
} from "../src/validation/battle-case.ts";
import { readEvidence } from "../src/validation/case-evidence.ts";
import { diffTimelines } from "../src/validation/timeline-diff.ts";

const usage = `node scripts/validate-battle.ts simulate CASE [--hypothesis NAME] [--experiment FILE] [--timeline-only]
node scripts/validate-battle.ts import TIMELINE
node scripts/validate-battle.ts diff LEFT RIGHT [--tolerance-ms N]
node scripts/validate-battle.ts inspect CASE --actor ID --action ID [--occurrence N] [--hypothesis NAME] [--experiment FILE]
node scripts/validate-battle.ts change-one-action CASE (--decision N | --actor ID --action ID [--occurrence N]) --input JSON [--hypothesis NAME] [--experiment FILE]`;

const root = fileURLToPath(new URL("..", import.meta.url));
const runOptions = ["hypothesis", "experiment"] as const;
const anchorOptions = ["actor", "action", "occurrence"] as const;

function jsonFile(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path === "-" ? 0 : path, "utf8"));
  } catch (error) {
    throw new Error(
      `${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function modelRevision() {
  const files = ["package-lock.json", "scripts/validate-battle.ts"];
  for (const directory of ["src/simulation", "src/validation"]) {
    const folder = resolve(root, directory);
    files.push(
      ...readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
        .map((entry) => relative(root, resolve(entry.parentPath, entry.name))),
    );
  }
  const hash = createHash("sha256");
  for (const path of files.sort()) {
    hash.update(path);
    hash.update("\0");
    hash.update(readFileSync(resolve(root, path)));
    hash.update("\0");
  }
  let commit: string | undefined;
  try {
    commit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    commit = undefined;
  }
  return { modelSha256: hash.digest("hex"), ...(commit ? { commit } : {}) };
}

async function caseOptions(
  input: unknown,
  inputPath: string,
  selected: { hypothesis?: string; experiment?: string },
): Promise<BattleCaseOptions> {
  const values = readEvidence(input, selected.hypothesis).values;
  const reference = experimentReference(values.experiment);
  const revision = modelRevision();
  if (!selected.experiment) {
    if (reference)
      throw new Error(
        "This case declares an experiment. Run it with --experiment FILE.",
      );
    return { hypothesis: selected.hypothesis, revision };
  }
  const origin = inputPath === "-" ? process.cwd() : resolve(inputPath, "..");
  const file = resolve(selected.experiment);
  if (reference?.module && file !== resolve(origin, reference.module))
    throw new Error(
      "--experiment FILE must match the path declared in the case.",
    );
  const contents = readFileSync(file);
  const { default: experiment } = await import(pathToFileURL(file).href);
  if (!experiment || typeof experiment.setup !== "function")
    throw new Error(
      "The experiment module must export a default object with version and setup.",
    );
  return {
    revision,
    hypothesis: selected.hypothesis,
    experiment,
    experimentModule: selected.experiment,
    experimentHash: createHash("sha256").update(contents).digest("hex"),
  };
}

function selectedNumber(
  value: string | undefined,
  option: string,
  minimum: number,
) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!value.trim() || !Number.isSafeInteger(n) || n < minimum)
    throw new Error(`--${option} requires an integer of at least ${minimum}.`);
  return n;
}

function display(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

function selectDecision(
  run: BattleCaseRun,
  decision?: number,
  actor?: string,
  action?: string,
  occurrence = 1,
) {
  if (decision !== undefined)
    return run.trace.decisions.find(({ id }) => id === decision);
  return run.trace.decisions.filter(
    ({ automatic }) =>
      automatic.kind === "action" &&
      automatic.actorId === actor &&
      automatic.actionId === action,
  )[occurrence - 1];
}

function tracePrefix(run: BattleCaseRun, decisionId: number) {
  const decision = run.trace.decisions.find(({ id }) => id === decisionId);
  if (!decision) return undefined;
  const { selected: _selected, ...anchor } = decision;
  const before = ({ at }: { at: number }) => at < anchor.at;
  const effective = run.inputs.effective;
  const setup =
    typeof effective === "object" && effective !== null
      ? Object.fromEntries(
          Object.entries(effective).filter(([key]) => key !== "intervention"),
        )
      : effective;
  return {
    setup,
    anchor,
    decisions: run.trace.decisions.filter(({ id }) => id < decisionId),
    actions: run.trace.actions
      .filter(
        (action) =>
          before(action) ||
          (action.decision !== undefined && action.decision < decisionId),
      )
      .map((action) => ({
        ...action,
        hits: action.hits.filter(before),
        damageEvents: action.damageEvents.filter(before),
        markChanges: action.markChanges.filter(before),
      })),
  };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      hypothesis: { type: "string" },
      experiment: { type: "string" },
      "timeline-only": { type: "boolean" },
      "tolerance-ms": { type: "string" },
      decision: { type: "string" },
      input: { type: "string" },
      actor: { type: "string" },
      action: { type: "string" },
      occurrence: { type: "string" },
    },
  });
  if (values.help || positionals.length === 0) {
    console.log(usage);
    return;
  }
  const [command, left, right, ...extra] = positionals;
  const accept = (count: 1 | 2, allowed: readonly string[]) => {
    if (
      !left ||
      (count === 2 ? !right : right) ||
      extra.length ||
      Object.keys(values).some((name) => !allowed.includes(name))
    )
      throw new Error(usage);
  };
  if (command === "diff") {
    accept(2, ["tolerance-ms"]);
    display(
      diffTimelines(
        readBattleTimeline(jsonFile(left)),
        readBattleTimeline(jsonFile(right)),
        {
          timingToleranceMs: selectedNumber(
            values["tolerance-ms"],
            "tolerance-ms",
            0,
          ),
        },
      ),
    );
    return;
  }
  if (command === "import") {
    accept(1, []);
    display(readBattleTimeline(jsonFile(left)));
    return;
  }
  if (command === "simulate") {
    accept(1, [...runOptions, "timeline-only"]);
    const input = jsonFile(left);
    const run = runBattleCase(input, await caseOptions(input, left, values));
    display(values["timeline-only"] ? run.timeline : run);
    return;
  }
  if (command === "inspect" || command === "change-one-action") {
    const change = command === "change-one-action";
    accept(1, [
      ...runOptions,
      ...anchorOptions,
      ...(change ? ["decision", "input"] : []),
    ]);
    const decision = selectedNumber(values.decision, "decision", 1);
    const occurrence = selectedNumber(values.occurrence, "occurrence", 1);
    if (
      decision === undefined
        ? !values.actor || !values.action
        : values.actor || values.action || occurrence
    )
      throw new Error("Specify either --decision N or --actor ID --action ID.");
    if (change && !values.input) throw new Error("--input JSON is required.");
    const input = jsonFile(left);
    const options = await caseOptions(input, left, values);
    const resolved = resolveBattleCase(input, options);
    const run = runResolvedBattleCase(resolved);
    if (!change) {
      const activations = run.trace.actions.filter(
        ({ actorId, actionId }) =>
          actorId === values.actor && actionId === values.action,
      );
      const activation = activations[(occurrence ?? 1) - 1];
      if (!activation)
        throw new Error("The selected activation did not occur.");
      display({
        version: 1,
        id: run.id,
        inputs: run.inputs,
        decision: run.trace.decisions.find(
          ({ id }) => id === activation.decision,
        ),
        activation,
        followUps: run.trace.actions.filter(
          ({ causedBy }) => causedBy === activation.id,
        ),
      });
      return;
    }
    const chosen = selectDecision(
      run,
      decision,
      values.actor,
      values.action,
      occurrence,
    );
    if (!chosen)
      throw new Error("The selected automatic decision did not occur.");
    const alternativeInput = readInputChoice(
      JSON.parse(values.input as string),
    );
    if (sameInput(chosen.automatic, alternativeInput))
      throw new Error("The replacement must differ from the automatic input.");
    const alternative = runResolvedBattleCase(resolved, {
      decision: chosen.id,
      expected: chosen.automatic,
      expectedActiveMemberId: chosen.activeMemberId,
      input: alternativeInput,
    });
    if (
      JSON.stringify(tracePrefix(run, chosen.id)) !==
      JSON.stringify(tracePrefix(alternative, chosen.id))
    )
      throw new Error(
        "The runs diverged before the selected decision. No same-state action comparison is available.",
      );
    display({
      version: 1,
      decision: chosen,
      intervention: alternative.trace.intervention,
      damageDifference:
        alternative.summary.totalDamage - run.summary.totalDamage,
      damagePerSecondDifference:
        alternative.summary.damagePerSecond - run.summary.damagePerSecond,
      differences: diffTimelines(run.timeline, alternative.timeline),
      baseline: run,
      alternative,
    });
    if (alternative.trace.intervention?.status !== "applied")
      process.exitCode = 1;
    return;
  }
  throw new Error(usage);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
