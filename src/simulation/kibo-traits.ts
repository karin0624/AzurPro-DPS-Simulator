import { actorKey } from "./characters/identity.ts";
import { baseActionHits } from "./hits.ts";
import { addBonuses, type StatSource } from "./stats.ts";
import { second } from "./timing.ts";
import {
  type Action,
  type Actor,
  combineEffects,
  type Effect,
  type Element,
  elements,
  type Kibo,
  type PartyBuff,
  partyTarget,
} from "./types.ts";

export const energyBodyChargeRecovery = 0.12;

type Trait = {
  stats?: Pick<
    StatSource,
    "bonuses" | "defenseRate" | "hpRate" | "elementBonuses" | "actionBonuses"
  >;
  combatBonuses?: Actor["combatBonuses"];
  onBattleStart?: Effect;
  onEntry?: Effect;
  onDamage?: Effect;
  onCast?: Actor["onCast"];
  onSpecial?: Effect;
  onMarkGained?: Kibo["onMarkGained"];
  special?: (action: Action) => Action;
};

function selfBuff(effect: PartyBuff): Effect {
  return (combat, actor) => combat.buff({ ...effect, target: actorKey(actor) });
}

function partyBuff(effect: PartyBuff): Effect {
  return (combat) => combat.buff({ ...effect, target: partyTarget });
}

function pairBuff(effect: PartyBuff): Effect {
  return (combat, actor) => {
    const partner = combat.members.find(({ kibo }) => kibo.actor === actor)
      ?.character.actor;
    combat.buff({ ...effect, target: actorKey(actor) });
    if (partner) combat.buff({ ...effect, target: actorKey(partner) });
  };
}

function elementalAllyBuff(
  element: Element,
  effect: PartyBuff | ((actor: Actor) => PartyBuff),
): Effect {
  return (combat, actor) => {
    const buff = typeof effect === "function" ? effect(actor) : effect;
    for (const { character, kibo, disabledKibo } of combat.members) {
      if (character.elements.includes(element))
        combat.buff({ ...buff, target: actorKey(character.actor) });
      if (!disabledKibo && kibo.elements?.includes(element))
        combat.buff({ ...buff, target: actorKey(kibo.actor) });
    }
  };
}

function markEffect(element: Element, effect: Effect): Kibo["onMarkGained"] {
  return (combat, actor, gained) => {
    if (gained === element) effect(combat, actor);
  };
}

const photosyntheticLeaf = "光合成の葉";
const starlight = "星灯り";
const starlightInterval = 20 * second;

