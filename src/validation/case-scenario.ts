import {
  type AnimaId,
  type AnimaStage,
  animaMatchesRole,
  animaOptions,
} from "../simulation/anima.ts";
import { markLimit } from "../simulation/combat.ts";
import { type EquipmentId, equipmentOptions } from "../simulation/equipment.ts";
import {
  equipmentAffixStats,
  fixedEquipment,
} from "../simulation/equipment-stats.ts";
import {
  configureKibo,
  equipKibo,
  type KiboId,
  kiboFactorModel,
  kiboOptions,
  maxKiboBondStats,
  resolveKiboShiny,
} from "../simulation/kibo.ts";
import {
  animaStatsFor,
  availableMembers,
  characterModel,
} from "../simulation/preset.ts";
import {
  equipActor,
  maxAscensionStats,
  maxFavorabilityStats,
  type StatSource,
} from "../simulation/stats.ts";
import {
  type Actor,
  type Character,
  type Enemy,
  elementNames,
  elements,
  jointAttackCategory,
  type Kibo,
  type Member,
  type Scenario,
} from "../simulation/types.ts";
import type {
  ActionTimingOverride,
  InitialState,
} from "../simulation/validation.ts";
import {
  boolean,
  integer,
  invalid,
  type Json,
  list,
  number,
  oneOf,
  optional,
  pointer,
  record,
  shape,
  string,
} from "./case-evidence.ts";

const bonusKeys = [
  "attackRate",
  "flatAttack",
  "criticalRate",
  "criticalDamageBonus",
  "defenseRate",
  "exStrength",
  "exStrengthRate",
  "exCriticalRate",
  "damageBonus",
  "elementDamageBonus",
  "exDamageBonus",
  "breakEfficiency",
  "breakTaken",
  "defensePenetration",
  "defenseReduction",
  "damageTaken",
  "elementDamageTaken",
  "chargeRecovery",
  "cooldownReduction",
  "resonanceCooldownReduction",
] as const;
const actionCategories = [
  "通常攻撃",
  "チャージ攻撃",
  "星響スキル",
  "星極スキル",
  "星閃スキル",
  jointAttackCategory,
  "スキル",
  "特殊スキル",
] as const;
const damageElements = Object.keys(elementNames);
const sourceStats = [
  "baseAttack",
  "baseDefense",
  "baseHp",
  "baseExStrength",
  "breakValue",
  "flatAttack",
  "flatDefense",
  "flatHp",
  "defenseRate",
  "hpRate",
] as const;
const bonuses = ["bonuses", "elementBonuses", "actionBonuses"] as const;
const actorStats = [
  "baseAttack",
  "baseDefense",
  "baseHp",
  "baseExStrength",
  "breakValue",
  "flatAttack",
  "defense",
  "maxHp",
] as const;

type Note = {
  path: string;
  status: "default" | "computed" | "unsupported" | "ignored";
  detail: string;
};
type NoteInput = (path: string, status: Note["status"], detail: string) => void;

export type ExperimentalAnima = {
  stats?: StatSource;
  configure: (
    character: Character,
    stage: AnimaStage,
    level?: number,
  ) => Character;
};

type ExperimentModels = {
  kibos?: Readonly<Record<string, Kibo>>;
  animas?: Readonly<Record<string, ExperimentalAnima>>;
  configure?: (scenario: Scenario) => Scenario;
};

export type BattleExperiment = {
  version: string;
  setup: (context: {
    id: string;
    parameters: Readonly<Record<string, Json>>;
  }) => ExperimentModels;
};

function numericMap(
  value: unknown,
  path: string,
  keys?: readonly string[],
  minimum = -Infinity,
  maximum = Infinity,
): Record<string, number> {
  const object = keys ? shape(value, path, keys) : record(value, path);
  return Object.fromEntries(
    Object.entries(object).flatMap(([key, entry]) =>
      entry === undefined
        ? []
        : [
            [
              string(key, path),
              number(entry, pointer(path, key), minimum, maximum),
            ],
          ],
    ),
  );
}

function statBonuses(object: Record<string, unknown>, path: string) {
  return {
    bonuses: optional(object.bonuses, pointer(path, "bonuses"), (v, p) =>
      numericMap(v, p, bonusKeys),
    ),
    elementBonuses: optional(
      object.elementBonuses,
      pointer(path, "elementBonuses"),
      (v, p) => numericMap(v, p, damageElements),
    ),
    actionBonuses: optional(
      object.actionBonuses,
      pointer(path, "actionBonuses"),
      (v, p) => numericMap(v, p, actionCategories),
    ),
  };
}

