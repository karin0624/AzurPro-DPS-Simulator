import { consumedMarks, wantedMarks } from "./combat.ts";
import { type Element, elements, type Hit, type Marks } from "./types.ts";

export function holdsAnyMarks(
  alternatives: Readonly<Marks>,
  count: (element: Element) => number,
): boolean {
  return elements.some(
    (element) => count(element) >= (alternatives[element] ?? Infinity),
  );
}

export function consumedMarkCount(
  hit: Pick<Hit, "consumes" | "minimumMarks">,
  before: Readonly<Required<Marks>>,
): number {
  const wanted = wantedMarks(hit, before);
  if (!wanted) return 0;
  let total = 0;
  for (const element of elements)
    total +=
      consumedMarks(before[element], wanted[element] ?? 0, hit.minimumMarks) ??
      0;
  return total;
}
