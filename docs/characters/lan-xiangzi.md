# 蘭香子

## 判定に関わる仕様

- 星響スキル「幽寒柩」で木棺を召喚し、星極スキル「深窟の幽蘭」、通常攻撃「湮魂」4段目、退場時の星閃スキル「護影の札」による形態の変化を扱う。木棺の周期攻撃は出場キャラクターの行動と並行する。 [日本語の運用・スキル名](https://azurpromilia.wikiru.jp/?%E8%98%AD%E9%A6%99%E5%AD%90#Using)・[正式版の判定データ](https://promilia.wiki/content/v2/details/hero/101014.json.gz)
- 編成比較の直傷上位とブレイク上位に「旅路の錬磨」を装備する例がある。参考動画は星響スキルから星極スキルを使って退場する順を採り、木棺の支援効果を2段階分としている。黒白無安は闇の刻印と会心を補い、比較表では火属性編成に夢華の九尾を使う例もある。 [参考の装備](https://www.bilibili.com/video/BV1gBCgzgECG/?t=401)・[参考の木棺の条件](https://www.bilibili.com/video/BV1gBCgzgECG/?t=499)・[ゲーム内の編成推奨](https://promilia.wiki/hero/101014)・[アニマ「千朔の夢」](https://promilia.wiki/soulessence/10083)

## 根拠・近似

- 「湮魂」4段目と「幽寒柩」は各4回の命中時刻を推定し、「護影の札」は最初の有効判定を使う。木棺の同じ周期・同じ属性の多段攻撃は1回の命中にまとめ、召喚から18秒時点の判定まで計上する。 [正式版の判定データ](https://promilia.wiki/content/v2/details/hero/101014.json.gz)
- 公開実戦では、「深窟の幽蘭」の演出前後で制限時間が7分50秒のまま、星響スキルのクールタイムは約3秒進んだ。整数表示で確認できた停止時間の下限である2.20秒を計測から除く。同じ実戦で夢華の九尾の特殊スキルから「幽寒柩」までの間隔は約0.17〜0.25秒と約0.25〜0.33秒だった。 [時計とクールタイム](https://www.bilibili.com/video/BV1H9kizcE1x/?t=25)・[キボ特殊スキルの再使用例](https://www.bilibili.com/video/BV1H9kizcE1x/?t=58)・[装着したキボ](https://www.bilibili.com/video/BV1H9kizcE1x/?t=161)

[共通の計算仕様と編成比較](../simulation.md)・[行動と判定の実装](../../src/simulation/characters/lan-xiangzi.ts)
