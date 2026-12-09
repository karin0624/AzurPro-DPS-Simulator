import { diffArrays } from "diff";

export type MatchIndex = { left: number; right: number };

function occurrences(keys: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

function orderedMatches<T>(
  left: T[],
  right: T[],
  equal: (left: T, right: T) => boolean,
): MatchIndex[] {
  const matches: MatchIndex[] = [];
  let leftIndex = 0;
  let rightIndex = 0;
  for (const change of diffArrays(left, right, { comparator: equal })) {
    if (change.added) rightIndex += change.count;
    else if (change.removed) leftIndex += change.count;
    else {
      for (let index = 0; index < change.count; index++) {
        matches.push({ left: leftIndex++, right: rightIndex++ });
      }
    }
  }
  return matches;
}

function alternativeMatches(
  left: readonly string[],
  right: readonly string[],
  length: number,
  visit: (leftIndex: number, rightIndex: number) => void,
): void {
  const width = right.length + 1;
  const prefix = new Uint32Array((left.length + 1) * width);
  for (let i = 0; i < left.length; i++) {
    for (let j = 0; j < right.length; j++) {
      const at = i * width + j;
      prefix[at + width + 1] =
        left[i] === right[j]
          ? prefix[at] + 1
          : Math.max(prefix[at + 1], prefix[at + width]);
    }
  }

  let current = new Uint32Array(width);
  let next = new Uint32Array(width);
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      if (left[i] === right[j]) {
        if (prefix[i * width + j] + 1 + next[j + 1] === length) visit(i, j);
        current[j] = 1 + next[j + 1];
      } else {
        current[j] = Math.max(next[j], current[j + 1]);
      }
    }
    [current, next] = [next, current];
  }
}

function uniqueMatches(
  left: readonly string[],
  right: readonly string[],
): MatchIndex[] {
  const position = new Map(right.map((key, index) => [key, index]));
  const tails: MatchIndex[] = [];
  const previous = new Int32Array(left.length).fill(-1);
  for (const [index, key] of left.entries()) {
    const rightAt = position.get(key);
    if (rightAt === undefined) continue;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const center = Math.floor((low + high) / 2);
      if (tails[center].right < rightAt) low = center + 1;
      else high = center;
    }
    previous[index] = tails[low - 1]?.left ?? -1;
    tails[low] = { left: index, right: rightAt };
  }
  const matches: MatchIndex[] = [];
  for (
    let index = tails.at(-1)?.left ?? -1;
    index >= 0;
    index = previous[index]
  ) {
    const rightIndex = position.get(left[index]);
    if (rightIndex !== undefined)
      matches.push({ left: index, right: rightIndex });
  }
  return matches.reverse();
}

export function alignIdentities(left: string[], right: string[]) {
  const leftCounts = occurrences(left);
  const rightCounts = occurrences(right);
  const leftIndices = left.flatMap((key, index) =>
    rightCounts.has(key) ? [index] : [],
  );
  const rightIndices = right.flatMap((key, index) =>
    leftCounts.has(key) ? [index] : [],
  );
  const leftKeys = leftIndices.map((index) => left[index]);
  const rightKeys = rightIndices.map((index) => right[index]);
  const equal = (left: string, right: string) => left === right;
  const repeated = new Set(
    leftKeys.filter(
      (key) =>
        (leftCounts.get(key) ?? 0) > 1 || (rightCounts.get(key) ?? 0) > 1,
    ),
  );
  const aligned =
    repeated.size === 0
      ? uniqueMatches(leftKeys, rightKeys)
      : orderedMatches(leftKeys, rightKeys, equal);
  const matches = aligned.map(({ left, right }) => ({
    left: leftIndices[left],
    right: rightIndices[right],
  }));
  const chosen = new Map(matches.map(({ left, right }) => [left, right]));
  const chosenLeft = new Map(matches.map(({ left, right }) => [right, left]));
  const ambiguousLeft = new Set<number>();
  const ambiguousRight = new Set<number>();

  function visit(leftIndex: number, rightIndex: number): void {
    const key = left[leftIndex];
    if (!repeated.has(key) || chosen.get(leftIndex) === rightIndex) return;
    ambiguousLeft.add(leftIndex);
    ambiguousRight.add(rightIndex);
    const otherRight = chosen.get(leftIndex);
    if (otherRight !== undefined) ambiguousRight.add(otherRight);
    const otherLeft = chosenLeft.get(rightIndex);
    if (otherLeft !== undefined) ambiguousLeft.add(otherLeft);
  }

  if (
    repeated.size > 0 &&
    (matches.length < leftKeys.length || matches.length < rightKeys.length)
  ) {
    if ((leftKeys.length + 1) * (rightKeys.length + 1) <= 1_000_000) {
      alternativeMatches(leftKeys, rightKeys, matches.length, (i, j) =>
        visit(leftIndices[i], rightIndices[j]),
      );
    } else {
      const reversed = orderedMatches(
        leftKeys.toReversed(),
        rightKeys.toReversed(),
        equal,
      );
      for (const { left, right } of reversed)
        visit(
          leftIndices[leftIndices.length - left - 1],
          rightIndices[rightIndices.length - right - 1],
        );
    }
  }
  return { matches, ambiguousLeft, ambiguousRight };
}
