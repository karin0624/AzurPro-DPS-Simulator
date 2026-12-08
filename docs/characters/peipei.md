# ペイペイ

## 判定に関わる仕様

- 星響スキル「陰陽巡気」または星極スキル「ペイペイ大気弾」から「陰陽合一」を得て、強化チャージ攻撃4段をつなぐ。地または光の刻印を同じ属性で2つ以上持つと地属性のダメージが増える。ブレイク中に星極の全段が補正に入る範囲で、星響と「侠気充溢」の防御貫通を得る強化チャージを先に使う。次の段を挟むと星極の最終撃が補正から外れる場合は、星極に切り替える。 [日本語のスキル説明](https://game8.jp/azurpromilia/846252)・[強化チャージの途中で星極を使う実戦](https://www.bilibili.com/video/BV1H11DzCEHx/?t=118)・[正式版の判定データ](https://promilia.wiki/content/v2/details/hero/101008.json.gz)
- 「ペイペイ大気弾」の発動直後の2.70秒を計測時間から除く。複数の実戦映像で、星極の前後に戦闘時計が3.70秒以上にわたって同じ秒を表示している。秒単位の表示で見えない最大1秒を差し引いた下限を使う。 [残り08:03の実戦](https://www.bilibili.com/video/BV1VfCPzhE6T/?t=27)・[残り08:20の実戦](https://www.bilibili.com/video/BV11KCgzcEGw/?t=145)・[残り03:24の実戦](https://www.bilibili.com/video/BV1H11DzCEHx/?t=128)

## 根拠・近似

星極スキルの地属性の小弾は、公表された全体倍率と単発の判定データから回数を求め、命中時刻を推定している。 [正式版の判定データ](https://promilia.wiki/content/v2/details/hero/101008.json.gz)

[共通の計算仕様](../simulation.md)・[行動と判定の実装](../../src/simulation/characters/peipei.ts)
