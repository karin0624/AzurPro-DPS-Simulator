import type { Actor } from "../types.ts";

export function actorKey(actor: Actor): string;
export function actorKey(actor: Actor | undefined): string | undefined;
export function actorKey(actor: Actor | undefined): string | undefined {
  return actor?.id;
}

export function actorLabel(actor: Actor): string {
  return actor.name;
}
