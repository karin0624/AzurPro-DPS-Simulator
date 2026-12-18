import { actorKey } from "./characters/identity.ts";
import type { Combat } from "./combat.ts";
import { evenHits, frameHits, intervalHits, withFirstHit } from "./hits.ts";
import { framesPerSecond, second } from "./timing.ts";
import {
  type Action,
  type Actor,
  type DamageElement,
  type Effect,
  type Hit,
  type Kibo,
  partyTarget,
} from "./types.ts";

export function damageOverTime(
  name: string,
  duration: number,
  tick: (combat: Combat, actor: Actor, stacks: number) => void,
  maxStacks = 1,
  onEnd?: Effect,
): Effect {
  return (combat, actor) => {
    const key = `${actorKey(actor)}/${name}`;
    const remaining = combat.resource(key) - combat.time;
    combat.setResource(key, combat.time + duration * second);
    combat.applyDamageOverTime(duration);
    const stackKey = `${key}/stacks`;
    combat.setResource(
      stackKey,
      Math.min(maxStacks, (remaining > 0 ? combat.resource(stackKey) : 0) + 1),
    );
    const pending = `${key}/pending`;
    if (combat.resource(pending)) return;
    combat.setResource(pending, 1);
    const applyTick = (combat: Combat) => {
      const remaining = combat.resource(key) - combat.time;
      tick(combat, actor, combat.resource(stackKey));
      if (remaining >= second) combat.schedule(1, applyTick);
      else {
        combat.setResource(pending, 0);
        onEnd?.(combat, actor);
      }
    };
    combat.schedule(1, applyTick);
  };
}

const poison = damageOverTime(
  "毒",
  30,
  (combat, actor, stacks) => combat.fixedDamage(actor, 0.004 * stacks, "毒"),
  9,
);

const applyDarkNebula: Effect = (combat) => {
  combat.buff({
    id: "暗黒星雲",
    target: partyTarget,
    elements: ["dark"],
    duration: 12,
    maxStacks: 10,
    bonuses: { elementDamageTaken: 0.016 },
  });
};

/** @see [Timing assumptions](../../docs/specs/mechanics.md#入力と着弾) */
function contactHits(
  element: DamageElement,
  count: number,
  multiplier: number,
  breakMultiplier?: number,
) {
  return intervalHits(element, 0.5, 0, count, multiplier, 0, breakMultiplier);
}

/** @see [Single-target hit estimates](../../docs/specs/mechanics.md#キボの散らばる攻撃) */
export function spreadHits(hits: Hit[]) {
  // TODO: Measure single-target overlap for each unverified spread pattern.
  return hits.filter((_, index) => index % 3 === 1);
}

/** @see [Moving attacks](../../docs/specs/mechanics.md#キボの移動する攻撃) */
function passingHits(hits: Hit[]) {
  // TODO: Verify contact counts per pass for each moving attack.
  return hits.slice(0, 2);
}

export const holyFeatherHits = spreadHits(contactHits("wind", 9, 7.556, 0.323));

function windowHits(
  element: DamageElement,
  firstFrame: number,
  lastFrame: number,
  count: number,
  multiplier: number,
  breakMultiplier?: number,
) {
  return evenHits(
    element,
    firstFrame / framesPerSecond,
    lastFrame / framesPerSecond,
    count,
    multiplier,
    0,
    breakMultiplier,
  );
}

function skill(name: string, cooldown: number, hits?: Action["hits"]): Action {
  return { id: name, name, category: "スキル", cooldown, hits };
}

