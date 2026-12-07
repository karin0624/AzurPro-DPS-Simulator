# ルルカ

## 判定に関わる仕様

- 星響スキル「秘流の源」からチャージ攻撃をつなぎ、水の刻印を得て敵の防御力を下げる。星極スキル「万霊の誓約」の刻印消費と、退場時の星閃スキル「幽浪の囁き」の周期効果を、それぞれ成立時に計上する。退場後の回復判定にも「慈悲の光」の発動を適用する。 [日本語のスキル・装備説明](https://game8.jp/azurpromilia/846246)・[正式版の判定データ](https://promilia.wiki/content/v2/details/hero/108002.json.gz)
- 回復を担当する編成では「慈悲の光」を使い、アニスと組む比較表の例では「旅路の錬磨」を使う。 [日本語のセット効果](https://game8.jp/azurpromilia/847918)・[編成比較表](https://github.com/karin0624/AzurPro-DPS-Simulator/issues/13)

## 根拠・近似

- 「万霊の誓約」で召喚した勇気のアウラの行動間隔は推定値。次の行動と並行して命中を計上する。 [正式版の判定データ](https://promilia.wiki/content/v2/details/hero/108002.json.gz)
- 「万霊の誓約」では、公開実戦の演出前後の制限時間から確認できた下限の1.76秒を計測から除く。同じ実戦では夢華の九尾の特殊スキルから「秘流の源」までの間隔が約0.10〜0.20秒だった。 [制限時間と支援行動の実戦](https://www.bilibili.com/video/BV1JfCgzREt8/?t=49)

[共通の計算仕様と編成比較](../simulation.md)・[行動と判定の実装](../../src/simulation/characters/luruka.ts)
