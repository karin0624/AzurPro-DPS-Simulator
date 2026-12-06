export const roleNames = {
  onslaught: "猛攻",
  amplification: "増幅",
  support: "支援",
};

export const characterRoles: Record<string, keyof typeof roleNames> = {
  "tushan-xiaoyu": "onslaught",
  metsa: "support",
  maple: "amplification",
  "lan-xiangzi": "amplification",
};

export function partyImage(name: string): string {
  return `${import.meta.env.BASE_URL.replace(/\/$/, "")}/images/party/${name}.webp`;
}