export const normalSkills: readonly Action[] = [
  skill("ファイアボール連射", 1, contactHits("fire", 2, 0.219, 0.009)),
  skill("飛散する火球", 10, [
    ...contactHits("fire", 1, 0.21, 0.007),
    ...contactHits("fire", 2, 0.262, 0.009),
    ...contactHits("fire", 1, 0.315, 0.01),
  ]),
  skill("火炎の突撃", 3, frameHits("fire", [40], 0.787, 0, 0.052)),
  skill("烈火爆発", 10, [
    ...frameHits("fire", [46, 50], 0.21, 0, 0.007),
    ...frameHits("fire", [54, 58], 0.315, 0, 0.01),
  ]),
  skill("メテオバースト", 26, [
    ...spreadHits(contactHits("fire", 5, 0.489, 0.014)),
    ...spreadHits(contactHits("fire", 5, 0.612, 0.017)),
    ...spreadHits(contactHits("fire", 5, 0.734, 0.021)),
  ]),
  skill("火柱噴射", 4, contactHits("fire", 1, 0.437, 0.017)),
  skill("火柱崩壊", 17, [
    ...contactHits("fire", 1, 0.341, 0.01),
    ...spreadHits(contactHits("fire", 4, 0.341, 0.01)),
  ]),
  skill("火炎掃射", 4, frameHits("fire", [40, 43], 0.036, 0, 0.001)),
  skill("集束レーザー", 17, windowHits("fire", 56, 141, 3, 0.568, 0.017)),
  skill("火球崩壊", 1, [
    ...contactHits("fire", 2, 0.315, 0.01),
    ...contactHits("fire", 4, 0.21, 0.007),
  ]),
  skill("メテオスマッシュ", 6, contactHits("fire", 1, 1.049, 0.035)),
  skill("連射水弾", 4, contactHits("water", 3, 0.146, 0.006)),
  skill("水爆弾", 10, contactHits("water", 1, 1.049, 0.035)),
  skill("水弾発射", 17, [
    ...contactHits("water", 1, 0.341, 0.01),
    ...contactHits("water", 1, 1.363, 0.042),
  ]),
  skill("水弾速射", 10, contactHits("water", 6, 0.175, 0.006)),
  skill("水弾の奔流", 17, [
    ...contactHits("water", 16, 0.085, 0.003),
    ...contactHits("water", 1, 0.341, 0.01),
  ]),
  skill("淵流の洗礼", 17, windowHits("water", 67, 223, 4, 0.307, 0.013)),
  skill("バブル", 4, contactHits("water", 3, 0.089, 0.006)),
  skill("バブル爆雷", 10, contactHits("water", 1, 0.144, 0.012)),
  skill("バブル雷陣", 17, contactHits("water", 1, 0.117, 0.009)),
  skill("治癒バブル", 10),
  skill("水弾噴射", 1, contactHits("water", 6, 0.175, 0.006)),
  skill("連発バブル", 6, contactHits("water", 6, 0.106, 0.006)),
  skill("氷柱連射", 8, contactHits("ice", 14, 0.35, 0.014)),
  skill("氷刃斬り", 3, frameHits("ice", [40, 44, 48], 0.262, 0, 0.017)),
  skill("3連氷柱", 3, contactHits("ice", 3, 0.146, 0.006)),
  skill("爆裂氷槍", 16, [
    ...contactHits("ice", 1, 0.256, 0.008),
    ...contactHits("ice", 6, 0.17, 0.005),
    ...contactHits("ice", 1, 0.426, 0.013),
  ]),
  skill("雪玉跳飛", 16, [
    ...contactHits("ice", 1, 0.852, 0.026),
    ...contactHits("ice", 3, 0.122, 0.004),
  ]),
  skill("大雪玉", 8, contactHits("ice", 1, 0.839, 0.028)),
  skill("氷棘の一撃", 16, [
    ...spreadHits(windowHits("ice", 50, 88, 3, 0.227, 0.007)),
    ...frameHits("ice", [91], 1.023, 0, 0.031),
  ]),
  skill("凍結レーザー", 16, windowHits("ice", 50, 145, 6, 0.426, 0.013)),
  skill("急速冷凍レーザー", 24, [
    ...windowHits("ice", 60, 140, 5, 0.367, 0.01),
    ...contactHits("ice", 6, 0.218, 0.006),
  ]),
  skill("氷柱トラップ", 8, spreadHits(contactHits("ice", 3, 0.524, 0.017))),
  // TODO: Check how the twelve icicles map to the eight damage instances.
  skill("氷柱の雨", 16, [
    ...contactHits("ice", 4, 0.341, 0.01),
    ...contactHits("ice", 4, 0.227, 0.007),
  ]),
  skill("氷晶連錐", 1, contactHits("ice", 3, 0.105, 0.003)),
  skill("氷柱連束", 6, [
    ...contactHits("ice", 3, 0.284, 0.009),
    ...contactHits("ice", 9, 0.095, 0.003),
  ]),
  skill("風刃", 5, contactHits("wind", 1, 0.874, 0.087)),
  skill("烈風斬り", 3, frameHits("wind", [45, 49, 53], 0.262, 0, 0.017)),
  skill("烈風の突撃", 8, windowHits("wind", 80, 106, 3, 1.165, 0.046)),
  skill("そよ風弾", 1, contactHits("wind", 3, 0.058, 0.006)),
  /** @see [Moving attacks](../../docs/specs/mechanics.md#キボの移動する攻撃) */
  // TODO: Verify whether the moving tornado stays in range for a second tick.
  skill("旋風", 10, intervalHits("wind", 1, 1, 1, 0.35, 0, 0.012)),
  skill("気旋", 4, contactHits("wind", 1, 0.146, 0.006)),
  skill("風柱連発", 17, contactHits("wind", 6, 0.095, 0.003)),
  skill("ダブル螺旋風弾", 1, contactHits("wind", 8, 0.105, 0.003)),
  skill("トリプル螺旋風弾", 1, contactHits("wind", 9, 0.151, 0.005)),
  skill("風弾の散弾", 6, spreadHits(contactHits("wind", 3, 0.109, 0.004))),
  skill("移動風刃", 4, contactHits("wind", 1, 0.437, 0.017)),
  skill("多重風刃", 17, [
    ...contactHits("wind", 1, 0.17, 0.005),
    ...contactHits("wind", 1, 0.256, 0.008),
    ...contactHits("wind", 1, 0.341, 0.01),
    ...contactHits("wind", 1, 0.426, 0.013),
    ...contactHits("wind", 2, 0.511, 0.016),
  ]),
  skill("ウィンドドリル", 4, contactHits("wind", 1, 0.437, 0.017)),
  skill(
    "種の弾雨",
    17,
    spreadHits(windowHits("wood", 58, 165, 16, 0.107, 0.003)),
  ),
  skill("種ブラスト", 10, [
    ...contactHits("wood", 1, 0.315, 0.01),
    ...contactHits("wood", 1, 0.122, 0.004),
  ]),
  skill("3連葉刃", 4, contactHits("wood", 3, 0.146, 0.006)),
  skill("葉刃速射", 17, contactHits("wood", 1, 0.155, 0.005)),
  skill("茨の包囲", 17, contactHits("wood", 3, 0.568, 0.017)),
  skill("浮遊連弾", 1, contactHits("wood", 5, 0.039, 0.001)),
  skill("開花の三連弾", 6, contactHits("wood", 3, 0.087, 0.003)),
  skill("エネルギー弾", 4, contactHits("wood", 3, 0.437, 0.017)),
  skill("連射エネルギー弾", 10, contactHits("wood", 6, 0.175)),
  skill("石穿の斬撃", 5, frameHits("earth", [35, 40, 45], 0.262, 0, 0.017)),
  skill("ロックロール", 5, frameHits("earth", [45], 0.787, 0, 0.052)),
  skill("地裂の岩突", 8, frameHits("earth", [55], 3.496, 0, 0.139)),
  skill("落石の雨", 10, contactHits("earth", 3, 0.35, 0.012)),
  skill("多重岩柱", 10, contactHits("earth", 3, 0.35, 0.012)),
  skill("投石", 4, contactHits("earth", 1, 0.437, 0.017)),
  skill("岩板叩きつけ", 4, contactHits("earth", 1, 0.437, 0.017)),
  skill("岩板挟撃", 10, contactHits("earth", 1, 1.049)),
  skill("岩板連撃", 17, [
    ...contactHits("earth", 2, 0.511, 0.016),
    ...contactHits("earth", 1, 0.682, 0.021),
  ]),
  skill("怒雷の閃撃", 3, frameHits("lightning", [50], 0.787, 0, 0.052)),
  // TODO: Measure contact ticks and explosion overlap separately for both sizes.
  skill("増殖雷弾", 26, [
    ...contactHits("lightning", 2, 0.14, 0.004),
    ...contactHits("lightning", 2, 0.184, 0.005),
  ]),
  skill("電撃", 4, contactHits("lightning", 5, 0.087, 0.003)),
  skill("三重雷光", 10, contactHits("lightning", 2, 0.524, 0.017)),
  skill(
    "雷光なぎ払い",
    17,
    passingHits(windowHits("lightning", 50, 139, 4, 0.426, 0.013)),
  ),
  skill("3連落雷", 10, contactHits("lightning", 2, 0.524, 0.017)),
  skill("雷槍", 4, [
    ...contactHits("lightning", 2, 0.131, 0.005),
    ...contactHits("lightning", 3, 0.058, 0.002),
  ]),
  skill("射電の雷槍", 14, [
    ...contactHits("lightning", 2, 0.105, 0.003),
    ...intervalHits("lightning", 1, 1, 6, 0.141),
  ]),
  // TODO: Check the small orbs in each wave and large orb ticks on cast six.
  skill("雷球輪射", 1, contactHits("lightning", 8, 0.117, 0.004)),
  skill(
    "稲妻の群れ",
    6,
    frameHits("lightning", [9, 18, 27, 36, 45, 54, 63, 72], 0.288, 0, 0.008),
  ),
  skill("輝光乱射", 8, contactHits("light", 7, 0.499, 0.02)),
  skill("光体追撃", 4, contactHits("light", 1, 0.437, 0.017)),
  skill("天輝レーザー", 10, contactHits("light", 1, 1.049, 0.035)),
  skill("天輝の光雨", 17, contactHits("light", 18, 0.095, 0.003)),
  skill("レーザー連射", 17, windowHits("light", 45, 135, 11, 0.155, 0.005)),
  skill("ダークショット", 18, contactHits("dark", 1, 1.704, 0.052)),
  skill("幽火の玉", 3, contactHits("dark", 2, 0.044, 0.002)),
  skill("幽火爆発", 16, [
    ...frameHits("dark", [53], 0.17, 0, 0.005),
    ...contactHits("dark", 1, 0.071, 0.002),
  ]),
  skill("暗星の崩壊", 1, contactHits("dark", 4, 0.341, 0.01)),
  skill("暗黒レーザー", 30, contactHits("dark", 4, 0.426, 0.013)),
  skill("ダークバウンサー", 8, contactHits("dark", 1, 1.049, 0.035)),
];
function special(
  name: string,
  cooldown: number,
  hits?: Action["hits"],
  grantsMarks?: Action["grantsMarks"],
): Action {
  return {
    id: "special",
    name,
    category: "特殊スキル",
    cooldown,
    hits,
    grantsMarks,
  };
}

