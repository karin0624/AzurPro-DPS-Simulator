# ルビーナ

## 判定に関わる仕様

- 強化通常攻撃は、12段目か弾切れまでつなぐ。星響スキル「芸術の舞曲」は火、登場時の星閃スキル「刹那の灼熱」は雷の刻印を消費して弾薬を補給する。刻印獲得のクールタイム中もチャージ攻撃で1発補給できる。 [日本語のスキル説明](https://game8.jp/azurpromilia/846249)・[無凸の連撃と弾薬管理](https://tlnd.cc/blog/ja/azure-promilia/ruby)
- 星極スキル「封印解除！」は火・雷の刻印を各1つまで消費し、消費数に応じて無限弾薬の時間を延ばす。雷が1つのときは、「刹那の灼熱」と星極スキルのどちらの命中が先かで、星極スキルに使える雷の刻印が変わる。 [中国正式版の判定データ](https://promilia.wiki/content/v2/details/hero/103002.json.gz)・[無凸の連撃と弾薬管理](https://tlnd.cc/blog/ja/azure-promilia/ruby)
- 「秘刃の破勢」は会心のたびに効果が貯まる。期待値計算では、通常ダメージと直接EXダメージの命中時に、その命中の会心率に応じて蓄積する近似を使う。 [日本語のセット効果](https://game8.jp/azurpromilia/847924)

- 強化通常攻撃の連撃中は出場を維持し、区切りで使用できる星極を優先する。火の刻印を確保でき、星響で補弾できる場合は、出場を維持して補弾し、次の強化通常攻撃につなぐ。 [補弾して二巡する手順](https://www.bilibili.com/video/BV1gBCgzgECG/?t=391)

## 根拠・近似

- 強化通常攻撃1巡は12段・42ヒット。通常射撃の一部の命中時刻は推定している。 [日本語のスキル説明](https://game8.jp/azurpromilia/846249)・[正式版の判定データ](https://promilia.wiki/content/v2/details/hero/103002.json.gz)
- 「封印解除！」の演出前後では、戦闘時計が同じ残り秒数を少なくとも2.90秒表示する。秒単位の表示では見えない最大1秒を引き、1.90秒を計測から除く。 [演出前後の時計](https://www.bilibili.com/video/BV1GLkUz1Ej1/?t=26)

[共通の計算仕様](../simulation.md)・[行動と判定の実装](../../src/simulation/characters/rubina.ts)
