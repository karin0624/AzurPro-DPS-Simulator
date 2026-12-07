# ルビーナ

## 判定に関わる仕様

- 強化通常攻撃は、12段目か弾切れまでつなぐ。星響スキル「芸術の舞曲」は火、登場時の星閃スキル「刹那の灼熱」は雷の刻印を消費して弾薬を補給する。刻印獲得のクールタイム中もチャージ攻撃で1発補給できる。 [日本語のスキル説明](https://game8.jp/azurpromilia/846249)・[無凸の連撃と弾薬管理](https://tlnd.cc/blog/ja/azure-promilia/ruby)
- 星極スキル「封印解除！」は火・雷の刻印を各1つまで消費し、消費数に応じて無限弾薬の時間を延ばす。雷が1つのときは、「刹那の灼熱」と星極スキルのどちらの命中が先かで、星極スキルに使える雷の刻印が変わる。 [中国正式版の判定データ](https://promilia.wiki/content/v2/details/hero/103002.json.gz)・[無凸の連撃と弾薬管理](https://tlnd.cc/blog/ja/azure-promilia/ruby)
- 「秘刃の破勢」は会心のたびに効果が貯まる。期待値計算では、通常ダメージと直接EXダメージの命中時に、その命中の会心率に応じて蓄積する近似を使う。 [日本語のセット効果](https://game8.jp/azurpromilia/847924)

## 根拠・近似

- 通常射撃の一部の命中時刻は推定。強化通常攻撃1巡の12段・42ヒットは、日本語の技能説明、中国正式版の判定データ、編成比較の公開内訳を照合した。 [日本語のスキル説明](https://game8.jp/azurpromilia/846249)・[正式版の判定データ](https://promilia.wiki/content/v2/details/hero/103002.json.gz)・[12段の集計](https://www.bilibili.com/video/BV1gBCgzgECG/?t=347)
- 「封印解除！」では、演出前後に戦闘時計が2秒進むまでに動画で3.50〜4.00秒かかった。差の下限である1.50秒を計測から除く。実機映像では交代直後に星極スキルを発動して登場時の星閃スキルを中断する手順も確認されている。 [演出前後の時計](https://www.bilibili.com/video/BV1H9kizcE1x/?t=34)・[星閃スキルを中断する実戦](https://www.bilibili.com/video/BV1B9kazyERY/?t=18)
- 編成比較の直傷1位は、チャージ攻撃で火の刻印をつけ、[ルルカ](luruka.md)と[蘭香子](lan-xiangzi.md)の支援を受けてから、星極スキル、強化通常攻撃1巡目、星響スキル、強化通常攻撃2巡目と進む。参考の23.27秒は編成全体の1巡の集計時間。演出時間の扱いと計測の開始・終了フレームは公開資料から確認できていない。 [参考の手順](https://www.bilibili.com/video/BV1gBCgzgECG/?t=383)・[参考の内訳](https://www.bilibili.com/video/BV1gBCgzgECG/?t=2329)
- 公開実戦の累積コンボダメージや攻略時間は、敵レベル、ブレイク、編成が異なる事例として参照した。 [巨刺凶鳥の戦闘](https://www.bilibili.com/video/BV1CXkBzzECB/?t=160)・[深淵の攻略比較](https://www.bilibili.com/video/BV1BXknz1ER4/)

[共通の計算仕様と編成比較](../simulation.md)・[行動と判定の実装](../../src/simulation/characters/rubina.ts)