function source(value: unknown, path: string): StatSource {
  const object = shape(value, path, [...sourceStats, ...bonuses]);
  const numbers = Object.fromEntries(
    sourceStats.flatMap((key) =>
      object[key] === undefined
        ? []
        : [[key, number(object[key], pointer(path, key), -Infinity)]],
    ),
  );
  return { ...numbers, ...statBonuses(object, path) };
}

function effectiveActor(
  value: unknown,
  path: string,
  kit: Actor,
  level: number,
): Actor {
  const object = shape(value, path, [
    ...actorStats,
    ...bonuses,
    "chargePerSecond",
    "attack",
    "exStrength",
  ]);
  const numbers = Object.fromEntries(
    actorStats.map((key) => [
      key,
      optional(object[key], pointer(path, key), number) ?? 0,
    ]),
  );
  const chargePerSecond = optional(
    object.chargePerSecond,
    pointer(path, "chargePerSecond"),
    (v, p) => {
      const charge = shape(v, p, ["active", "reserve"]);
      return {
        active: number(charge.active, pointer(p, "active")),
        reserve: number(charge.reserve, pointer(p, "reserve")),
      };
    },
  );
  const configuredBonuses = statBonuses(object, path);
  const {
    attackRate = 0,
    flatAttack = 0,
    exStrengthRate = 0,
    exStrength = 0,
  } = configuredBonuses.bonuses ?? {};
  const attack = optional(object.attack, pointer(path, "attack"), number);
  const strength = optional(
    object.exStrength,
    pointer(path, "exStrength"),
    number,
  );
  if (object.baseAttack !== undefined && attack !== undefined)
    invalid(pointer(path, "attack"), "cannot be combined with baseAttack");
  if (object.baseExStrength !== undefined && strength !== undefined)
    invalid(
      pointer(path, "exStrength"),
      "cannot be combined with baseExStrength",
    );
  const baseAttack =
    attack === undefined
      ? number(object.baseAttack, pointer(path, "baseAttack"))
      : number(
          (attack - numbers.flatAttack - flatAttack) / (1 + attackRate),
          pointer(path, "attack"),
        );
  const baseExStrength =
    strength === undefined
      ? numbers.baseExStrength
      : number(
          strength / (1 + exStrengthRate) - exStrength,
          pointer(path, "exStrength"),
        );
  return {
    ...kit,
    ...numbers,
    ...configuredBonuses,
    baseAttack,
    baseExStrength,
    defense:
      object.defense === undefined ? numbers.baseDefense : numbers.defense,
    maxHp: object.maxHp === undefined ? numbers.baseHp : numbers.maxHp,
    chargePerSecond: chargePerSecond ?? kit.chargePerSecond,
    level,
  };
}

function developmentSource(
  value: unknown,
  path: string,
  modeled: StatSource | undefined,
): StatSource[] {
  if (value === undefined) return [];
  if (value === "modeled") {
    if (!modeled) invalid(path, "has no modeled stat source");
    return [modeled];
  }
  return [source(value, path)];
}

function gearConfiguration(
  value: unknown,
  path: string,
  characterId: string,
  note: NoteInput,
) {
  const input = shape(value, path, [
    "id",
    "effects",
    "pieces",
    "stats",
    "affixes",
    "levels",
  ]);
  const observedId = optional(input.id, pointer(path, "id"), string);
  const effects =
    optional(input.effects, pointer(path, "effects"), boolean) ?? true;
  const known =
    observedId && Object.hasOwn(equipmentOptions, observedId)
      ? (observedId as EquipmentId)
      : undefined;
  if (effects && observedId && !known)
    invalid(
      pointer(path, "id"),
      "has no modeled effect. Use an explicit effects:false assumption to omit it.",
    );
  if (!effects)
    note(
      pointer(path, "effects"),
      "ignored",
      "Equipment set effects and set bonus omitted.",
    );
  const id = effects ? known : undefined;
  const stats = optional(input.stats, pointer(path, "stats"), source);
  if (input.levels !== undefined) {
    const levels = list(input.levels, pointer(path, "levels"));
    levels.forEach((level, index) => {
      integer(level, pointer(pointer(path, "levels"), index));
    });
    note(
      pointer(path, "levels"),
      "unsupported",
      "Gear levels do not derive stats. Enter gear stats or effective character stats.",
    );
  }
  const preset =
    input.pieces === undefined ? undefined : fixedEquipment.get(characterId);
  if (input.pieces !== undefined) {
    oneOf(input.pieces, pointer(path, "pieces"), ["preset"]);
    if (!preset)
      invalid(pointer(path, "pieces"), "is unavailable for the character");
  }
  if (preset && (stats || input.affixes !== undefined))
    invalid(path, "cannot combine preset pieces with custom stats or affixes");
  const affixes = optional(input.affixes, pointer(path, "affixes"), (v, p) =>
    Object.fromEntries(
      Object.entries(record(v, p)).flatMap(([key, rank]) => {
        const affixPath = pointer(p, key);
        if (!/^[1-9]\d*$/.test(key))
          invalid(affixPath, "must have a numeric affix ID");
        return rank === undefined ? [] : [[key, integer(rank, affixPath)]];
      }),
    ),
  );
  const affixSources = Object.entries(affixes ?? {}).flatMap(([id, rank]) => {
    const affix = Number(id);
    const modeled = equipmentAffixStats(affix, rank);
    const effect =
      (affix === 1022 && rank > 0 && rank <= 6) ||
      (affix === 1024 && rank === 3);
    if (!modeled && !effect && rank > 0)
      note(
        pointer(pointer(path, "affixes"), id),
        "unsupported",
        "No stats or combat effect for this affix rank.",
      );
    return modeled ? [modeled] : [];
  });
  return {
    id,
    observedId,
    affixes: preset?.affixes ?? affixes,
    sources: [
      ...(preset?.stats ?? affixSources),
      ...(stats ? [stats] : []),
      ...(id ? [{ bonuses: equipmentOptions[id].bonus }] : []),
    ],
  };
}

