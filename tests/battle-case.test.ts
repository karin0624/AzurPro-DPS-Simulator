import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  readBattleTimeline,
  resolveBattleCase,
  runBattleCase,
} from "../src/validation/battle-case.ts";

const base = {
  version: 1,
  id: "observed-rubina",
  durationMs: 3000,
  members: [
    {
      id: "rubina",
      main: true,
      level: { state: "observed", value: 45, source: "level display" },
      stats: { state: "observed", value: { baseAttack: 450, defense: 0 } },
      tuning: 0,
      anima: { state: "absent" },
      equipment: { state: "unknown" },
      kibo: { state: "absent" },
    },
  ],
  enemy: { level: 45, defense: 30 },
};

test("validation uses supplied lower-level stats and retains evidence separately", () => {
  const { scenario, provenance } = resolveBattleCase(base);
  const [member] = scenario.members;
  assert.equal(member.character.actor.level, 45);
  assert.equal(member.character.actor.baseAttack, 450);
  assert.equal(member.character.actor.baseExStrength, 0);
  assert.equal(member.character.actor.defense, 0);
  assert.equal(member.disabledEquipment, true);
  assert.equal(member.disabledKibo, true);
  assert.equal(member.disabledAnima, true);
  assert.deepEqual(
    provenance.ignored.map(({ state }) => state),
    ["absent", "unknown", "absent"],
  );
  const simulation = runBattleCase(base);
  assert(simulation.summary.totalDamage > 0);
  assert(simulation.timeline.provenance);
  assert.deepEqual(readBattleTimeline(simulation), simulation.timeline);
  const withoutStats = { ...base, members: [{ id: "rubina", level: 45 }] };
  assert.throws(
    () => resolveBattleCase(withoutStats),
    /numeric effective stats/,
  );
});

test("a named hypothesis can omit an observed unimplemented Kibo without replacing its ID", () => {
  const input = {
    ...base,
    enemy: {
      state: "observed",
      value: base.enemy,
      source: "target stats display",
    },
    members: [
      {
        ...base.members[0],
        kibo: {
          id: { state: "observed", value: "recorded-kibo" },
          level: { state: "unknown" },
          factors: [{ state: "observed", value: "recorded factor" }],
        },
      },
    ],
    hypotheses: {
      omit: {
        reason: "Test the footage with the Kibo effect omitted.",
        overrides: { "/members/0/kibo/effects": false, "/enemy/defense": 10 },
      },
    },
  };
  assert.throws(
    () => resolveBattleCase(input),
    /no built-in kit or experiment definition/,
  );
  const { scenario, provenance } = resolveBattleCase(input, {
    hypothesis: "omit",
  });
  assert.equal(scenario.members[0].disabledKibo, true);
  assert.equal(scenario.enemy.defense, 10);
  assert(
    provenance.factorsAndModels.some(
      (member) => "kiboId" in member && member.kiboId === "recorded-kibo",
    ),
  );
  const evidence = provenance.evidence.find(
    ({ path }) => path === "/enemy/defense",
  );
  assert.equal(evidence?.state, "hypothesis");
  assert.equal(evidence?.replaced, 30);
  assert.deepEqual(
    provenance.evidence.find(({ path }) => path === "/enemy")?.value,
    base.enemy,
  );
});

test("case stat sources apply to lower-level base stats and only modeled Kibo factors", () => {
  const { scenario, provenance } = resolveBattleCase({
    ...base,
    members: [
      {
        id: "rubina",
        level: 45,
        baseStats: { attack: 450, bonuses: { attackRate: 0.125 } },
        anima: { id: "gekka-no-higi", level: 100, stage: 0 },
        equipment: { stats: { flatAttack: 17 } },
        kibo: {
          id: "morphore",
          level: 45,
          stats: { baseAttack: 90 },
          factors: ["抜け目ない", "未実装因子"],
        },
      },
    ],
  });
  const [member] = scenario.members;
  assert.equal(member.character.actor.baseAttack, 400 + 650);
  assert.equal(member.character.actor.flatAttack, 17);
  assert.equal(member.kibo.actor.bonuses?.defensePenetration, 0.21);
  assert.equal(member.kibo.actor.flatAttack, 0);
  assert(
    provenance.notes.some(
      ({ status, detail }) =>
        status === "unsupported" && detail.includes("未実装因子"),
    ),
  );
});

