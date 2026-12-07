import {
  type AnimaName,
  animaMatchesRole,
  animaOptions,
  animaStages,
  defaultAnimaStage,
} from "./anima.ts";
import { abby } from "./characters/abby.ts";
import { anais } from "./characters/anais.ts";
import { cathbelle } from "./characters/cathbelle.ts";
import { faridah } from "./characters/faridah.ts";
import { hanYouyou } from "./characters/han-youyou.ts";
import { katalua } from "./characters/katalua.ts";
import { lanXiangzi } from "./characters/lan-xiangzi.ts";
import { luruka } from "./characters/luruka.ts";
import { maple } from "./characters/maple.ts";
import { metsa } from "./characters/metsa.ts";
import { mitty } from "./characters/mitty.ts";
import { nono } from "./characters/nono.ts";
import { peipei } from "./characters/peipei.ts";
import { pengpeng } from "./characters/pengpeng.ts";
import { rubina } from "./characters/rubina.ts";
import { shalle } from "./characters/shalle.ts";
import { starborn } from "./characters/starborn.ts";
import { tushanXiaoyu } from "./characters/tushan-xiaoyu.ts";
import { second } from "./combat.ts";
import { type EquipmentName, equipmentOptions } from "./equipment.ts";
import { fixedEquipment } from "./equipment-stats.ts";
import { equipKibo, type KiboId, maxKiboBondStats } from "./kibo.ts";
import {
  equipActor,
  fourStarTuningStats,
  maxAscensionStats,
  maxFavorabilityStats,
  type TuningStats,
} from "./stats.ts";
import type { Member, Scenario } from "./types.ts";

export type Loadout = {
  kibo: KiboId;
  anima: AnimaName;
  equipment: EquipmentName;
  characterStage?: number;
  animaStage?: number;
};

export const characterStages = [0, 1, 2, 3, 4, 5, 6] as const;

export type ConfiguredMember = Member & {
  characterStage: (typeof characterStages)[number];
  actionGuide: { label: string; summary: string };
};

type PresetMember = Pick<
  ConfiguredMember,
  "character" | "isMain" | "actionGuide"
> &
  Pick<Loadout, "kibo" | "anima" | "equipment"> & {
    hasFavorability?: false;
    kiboByMain?: Readonly<Partial<Record<string, KiboId>>>;
  } & (
    | { rarity: 4; tuningStats?: TuningStats }
    | { rarity: 5; tuningStats: TuningStats }
  );

function equip(
  member: PresetMember,
  overrides?: Partial<Loadout>,
  mainId?: string,
): ConfiguredMember {
  const { character, isMain } = member;
  const equipment = overrides?.equipment ?? member.equipment;
  const kiboId = overrides?.kibo ?? kiboForMain(member, mainId);
  const characterStage =
    characterStages.find((stage) => stage === overrides?.characterStage) ??
    (member.rarity === 4 ? 6 : 0);
  const tuningStats = member.tuningStats ?? fourStarTuningStats;
  const selectedAnima = overrides?.anima ?? member.anima;
  const anima = animaMatchesRole(selectedAnima, character.actor)
    ? selectedAnima
    : member.anima;
  const animaStage =
    anima === selectedAnima
      ? animaStages.find((stage) => stage === overrides?.animaStage)
      : undefined;
  const animaStats = animaOptions[anima];
  const gear = fixedEquipment.get(character.actor.id);
  if (!gear)
    throw new Error(`${character.actor.name}の装備データがありません。`);
  const actor = equipActor(character.actor, [
    maxAscensionStats,
    ...(character.starBlessings ? [character.starBlessings] : []),
    ...(characterStage >= 3 ? [tuningStats[3]] : []),
    ...(characterStage >= 5 ? [tuningStats[5]] : []),
    ...(member.hasFavorability === false ? [] : [maxFavorabilityStats]),
    ...gear.stats,
    { bonuses: equipmentOptions[equipment].bonus },
    {
      baseAttack: animaStats.attack,
      baseDefense: animaStats.defense,
      baseHp: animaStats.hp,
      breakValue: animaStats.breakValue,
      defenseRate: animaStats.defenseRate,
      hpRate: animaStats.hpRate,
      bonuses: animaStats.bonus,
    },
    maxKiboBondStats,
  ]);
  return {
    anima,
    animaStage: animaStage ?? defaultAnimaStage(anima),
    equipment,
    equipmentAffixes: gear.affixes,
    character: { ...character, actor },
    characterStage,
    isMain,
    actionGuide: member.actionGuide,
    kibo: equipKibo(kiboId, actor),
  };
}