function mailSharkSpecial() {
  const firstHits = windowHits("water", 110, 119, 2, 5.429, 0.215);
  const followUpHits = (element: "water" | "fire") =>
    passingHits(windowHits(element, 157, 186, 6, 2.715, 0.108));
  const waterHits = [...firstHits, ...followUpHits("water")];
  const fireHits = [...firstHits, ...followUpHits("fire")];
  return special(
    "メイルジャークの潜行",
    16,
    (combat) => (combat.battleTime >= 40 * second ? fireHits : waterHits),
    { water: 1 },
  );
}

type BattleSkills = {
  special: Action;
  skills: readonly string[];
  jointAttack: NonNullable<Kibo["jointAttack"]>;
  sharedCooldown: boolean;
};
function battleSkills(
  special: Action,
  skills: readonly string[],
  name: string,
  element: DamageElement,
  sharedCooldown: boolean,
): BattleSkills {
  return {
    special,
    skills,
    jointAttack: {
      name,
      hit: { element, multiplier: 6.529, breakMultiplier: 0.1 },
    },
    sharedCooldown,
  };
}

export const battleSkillsByGameId: Record<string, BattleSkills> = {
  "500001": battleSkills(
    special(
      "瞬風の刃",
      18,
      frameHits(
        "wind",
        [
          30, 30, 30, 60, 60, 60, 90, 90, 90, 120, 120, 120, 150, 150, 150, 180,
          180, 180,
        ],
        1.163,
        0,
        0.058,
      ),
    ),
    ["風刃", "烈風の突撃"],
    "シュネルフの噛みつき",
    "wind",
    true,
  ),
  "500004": battleSkills(
    special("潮汐の波紋", 24, undefined, { water: 1 }),
    ["連発バブル", "水弾噴射"],
    "タイダレストの水球",
    "water",
    false,
  ),
  "500007": battleSkills(
    special("灼熱の炎環", 18, windowHits("fire", 20, 70, 9, 6.185, 0.404)),
    ["火球崩壊", "メテオスマッシュ"],
    "イグネストの火球",
    "fire",
    false,
  ),
  "500022": battleSkills(
    special(
      "フロストブレード",
      18,
      frameHits("ice", [30, 35, 40], 7.682, 0, 0.404),
    ),
    ["氷刃斬り", "氷柱の雨"],
    "フィンヴォルフの斬撃",
    "ice",
    true,
  ),
  "500024": battleSkills(
    special(
      "葉ばたき乱舞",
      18,
      frameHits("wood", [48, 52, 57], 2.431, 0, 0.404),
      { wood: 1 },
    ),
    ["種バースト", "エネルギー弾"],
    "キャバードの突撃",
    "wood",
    true,
  ),
  "500026": battleSkills(
    special("碧霊の奔流", 24, [
      ...frameHits("water", [56, 130, 135, 141, 148, 153, 158], 2.51, 0, 0.115),
      ...frameHits("water", [78, 81, 84, 87, 90], 3.514, 0, 0.162),
    ]),
    ["水柱連環", "水弾速射"],
    "アズドラーンの尻尾なぎ払い",
    "water",
    true,
  ),
  "500035": battleSkills(
    special("癒しの守り", 24),
    ["エネルギー弾", "種バースト"],
    "カメレウスの砕撃",
    "wood",
    true,
  ),
  "500039": battleSkills(
    special("爆炎の踏破", 18, contactHits("fire", 5, 4.322, 0.242)),
    ["飛散する火球", "火炎の突撃"],
    "ブレイオスの突進",
    "fire",
    true,
  ),
  "500048": battleSkills(
    special("ツルネフィの残響", 24),
    ["開花の三連弾", "浮遊連弾"],
    "ツルネフィの突撃",
    "wood",
    false,
  ),
  "500053": battleSkills(
    special(
      "山穿の猛撃",
      18,
      frameHits("earth", [15, 27, 36, 44], 5.227, 0, 0.303),
    ),
    ["岩板叩きつけ", "岩柱陣列"],
    "グランザロスの重撃",
    "earth",
    true,
  ),
  "500056": battleSkills(
    special("疾風の聖羽", 24, [
      ...holyFeatherHits,
      ...contactHits("wind", holyFeatherHits.length * 3, 1.679, 0.072),
    ]),
    ["旋風陣列", "移動風刃"],
    "風翼の猛撃",
    "wind",
    true,
  ),
  "500058": battleSkills(
    special("焔羽の鋭矢", 24, contactHits("fire", 1, 4.654, 0.231)),
    ["爆裂火球", "火炎掃射"],
    "サラマンドの体当たり",
    "fire",
    true,
  ),
  "500065": battleSkills(
    special("烈風の翼刃", 24, frameHits("wind", [25], 29.285, 0, 1.616), {
      wind: 1,
    }),
    ["気旋", "多重風刃"],
    "スカイホークの刺撃",
    "wind",
    true,
  ),
  "500068": battleSkills(
    special("バーストフロー", 24, [
      ...spreadHits(
        frameHits("water", [20, 20, 28, 28, 36, 36, 44, 44], 2.715, 0, 0.135),
      ),
      ...frameHits("water", [60, 66, 71, 77], 2.715, 0, 0.135),
      ...frameHits("water", [101], 6.515, 0, 0.323),
      ...frameHits("water", [109, 118, 127], 3.258, 0, 0.162),
    ]),
    ["淵流の洗礼", "バブル"],
    "スターテール",
    "water",
    true,
  ),
  "500070": battleSkills(
    special(
      "雷嵐の旋風",
      24,
      [
        ...windowHits("lightning", 29, 63, 6, 2.44, 0.108),
        ...windowHits("lightning", 119, 141, 4, 3.661, 0.162),
        ...frameHits("lightning", [144], 7.321, 0, 0.323),
      ],
      { lightning: 1 },
    ),
    ["雷槍", "増殖雷弾"],
    "エレキカッターの衝撃",
    "lightning",
    true,
  ),
  "500072": battleSkills(
    special("フロストダッシュ", 18, [
      ...frameHits("ice", [27, 30, 33, 43], 1.044, 0, 0.151),
      ...frameHits("ice", [68, 68, 68], 1.393, 0, 0.202),
    ]),
    ["氷柱連射", "凍結レーザー"],
    "ウルの斬撃",
    "ice",
    true,
  ),
  "500081": battleSkills(
    special("雪の律動", 24, contactHits("ice", 7, 1.154, 0.231), { ice: 1 }),
    ["大雪玉", "爆裂氷槍"],
    "シャルビットの刺撃",
    "ice",
    true,
  ),
  "500082": battleSkills(
    special("雷冠の力", 24, [
      ...frameHits("lightning", [45, 54, 57], 5.321, 0, 0.215),
      ...contactHits("lightning", 1, 7.981, 0.323),
    ]),
    ["サンダーストーム", "三重雷光"],
    "雷冠の突撃",
    "lightning",
    true,
  ),
  "500085": battleSkills(
    special("灼熱の隕星", 18, [
      ...frameHits("fire", [55, 60, 65], 2.788, 0, 0.162),
      ...frameHits(
        "fire",
        [125, 185, 245, 305, 365, 425, 485, 545, 605, 665],
        1.394,
        0,
        0.081,
      ),
    ]),
    ["火柱崩壊", "多重岩柱"],
    "マグマロスの体当たり",
    "fire",
    true,
  ),
  "500093": battleSkills(
    special("緊急回復", 24),
    ["天輝レーザー", "光体追撃"],
    "メロウミーの体当たり",
    "light",
    true,
  ),
  "500096": battleSkills(
    special("毒球の舌", 18, windowHits("dark", 20, 187, 10, 1.973, 0.121)),
    ["幽火連射", "ダークバウンサー"],
    "フォローグの猛撃",
    "dark",
    true,
  ),
  "500098": battleSkills(
    special(
      "ストリームアタック",
      18,
      frameHits("water", [19, 19, 19], 1.256, 0, 0.404),
      { water: 1 },
    ),
    ["淵流の洗礼", "水爆弾"],
    "シーロックの重撃",
    "water",
    true,
  ),
  "500116": battleSkills(
    special("霜霊の寒域", 24, frameHits("ice", [21], 31.009, 0, 1.616), {
      ice: 1,
    }),
    ["氷晶連錐", "氷柱連束"],
    "フローゼストの氷撃",
    "ice",
    false,
  ),
  "500118": battleSkills(
    special("星灯りの煌めき", 18, [
      ...contactHits("light", 6, 0.814, 0.04),
      ...contactHits("light", 1, 9.773, 0.485),
    ]),
    ["天輝の光雨", "光体追撃"],
    "スターミィの爪撃",
    "light",
    true,
  ),
  "500120": battleSkills(
    special(
      "ハーチャの突撃",
      24,
      passingHits(windowHits("wind", 18, 76, 7, 4.654, 0.231)),
    ),
    ["烈風斬り", "烈風の突撃"],
    "ハーチャの尻尾攻撃",
    "wind",
    true,
  ),
  "500125": battleSkills(
    special("フルネフィの飛舞", 24),
    ["風弾の散弾", "トリプル螺旋風弾"],
    "フルネフィの突撃",
    "wind",
    false,
  ),
  "500128": battleSkills(
    special("暴嵐の烈風", 24, contactHits("wind", 7, 4.654, 0.231), {
      wind: 1,
    }),
    ["そよ風弾", "風弾の散弾"],
    "テンペストの旋風",
    "wind",
    false,
  ),
  "500131": battleSkills(
    special(
      "大猿のひっかき",
      24,
      [
        ...frameHits("lightning", [28, 32, 36], 2.961, 0, 0.147),
        ...frameHits("lightning", [62, 67], 2.961, 0, 0.147),
        ...frameHits("lightning", [89, 93, 149, 152, 155], 2.961, 0, 0.147),
        ...frameHits("lightning", [140], 2.961, 0, 0.147),
      ],
      { lightning: 1 },
    ),
    ["サンダーストーム", "電撃"],
    "グルマンクの雷爪",
    "lightning",
    true,
  ),
  "500132": battleSkills(
    special(
      "ドゥルの毛まみれ",
      24,
      passingHits(windowHits("earth", 18, 62, 3, 8.144, 0.539)),
    ),
    ["ロックロール"],
    "ドゥルの怒り",
    "earth",
    true,
  ),
  "500137": battleSkills(
    // TODO: Identify the damage instances belonging to each of the two charges.
    special("装甲の突撃", 24, [
      ...withFirstHit(frameHits("earth", [62], 1.547, 0, 0.162), {
        grantsMarks: { earth: 1 },
      }),
      ...frameHits("earth", [126, 130, 134], 1.031, 0, 0.108),
      ...intervalHits("earth", 134 / framesPerSecond, 0, 3, 1.031, 0, 0.108),
      ...intervalHits("earth", 134 / framesPerSecond, 0, 3, 1.547, 0, 0.162),
      ...frameHits("earth", [134], 3.093, 0, 0.323),
    ]),
    ["地裂の岩突", "ロックロール"],
    "ブローモルの体当たり",
    "earth",
    true,
  ),
  "500140": battleSkills(
    special("焔晶爆撃", 24, spreadHits(contactHits("fire", 12, 3.132, 0.269)), {
      fire: 1,
    }),
    ["集束レーザー", "落石の雨"],
    "クリムゾルの突襲",
    "fire",
    true,
  ),
  "500149": battleSkills(
    special("繁茂する蔓", 24, frameHits("wood", [26, 32, 38], 6.308, 0, 0.539)),
    ["開花の三連弾", "浮遊連弾"],
    "バインデストの木球",
    "wood",
    false,
  ),
  "500158": battleSkills(
    special(
      "紅蓮の竜巻",
      24,
      [
        ...passingHits(contactHits("fire", 9, 1.81, 0.808)),
        ...frameHits("fire", [105], 16.288, 0, 0.09),
      ],
      { fire: 1 },
    ),
    ["追尾する火球", "飛散する火球"],
    "スカーレックの激射",
    "fire",
    true,
  ),
  "500175": battleSkills(
    special(
      "驚天の鳴環",
      24,
      windowHits("lightning", 51, 175, 8, 4.472, 0.404),
    ),
    ["雷球輪射"],
    "ヴォルテストの雷撃",
    "lightning",
    false,
  ),
  "500181": battleSkills(
    special(
      "激震の音波",
      18,
      [
        ...frameHits("dark", [121], 0.516, 0, 0.212),
        ...frameHits("dark", [132, 135, 138], 0.516, 0, 0.212),
        ...frameHits("dark", [22, 46, 70, 94], 0.126, 0, 0.052),
        ...frameHits("dark", [34, 58, 82], 0.126, 0, 0.052),
      ],
      { dark: 1 },
    ),
    ["幽火の玉", "暗影爆破"],
    "チェシャバットの影",
    "dark",
    true,
  ),
  "500187": battleSkills(
    special("羽舞の旋撃", 24, [
      ...frameHits(
        "water",
        [58, 61, 66, 69, 75, 78, 85, 88, 91, 94],
        1.757,
        0,
        0.081,
      ),
      ...frameHits("water", [113], 3.514, 0, 0.162),
      ...frameHits("water", [122, 126, 130, 133], 3.514, 0, 0.162),
    ]),
    ["バブル雷陣", "水流激射"],
    "ブルーシィグナの断水刃",
    "water",
    true,
  ),
  "500209": battleSkills(
    special(
      "森の守護者の拘束",
      18,
      windowHits("wood", 28, 44, 2, 0.356, 0.606),
      { wood: 1 },
    ),
    ["茨の包囲", "エネルギー弾"],
    "ファウンディの角突き",
    "wood",
    true,
  ),
  "500212": battleSkills(
    special(
      "爆岩の守護",
      24,
      [
        ...windowHits("fire", 80, 89, 3, 1.945, 0.323),
        ...contactHits("fire", 1, 3.89),
      ],
      { fire: 1 },
    ),
    ["火柱崩壊", "飛散する火球"],
    "フィーロックの重撃",
    "fire",
    true,
  ),
  "500213": battleSkills(
    special("グルルルル", 18, frameHits("dark", [23, 29, 35], 4.933, 0, 0.404)),
    ["暗影連射"],
    "グルルの頭突き",
    "dark",
    true,
  ),
  "500216": battleSkills(
    special("爆破の爪", 24, [
      ...frameHits("fire", [37, 37, 42, 42, 47, 47], 4.343, 0, 0.215),
      ...frameHits("fire", [32], 6.515, 0, 0.323),
    ]),
    ["爆裂火球", "烈火爆発"],
    "レオバーンドの猛撃",
    "fire",
    true,
  ),
  "500220": battleSkills(
    /** @see [Moving attacks](../../docs/specs/mechanics.md#キボの移動する攻撃) */
    special("ネビュラバースト", 18, [
      ...contactHits("dark", 10, 1.546, 0.048),
      // TODO: Measure vortex ticks and explosion range at different distances.
      ...withFirstHit(contactHits("dark", 1, 1.717, 0.054), {
        onHit: applyDarkNebula,
      }),
      ...contactHits("dark", 1, 7.729, 0.242),
    ]),
    ["暗黒レーザー", "暗星の崩壊"],
    "ネビュリオンの砕爪",
    "dark",
    false,
  ),
  "500231": battleSkills(
    special("猪王の猛進撃", 18, [
      ...frameHits("lightning", [23], 4.639, 0, 0.202),
      ...passingHits(windowHits("lightning", 47, 143, 5, 4.639, 0.202)),
    ]),
    ["雷光なぎ払い", "3連落雷"],
    "ラーガの牙",
    "lightning",
    true,
  ),
  "500246": battleSkills(
    special(
      "タウリックの突撃",
      18,
      frameHits("fire", [42, 51, 56, 61, 66, 71], 3.943, 0, 0.202),
    ),
    ["メテオシャワー", "烈火爆発"],
    "タウリックの角突き",
    "fire",
    true,
  ),
  "500249": battleSkills(
    special("オーバーロード放電", 24, [
      ...contactHits("lightning", 8, 1.222, 0.061),
      ...frameHits("lightning", [175], 3.258, 0, 0.162),
      // TODO: Verify how many moving orbs share the listed damage per discharge.
      /** @see [Moving attacks](../../docs/specs/mechanics.md#キボの移動する攻撃) */
      ...[415, 655].flatMap((frame) => {
        const at = frame / framesPerSecond;
        return [
          ...intervalHits("lightning", at, 0, 2, 1.222, 0, 0.061),
          ...intervalHits("lightning", at, 0, 6, 2.443, 0, 0.121),
        ];
      }),
    ]),
    ["稲妻の群れ", "雷球輪射"],
    "フルーフォウスのなぎ払い",
    "lightning",
    false,
  ),
  "500256": battleSkills(
    special("氷牙のなぎ払い", 18, [
      ...frameHits("ice", [22, 25], 1.7, 0, 0.091),
      ...frameHits("ice", [59, 62], 2.267, 0, 0.121),
      ...frameHits("ice", [140, 142], 2.834, 0, 0.151),
      ...frameHits("ice", [231, 239, 247, 255, 263, 271], 1.511, 0, 0.081),
    ]),
    ["氷刃斬り", "氷棘の一撃"],
    "ガルティガーの噛みつき",
    "ice",
    true,
  ),
  "500263": battleSkills(
    special("怒濤の一撃", 24, [
      ...frameHits("water", [48, 81], 5.271, 0, 0.242),
      ...frameHits("water", [133, 139, 145], 3.514, 0, 0.162),
      ...frameHits("water", [236, 242, 248], 4.686, 0, 0.215),
    ]),
    ["水弾の奔流", "バブル雷陣"],
    "マスティーバの水流",
    "water",
    true,
  ),
  "500295": battleSkills(
    mailSharkSpecial(),
    ["水弾発射", "バブル爆雷"],
    "メイルジャークの激流",
    "water",
    true,
  ),
  "500296": battleSkills(
    special("雷霆の疾走", 24, frameHits("lightning", [25], 38.663, 0, 1.616)),
    ["怒雷の閃撃", "サンダーストーム"],
    "雷霆の鋏撃",
    "lightning",
    true,
  ),
  "500306": battleSkills(
    special("旋風乱舞", 30, [
      ...intervalHits("wind", 0.5, 0.2, 28, 0.973, 0, 0.058),
      ...frameHits("wind", [380, 387, 392, 397], 1.703, 0, 0.101),
    ]),
    ["旋風陣列", "連射水弾"],
    "烈尾撃",
    "wind",
    true,
  ),
  "500309": battleSkills(
    special("光耀連撃", 24, [
      ...frameHits("light", [44, 63], 0.412, 0, 0.081),
      /** @see [Timing assumptions](../../docs/specs/mechanics.md#入力と着弾) */
      ...windowHits("light", 63, 268, 40, 0.165, 0.032),
      ...frameHits("light", [268], 0.824, 0, 0.162),
    ]),
    ["光体追撃", "レーザー連射"],
    "閃光の一撃",
    "light",
    true,
  ),
  "500321": battleSkills(
    special("獄炎一閃", 24, [
      ...contactHits("dark", 4, 3.661, 0.162),
      ...frameHits("dark", [24, 29, 34], 2.44, 0, 0.108),
      ...contactHits("dark", 2, 3.661, 0.162),
      ...frameHits("dark", [194], 7.321, 0, 0.323),
    ]),
    ["幽火爆発", "ダークバウンサー"],
    "獄鬼面の爪",
    "dark",
    true,
  ),
  "500355": battleSkills(
    special("暗影の叩き落とし", 24, [
      ...frameHits("dark", [29, 37, 104, 111, 173], 3.788, 0, 0.194),
      ...frameHits("dark", [206, 212, 218], 4.209, 0, 0.215),
    ]),
    ["ダークショット", "暗影連射"],
    "ニィトールの突撃",
    "dark",
    true,
  ),
  "500356": battleSkills(
    special("氷柱ストーム", 24, [
      ...contactHits("ice", 27, 0.905, 0.045),
      ...contactHits("ice", 1, 3.258, 0.162),
      ...contactHits("ice", 1, 4.886, 0.242),
    ]),
    ["氷柱連射", "急速冷凍レーザー"],
    "氷の破片",
    "ice",
    true,
  ),
  "500358": battleSkills(
    special("わた毛の守り", 24),
    ["風柱連発", "3連葉刃"],
    "ホワッポの突撃",
    "wind",
    true,
  ),
  "500360": battleSkills(
    special("暗影の爪撃", 24, [
      ...frameHits("dark", [53, 60, 80, 83, 86, 88], 1.672, 0, 0.135),
      ...frameHits("dark", [156, 206, 213, 215], 2.508, 0, 0.202),
    ]),
    ["暗影の巨力", "風柱連発"],
    "ナイトフォールの打撃",
    "dark",
    true,
  ),
  "500367": battleSkills(
    special("スピークルの舞", 24, undefined, { light: 1 }),
    ["光体連射", "天輝の光雨"],
    "スピークルの攻撃",
    "light",
    true,
  ),
  "500371": battleSkills(
    special("モーキュンの速達", 24),
    ["風弾の散弾", "ダブル螺旋風弾"],
    "モーキュンの一撃",
    "wind",
    false,
  ),
  "500399": battleSkills(
    special("命育む綿花", 24, undefined, { water: 1 }),
    ["水弾発射", "治癒バブル"],
    "クロディーメの体当たり",
    "water",
    true,
  ),
  "500421": battleSkills(
    special("種まきの季節", 30),
    ["種の弾雨", "落石の雨"],
    "グレイターグの重撃",
    "wood",
    true,
  ),
  "500468": battleSkills(
    special("地揺れの重撃", 18, contactHits("earth", 3, 6.508, 0.359)),
    ["落石の雨", "岩板挟撃"],
    "ヘヴィーロの突撃",
    "earth",
    true,
  ),
  "500470": battleSkills(
    special("サイスストーム", 24, [
      ...contactHits("earth", 6, 3.258, 0.162),
      ...frameHits("earth", [180], 6.515, 0, 0.323),
      ...contactHits("earth", 3, 3.258, 0.162),
    ]),
    ["岩柱陣列", "石穿の斬撃"],
    "オータミットの突襲",
    "earth",
    true,
  ),
  "500518": battleSkills(
    // TODO: Check whether seeds aimed at one point and the resulting thorns overlap equally.
    special("荊棘の領域", 24, [
      ...contactHits("wood", 15, 0.438, 0.043),
      ...contactHits("wood", 15, 0.986, 0.097),
    ]),
    ["種の弾雨", "種ブラスト"],
    "フォーリーの重撃",
    "wood",
    true,
  ),
  "500537": battleSkills(
    special("豊穣領域", 24),
    ["輝光乱射", "葉刃速射"],
    "豊穣の力",
    "light",
    true,
  ),
  "500601": battleSkills(
    special(
      "クロスアサルト",
      24,
      [
        ...frameHits("earth", [14, 19], 1.629, 0, 0.081),
        ...frameHits("earth", [28], 3.258, 0, 0.162),
        ...frameHits("earth", [93], 3.258, 0, 0.162),
        ...frameHits("earth", [117], 8.144, 0, 0.404),
        ...frameHits("earth", [122, 125, 128], 2.172, 0, 0.108),
        ...frameHits("earth", [198, 205, 212, 220, 227], 1.629, 0, 0.081),
      ],
      { earth: 1 },
    ),
    ["岩板連撃", "投石"],
    "メーウルフの猛撃",
    "earth",
    true,
  ),
  "500602": battleSkills(
    special("仄暗い霧", 24, [
      ...intervalHits("dark", 0.5, 0.5, 10, 1.525, 0, 0.125).map((hit) => ({
        ...hit,
        onHit: poison,
      })),
      ...frameHits("dark", [181], 2.96, 0, 0.242),
    ]),
    ["幽火連射", "暗影連射"],
    "ミミックの突襲",
    "dark",
    true,
  ),
  "500606": battleSkills(
    special("医療小包", 24),
    ["旋風", "ウィンドドリル"],
    "ホーミーロウの突襲",
    "wind",
    true,
  ),
  "500715": battleSkills(
    // TODO: Check when a stationary target can touch a lingering icicle.
    special("コボルターグの回旋", 24, [
      ...passingHits(windowHits("ice", 32, 83, 4, 2.123, 0.141)),
      ...frameHits("ice", [89], 2.427, 0, 0.162),
      ...contactHits("ice", 1, 2.669, 0.178),
    ]),
    ["氷柱トラップ", "雪玉跳飛"],
    "コボルターグの突撃",
    "ice",
    true,
  ),
  "500748": battleSkills(
    special("仲間を呼ぶ", 24, contactHits("fire", 5, 1.861, 0.129)),
    ["ファイアボール連射"],
    "ハチミツの力",
    "fire",
    false,
  ),
  "500751": battleSkills(
    special("森の守護者の祝福", 18, undefined, { wood: 1 }),
    ["茨の包囲", "連射エネルギー弾"],
    "レイドスの一撃",
    "wood",
    true,
  ),
  "500752": battleSkills(
    special("虹の雨", 24),
    ["水弾発射", "治癒バブル"],
    "カエアの突進",
    "water",
    true,
  ),
  "500755": battleSkills(
    special(
      "もふもふ光線",
      24,
      /** @see [Moving attacks](../../docs/specs/mechanics.md#キボの移動する攻撃) */
      // TODO: Measure how often each side of the rotating beam crosses one target.
      frameHits("light", [16, 16], 8.795, 0, 0.404),
    ),
    ["チャージ耀星", "光耀旋風"],
    "ベルベットボム",
    "light",
    false,
  ),
  "500814": battleSkills(
    special("烈焔滾々", 18, [
      /** @see [Moving attacks](../../docs/specs/mechanics.md#キボの移動する攻撃) */
      ...frameHits("fire", [31, 43, 127, 139], 5.491, 0, 0.202),
      ...frameHits("fire", [239, 239, 239, 239], 4.118, 0, 0.151),
    ]),
    ["メテオバースト", "火柱噴射"],
    "フレイムラーガの突進",
    "fire",
    true,
  ),
  "500816": battleSkills(
    special("暗影の鎌", 24, [
      ...frameHits("dark", [17, 35, 89, 134, 191], 1.253, 0, 0.062),
      ...frameHits("dark", [31, 39, 87, 132, 189], 1.629, 0, 0.081),
      ...frameHits("dark", [45], 3.258, 0, 0.162),
      ...frameHits("dark", [94, 139], 2.443, 0, 0.121),
      ...frameHits("dark", [194], 3.258, 0, 0.162),
      ...frameHits("dark", [200], 0, 0, 0.242),
    ]),
    ["暗影連射", "暗影爆破"],
    "ニートミットの斬撃",
    "dark",
    true,
  ),
  "500820": battleSkills(
    special(
      "ララッポの種",
      30,
      intervalHits("lightning", 4, 4, 5, 7.752, 0, 0),
    ),
    ["3連落雷", "射電の雷槍"],
    "ララッポの打撃",
    "lightning",
    true,
  ),
  "500871": battleSkills(
    special(
      "氷華乱舞",
      24,
      [
        ...contactHits("ice", 1, 5.701, 0.162),
        ...spreadHits(contactHits("ice", 13, 2.631, 0.075)),
        ...contactHits("ice", 1, 17.102, 0.485),
      ],
      { ice: 1 },
    ),
    ["3連氷柱", "凍結レーザー"],
    "極地の吐息",
    "ice",
    true,
  ),
  "500897": battleSkills(
    special("味しみしみ", 18, [
      ...frameHits("wood", [128, 181], 1.661, 0, 0.101),
      ...frameHits("wood", [235], 2.215, 0, 0.135),
    ]),
    ["3連葉刃"],
    "大蒜、大蒜",
    "wood",
    true,
  ),
  "500933": battleSkills(
    special("叡智の鉄拳", 18, [
      ...contactHits("light", 5, 3.665, 0.145),
      ...frameHits("light", [197, 200, 203, 206], 3.054, 0, 0.121),
    ]),
    ["光体連射", "光体追撃"],
    "瞑想の突撃",
    "light",
    true,
  ),
};
battleSkillsByGameId["500298"] = battleSkillsByGameId["500024"];