test("a local experiment can introduce Kibo and anima effects with parameters and versioned output", () => {
  const directory = mkdtempSync(join(tmpdir(), "azur-battle-case-"));
  try {
    const inputFile = join(directory, "case.json");
    const experimentFile = join(directory, "experiment.ts");
    const input = {
      ...base,
      experiment: {
        module: "./experiment.ts",
        version: "1.0",
        parameters: { attackRate: 0.5 },
      },
      members: [
        {
          ...base.members[0],
          kibo: { id: "temporary-kibo" },
          anima: { id: "temporary-anima", level: 20, stage: 1 },
        },
      ],
    };
    writeFileSync(inputFile, JSON.stringify(input));
    writeFileSync(
      experimentFile,
      `
      export default {
        version: "1.0",
        setup({ parameters }) {
          return {
            kibos: {
              "temporary-kibo": {
                actor: { id: "kibo", name: "Temporary Kibo", level: 45, baseAttack: 120 },
                skills: [],
                special: { id: "special", name: "Special", category: "特殊スキル", hits: [{ at: 0.1, element: "fire", multiplier: 1 }] },
              }
            },
            animas: {
              "temporary-anima": {
                configure(character, stage) {
                  return { ...character, onBattleStart(combat, actor) {
                    character.onBattleStart?.(combat, actor);
                    combat.buff({ id: "test-anima", target: actor.id, duration: 10, bonuses: { attackRate: parameters.attackRate * stage } });
                  }};
                }
              }
            }
          };
        }
      };
    `,
    );
    const denied = spawnSync(
      process.execPath,
      ["scripts/validate-battle.ts", "simulate", inputFile],
      { encoding: "utf8" },
    );
    assert.equal(denied.status, 1);
    assert.match(denied.stderr, /--experiment FILE/);
    const run = spawnSync(
      process.execPath,
      [
        "scripts/validate-battle.ts",
        "simulate",
        inputFile,
        "--experiment",
        experimentFile,
      ],
      { encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    assert.equal(result.timeline.provenance.experiment.version, "1.0");
    assert.equal(
      result.timeline.provenance.experiment.parameters.attackRate,
      0.5,
    );
    assert.match(
      result.timeline.provenance.experiment.sha256,
      /^[a-f0-9]{64}$/,
    );
    assert.match(
      result.timeline.provenance.revision.modelSha256,
      /^[a-f0-9]{64}$/,
    );
    assert(
      result.trace.actions.some(
        ({ actorId }: { actorId: string }) =>
          actorId === "rubina/temporary-kibo",
      ),
    );
    assert(
      result.summary.totalDamage > runBattleCase(base).summary.totalDamage,
    );
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("a one-action comparison uses one experiment definition for both runs", () => {
  const directory = mkdtempSync(join(tmpdir(), "azur-battle-case-"));
  try {
    const inputFile = join(directory, "case.json");
    const experimentFile = join(directory, "experiment.ts");
    writeFileSync(inputFile, JSON.stringify(base));
    writeFileSync(
      experimentFile,
      `
      let builds = 0;
      export default {
        version: "1.0",
        setup() {
          const count = ++builds;
          return {
            configure(scenario) {
              const [member] = scenario.members;
              const { character } = member;
              return { ...scenario, members: [{
                ...member,
                character: { ...character, actor: { ...character.actor, baseAttack: count } }
              }] };
            }
          };
        }
      };
    `,
    );
    const run = spawnSync(
      process.execPath,
      [
        "scripts/validate-battle.ts",
        "change-one-action",
        inputFile,
        "--experiment",
        experimentFile,
        "--decision",
        "1",
        "--input",
        '{"kind":"wait"}',
      ],
      { encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    assert.equal(result.intervention.status, "applied");
    assert.equal(
      result.baseline.inputs.effective.members[0].stats.baseAttack,
      1,
    );
    assert.equal(
      result.alternative.inputs.effective.members[0].stats.baseAttack,
      1,
    );
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("affix entry effects work with no equipment set", () => {
  const compare = (equipment: unknown) =>
    runBattleCase({
      ...base,
      members: [{ ...base.members[0], equipment }],
    }).summary.totalDamage;
  const withoutAffix = compare({ state: "absent" });
  const affix = { affixes: { 1022: 6 } };
  const withAffix = compare(affix);
  assert(withAffix > withoutAffix);
  assert.equal(
    withAffix,
    compare({ id: "unmodeled-set", effects: false, ...affix }),
  );
});

test("unknown initial marks and charge show the engine's applied opening values", () => {
  const run = runBattleCase({
    ...base,
    initialState: {
      opening: "already-active",
      charges: { rubina: { state: "unknown" } },
      marks: { fire: { state: "unknown" } },
    },
  });
  const effective = run.inputs.effective as Record<string, unknown>;
  assert.deepEqual(
    (effective.openingState as Record<string, unknown>).charges,
    { rubina: 0 },
  );
  assert.equal(run.trace.initial?.marks.fire, 0);
  assert.match(
    JSON.stringify(run.inputs.notes),
    /initialState\/charges\/rubina.*Starts at 0/,
  );
});
