import { type Combat, grantedMarks, type MarkStockRequest } from "../combat.ts";
import { frameHits, intervalHits } from "../hits.ts";
import { enterLookaheadMember, startLookaheadAction } from "../lookahead.ts";
import { markInputs } from "../mark-inputs.ts";
import { framesPerSecond, intervalTimes } from "../timing.ts";
import {
  type Action,
  type Actor,
  type Character,
  type MarkGrant,
  partyTarget,
} from "../types.ts";

const elements = ["lightning"] as const;
const lightningMark = { lightning: 1 };
const ultimateMarks = { lightning: 3 };
const chargedPower = "蓄電";
const swiftCharge = "迷霧を抜ける疾風";
const fullChargeFrame = 78;
const swiftChargeFrame = 39;
const swiftBuff = { id: swiftCharge, duration: 10 };
const pursuit = "追猟";
const swiftChargeBuff = {
  id: "迷霧を抜けて",
  duration: 24,
  bonuses: { exStrengthRate: 0.15 },
};
const resonanceBuff = {
  id: "破穹の翼",
  duration: 24,
  bonuses: { attackRate: 0.1 },
};
const ultimateBuff = {
  id: "雷電の強撃",
  duration: 24,
  elements,
  bonuses: { elementDamageBonus: 0.2 },
};
const exitBuff = {
  id: "ドキドキ",
  duration: 24,
  elements,
  bonuses: { elementDamageTaken: 0.15 },
};
const chargedPowerBuff = (stage: number) => ({
  id: chargedPower,
  duration: 24,
  elements,
  bonuses: stage >= 6 ? { elementDamageBonus: 0.2 } : undefined,
});

function grantChargedPower(combat: Combat, actor: Actor): void {
  combat.buff({
    ...chargedPowerBuff(combat.characterStageFor(actor)),
    target: actor.id,
  });
}

function hasSwiftCharge(combat: Combat, actor: Actor): boolean {
  return combat.hasBuff(
    swiftCharge,
    actor.id,
    combat.time + (swiftChargeFrame * 1000) / framesPerSecond,
  );
}

const charged: Action = {
  id: "charged",
  name: "チャージ攻撃（フルチャージ）",
  category: "チャージ攻撃",
  hits: (combat, actor) => {
    const frame = hasSwiftCharge(combat, actor)
      ? swiftChargeFrame
      : fullChargeFrame;
    return frameHits(
      "lightning",
      [frame, frame, frame],
      2.94,
      2.5699,
      0.6416,
    ).map((hit, index) => ({
      ...hit,
      grantsMarks: index === 0 ? lightningMark : undefined,
      onHit: (combat, actor) => {
        if (
          combat.characterStageFor(actor) >= 1 &&
          combat.hasBuff(chargedPower, actor.id)
        )
          combat.gainFixedCharge(actor, 2);
      },
      partyBuff: {
        id: pursuit,
        duration: 24,
        elements,
        maxStacks: 3,
        bonuses: { elementDamageTaken: 0.06 },
      },
    }));
  },
  hitsAfterEnd: intervalHits(
    "lightning",
    0.165,
    0.165,
    12,
    0.168,
    0,
    0.0833,
  ).flatMap((hit) => [hit, hit, hit]),
  onEnd: (combat, actor) => {
    combat.buff({ id: chargedPower, target: actor.id, duration: 0 });
    if (!combat.hasBuff(swiftCharge, actor.id)) return;
    combat.buff({ id: swiftCharge, target: actor.id, duration: 0 });
    combat.buff({ ...swiftChargeBuff, target: partyTarget });
  },
};

const resonanceHits = [
  ...frameHits("lightning", [8, 21, 35], 0.63, 0.34, 0.0848),
  ...frameHits(
    "lightning",
    [76, 81, 86, 94, 100, 106, 112, 118],
    0.315,
    0.34,
    0.0848,
  ),
];

const resonance: Action = {
  id: "resonance",
  name: "迅風の矢",
  category: "星響スキル",
  cooldown: 24,
  grantsMarks: lightningMark,
  hits: (combat, actor) =>
    combat.characterStageFor(actor) >= 1
      ? resonanceHits.map((hit) => ({
          ...hit,
          multiplier: hit.multiplier * 1.08,
        }))
      : resonanceHits,
  onStart: (combat, actor) => {
    grantChargedPower(combat, actor);
    combat.buffOnField(resonanceBuff);
    combat.schedule(intervalTimes(1, 1, 10), (combat) => {
      for (const { character } of combat.members)
        combat.gainFixedCharge(character.actor, 1);
    });
  },
};

