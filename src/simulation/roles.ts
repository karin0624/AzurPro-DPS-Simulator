export const roleNames = {
  burst: "爆発",
  destruction: "破壊",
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
  shalle: "burst",
  peipei: "burst",
  cathbelle: "destruction",
  faridah: "destruction",
  abby: "destruction",
  nono: "destruction",
  starborn: "amplification",
  luruka: "support",
  pengpeng: "amplification",
  katalua: "support",
  anais: "support",
};