const traitGroups: readonly [readonly string[], Trait][] = [
  [
    ["500001", "500072"],
    {
      onBattleStart: selfBuff({
        id: "ハンターの嗅覚",
        duration: Infinity,
        duringDamageOverTime: true,
        bonuses: { damageBonus: 0.14 },
      }),
    },
  ],
  [
    ["500007", "500116", "500128", "500149", "500175"],
    {
      onBattleStart: pairBuff({
        id: "エネルギー体",
        duration: Infinity,
        bonuses: { chargeRecovery: energyBodyChargeRecovery },
      }),
    },
  ],
  [
    ["500022", "500058"],
    {
      onBattleStart: selfBuff({
        id: "先制の牙",
        duration: 16,
        bonuses: { defensePenetration: 0.4 },
      }),
    },
  ],
  [
    ["500024", "500298"],
    {
      onSpecial: selfBuff({
        id: "厚葉の植物",
        duration: 6,
        bonuses: { attackRate: 0.2 },
      }),
    },
  ],
  [["500026", "500470"], { stats: { bonuses: { criticalDamageBonus: 0.22 } } }],
  [
    ["500026", "500871"],
    {
      stats: {
        bonuses: { attackRate: 0.047 },
        defenseRate: 0.047,
        hpRate: 0.047,
      },
    },
  ],
  [
    ["500039", "500082", "500231", "500246"],
    {
      stats: { bonuses: { elementDamageBonus: 0.14 } },
    },
  ],
  [
    ["500048", "500537"],
    {
      onEntry: (combat, actor) =>
        combat.setResource(
          `${actorKey(actor)}/${photosyntheticLeaf}`,
          combat.battleTime,
        ),
      combatBonuses: (combat, actor) => {
        if (combat.active?.kibo.actor !== actor) return {};
        const enteredAt = combat.resource(
          `${actorKey(actor)}/${photosyntheticLeaf}`,
        );
        const rate =
          Math.min(40, Math.floor((combat.battleTime - enteredAt) / second)) *
          0.006;
        return { attackRate: rate, defenseRate: rate };
      },
    },
  ],
  [
    ["500056", "500371"],
    {
      onSpecial: pairBuff({
        id: "風圧",
        duration: 8,
        elements: ["wind"],
        bonuses: { elementDamageBonus: 0.09 },
      }),
    },
  ],
  [
    ["500056"],
    {
      onSpecial: selfBuff({
        id: "天空の領主",
        duration: 16,
        bonuses: { defensePenetration: 0.18 },
      }),
    },
  ],
  [
    ["500065", "500158", "500296"],
    {
      stats: { bonuses: { criticalRate: 0.055, breakEfficiency: 0.13 } },
    },
  ],
  [["500068"], { stats: { elementBonuses: { water: 0.14 } } }],
  [
    ["500070"],
    {
      onBattleStart: elementalAllyBuff("lightning", {
        id: "導電体",
        duration: Infinity,
        elements: ["lightning"],
        bonuses: { elementDamageBonus: 0.14 },
      }),
      onMarkGained: markEffect(
        "lightning",
        selfBuff({
          id: "クイックチャージ",
          duration: 20,
          maxStacks: 3,
          bonuses: { criticalRate: 0.024 },
        }),
      ),
    },
  ],
  [["500081"], { stats: { bonuses: { elementDamageBonus: 0.07 } } }],
  [
    ["500081", "500518", "500748"],
    {
      onEntry: selfBuff({
        id: "利発でかわいい",
        duration: 16,
        bonuses: { attackRate: 0.14, breakEfficiency: 0.14 },
      }),
    },
  ],
  [["500085"], { stats: { defenseRate: 0.18 } }],
  [["500098", "500212"], { stats: { defenseRate: 0.28 } }],
  [
    ["500118"],
    {
      special: (action) => ({
        ...action,
        hits: (combat, actor, inputAt) => {
          const baseHits = baseActionHits(combat, actor, action, inputAt);
          const cycle = Math.floor(
            combat.battleTimeAt(inputAt) / starlightInterval,
          );
          const stacks = Math.min(
            2,
            cycle - combat.resource(`${actorKey(actor)}/${starlight}`),
          );
          const bullets = baseHits.slice(0, 6);
          return [
            ...bullets,
            ...Array.from({ length: stacks }, () => bullets).flat(),
            ...baseHits.slice(6),
          ];
        },
        onStart: combineEffects(action.onStart, (combat, actor) => {
          combat.setResource(
            `${actorKey(actor)}/${starlight}`,
            Math.floor(combat.battleTime / starlightInterval),
          );
        }),
      }),
    },
  ],
  [
    ["500125"],
    {
      stats: { bonuses: { criticalDamageBonus: -0.1 } },
      onBattleStart: pairBuff({
        id: "リィフ",
        duration: Infinity,
        bonuses: { exStrengthRate: 0.13 },
      }),
    },
  ],
  [
    ["500137"],
    {
      onBattleStart: elementalAllyBuff("earth", (actor) => ({
        id: "磐岩の装甲",
        duration: Infinity,
        bonuses: { flatAttack: 0.3 * (actor.baseDefense ?? 0) },
      })),
    },
  ],
  [
    ["500140", "500715"],
    {
      onCast: (combat, actor, action) => {
        if (action.category === "スキル") {
          partyBuff({
            id: "チャージ結晶",
            duration: 30,
            maxStacks: 10,
            bonuses: { exStrengthRate: 0.013 },
          })(combat, actor);
        }
      },
    },
  ],
  [
    ["500187", "500752"],
    {
      onSpecial: partyBuff({
        id: "飛び散る水しぶき",
        duration: Infinity,
        elements: ["water"],
        maxStacks: 10,
        bonuses: { elementDamageBonus: 0.029 },
      }),
    },
  ],
  [
    ["500209"],
    {
      onMarkGained: markEffect(
        "wood",
        elementalAllyBuff("wood", {
          id: "森の祝福",
          duration: 20,
          bonuses: { exCriticalRate: 0.07 },
        }),
      ),
    },
  ],
  [
    ["500213", "500220"],
    {
      onSpecial: pairBuff({
        id: "幽闇のオーラ",
        duration: 15,
        elements: ["dark"],
        bonuses: { elementDamageBonus: 0.14 },
      }),
    },
  ],
  [["500249", "500755"], { stats: { actionBonuses: { スキル: 0.8 } } }],
  [
    ["500256"],
    {
      onBattleStart: selfBuff({
        id: "野生の牙",
        duration: Infinity,
        duringBreak: true,
        bonuses: { criticalDamageBonus: 0.32 },
      }),
    },
  ],
  [
    ["500263"],
    {
      onMarkGained: markEffect(
        "water",
        selfBuff({
          id: "水を操る才能",
          duration: 16,
          maxStacks: 5,
          bonuses: { attackRate: 0.01, breakEfficiency: 0.03 },
        }),
      ),
    },
  ],
  [
    ["500295"],
    {
      combatBonuses: ({ battleTime }) => ({
        criticalRate:
          0.05 * Math.min(2, Math.floor(battleTime / (20 * second))),
      }),
    },
  ],
  [
    ["500309"],
    {
      special: (action) => ({
        ...action,
        hits: (combat, actor, inputAt) => {
          const baseHits = baseActionHits(combat, actor, action, inputAt);
          return baseHits.map((hit) => ({
            ...hit,
            onHit: combineEffects(
              hit.onHit,
              partyBuff({
                id: "聖なる懲戒",
                duration: 24,
                elements: ["light"],
                maxStacks: 10,
                bonuses: { elementDamageTaken: 0.014 },
              }),
            ),
          }));
        },
      }),
    },
  ],
  [
    ["500321"],
    {
      combatBonuses: (combat) => ({
        criticalDamageBonus:
          0.022 *
          Math.min(
            10,
            elements.reduce(
              (sum, element) => sum + combat.countMarks(element),
              0,
            ),
          ),
      }),
      onDamage: combineEffects(
        selfBuff({
          id: "闇炎の侵蝕",
          duration: 10,
          maxStacks: 10,
          bonuses: { attackRate: 0.005 },
        }),
        partyBuff({
          id: "闇炎の侵蝕",
          duration: 10,
          elements: ["dark", "fire"],
          maxStacks: 10,
          bonuses: { elementDamageTaken: 0.004 },
        }),
      ),
    },
  ],
  [
    ["500355", "500601"],
    {
      onDamage: (combat, actor) =>
        combat.additionalDamage(actor, "neutral", 0.2 * 0.46, "引き裂きの爪"),
    },
  ],
  [
    ["500356"],
    {
      stats: { bonuses: { defensePenetration: 0.05 } },
      onMarkGained: markEffect(
        "ice",
        selfBuff({
          id: "大狼降臨",
          duration: 40,
          maxStacks: 6,
          bonuses: { attackRate: 0.01 },
        }),
      ),
    },
  ],
  [
    ["500421"],
    {
      onSpecial: pairBuff({
        id: "鼓舞の穀粒",
        duration: 5,
        bonuses: { criticalRate: 0.04 },
      }),
    },
  ],
  [
    ["500751"],
    {
      onSpecial: partyBuff({
        id: "豪奢な毛皮",
        duration: 15,
        bonuses: { criticalDamageBonus: 0.065, exCriticalRate: 0.065 },
      }),
    },
  ],
  [["500816"], { stats: { bonuses: { defensePenetration: 0.12 } } }],
  [
    ["500820"],
    {
      onSpecial: elementalAllyBuff("lightning", {
        id: "蓄電する芯",
        duration: 16,
        bonuses: { criticalDamageBonus: 0.22 },
      }),
    },
  ],
  [
    ["500871"],
    {
      onDamage: (combat, actor) =>
        combat.buff({
          id: "寒氷威圧",
          target: partyTarget,
          duration: 16,
          elements: ["ice"],
          maxStacks: 5,
          bonuses: {
            elementDamageTaken: Math.min(
              0.027,
              0.005 + (actor.baseExStrength ?? 0) * 0.00002,
            ),
          },
        }),
    },
  ],
  [["500933"], { stats: { actionBonuses: { 特殊スキル: 0.2 * 0.2 } } }],
];

