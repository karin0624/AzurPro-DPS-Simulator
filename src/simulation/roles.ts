export { characterRoles } from "./characters/roles.ts";

export const roleNames = {
  burst: "爆発",
  destruction: "破壊",
  onslaught: "猛攻",
  amplification: "増幅",
  support: "支援",
};

export type Role = keyof typeof roleNames;