function absentKibo(actor: Actor): Kibo {
  return {
    actor: {
      id: `${actor.id}/absent`,
      name: actor.name,
      level: actor.level,
      baseAttack: 0,
    },
    special: { id: "special", name: "特殊スキル", category: "特殊スキル" },
    skills: [],
  };
}

function kiboConfiguration(
  value: unknown,
  path: string,
  actor: Actor,
  modeled: ExperimentModels,
  note: NoteInput,
) {
  const input = shape(value, path, [
    "id",
    "level",
    "stats",
    "statsIncludeFactors",
    "effects",
    "development",
    "factors",
    "skillLevels",
    "bondLevel",
    "potential",
    "mutations",
    "survey",
  ]);
  const id = string(input.id, pointer(path, "id"));
  const known = Object.hasOwn(kiboOptions, id) ? (id as KiboId) : undefined;
  const custom =
    modeled.kibos && Object.hasOwn(modeled.kibos, id)
      ? modeled.kibos[id]
      : undefined;
  const builtIn = known ? kiboOptions[known] : undefined;
  const effects =
    optional(input.effects, pointer(path, "effects"), boolean) ?? true;
  if (effects && !builtIn && !custom)
    invalid(
      pointer(path, "id"),
      "has no built-in kit or experiment definition. Use an explicit effects:false assumption to omit it.",
    );
  const level = optional(input.level, pointer(path, "level"), (v, p) =>
    integer(v, p, 1),
  );
  const development = optional(
    input.development,
    pointer(path, "development"),
    (v, p) => oneOf(v, p, ["preset"]),
  );
  const statsIncludeFactors =
    optional(
      input.statsIncludeFactors,
      pointer(path, "statsIncludeFactors"),
      boolean,
    ) ?? false;
  if (
    development &&
    (!known ||
      !effects ||
      custom ||
      input.stats !== undefined ||
      statsIncludeFactors ||
      input.factors !== undefined ||
      (level !== undefined && level !== 100))
  )
    invalid(
      path,
      "preset development requires a built-in Lv.100 Kibo and its preset stats and factors",
    );

  for (const key of [
    "bondLevel",
    "potential",
    "mutations",
    "survey",
  ] as const) {
    if (input[key] !== undefined)
      note(
        pointer(path, key),
        "unsupported",
        "This development value does not derive stats. Enter numeric Kibo and character stats.",
      );
  }
  const factorNames = optional(
    input.factors,
    pointer(path, "factors"),
    (v, p) =>
      list(v, p).flatMap((entry, index) =>
        entry === undefined ? [] : [string(entry, pointer(p, index))],
      ),
  );
  if (factorNames && new Set(factorNames).size !== factorNames.length)
    invalid(pointer(path, "factors"), "contains duplicate names");
  if (!effects) {
    note(
      pointer(path, "effects"),
      "ignored",
      "Kibo kit, factors, and damage omitted.",
    );
    return {
      id,
      disabled: true,
      kibo: undefined,
      factors: [],
      skillLevels: undefined,
    };
  }
  const factors =
    development && builtIn
      ? [builtIn.innate.name, builtIn.shiny.name]
      : (factorNames ?? []);
  const active = factors.filter((factor) => {
    const factorPath = pointer(path, "factors");
    const classification = !custom && known && kiboFactorModel(factor);
    if (!classification) {
      note(
        factorPath,
        "unsupported",
        `No modeled effect for ${factor}. An experiment can supply it explicitly.`,
      );
      return false;
    }
    if (classification === "stats and effect" && statsIncludeFactors)
      note(
        factorPath,
        "computed",
        `Applies the effect of ${factor} and assumes the supplied stats include its static bonuses.`,
      );
    else if (classification === "stats" && statsIncludeFactors)
      note(
        factorPath,
        "ignored",
        `Assumes the supplied stats already include ${factor}.`,
      );
    else
      note(
        factorPath,
        "computed",
        `Applied ${factor} through modeled ${classification}.`,
      );
    return true;
  });
  const kit = custom ?? builtIn?.kibo;
  if (!kit) return invalid(path, "has no kit");
  if (
    custom &&
    level !== undefined &&
    level !== kit.actor.level &&
    input.stats === undefined
  )
    invalid(
      pointer(path, "stats"),
      "requires numeric effective stats when changing the experimental actor's level",
    );
  const kibo =
    development && known
      ? equipKibo(known, actor)
      : known && !custom
        ? configureKibo(
            known,
            {
              ...effectiveActor(
                input.stats,
                pointer(path, "stats"),
                kit.actor,
                level ??
                  invalid(pointer(path, "level"), "requires a numeric setting"),
              ),
              id: `${actor.id}/${id}`,
            },
            active,
            !statsIncludeFactors,
          )
        : {
            ...kit,
            actor: {
              ...(optional(input.stats, pointer(path, "stats"), (v, p) =>
                effectiveActor(v, p, kit.actor, level ?? kit.actor.level),
              ) ?? kit.actor),
              id: `${actor.id}/${id}`,
              level: level ?? kit.actor.level,
            },
          };
  if (custom) note(path, "computed", "Uses experiment-defined Kibo kit.");
  if (!development && !custom)
    note(
      pointer(path, "stats"),
      "computed",
      statsIncludeFactors
        ? "Uses supplied Kibo stats, including static factors. Unspecified numeric stats are zero."
        : "Uses supplied Kibo stats before explicit factors. Unspecified numeric stats are zero.",
    );
  return {
    id,
    disabled: false,
    kibo,
    factors: active,
    skillLevels: input.skillLevels,
    experimental: !!custom,
  };
}

