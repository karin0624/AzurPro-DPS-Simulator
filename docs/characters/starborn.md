# 星臨者

## 判定に関わる仕様

「明耀たる光」の初撃、星極の最後の命中、退場時の「星輝の環」で、チームが直前に獲得した属性の刻印を補う。どの刻印を直前に獲得したかはキボも含めた命中順で変わる。たとえばクローネックで木の刻印を獲得してから星響を当てると、後続のアビィが木の刻印を2枚消費できる。 [日本語の技能・運用](https://game8.jp/azurpromilia/846253)・[正式版の技能・判定データ](https://promilia.wiki/content/v2/details/hero/199001.json.gz)

「輝映」は味方の防御貫通、「星の鳴響」は星響が命中した敵の全属性被ダメージに関わる。編成比較表は4凸を指定しており、両方の効果が上がる。 [日本版の調律データ](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_grade.json)・[編成比較表](https://github.com/karin0624/AzurPro-DPS-Simulator/issues/13)

## 根拠・近似

参照する属性の刻印が上限なら、正式版の説明では別の属性をランダムに得る。シミュレーターでは同じ編成で結果を再現できるよう、上限に達していない候補から発生時刻で選ぶ。戦闘開始後に一度も刻印を獲得していなければ複製は発生しない。 [正式版の技能説明](https://promilia.wiki/hero/199001)・[刻印の処理](../../src/simulation/combat.ts)・[行動と判定の実装](../../src/simulation/characters/starborn.ts)

[共通の計算仕様と編成比較](../simulation.md)
