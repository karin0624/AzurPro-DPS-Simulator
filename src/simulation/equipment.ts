import { type Buff, partyTarget } from "./types.ts";

export const hajinNoYushi = {
  id: "破陣の勇志",
  target: partyTarget,
  duration: 30,
  bonuses: { exDamageBonus: 0.2 },
} satisfies Buff;