function memberConfiguration(
  value: unknown,
  path: string,
  defaultMain: boolean,
  modeled: ExperimentModels,
  note: NoteInput,
) {
  const input = shape(value, path, [
    "id",
    "main",
    "level",
    "tuning",
    "stats",
    "baseStats",
    "development",
    "skillLevels",
    "ascension",
    "starBlessings",
    "favorability",
    "kiboBondStats",
    "anima",
    "equipment",
    "kibo",
  ]);
  const id = string(input.id, pointer(path, "id"));
  const model =
    characterModel(id) ??
    invalid(pointer(path, "id"), "has no character model");
  const isMain =
    optional(input.main, pointer(path, "main"), boolean) ?? defaultMain;
  const level = optional(input.level, pointer(path, "level"), (v, p) =>
    integer(v, p, 1),
  );
  const tuning = optional(input.tuning, pointer(path, "tuning"), (v, p) =>
    integer(v, p, 0, 6),
  );
  const development = optional(
    input.development,
    pointer(path, "development"),
    (v, p) => oneOf(v, p, ["preset"]),
  );
  if (development) {
    const preset = availableMembers.find(
      ({ character }) => character.actor.id === id,
    );
    if (!preset) invalid(path, "has no preset");
    if (
      [
        "level",
        "stats",
        "baseStats",
        "tuning",
        "ascension",
        "starBlessings",
        "favorability",
        "kiboBondStats",
        "anima",
        "equipment",
        "kibo",
      ].some((key) => Object.hasOwn(input, key))
    )
      invalid(
        path,
        "preset development cannot override character development or loadout",
      );
    note(
      path,
      "computed",
      "Uses the explicit, fully developed production preset.",
    );
    const { innate } = kiboOptions[preset.kiboId];
    const shiny = resolveKiboShiny(preset.kiboId, preset.kiboShiny);
    const kiboFactors = [innate.name, shiny.name].filter((factor) => {
      if (kiboFactorModel(factor)) return true;
      note(
        pointer(path, "kibo"),
        "unsupported",
        `No modeled effect for ${factor}.`,
      );
      return false;
    });
    return {
      member: { ...preset, isMain } satisfies Member,
      inputs: { kiboFactors },
      skillLevels: input.skillLevels,
      kiboSkillLevels: undefined,
      experimentalKibo: false,
    };
  }

  const actorLevel =
    level ?? invalid(pointer(path, "level"), "requires a numeric setting");
  const stage = tuning ?? 0;
  if (tuning === undefined)
    note(pointer(path, "tuning"), "default", "Uses 0凸.");
  const explicitStats = optional(input.stats, pointer(path, "stats"), (v, p) =>
    effectiveActor(v, p, model.character.actor, actorLevel),
  );
  const baseStats = optional(
    input.baseStats,
    pointer(path, "baseStats"),
    (v, p) => effectiveActor(v, p, model.character.actor, actorLevel),
  );
  if (explicitStats && baseStats)
    invalid(path, "cannot combine effective stats with baseStats");
  if (
    !explicitStats &&
    !baseStats &&
    actorLevel !== model.character.actor.level
  )
    invalid(
      pointer(path, "stats"),
      "requires numeric effective stats or baseStats for this level",
    );
  const extras = [
    ...(baseStats
      ? [
          {
            flatDefense:
              (baseStats.defense ?? 0) - (baseStats.baseDefense ?? 0),
            flatHp: (baseStats.maxHp ?? 0) - (baseStats.baseHp ?? 0),
          },
        ]
      : []),
    ...developmentSource(
      input.ascension,
      pointer(path, "ascension"),
      maxAscensionStats,
    ),
    ...developmentSource(
      input.starBlessings,
      pointer(path, "starBlessings"),
      model.character.starBlessings,
    ),
    ...developmentSource(
      input.favorability,
      pointer(path, "favorability"),
      maxFavorabilityStats,
    ),
    ...developmentSource(
      input.kiboBondStats,
      pointer(path, "kiboBondStats"),
      maxKiboBondStats,
    ),
  ];
  if (stage >= 3) extras.push(model.tuningStats[3]);
  if (stage >= 5) extras.push(model.tuningStats[5]);
  const gear = optional(input.equipment, pointer(path, "equipment"), (v, p) =>
    gearConfiguration(v, p, id, note),
  );
  extras.push(...(gear?.sources ?? []));

  const animaPath = pointer(path, "anima");
  const anima = optional(input.anima, animaPath, (v, p) =>
    shape(v, p, ["id", "level", "stage", "stats", "effects"]),
  );
  const animaId = anima && string(anima.id, pointer(animaPath, "id"));
  const animaEffects =
    optional(anima?.effects, pointer(animaPath, "effects"), boolean) ?? true;
  const animaLevel =
    anima &&
    optional(anima.level, pointer(animaPath, "level"), (v, p) =>
      integer(v, p, 1),
    );
  const registeredAnima =
    animaId && Object.hasOwn(animaOptions, animaId)
      ? (animaId as AnimaId)
      : undefined;
  const customAnima =
    animaId && modeled.animas && Object.hasOwn(modeled.animas, animaId)
      ? modeled.animas[animaId]
      : undefined;
  const animaStage = ((anima &&
    optional(anima.stage, pointer(animaPath, "stage"), (v, p) =>
      integer(v, p, 0, 4),
    )) ??
    0) as AnimaStage;
  if (anima) {
    if (animaEffects && !registeredAnima && !customAnima)
      invalid(
        pointer(animaPath, "id"),
        "has no built-in effect or experiment definition. Use an explicit effects:false assumption to omit it.",
      );
    if (
      animaEffects &&
      registeredAnima &&
      !customAnima &&
      !animaMatchesRole(registeredAnima, model.character.actor)
    )
      invalid(pointer(animaPath, "id"), "does not match the character's role");
    if (!animaEffects)
      note(
        pointer(animaPath, "effects"),
        "ignored",
        "Anima effects omitted. Supplied static stats can still apply.",
      );
    if (anima.stage === undefined && animaEffects)
      note(pointer(animaPath, "stage"), "default", "Uses 0凸.");
    const stats =
      optional(anima.stats, pointer(animaPath, "stats"), source) ??
      customAnima?.stats ??
      (registeredAnima && animaLevel === 100
        ? animaStatsFor(registeredAnima)
        : undefined);
    if (stats) extras.push(stats);
    else if (!explicitStats)
      note(
        pointer(animaPath, "stats"),
        "unsupported",
        "Anima stats are omitted. Supply stats or choose the modeled Lv.100.",
      );
    if (
      animaLevel !== undefined &&
      animaLevel !== 100 &&
      !stats &&
      explicitStats
    )
      note(
        pointer(animaPath, "level"),
        "ignored",
        "Effective character stats supply the numeric totals. Anima effects use the specified stage.",
      );
  }

  if (explicitStats)
    note(
      pointer(path, "stats"),
      "computed",
      "Uses supplied effective stats. Unspecified numeric stats are zero except for modeled charge recovery. Display attack and EX strength are converted to base values using specified bonuses. Static contributions are included in the supplied totals.",
    );
  else
    note(
      pointer(path, baseStats ? "baseStats" : "stats"),
      "computed",
      baseStats
        ? "Adds the specified stat sources to supplied base stats."
        : "Starts from the modeled Lv.100 character base and adds the specified sources.",
    );

  const actor =
    explicitStats ?? equipActor(baseStats ?? model.character.actor, extras);
  let character = { ...model.character, actor };
  if (animaEffects && customAnima) {
    character = customAnima.configure(character, animaStage, animaLevel);
    note(animaPath, "computed", "Uses experiment-defined anima effects.");
  }
  const kibo = optional(input.kibo, pointer(path, "kibo"), (v, p) =>
    kiboConfiguration(v, p, character.actor, modeled, note),
  );
  for (const field of ["anima", "equipment", "kibo"] as const)
    if (input[field] === undefined)
      note(pointer(path, field), "default", "No source or effect applied.");
  const member: Member = {
    character,
    isMain,
    characterStage: stage,
    anima: registeredAnima ?? "hana-no-mai",
    animaStage,
    disabledAnima:
      !animaEffects || !registeredAnima || customAnima ? true : undefined,
    equipment: gear?.id ?? "jihi-no-hikari",
    equipmentAffixes: gear?.affixes,
    disabledEquipment: gear?.id ? undefined : true,
    kibo: kibo?.kibo ?? absentKibo(character.actor),
    disabledKibo: !kibo || kibo.disabled ? true : undefined,
  };
  return {
    member,
    inputs: {
      animaId,
      animaLevel,
      equipmentId: gear?.observedId,
      kiboId: kibo?.id,
      kiboFactors: kibo?.factors,
    },
    skillLevels: input.skillLevels,
    kiboSkillLevels: kibo?.skillLevels,
    experimentalKibo: !!kibo && "experimental" in kibo && kibo.experimental,
  };
}

