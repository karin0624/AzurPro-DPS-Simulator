# アニス

## 判定に関わる仕様

「邪魔しちゃメッ！」で光の刻印を獲得し、味方を回復して攻撃力を上げる。調律2以降はこの星響からチャージ攻撃の第二形態に派生し、命中した敵の光属性被ダメージを増やす。退場時の「後方支援」は出場中のキャラクターに働く。 [日本語の技能・運用](https://game8.jp/azurpromilia/846263)・[正式版の技能・判定データ](https://promilia.wiki/content/v2/details/hero/112002.json.gz)

「治療の時間」は周期回復と、刻印消費によるチャージ攻撃の強化を別に判定する。初撃で光または地の刻印を消費できればチームのチャージ攻撃を強化し、調律6では星極チャージも回復する。周期回復には「痛くな～い♪」や「慈悲の光」の発動判定がある。 [日本版の調律データ](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_grade.json)・[アニマの効果](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/skill_entry.json)

## 根拠・近似

光と地の刻印を両方持つときは光を先に使う。回復はチーム全員に届く条件とし、HPの減少量に応じた回復量や生存は計算しない。 [行動と判定の実装](../../src/simulation/characters/anais.ts)

[共通の計算仕様と編成比較](../simulation.md)
