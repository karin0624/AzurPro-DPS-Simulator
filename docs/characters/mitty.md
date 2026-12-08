# ミィティ

## 判定に関わる仕様

「迅風の矢」と退場時の「招雷の矢」で必要な刻印を供給できるときは、早めに主力へ戻る。キボスキルの発動に出場した場合も、使える「迅風の矢」を優先して味方の星極チャージを回復する。調律4以降は「雷電の強撃」から短縮フルチャージにつなぎ、味方のEX強度を上げる。ルルネフィは雷の刻印の供給を補う。 [日本語の技能・運用](https://game8.jp/azurpromilia/846259)・[日本版の調律データ](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_grade.json)

## 根拠・近似

フルチャージ、星極、星閃の一部の判定時刻は推定値。短縮フルチャージは通常の半分の39フレームと置く。静止した単体にチャージ矢3本と雷球が当たり、星極の雷矢は1本が当たる条件で集計する。 [正式版の判定データ](https://promilia.wiki/content/v2/details/hero/108003.json.gz)・[行動と判定の実装](../../src/simulation/characters/mitty.ts)

「雷電の強撃」の演出は前後で戦闘時計が同じ秒を示す。時計が隠れた区間から確認できる停止時間の下限を使う。同じ演出の長さは別の実戦でも確認できる。 [戦闘時計の観測](https://www.bilibili.com/video/BV1Urk4z7Eum/?t=101)・[別の実戦](https://www.bilibili.com/video/BV1tj19zcE3b/?t=1)

[共通の計算仕様](../simulation.md)