const timingNumbers = [
  "effectDuration",
  "transitionReference",
  "skillInputDelay",
  "attackInputDelay",
  "battleClockPause",
] as const;

const timingArrays = [
  "hitTimes",
  "afterEndHitTimes",
  "hitMultipliers",
  "afterEndHitMultipliers",
] as const;

function readTimings(value: unknown, path: string): ActionTimingOverride[] {
  return list(value, path).map((entry, index) => {
    const at = pointer(path, index);
    const action = shape(entry, at, [
      "actorId",
      "actionId",
      ...timingNumbers,
      ...timingArrays,
    ]);
    const actorId = string(action.actorId, pointer(at, "actorId"));
    const actionId = string(action.actionId, pointer(at, "actionId"));
    const time = Object.fromEntries(
      timingNumbers.flatMap((key) =>
        action[key] === undefined
          ? []
          : [[key, number(action[key], pointer(at, key))]],
      ),
    );
    const hits = Object.fromEntries(
      timingArrays.flatMap((key) => {
        const values = optional(action[key], pointer(at, key), list);
        return values === undefined
          ? []
          : [
              [
                key,
                values.map((entry, i) =>
                  number(entry, pointer(pointer(at, key), i)),
                ),
              ],
            ];
      }),
    );
    if (!Object.keys(time).length && !Object.keys(hits).length)
      invalid(at, "requires a timing or multiplier value");
    return { actorId, actionId, ...time, ...hits };
  });
}

