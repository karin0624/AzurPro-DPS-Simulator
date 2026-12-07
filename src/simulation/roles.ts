export const roleNames = {
  onslaught: "猛攻",
  amplification: "増幅",
  support: "支援",
};

export type Role = keyof typeof roleNames;

export const characterRoles: Record<string, Role> = {
  "tushan-xiaoyu": "onslaught",
  metsa: "support",
  maple: "amplification",
  "lan-xiangzi": "amplification",
  rubina: "onslaught",
  "han-youyou": "amplification",
  mitty: "amplification",
};