const memberPresets: readonly PresetMember[] = [
  {
    character: tushanXiaoyu,
    rarity: 5,
    tuningStats: {
      3: {
        baseExStrength: 50,
        bonuses: { damageBonus: 0.03 },
        elementBonuses: { wind: 0.08 },
      },
      5: {
        baseExStrength: 50,
        bonuses: { exCriticalRate: 0.05 },
        elementBonuses: { light: 0.08 },
      },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "縁結び前はチャージ攻撃で縁結び値をため、風の刻印を補うなら通常攻撃を5段目まで当てる。星響・星極からは特殊チャージ攻撃へ。縁結び中の星響待ちは、風の刻印がなければ強化チャージ攻撃、あれば長押しで通常攻撃3段から強化特殊チャージ攻撃へ。6凸では縁結び値が60以上、風の刻印が2つ以上なら縁結び前でも星響からつなぐ。",
    },
    kibo: "morphore",
    anima: "花ノ舞",
    equipment: "大空の調べ",
  },
  {
    character: metsa,
    rarity: 5,
    tuningStats: {
      3: { baseHp: 800, bonuses: { chargeRecovery: 0.05 } },
      5: { baseHp: 800 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "風の刻印を補うときや木・風属性の強化をかけ直すときは、疾る若葉が使える間に出場する。疾る若葉のあとにチャージ攻撃で種を回収し、1凸以降は茨が2スタックになるよう重ねる。星極を使う場合は、2凸以降なら疾る若葉から星極、短縮チャージ攻撃の順につなぐ。1凸までは星極から始める。",
    },
    kibo: "froglemi",
    anima: "新生",
    equipment: "慈悲の光",
  },
  {
    character: maple,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "刻印供給",
      summary:
        "光の刻印を補うなら、キラキラ旋風が使えるときに出場する。星極からキラキラ旋風の2段目までつなぎ、星極が使えなければチャージ攻撃から始める。",
    },
    kibo: "mofline",
    anima: "未来のスター",
    equipment: "破陣の勇志",
  },
  {
    character: lanXiangzi,
    rarity: 5,
    tuningStats: {
      3: {
        baseAttack: 50,
        bonuses: { chargeRecovery: 0.05 },
        elementBonuses: { ice: 0.08 },
      },
      5: { baseHp: 800, elementBonuses: { ice: 0.08 } },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "木棺が切れたら幽寒柩で召喚し、星極で第三形態まで強化する。星極が使えないとき、4凸以降で護影の札が使えるなら退場星閃で第三形態にする。通常攻撃4段目でも形態を進められる。",
    },
    kibo: "black-white-wuan",
    anima: "千朔の夢",
    equipment: "破陣の勇志",
  },
  {
    character: rubina,
    rarity: 5,
    tuningStats: {
      3: {
        baseAttack: 50,
        bonuses: { criticalDamageBonus: 0.08 },
        elementBonuses: { fire: 0.08 },
      },
      5: {
        baseAttack: 50,
        bonuses: { defensePenetration: 0.04, damageBonus: 0.03 },
      },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "弾が続くうちは強化通常攻撃を12段目まで。1凸以降は刻印消費から15秒以内に始める連撃を7段目からつなぐ。弾切れで星響・星極も使えないなら、雷の刻印を用意して登場星閃で補給する。再登場できない間はチャージ攻撃で1発補給できる。",
    },
    kibo: "dragblaze",
    anima: "月下の秘儀",
    equipment: "秘刃の破勢",
  },
  {
    character: hanYouyou,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "花照る夜からチャージ攻撃を2段つないで焔火を起爆し、支援効果を更新する。6凸で沐星雨が使えるなら、焔火が残っているうちに当てる。退場星閃でも火の刻印を補える。",
    },
    kibo: "dream-nine-tail",
    anima: "暴走機関鳶",
    equipment: "破陣の勇志",
  },
  {
    character: mitty,
    rarity: 4,
    isMain: false,
    actionGuide: {
      label: "刻印供給",
      summary:
        "迅風の矢と退場星閃で雷の刻印が足りるなら主力に交代する。足りなければ雷電の強撃を使い、使えないときは蓄電中のフルチャージで補う。4凸以降は雷電の強撃から短縮フルチャージにつなぐ。",
    },
    kibo: "lulunefi",
    anima: "飛行訓練",
    equipment: "破陣の勇志",
  },
  {
    character: shalle,
    rarity: 5,
    tuningStats: {
      3: {
        baseAttack: 50,
        bonuses: { criticalRate: 0.04 },
        elementBonuses: { light: 0.08 },
      },
      5: { baseAttack: 50, bonuses: { criticalDamageBonus: 0.08 } },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "水か光の刻印が2つ以上ある状態で、旋光や永世の槍からチャージ攻撃の第二形態へ。合間は通常攻撃5・6段目で勇毅と水の刻印を補う。ブレイクが近ければ永世の槍を温存する。",
    },
    kibo: "amaltheia",
    anima: "夜に羽ばたく想い",
    equipment: "秘刃の破勢",
  },
  {
    character: peipei,
    rarity: 5,
    tuningStats: {
      3: { baseAttack: 50, elementBonuses: { earth: 0.08 } },
      5: {
        baseAttack: 50,
        bonuses: { criticalRate: 0.04 },
        elementBonuses: { light: 0.08 },
      },
    },
    isMain: true,
    actionGuide: {
      label: "主力",
      summary:
        "地か光の刻印が2つ以上ある状態で陰陽巡気を使い、強化チャージ攻撃4段へつなぐ。ブレイク中や、戦闘終了までにチャージ4段のあとから星極を当てきれない場合は、ペイペイ大気弾を先に使う。",
    },
    kibo: "giganshaura",
    anima: "修行中",
    equipment: "反復の楽章",
  },
  {
    character: cathbelle,
    rarity: 5,
    tuningStats: {
      3: { baseAttack: 50, breakValue: 50, bonuses: { breakEfficiency: 0.08 } },
      5: { baseAttack: 50, elementBonuses: { lightning: 0.08 } },
    },
    isMain: false,
    actionGuide: {
      label: "体勢削り",
      summary:
        "星響とチャージ攻撃をつなぎ、刻印消費の追い打ちをためる。星極が使えるときは体勢削りとチームの強化に使う。",
    },
    kibo: "lulunefi",
    kiboByMain: {
      shalle: "trango",
      rubina: "dream-nine-tail",
      peipei: "cloneck",
    },
    anima: "徹底掃除！",
    equipment: "鋒砕き",
  },
  {
    character: faridah,
    rarity: 5,
    tuningStats: {
      3: { baseAttack: 50, breakValue: 50, bonuses: { breakEfficiency: 0.08 } },
      5: {
        baseAttack: 50,
        bonuses: { defensePenetration: 0.04 },
        elementBonuses: { wind: 0.08 },
      },
    },
    isMain: false,
    actionGuide: {
      label: "体勢削り",
      summary:
        "星響から追撃をつなぎ、風・雷の刻印を消費して追い打ちをためる。ブレイク中は主力に交代する。",
    },
    kibo: "cloneck",
    anima: "碧き空の下で",
    equipment: "鋒砕き",
  },
  {
    character: abby,
    rarity: 5,
    tuningStats: {
      3: { baseAttack: 50, breakValue: 50, bonuses: { breakEfficiency: 0.08 } },
      5: {
        baseAttack: 50,
        bonuses: { chargeRecovery: 0.05 },
        elementBonuses: { water: 0.08 },
      },
    },
    isMain: false,
    actionGuide: {
      label: "体勢削り",
      summary:
        "星響とチャージ攻撃をつないで体勢を削る。星極が使えるときはブレイク前に使い、敵の被ダメージを増やす。",
    },
    kibo: "black-white-wuan",
    anima: "破壊大王",
    equipment: "隙をつく影",
  },
  {
    character: nono,
    rarity: 4,
    tuningStats: {
      3: { breakValue: 40, bonuses: { breakEfficiency: 0.06 } },
      5: { baseAttack: 40, bonuses: { chargeRecovery: 0.04 } },
    },
    isMain: false,
    actionGuide: {
      label: "体勢削り",
      summary:
        "星響・星極からチャージ攻撃の3段階目につなぎ、地の刻印を消費して体勢を削りながらチームの攻撃力を上げる。",
    },
    kibo: "dream-nine-tail",
    anima: "破壊大王",
    equipment: "鋒砕き",
  },
  {
    character: starborn,
    rarity: 4,
    hasFavorability: false,
    tuningStats: {
      3: { baseAttack: 50, baseDefense: 60, baseHp: 800 },
      5: { baseAttack: 50, baseDefense: 60, baseHp: 800 },
    },
    isMain: false,
    actionGuide: {
      label: "刻印供給",
      summary:
        "チームが直前に獲得した刻印を星響で補う。主力に必要な刻印を獲得してから交代し、星極が使えるときはあわせて使う。",
    },
    kibo: "radiva",
    anima: "星の意志",
    equipment: "破陣の勇志",
  },
  {
    character: luruka,
    rarity: 5,
    tuningStats: {
      3: { baseHp: 800, bonuses: { chargeRecovery: 0.05 } },
      5: { baseDefense: 60, baseHp: 800 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "秘流の源からチャージ攻撃につなぎ、水の刻印を獲得して敵の防御力を下げる。万霊の誓約で勇気のアウラを召喚し、退場後は幽浪の囁きで味方を回復する。",
    },
    kibo: "cloneck",
    anima: "霊の呼び声",
    equipment: "旅路の錬磨",
  },
  {
    character: anais,
    rarity: 4,
    tuningStats: {
      3: { bonuses: { chargeRecovery: 0.04 } },
      5: { baseHp: 600 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "星響と星極で味方を回復し、回復を条件とする装備の効果を維持する。交代時にも味方を支援する。",
    },
    kibo: "gayaku",
    anima: "痛くな～い♪",
    equipment: "慈悲の光",
  },
  {
    character: katalua,
    rarity: 4,
    tuningStats: {
      3: { baseDefense: 50, bonuses: { chargeRecovery: 0.04 } },
      5: { baseDefense: 50, baseHp: 600 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "チャージ攻撃か角曲がりの意志でシールドを張り、隠れ身の猛攻で敵の被ダメージを増やす。退場時の不屈の信念で操作キャラクターの攻撃力を補う。",
    },
    kibo: "karabird",
    anima: "かわいい木登り",
    equipment: "旅路の錬磨",
  },
  {
    character: pengpeng,
    rarity: 4,
    tuningStats: {
      3: fourStarTuningStats[3],
      5: { ...fourStarTuningStats[5], baseDefense: 50 },
    },
    isMain: false,
    actionGuide: {
      label: "バフ維持",
      summary:
        "通常攻撃4段目でチャージ攻撃の強化を重ね、派生チャージ攻撃から蛟龍戯珠へ。星極がたまっていれば猛虎撲食を使い、星閃で地の刻印を補う。",
    },
    kibo: "black-white-wuan",
    anima: "カンフーの極意",
    equipment: "破陣の勇志",
  },
];

function kiboForMain(member: PresetMember, mainId = ""): KiboId {
  return member.kiboByMain?.[mainId] ?? member.kibo;
}

export function defaultKiboFor(
  memberId: string,
  mainId: string,
): KiboId | undefined {
  const member = memberPresets.find(
    ({ character }) => character.actor.id === memberId,
  );
  return member && kiboForMain(member, mainId);
}

export const availableMembers = memberPresets.map((member) =>
  equip(member, undefined, memberPresets[0].character.actor.id),
);

export const battleDurations = [60 * second, 240 * second] as const;

export const preset = {
  enemy: {
    level: 100,
    defense: 1_000,
    stance: {
      max: 20_000,
      breakDuration: 11 * second,
      breakEndDuration: second,
      damageMultiplier: 1.5,
      recoveryDelay: 60 * second,
      recoveryPerSecond: 1_000,
      jointAttackPoints: [0.7, 0.275],
    },
  },
  duration: battleDurations[0],
  windCharge: { held: 0.004, consumed: 0.3 },
  members: availableMembers.slice(0, 3),
} satisfies Scenario;

export function scenarioWithParty(
  ids: readonly [main: string, firstSupport: string, secondSupport: string],
  loadouts: readonly Partial<Loadout>[] = [],
): Scenario {
  return {
    ...preset,
    members: ids.map((id, index) => {
      const isMain = index === 0;
      const member = memberPresets.find(
        (candidate) =>
          candidate.character.actor.id === id && candidate.isMain === isMain,
      );
      if (!member)
        throw new Error(
          `${isMain ? "主力" : "サポート"}キャラクターを選んでください。`,
        );
      return equip(member, loadouts[index], ids[0]);
    }),
  };
}