function skillLevels(
  value: unknown,
  actorId: string,
  path: string,
  standard: number,
  overrides: readonly ActionTimingOverride[],
  note: NoteInput,
) {
  const input = optional(value, path, record);
  if (!input) {
    note(
      path,
      "default",
      `Uses the modeled Lv.${standard} skill coefficients.`,
    );
    return;
  }
  for (const [id, entry] of Object.entries(input)) {
    if (entry === undefined) continue;
    const at = pointer(path, id);
    const level = integer(entry, at, 1);
    if (level === standard) {
      note(at, "computed", `Uses modeled Lv.${standard} behavior.`);
      continue;
    }
    const supplied = overrides.some(
      (override) =>
        override.actorId === actorId &&
        override.actionId === id &&
        (override.hitMultipliers || override.afterEndHitMultipliers),
    );
    note(
      at,
      supplied ? "computed" : "unsupported",
      supplied
        ? "Uses declared numeric damage multipliers where overridden. Other skill mechanics are modeled."
        : `No scaling table for Lv.${level}. Uses modeled Lv.${standard} coefficients.`,
    );
  }
}

function readEnemy(value: unknown, path: string): Enemy {
  const input = shape(value, path, ["level", "defense", "affinity", "stance"]);
  const stance = optional(input.stance, pointer(path, "stance"), (v, p) => {
    const entry = shape(v, p, [
      "max",
      "breakDuration",
      "breakEndDuration",
      "damageMultiplier",
      "recoveryDelay",
      "recoveryPerSecond",
      "jointAttackPoints",
      "breakToughness",
    ]);
    const positive = (key: string) =>
      optional(entry[key], pointer(p, key), number);
    const points = optional(
      entry.jointAttackPoints,
      pointer(p, "jointAttackPoints"),
      list,
    )?.map((point, i) =>
      number(point, pointer(pointer(p, "jointAttackPoints"), i), 0, 1),
    );
    if (points?.some((point, index) => index > 0 && point >= points[index - 1]))
      invalid(
        pointer(p, "jointAttackPoints"),
        "must be ordered from highest to lowest",
      );
    return {
      max: number(entry.max, pointer(p, "max"), Number.EPSILON),
      breakDuration: integer(entry.breakDuration, pointer(p, "breakDuration")),
      damageMultiplier: number(
        entry.damageMultiplier,
        pointer(p, "damageMultiplier"),
      ),
      breakEndDuration: positive("breakEndDuration"),
      recoveryDelay: positive("recoveryDelay"),
      recoveryPerSecond: positive("recoveryPerSecond"),
      breakToughness: positive("breakToughness"),
      jointAttackPoints: points,
    };
  });
  return {
    level: integer(input.level, pointer(path, "level"), 1),
    defense: number(input.defense, pointer(path, "defense")),
    affinity: optional(input.affinity, pointer(path, "affinity"), (v, p) =>
      numericMap(v, p, damageElements, 0),
    ),
    stance,
  };
}

