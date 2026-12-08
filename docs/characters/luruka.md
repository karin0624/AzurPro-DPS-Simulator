# ルルカ

## 判定に関わる仕様

- 星響スキル「秘流の源」からチャージ攻撃をつなぎ、水の刻印を得て敵の防御力を下げる。星極スキル「万霊の誓約」の刻印消費と、退場時の星閃スキル「幽浪の囁き」の周期効果を、それぞれ成立時に計上する。退場後の回復判定にも「慈悲の光」の発動を適用する。 [日本語のスキル・装備説明](https://game8.jp/azurpromilia/846246)・[正式版の判定データ](https://promilia.wiki/content/v2/details/hero/108002.json.gz)
- 「知恵のアウラ」と「流水のアウラ」は、次の対象攻撃に効果が届くかを見て更新する。 [共通の支援判定](../simulation.md#行動と計測時間)

## 根拠・近似

- 「万霊の誓約」で召喚した勇気のアウラの行動間隔は推定値。次の行動と並行して命中を計上する。 [正式版の判定データ](https://promilia.wiki/content/v2/details/hero/108002.json.gz)
- 「万霊の誓約」では、演出前後の同じ残り秒数から確認できた下限の2.63秒を計測から除く。夢華の九尾の特殊スキルに続けて「秘流の源」を使う場合は、共通仕様に記載した入力間隔を使う。 [星極の演出と戦闘時計](https://www.bilibili.com/video/BV15rk9zAEbx/?t=8)・[キボ特殊スキルからの支援行動](https://www.bilibili.com/video/BV1JfCgzREt8/?t=49)

[共通の計算仕様](../simulation.md)・[行動と判定の実装](../../src/simulation/characters/luruka.ts)
