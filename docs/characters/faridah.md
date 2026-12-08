# ファランタ

## 判定に関わる仕様

- 星響スキル「裂空の刃」と登場時の星閃スキル「追猟の翼」から追撃につなぐ。追撃や星極スキル「再臨する嵐」で風・雷の刻印を消費した命中には、追加の体勢削りを計上する。「裂空の刃」の印に付随する被ダメージ増加は、その後のブレイク時に適用する。 [日本語の技能・調律データ](https://github.com/X-Zero-L/AzurPromiliaData/tree/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables)・[正式版の判定データ](https://promilia.wiki/content/v2/details/hero/111001.json.gz)
- 追撃を一巡した後も2段目と3段目の両方で刻印を消費できる場合は、「疾風の羽槍」からもう一巡する。天賦「飛翔」の会心ダメージ増加は操作キャラクターに働き、交代しても段階と残り時間を引き継ぐ。 [ファランタの技能](https://game8.jp/azurpromilia/846245)・[同じ編成での追撃と交代](https://www.bilibili.com/video/BV11f1QzXEsm/?t=8)

[共通の計算仕様](../simulation.md)・[行動と判定の実装](../../src/simulation/characters/faridah.ts)
