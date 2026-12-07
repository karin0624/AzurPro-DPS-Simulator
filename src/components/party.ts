import { type Element, jointAttackCategory } from "../simulation/types.ts";

const elementColors: Record<Element, string> = {
  fire: "#b94548",
  wind: "#a0520d",
  earth: "#955936",
  wood: "#4f7d22",
  ice: "#17797a",
  water: "#267aa9",
  lightning: "#455cc5",
  light: "#8d6d08",
  dark: "#7050a5",
};

export function elementGlyphStyle(element: Element) {
  return {
    "--element-image": `url(${partyImage(element)})`,
    "--element-color": elementColors[element],
  };
}

export function partyImage(name: string): string {
  return `${import.meta.env.BASE_URL.replace(/\/$/, "")}/images/party/${name}.webp`;
}

export function jointAttackLabel(kibo: string): string {
  return `${jointAttackCategory}（${kibo}）`;
}
