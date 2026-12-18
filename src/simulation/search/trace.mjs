import { gameActions } from "../characters/combos.mjs";
import { actorLabel } from "../characters/identity.ts";
import { second } from "../timing.ts";
import { elementNames } from "../types.ts";
import { damage } from "./mark-order.mjs";

function actionName(member, id) {
  if (member.character.onEntry?.id === id) return member.character.onEntry.name;
  return gameActions(member).get(id)?.name ?? id;
}

function sequence(member, ids) {
  return `${actorLabel(member.character.actor)} ${ids.map((id) => actionName(member, id)).join(" → ")}`;
}

function selectedInputs(start, path) {
  const inputs = [];
  for (let p = path; p !== start; p = p.parent) {
    if (p.input.kind === "action" || p.input.kind === "switch")
      inputs.push(p.input);
  }
  return inputs.reverse();
}

function comboLabel(inputs) {
  const combos = [];
  for (const input of inputs) {
    if (input.kind !== "action") continue;
    if (combos.at(-1)?.member !== input.member)
      combos.push({ member: input.member, ids: [] });
    combos.at(-1).ids.push(input.id);
  }
  return combos.map(({ member, ids }) => sequence(member, ids)).join(" / ");
}

export function rejectionMessage(ready, id, rejection) {
  const { c, previous } = ready;
  const name = actionName(c.active, id);
  if (!rejection)
    return `${previous ? `${actionName(c.active, previous)}の直後には` : "この状態では"}${name}を選択できない`;
  const cooldown = /^(Cooldown|Input locked) until (.+) ms$/.exec(rejection);
  if (cooldown) {
    const why = cooldown[1] === "Cooldown" ? "クールタイム" : "入力制限";
    return `${name}の${why}が残り${(Number(cooldown[2]) - c.time) / second}秒`;
  }
  return `${name}の条件を満たさない（${rejection.replace(/^Charge (.+) is below the required (.+)$/, "チャージ $1、必要量 $2").replace(/ is required$/, "が必要")}）`;
}

export class DecisionTrace {
  candidates = [];
  constructor(root) {
    this.start = root.path;
    this.timeSeconds = root.c.battleTime / second;
  }

  stageConditions(groups) {
    for (const { member, rows } of groups) {
      const stage = member.characterStage ?? 0;
      for (const row of member.character.combos.optimalCombos) {
        if (!row.ids || rows.some((candidate) => candidate.ids === row.ids))
          continue;
        this.reject(
          this.start,
          member,
          row,
          `調律の条件を満たさない（現在${stage}凸、対象は${row.minStage ?? 0}～${row.maxStage ?? 6}凸）`,
        );
      }
    }
  }

  previous(path, member, row, previous) {
    const required = row.after.map((id) => actionName(member, id)).join("・");
    this.reject(
      path,
      member,
      row,
      `直前の技が条件に合わない（${previous ? actionName(member, previous) : "なし"}、必要な技 ${required}）`,
    );
  }

  reject(path, member, row, reason) {
    const prior = comboLabel(selectedInputs(this.start, path));
    const combo = [prior, sequence(member, row.ids)]
      .filter(Boolean)
      .join(" / ");
    this.candidates.push({ combo, reason });
  }

  exclude(path, reason) {
    this.candidates.push({
      combo: comboLabel(selectedInputs(this.start, path)),
      reason,
    });
  }

  score(end, damage, span, rate) {
    const inputs = selectedInputs(this.start, end.path);
    const candidate = {
      combo: comboLabel(inputs),
      damage,
      durationSeconds: span / second,
      dps: rate * second,
    };
    this.candidates.push(candidate);
    return { inputs, candidate };
  }

  finish(depth) {
    const best = this.winner;
    if (!best) return;
    let tie = false;
    for (const candidate of this.candidates) {
      if (candidate.dps === undefined || candidate === best) continue;
      if (candidate.dps === best.dps) {
        tie = true;
        candidate.reason = "同じDPSの候補を先に試したため不採用";
      } else candidate.reason = "比較用DPSが低いため不採用";
    }
    best.reason = tie
      ? "比較用DPSが同じ候補のうち先に試したため採用"
      : "比較用DPSが最も高いため採用";
    this.reason = `同じキャラクターが連続して担当しない組み合わせのうち、最も多くの連携（${depth}回）が成立した候補を比較。${best.reason}`;
  }

  markReason({ earlier, later }, budget, comparison) {
    const skill = ({ input }) => actionName(input.member, input.id);
    const issue = `${skill(earlier)}で${elementNames[earlier.element]}の刻印を${earlier.count}個消費し、${skill(later)}の消費数は上限${later.limit}個に対して${later.count}個。`;
    if (budget.exhausted)
      return `${issue}追加試行の上限（${budget.limit}回）に達したため比較を中止。`;
    if (!comparison)
      return `${issue}刻印を上限まで消費できる代替の連携が見つからなかった。`;
    const { original, result, resolved, accepted, main } = comparison;
    const before = damage(original, main);
    const after = damage(result, main);
    const change = (a, b) => `${a} → ${b}`;
    const totals = `総ダメージ ${change(original.totalDamage, result.totalDamage)}、主力 ${change(before.personal, after.personal)}、主力とキボの合計 ${change(before.combined, after.combined)}。`;
    const outcome = !resolved
      ? "刻印の消費順と命中条件が成立せず不採用。"
      : accepted
        ? "主力と編成全体のダメージが増え、主力とキボの合計も減らないため採用。"
        : "主力と編成全体のダメージが増え、主力とキボの合計が減らないという条件を満たさず不採用。";
    return `${issue}${this.winner.combo}を試行。${totals}${outcome}`;
  }

  publish(id) {
    return {
      id,
      timeSeconds: this.timeSeconds,
      selected: this.winner.combo,
      reason: this.reason,
      candidates: this.candidates,
      timelineIndices: this.inputs.map((input) => input.timelineIndex),
      markReview: this.markReview,
    };
  }
}