const [lightningArrow] = frameHits("lightning", [132], 0.315, 0, 0.0925);
const ultimate: Action = {
  id: "ultimate",
  name: "雷電の強撃",
  category: "星極スキル",
  battleClockPause: 0.85,
  chargeCost: 100,
  hits: [
    { ...lightningArrow, grantsMarks: ultimateMarks },
    ...frameHits("lightning", [132, 142, 152, 162], 1.785, 0, 0.4166),
  ],
  onStart: (combat, actor) => {
    grantChargedPower(combat, actor);
    if (combat.characterStageFor(actor) >= 4)
      combat.buff({ ...swiftBuff, target: actor.id });
  },
  onEnd: (combat) => combat.buffOnField(ultimateBuff),
};

const actor: Actor = {
  id: "mitty",
  name: "ミィティ",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 635,
  baseHp: 3572,
  baseExStrength: 268,
  breakValue: 375,
  bonuses: { criticalRate: 0.05 },
};

const normalAttack: Action = {
  id: "normal",
  name: "破空の矢 1段目",
  category: "通常攻撃",
  hits: frameHits("lightning", [13, 19], 0.315, 0.5799, 0.1458),
};

export const mitty: Character = {
  resonance,
  chargedAttack: charged,
  jointAttack: {
    element: "lightning",
    multiplier: 0.84,
    breakMultiplier: 0.4166,
  },
  actor,
  starBlessings: { baseAttack: 220, baseHp: 1820, baseExStrength: 423 },
  elements,
  normalAttack,
  kiboTrigger: (combat) =>
    combat.ready(actor, resonance) ? resonance : normalAttack,
  onExit: {
    id: "exit",
    name: "招雷の矢",
    category: "星閃スキル",
    cooldown: 24,
    grantsMarks: lightningMark,
    hits: intervalHits("lightning", 0.165, 0.165, 11, 0.105, 0.27, 0.0681).map(
      (hit) => ({
        ...hit,
        onHit: (combat, actor) => {
          if (combat.characterStageFor(actor) < 2) return;
          combat.buff({ ...exitBuff, target: partyTarget });
        },
      }),
    ),
  },
  rotation: (combat, member, missingMarks) => {
    const { actor } = member.character;
    const needed = missingMarks?.lightning ?? 0;
    const actions: Action[] = [];
    if (combat.ready(actor, resonance)) actions.push(resonance);
    if (actions.length && !needed && !combat.hasBuff(swiftCharge, actor.id))
      return actions;
    const branch = combat.fork({});
    if (!enterLookaheadMember(branch, member)) return actions;
    const firstCast = branch.timeline.length;
    let lastHit = branch.time;
    const cast = (action: Action) => {
      const index = startLookaheadAction(branch, member, action);
      if (index !== undefined)
        lastHit = Math.max(
          lastHit,
          branch.lastPendingHitAt(index) ?? branch.time,
        );
    };
    const suppliesNeededMarks = () => {
      if (!needed) return true;
      const switchAt =
        branch.active === branch.main
          ? branch.time
          : Math.max(
              branch.time,
              branch.specialResumeAt,
              branch.inputReadyAt(),
            );
      const through = Math.min(
        branch.actionDeadline,
        Math.max(lastHit, switchAt),
      );
      let supplied = 0;
      const requests: (MarkStockRequest & { amount: number })[] = [];
      const countGrant = (request: MarkStockRequest, grant?: MarkGrant) => {
        const amount = typeof grant === "object" && grant.lightning;
        if (amount && request.at <= through)
          requests.push({ ...request, amount });
      };
      for (let cast = firstCast; cast < branch.timeline.length; cast++) {
        const entry = branch.timeline[cast];
        if (entry.actor !== actor) continue;
        supplied += entry.marks.lightning ?? 0;
        if (supplied >= needed) return true;
        for (const event of branch.pendingMarkGrants(cast))
          countGrant(event, event.grantsMarks);
      }
      const inputs =
        switchAt < branch.actionDeadline
          ? markInputs(branch, [{ member: branch.main, rotation: [] }])
          : [];
      for (const input of inputs) {
        if (input.actor !== actor) continue;
        for (const event of input.events)
          countGrant({ at: event.at, before: event }, event.grantsMarks);
      }
      const stocks = branch.markStocksAt(
        requests,
        inputs.flatMap(({ events }) => events),
      );
      for (const [index, { amount }] of requests.entries())
        supplied += grantedMarks(stocks[index].lightning, amount);
      return supplied >= needed;
    };
    for (const action of actions) cast(action);
    let needsCharge = !suppliesNeededMarks();
    if (branch.ready(actor, ultimate) && (!actions.length || needsCharge)) {
      actions.push(ultimate);
      cast(ultimate);
      needsCharge = !suppliesNeededMarks();
    }
    branch.advanceUntil(
      Math.max(branch.inputReadyAt(charged), branch.inputReadyAt(resonance)),
    );
    const canCharge = branch.hasBuff(
      chargedPower,
      actor.id,
      branch.time + (fullChargeFrame * 1000) / framesPerSecond,
    );
    if (canCharge && (hasSwiftCharge(branch, actor) || needsCharge))
      actions.push(charged);
    return actions;
  },
};
