import assert from "node:assert/strict";
import test from "node:test";
import { availableCombos } from "../src/simulation/characters/combos.mjs";
import { actorKey } from "../src/simulation/characters/identity.ts";
import {
  availableMembers,
  characterStages,
  scenarioWithParty,
} from "../src/simulation/preset.ts";
import {
  blocked,
  prepareInputs,
} from "../src/simulation/search/conditions.mjs";
import { createFastCombat } from "../src/simulation/search/fast-combat.mjs";
import {
  advance,
  enter,
  play,
  prepare,
} from "../src/simulation/search/inputs.mjs";
import type { Member } from "../src/simulation/types.ts";
import {
  cathbelleId,
  hanYouyouId,
  hanYouyouName,
  minamotoChiyoId,
  morwynId,
  peipeiId,
  rubinaId,
  shalleId,
  symphoriaId,
  tushanXiaoyuId,
} from "./characters/identities.ts";

test("刻印の所持だけで強化される主力は消費順の再検討を省き、同じ属性を消費し得る主力は残す", () => {
  const held = [shalleId, peipeiId, minamotoChiyoId];
  const consumed = [tushanXiaoyuId, morwynId, symphoriaId];
  for (const id of [...held, ...consumed]) {
    for (const characterStage of characterStages) {
      const c = createFastCombat(
        scenarioWithParty([id, hanYouyouId, cathbelleId], [{ characterStage }]),
      );
      const member = c.main;
      const group = {
        member,
        id,
        actor: member.character.actor,
        rows: availableCombos(member),
        canReorderMarks: undefined,
      };
      prepareInputs(c, group);
      assert.equal(
        group.canReorderMarks,
        consumed.includes(id),
        `${id} 調律${characterStage}`,
      );
    }
  }
});

function trial(
  c: ReturnType<typeof createFastCombat>,
  member: Member,
  ids: string[],
  after?: string[],
) {
  const actor = member.character.actor;
  const row = { ids };
  const group = { member, actor, id: actorKey(actor), rows: [row] };
  prepareInputs(c, group);
  const entered = enter({ c }, member);
  if (after && !after.includes(entered.previous)) return;
  const start = advance(entered, entered.c.time, ids);
  const first = prepare(start, member, ids, false);
  if (!first) return;
  const rejected = blocked(first.ready.c, group, row);
  let node = play(first, member, ids[0], false);
  for (let i = 1; i < ids.length; i++) {
    const remaining = ids.slice(i);
    const token = prepare(node, member, remaining, false);
    if (!token) {
      const partial = member.character.combos?.comboExhausted?.(
        member,
        node,
        remaining,
      );
      return { rejected, success: !!partial, partial };
    }
    node = play(token, member, ids[i], false);
  }
  return { rejected, success: true, partial: false };
}

function* parties() {
  const mains = availableMembers.filter((m) => m.isMain);
  const supports = availableMembers.filter((m) => !m.isMain);
  for (let i = 0; i < supports.length; i += 2) {
    const party = [
      mains[(i / 2) % mains.length],
      supports[i],
      supports[(i + 1) % supports.length],
    ];
    const [main, left, right] = party.map((m) => actorKey(m.character.actor));
    for (const characterStage of characterStages) {
      yield scenarioWithParty(
        [main, left, right],
        party.map(() => ({ characterStage })),
      );
    }
  }
}

test("各キャラクターの連携を枝刈りせずに試し、途中終了を含めて成立する候補が残る", () => {
  let rejected = 0;
  let partial = 0;
  let complete = 0;
  for (const scenario of parties()) {
    const ids = scenario.members.map((m) => actorKey(m.character.actor));
    for (const charge of [0, 92.5, 100]) {
      const c = createFastCombat(scenario, {
        initialState: {
          charges: Object.fromEntries(ids.map((id) => [id, charge])),
          marks: { wind: 5, fire: 5 },
        },
      });
      for (const member of scenario.members) {
        const { characterStage = 0 } = member;
        for (const combo of member.character.combos?.optimalCombos ?? []) {
          const row = Array.isArray(combo) ? { ids: combo } : combo;
          if (
            (row.minStage ?? 0) > characterStage ||
            (row.maxStage ?? 6) < characterStage
          )
            continue;
          const result = trial(c, member, row.ids, row.after);
          if (!result) continue;
          if (result.rejected) rejected++;
          if (!result.success) continue;
          if (result.partial) partial++;
          else complete++;
          assert.equal(
            result.rejected,
            false,
            `${actorKey(member.character.actor)} 調律${characterStage} チャージ${charge} ${row.ids.join(" → ")}`,
          );
        }
      }
    }
  }

  assert.ok(rejected > 0 && partial > 0 && complete > 0);
});

const scenario = scenarioWithParty(
  [rubinaId, hanYouyouId, cathbelleId],
  [{}, { characterStage: 6 }],
);
const member = scenario.members[1];
function ready(remaining: number, duration = scenario.duration) {
  return createFastCombat(
    { ...scenario, duration },
    {
      initialState: {
        opening: "already-active",
        activeMemberId: hanYouyouId,
        cooldowns: [
          {
            actorId: hanYouyouId,
            actionId: "resonance",
            remaining,
            charges: 1,
          },
        ],
      },
    },
  );
}

test(`${hanYouyouName}の星響スキルが2回目の入力と同時に回復すれば候補に残す`, () => {
  const ids = ["resonance", "resonance"];
  const first = prepare({ c: ready(0) }, member, ids, false);
  const next = play(first, member, ids[0], false).c.inputReadyAt({
    category: "星響スキル",
  });
  const result = trial(ready(next), member, ids);
  assert.equal(result?.success, true);
  assert.equal(result?.rejected, false);
  assert.equal(trial(ready(next + 1), member, ids)?.rejected, true);
  assert.equal(trial(ready(next + 1, next), member, ids)?.rejected, false);
});

test("予約したチャージ回復で星極スキルが使える連携を残す", () => {
  const ids = ["resonance", "ultimate"];
  const c = ready(0);
  assert.equal(trial(c, member, ids)?.rejected, true);
  c.schedule(0.5, (state) =>
    state.gainFixedCharge(member.character.actor, 100),
  );
  const result = trial(c, member, ids);
  assert.equal(result?.rejected, false);
  assert.equal(result?.success, true);
});
