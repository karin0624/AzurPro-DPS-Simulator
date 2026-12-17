const stageIndices = new WeakMap();
const catalogues = new WeakMap();

export function availableCombos({ character, characterStage: stage = 0 }) {
  return character.combos.optimalCombos
    .filter(
      (row) => (row.minStage ?? 0) <= stage && stage <= (row.maxStage ?? 6),
    )
    .map((row) => ({ ids: row.ids ?? row, after: row.after }));
}

function stagesFor(character) {
  const cached = stageIndices.get(character);
  if (cached) return cached;
  const stages = new Map();
  function index(actions, count, ends) {
    let from = 1;
    for (let i = 0; from <= count; i++) {
      const to = ends?.[i] ?? from;
      const step = { actions, from, to, count };
      const id = actions[i]?.id ?? `normal-${from}`;
      stages.set(id, step);
      if (id === "normal") stages.set("normal-1", step);
      from = to + 1;
    }
  }
  const { normalStages, normalSequence, normalStageEnds, extraSequence } =
    character.combos;
  const count =
    normalStages ?? normalStageEnds?.at(-1) ?? normalSequence?.length;
  if (count)
    index(normalSequence ?? [character.normalAttack], count, normalStageEnds);
  if (extraSequence) index(extraSequence, extraSequence.length);
  stageIndices.set(character, stages);
  return stages;
}

export function gameActions(member) {
  let result = catalogues.get(member);
  if (result) return result;
  const { normalAttack, chargedAttack, resonance, ultimate } = member.character;
  const rules = member.character.combos;
  result = new Map();
  for (const action of [
    normalAttack,
    chargedAttack,
    resonance,
    ultimate,
    ...(rules.normalSequence ?? []),
    ...(rules.extraSequence ?? []),
    ...(rules.actions ?? []),
  ]) {
    if (action?.id && !result.has(action.id)) result.set(action.id, action);
  }
  catalogues.set(member, result);
  return result;
}

export function primitiveChoices(combat, member, previous = "") {
  const { character } = member;
  const { actor, combos: rules } = character;
  const choices = new Map();
  const add = (action) => {
    if (action?.id) choices.set(action.id, action);
  };
  const seq = (list) => {
    const index = list.findIndex((action) => action.id === previous);
    const next = list[index + 1] ?? list[0];
    if (next !== list[0]) choices.delete(list[0].id);
    add(next);
  };
  const resolve = (action) =>
    typeof action === "function" ? action(combat) : action;
  const normal = resolve(character.normalAttack);
  if (Array.isArray(normal)) seq(normal);
  else add(normal);
  add(resolve(character.resonance));
  add(character.ultimate);
  add(resolve(character.chargedAttack));
  if (rules.normalSequence && typeof character.normalAttack !== "function")
    seq(rules.normalSequence);
  rules.addChoices?.({
    combat,
    actor,
    previous,
    stage: member.characterStage ?? 0,
    add,
    seq,
    choices,
  });
  const stages = stagesFor(character);
  const prior = stages.get(previous);
  const result = [];
  for (const [id, action] of choices) {
    if (prior && prior.to < prior.count) {
      const next = stages.get(id);
      if (next?.actions === prior.actions && next.from !== prior.to + 1)
        continue;
    }
    result.push({ action, id });
  }
  return result;
}
