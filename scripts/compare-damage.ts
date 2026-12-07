import { readFileSync } from "node:fs";
import { type AnimaName, animaOptions } from "../src/simulation/anima.ts";
import { second } from "../src/simulation/combat.ts";
import {
  type EquipmentName,
  equipmentOptions,
} from "../src/simulation/equipment.ts";
import { type KiboId, kiboOptions } from "../src/simulation/kibo.ts";
import { type Loadout, scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";

function referenceLoadout(
  character: string,
  kibo: string,
  override: string,
): Partial<Loadout> {
  if (kibo && !Object.hasOwn(kiboOptions, kibo))
    throw new Error(`キボが見つかりません。 ${kibo}`);
  if (
    override &&
    !Object.hasOwn(animaOptions, override) &&
    !Object.hasOwn(equipmentOptions, override)
  )
    throw new Error(`装備が見つかりません。 ${override}`);
  return {
    kibo: kibo ? (kibo as KiboId) : undefined,
    anima: Object.hasOwn(animaOptions, override)
      ? (override as AnimaName)
      : undefined,
    equipment: Object.hasOwn(equipmentOptions, override)
      ? (override as EquipmentName)
      : character === "nono"
        ? "鋒砕き"
        : undefined,
    characterStage: character === "starborn" ? 4 : undefined,
  };
}

const rows = readFileSync(
  new URL("./damage-reference.tsv", import.meta.url),
  "utf8",
)
  .trimEnd()
  .split("\n")
  .slice(1);

console.log(
  "区分\t順位\t主力\tサポート1\tサポート2\t計測秒数\tシミュレーター総ダメージ\tシミュレーターDPS\t参考総ダメージ（因子あり）\t参考総ダメージ（因子なし）\t参考との差（%）\tブレイク回数\t比較に使った参考DPS",
);

for (const row of rows) {
  const [
    category,
    rank,
    seconds,
    main,
    firstSupport,
    secondSupport,
    mainKibo,
    firstKibo,
    secondKibo,
    firstOverride,
    secondOverride,
    withFactors,
    withoutFactors,
  ] = row.split("\t");
  const scenario = scenarioWithParty(
    [main, firstSupport, secondSupport],
    [
      referenceLoadout(main, mainKibo, ""),
      referenceLoadout(firstSupport, firstKibo, firstOverride),
      referenceLoadout(secondSupport, secondKibo, secondOverride),
    ],
  );
  const members = scenario.members.map((member) => {
    const { character } = member;
    return {
      ...member,
      character: {
        ...character,
        onBattleStart: (combat, actor) => {
          character.onBattleStart?.(combat, actor);
          combat.gainFixedCharge(actor, 100);
        },
      } satisfies typeof character,
    };
  });
  const characters = new Set(members.map(({ character }) => character.actor));
  const result = simulate({
    ...scenario,
    duration: Number(seconds) * second,
    members,
    enemy: {
      ...scenario.enemy,
      stance: category === "break" ? scenario.enemy.stance : undefined,
    },
  });
  const damage = result.damageEvents.reduce(
    (total, event) => total + (characters.has(event.actor) ? event.damage : 0),
    0,
  );
  const referenceDamage = Number(withFactors || withoutFactors);
  const difference = (100 * (damage / referenceDamage - 1)).toFixed(1);
  console.log(
    [
      category,
      rank,
      ...members.map(({ character }) => character.actor.name),
      seconds,
      Math.round(damage),
      Math.round(damage / Number(seconds)),
      withFactors,
      withoutFactors,
      difference,
      result.breakWindows.length,
      Math.round(referenceDamage / Number(seconds)),
    ].join("\t"),
  );
}
