// Adjacent combos within one decision always have different members.
function lastCombo(start, path) {
  const inputs = new Set();
  for (let p = path; p !== start; p = p.parent) {
    if (p.input.kind === "switch") return { before: p.parent, inputs };
    if (p.input.kind === "action") inputs.add(p.input);
  }
  return { before: start, inputs };
}

export function markConflict(start, path, uses) {
  const { before, inputs } = lastCombo(start, path);
  if (inputs.size < 2) return;
  const hits = uses.filter((hit) => inputs.has(hit.input));
  for (const later of hits) {
    if (later.count === later.limit) continue;
    const earlier = hits.find(
      (hit) =>
        hit.element === later.element &&
        hit.input.id !== later.input.id &&
        hit.input.at < later.input.at &&
        hit.at < later.at &&
        hit.count > 0,
    );
    if (earlier) return { before, earlier, later };
  }
}

export function findFullUse(uses, later) {
  return uses.find(
    (hit) =>
      hit.input.id === later.input.id &&
      hit.element === later.element &&
      hit.limit === later.limit &&
      hit.count === hit.limit,
  );
}

export function resolvesConflict({ before, earlier, later }, end, uses) {
  const { inputs } = lastCombo(before, end);
  const full = findFullUse(
    uses.filter((hit) => inputs.has(hit.input)),
    later,
  );
  return (
    full &&
    uses.some(
      (hit) =>
        hit.input.id === earlier.input.id &&
        hit.input.at > full.input.at &&
        hit.element === earlier.element &&
        hit.at > full.at,
    )
  );
}

export function damage(result, main) {
  let personal = 0;
  let kibo = 0;
  for (const { actor, damage } of result.damageEvents) {
    if (actor === main.character.actor) personal += damage;
    if (actor === main.kibo.actor) kibo += damage;
  }
  return { personal, combined: personal + kibo };
}

export function improvesDamage(main, original, revised) {
  if (!(revised.totalDamage > original.totalDamage)) return false;
  const before = damage(original, main);
  const after = damage(revised, main);
  return after.personal > before.personal && after.combined >= before.combined;
}