function readInitialState(
  value: unknown,
  path: string,
  scenario: Scenario,
): InitialState {
  const input = shape(value, path, [
    "opening",
    "battleStartEffects",
    "activeMemberId",
    "stance",
    "marks",
    "lastObtainedMark",
    "charges",
    "resources",
    "cooldowns",
  ]);
  const actorIds = scenario.members.map(({ character }) => character.actor.id);
  const allActorIds = [
    ...actorIds,
    ...scenario.members
      .filter((member) => !member.disabledKibo)
      .map(({ kibo }) => kibo.actor.id),
  ];
  const opening = optional(input.opening, pointer(path, "opening"), (v, p) =>
    oneOf(v, p, ["battle-start", "already-active"] as const),
  );
  const stance = optional(input.stance, pointer(path, "stance"), (v, p) => {
    if (!scenario.enemy.stance) invalid(p, "requires an enemy stance gauge");
    return number(v, p, Number.EPSILON, scenario.enemy.stance.max);
  });
  return {
    opening,
    battleStartEffects: optional(
      input.battleStartEffects,
      pointer(path, "battleStartEffects"),
      boolean,
    ),
    activeMemberId: optional(
      input.activeMemberId,
      pointer(path, "activeMemberId"),
      (v, p) => oneOf(v, p, actorIds),
    ),
    stance,
    marks: optional(input.marks, pointer(path, "marks"), (v, p) =>
      Object.fromEntries(
        Object.entries(shape(v, p, elements)).flatMap(([key, entry]) =>
          entry === undefined
            ? []
            : [[key, integer(entry, pointer(p, key), 0, markLimit)]],
        ),
      ),
    ),
    lastObtainedMark: optional(
      input.lastObtainedMark,
      pointer(path, "lastObtainedMark"),
      (v, p) => oneOf(v, p, elements),
    ),
    charges: optional(input.charges, pointer(path, "charges"), (v, p) =>
      numericMap(v, p, allActorIds, 0, 100),
    ),
    resources: optional(input.resources, pointer(path, "resources"), (v, p) =>
      numericMap(v, p),
    ),
    cooldowns: optional(input.cooldowns, pointer(path, "cooldowns"), (v, p) =>
      list(v, p).map((entry, index) => {
        const at = pointer(p, index);
        const cooldown = shape(entry, at, [
          "actorId",
          "actionId",
          "remaining",
          "charges",
          "shared",
        ]);
        return {
          actorId: oneOf(cooldown.actorId, pointer(at, "actorId"), allActorIds),
          actionId: string(cooldown.actionId, pointer(at, "actionId")),
          remaining: integer(cooldown.remaining, pointer(at, "remaining")),
          charges: optional(cooldown.charges, pointer(at, "charges"), integer),
          shared: optional(cooldown.shared, pointer(at, "shared"), boolean),
        };
      }),
    ),
  };
}

