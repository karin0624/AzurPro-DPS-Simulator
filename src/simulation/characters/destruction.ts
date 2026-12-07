import type { Element, Hit } from "../types.ts";

export function destructionMarks(
  primary: Element,
  secondary: Element,
  limit: number,
): NonNullable<Hit["consumes"]> {
  return (marks) => {
    const primaryCount = Math.min(limit, marks[primary] ?? 0);
    const secondaryCount = Math.min(limit, marks[secondary] ?? 0);
    return { [secondaryCount > primaryCount ? secondary : primary]: limit };
  };
}