export function applyCatalogKiboTraits(gameId: string, kibo: Kibo): Kibo {
  const traits = traitGroups.flatMap(([ids, trait]) =>
    ids.includes(gameId) ? [trait] : [],
  );
  if (!traits.length) return kibo;

  const actor = { ...kibo.actor };
  const configured = { ...kibo, actor };
  for (const trait of traits) {
    if (trait.stats) {
      const { bonuses, defenseRate, hpRate, elementBonuses, actionBonuses } =
        trait.stats;
      if (bonuses) {
        actor.bonuses = { ...actor.bonuses };
        addBonuses(actor.bonuses, bonuses);
      }
      if (defenseRate)
        actor.defense =
          (actor.defense ?? 0) + (actor.baseDefense ?? 0) * defenseRate;
      if (hpRate)
        actor.maxHp = (actor.maxHp ?? 0) + (actor.baseHp ?? 0) * hpRate;
      if (elementBonuses) {
        actor.elementBonuses = { ...actor.elementBonuses };
        addBonuses(actor.elementBonuses, elementBonuses);
      }
      if (actionBonuses) {
        actor.actionBonuses = { ...actor.actionBonuses };
        addBonuses(actor.actionBonuses, actionBonuses);
      }
    }
    if (trait.combatBonuses) actor.combatBonuses = trait.combatBonuses;
    configured.onBattleStart = combineEffects(
      configured.onBattleStart,
      trait.onBattleStart,
    );
    configured.onEntry = combineEffects(configured.onEntry, trait.onEntry);
    configured.onMarkGained = combineEffects(
      configured.onMarkGained,
      trait.onMarkGained,
    );
    actor.onCast = combineEffects(actor.onCast, trait.onCast);
    actor.onDamage = combineEffects(actor.onDamage, trait.onDamage);
    if (trait.onSpecial)
      configured.special = {
        ...configured.special,
        onStart: combineEffects(configured.special.onStart, trait.onSpecial),
      };
    if (trait.special) configured.special = trait.special(configured.special);
  }
  return configured;
}
