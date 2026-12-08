# 寒悠悠

## 判定に関わる仕様

「花照る夜」からチャージ攻撃を2段つなぎ、「焔火」を起爆して味方への支援を更新する。調律2で使える星響の2回分は順番に回復する。調律6で火属性の攻撃を支援するときは「焔火」を用意して「沐星雨」の「宝物発見！」を狙う。「沐星雨」単独でEX強度を補える場合も、次の攻撃に間に合う候補として扱う。夢華の九尾はルビーナなど火属性を使う主力への支援と、火の刻印の供給を兼ねる。 [日本語の技能・運用](https://game8.jp/azurpromilia/846257)・[日本版の調律データ](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_grade.json)・[キボの技能と因子](https://github.com/karin0624/AzurPro-Kibodex)

## 根拠・近似

技能倍率と判定は正式版データを参照する。通常攻撃とチャージ攻撃の一部は時刻を推定しているため、短い戦闘の終了直前には、起爆や後続弾が集計に入るかが推定時刻に左右される。 [正式版の判定データ](https://promilia.wiki/content/v2/details/hero/101003.json.gz)・[行動と判定の実装](../../src/simulation/characters/han-youyou.ts)

「沐星雨」の演出前から時計が再表示されるまで、残り06:28の表示を約2.73秒にわたり確認できる。秒単位の表示から確認できる停止時間の下限を計測から除く。 [星極の実戦](https://www.bilibili.com/video/BV1VdCwzREyv/?t=266)

[共通の計算仕様](../simulation.md)
