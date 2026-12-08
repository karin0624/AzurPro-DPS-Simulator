# カタル

## 判定に関わる仕様

チャージ攻撃か「角曲がりの意志」で得たシールドを持つ間は、「隠れ身の猛攻」の最後の命中で火または地の刻印を消費し、敵の被ダメージを増やせる。退場時の「不屈の信念」もシールドが条件で、出場中の味方に攻撃力を加算し、次に交代した味方が効果を引き継ぐ。星響・星極・退場時の攻撃そのものはカタルの防御力を参照する。 [日本語の技能・運用](https://game8.jp/azurpromilia/846261)・[正式版の技能・判定データ](https://promilia.wiki/content/v2/details/hero/108005.json.gz)

調律1でシールドの持続時間が無期限になり、調律6で星響による被ダメージ増加が上がる。調律6の星閃で加算する攻撃力は、カタルの基礎防御力を参照する。 [日本版の調律データ](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_grade.json)

## 根拠・近似

敵からの攻撃を受けない条件では、被弾によるシールドの消耗やジャストガードでの獲得は発生しない。 [正式版の技能説明](https://promilia.wiki/hero/108005)・[行動と判定の実装](../../src/simulation/characters/katalua.ts)

星極の演出前後で戦闘時計が同じ秒を示す。時計が隠れた区間から確認できる停止時間の下限を使う。 [1回目の星極](https://www.bilibili.com/video/BV1hQk2zGEad/?t=53)・[2回目の星極](https://www.bilibili.com/video/BV1hQk2zGEad/?t=154)

[共通の計算仕様](../simulation.md)
