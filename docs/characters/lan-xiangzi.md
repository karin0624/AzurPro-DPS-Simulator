# 蘭香子

## 判定に関わる仕様

- 星響スキル「幽寒柩」で木棺を召喚し、星極スキル「深窟の幽蘭」、通常攻撃「湮魂」4段目、退場時の星閃スキル「護影の札」による形態の変化を扱う。木棺の周期攻撃は出場キャラクターの行動と並行する。 [日本語の運用・スキル名](https://azurpromilia.wikiru.jp/?%E8%98%AD%E9%A6%99%E5%AD%90#Using)・[正式版の判定データ](https://promilia.wiki/content/v2/details/hero/101014.json.gz)

## 根拠・近似

- 「湮魂」4段目と「幽寒柩」は各4回の命中時刻を推定し、「護影の札」は最初の有効判定を使う。木棺の同じ周期・同じ属性の多段攻撃は1回の命中にまとめ、召喚から18秒時点の判定まで計上する。 [正式版の判定データ](https://promilia.wiki/content/v2/details/hero/101014.json.gz)
- 「深窟の幽蘭」の演出中は、戦闘時計の停止時間として映像から確認できた下限の2.20秒を計測から除く。星響のクールタイムは行動時間で進める。夢華の九尾の特殊スキルに続けて「幽寒柩」を使う場合は、共通仕様に記載した入力間隔を使う。 [時計とクールタイム](https://www.bilibili.com/video/BV1H9kizcE1x/?t=25)・[キボ特殊スキルの再使用例](https://www.bilibili.com/video/BV1H9kizcE1x/?t=58)

[共通の計算仕様](../simulation.md)・[行動と判定の実装](../../src/simulation/characters/lan-xiangzi.ts)
