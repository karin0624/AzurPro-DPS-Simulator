import { maple } from "./characters/maple.ts";
import { brambles, garden, metsa } from "./characters/metsa.ts";
import { tushanXiaoyu } from "./characters/tushan-xiaoyu.ts";
import { second } from "./combat.ts";
import {
  burstingSweetness,
  clearMind,
  froglemiKibo,
  moflineKibo,
  morphoreKibo,
  supportExpert,
} from "./kibo.ts";
import type { Member, Scenario } from "./types.ts";

function withMaxKiboBond(member: Member): Member {
  const base = member.character.actor;
  const flatAttack = (base.flatAttack ?? 0) + 100;
  const actor = {
    ...base,
    flatAttack,
    bonuses: {
      ...base.bonuses,
      exStrength: (base.bonuses?.exStrength ?? 0) + 50,
    },
  };
  const kibo = member.kibo.actor;
  return {
    ...member,
    character: { ...member.character, actor },
    kibo: {
      ...member.kibo,
      actor: {
        ...kibo,
        flatAttack:
          (kibo.flatAttack ?? 0) + (actor.baseAttack + flatAttack) * 0.18,
      },
    },
  };
}

const members = [
  {
    character: tushanXiaoyu,
    policy: { kind: "main" },
    kibo: morphoreKibo,
    kiboPolicy: { kind: "main" },
    factors: ["破竹の勢い", "抜け目ない"],
    anima: "花ノ舞",
    equipment: "大空の調べ",
  },
  {
    character: metsa,
    policy: { kind: "maintainBuff", effects: [brambles, garden, "新生"] },
    kibo: froglemiKibo,
    kiboPolicy: {
      kind: "maintainBuff",
      specialEffects: [supportExpert],
      skillEffects: [clearMind],
    },
    factors: ["応援上手・卓越", "頭脳明晰"],
    anima: "新生",
    equipment: "慈悲の光",
  },
  {
    character: maple,
    policy: { kind: "supplyMarks", supplies: ["light"] },
    kibo: moflineKibo,
    kiboPolicy: {
      kind: "maintainBuff",
      specialEffects: [burstingSweetness],
      specialWhileActive: true,
    },
    factors: ["享楽主義", "焦燥"],
    anima: "未来のスター",
    equipment: "破陣の勇志",
  },
] satisfies Member[];

export const preset = {
  enemy: { level: 100, defense: 1000 },
  duration: 60 * second,
  windCharge: { held: 0.004, consumed: 0.3 },
  members: members.map(withMaxKiboBond),
} satisfies Scenario;