export function buildCaseScenario(
  values: Record<string, unknown>,
  modeled: ExperimentModels = {},
) {
  const notes: Note[] = [];
  const note: NoteInput = (path, status, detail) =>
    notes.push({ path, status, detail });
  const duration = integer(values.durationMs, "/durationMs", 1);
  const enemy = readEnemy(values.enemy, "/enemy");
  const rawMembers = list(values.members, "/members");
  if (!rawMembers.length || rawMembers.length > 3)
    invalid("/members", "requires one to three members");
  const explicitMain = rawMembers.some(
    (member, index) => record(member, pointer("/members", index)).main === true,
  );
  const details = rawMembers.map((raw, index) =>
    memberConfiguration(
      raw,
      pointer("/members", index),
      !explicitMain && index === 0,
      modeled,
      note,
    ),
  );
  const members = details.map(({ member }) => member);
  if (members.filter(({ isMain }) => isMain).length !== 1)
    invalid("/members", "requires exactly one main member");
  if (
    new Set(members.map(({ character }) => character.actor.id)).size !==
    members.length
  )
    invalid("/members", "cannot repeat a character ID");
  const actorIds = members.flatMap(({ character, kibo, disabledKibo }) =>
    disabledKibo ? [character.actor.id] : [character.actor.id, kibo.actor.id],
  );
  const windCharge = optional(values.windCharge, "/windCharge", (v, p) => {
    const wind = shape(v, p, ["held", "consumed"]);
    return {
      held: number(wind.held, pointer(p, "held")),
      consumed: number(wind.consumed, pointer(p, "consumed")),
    };
  });
  const scenario = {
    duration,
    enemy,
    members,
    windCharge: windCharge ?? { held: 0, consumed: 0 },
  };
  if (!windCharge)
    note("/windCharge", "default", "Uses no wind mark charge recovery.");
  const initialState = optional(values.initialState, "/initialState", (v, p) =>
    readInitialState(v, p, scenario),
  );
  const cooldownKeys = new Set<string>();
  for (const [index, cooldown] of (initialState?.cooldowns ?? []).entries()) {
    const key = JSON.stringify([
      cooldown.actorId,
      cooldown.actionId,
      !!cooldown.shared,
    ]);
    if (cooldownKeys.has(key))
      invalid(
        pointer("/initialState/cooldowns", index),
        "duplicates a starting cooldown",
      );
    cooldownKeys.add(key);
  }
  if (initialState?.opening === undefined)
    note("/initialState/opening", "default", "Starts a fresh battle.");
  if (initialState?.opening === "already-active")
    note(
      "/initialState/opening",
      "computed",
      "Models an already-active member without entry effects. Earlier transient buffs, queued hits and ongoing sequences are not reconstructed.",
    );
  const timingOverrides =
    optional(values.timingOverrides, "/timingOverrides", readTimings) ?? [];
  const targets = new Set<string>();
  for (const [index, timing] of timingOverrides.entries()) {
    const path = pointer("/timingOverrides", index);
    if (!actorIds.includes(timing.actorId))
      invalid(pointer(path, "actorId"), "has no matching case actor");
    const key = JSON.stringify([timing.actorId, timing.actionId]);
    if (targets.has(key))
      invalid(path, "duplicates an actor and action override");
    targets.add(key);
  }
  for (const [index, detail] of details.entries()) {
    const path = pointer("/members", index);
    skillLevels(
      detail.skillLevels,
      detail.member.character.actor.id,
      pointer(path, "skillLevels"),
      12,
      timingOverrides,
      note,
    );
    if (detail.experimentalKibo && detail.kiboSkillLevels !== undefined)
      note(
        pointer(pointer(path, "kibo"), "skillLevels"),
        "ignored",
        "The experiment defines this kit's skill behavior. Pass needed values as experiment parameters.",
      );
    if (!detail.member.disabledKibo && !detail.experimentalKibo)
      skillLevels(
        detail.kiboSkillLevels,
        detail.member.kibo.actor.id,
        pointer(pointer(path, "kibo"), "skillLevels"),
        5,
        timingOverrides,
        note,
      );
  }
  return {
    scenario: modeled.configure?.(scenario) ?? scenario,
    notes,
    memberInputs: details.map(({ inputs }) => inputs),
    initialState,
    timingOverrides,
  };
}
