# シミュレーターの計算条件と出典

- [戦闘条件と育成](#戦闘条件と育成)
- [行動と計測時間](#行動と計測時間)
- [ダメージと結果の見方](#ダメージと結果の見方)
- [編成比較表の再計算](#編成比較表の再計算)
- [キャラクター別の出典と仮定](#キャラクター別の出典と仮定)

## 戦闘条件と育成

初期編成は塗山小玉、メーツァ、メイプル。刻印・星極チャージは0から開始し、60秒または240秒の計測時間を選ぶ。

相手は静止したLv.100の単体ボス。防御力1,000、属性相性は等倍、体勢ゲージは20,000とする。移動、被弾、回避、生存判定は対象外。回復やシールドは、装備などの発動条件として扱う。 [ボスの難易度テーブル][difficulty]・[基礎値][base-values]・[編成比較表][reference-issue]

| 対象         | 育成条件                                                                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| キャラクター | Lv.100、臨階・星祝最大、好感度のあるキャラクターはLv.10、スキルLv.12。調律は0〜6を選択でき、既定は星5が0凸、星4が6凸。                   |
| アニマ       | Lv.100。キャラクターと同じロールのアニマとランクを選べる。                                                                               |
| 装備         | 各キャラクターの推奨Lv.45装備の主ステータスと追加効果を伝説品質・強化+15・重ね+6で計算する。選択したセットの2部位・4部位効果を適用する。 |
| キボ         | Lv.100、スキルLv.5、絆Lv.10、潜在能力SSS。源脈変異と自身のキボ図鑑報酬を最大にし、先天因子1つと輝く因子1つを適用する。                   |

既定の装備とキボは、実戦ガイド・ゲーム内の推奨・編成比較表をもとに、刻印供給や支援効果が主力と合う候補を選ぶ。サポートの既定キボは編成に応じて変わり、支援効果が重なる一部の装備セットも切り替える。選択済みの装備とキボは優先する。 [ゲーム内の推奨編成][heroes]・[セット効果][gear]・[キボの技能と因子][kibodex]・[編成比較表][reference-issue]

- キャラクターの成長と調律は日本正式版を参照する。 [臨階][ascension]・[星祝][blessings]・[好感度][favorability]・[調律][tuning]
- アニマと装備の数値は日本語版の効果表記と正式版の設定値を照合する。 [アニマ図鑑][anima]・[推奨装備][gear-recommendations]・[装備の主ステータス][gear-stats]・[装備の追加効果][gear-affixes]
- キボから継承する能力は、絆、潜在能力、源脈変異、因子などを反映する。 [キボ図鑑][kibodex]・[絆][kibo-bond]・[能力継承][kibo-inheritance]・[潜在能力][kibo-potential]・[源脈変異][kibo-pulse]

## 行動と計測時間

サポートはチームの効果の更新と主力に必要な刻印の供給を優先する。残りの時間は主力が行動する。技能の並びと交代条件はキャラクターごとに設定し、ブレイク中に主力の攻撃をまとめる行動案も比較する。

技の進行には行動時間、戦闘の制限時間と結果の表示には計測時間を使う。ルビーナ、ルルカ、蘭香子の星極は、実戦で確認できた停止時間の下限を発動時からの停止区間として扱う。計測終了前に始まる星極に適用し、重なった停止区間は一度だけ数える。停止中も命中、クールタイム、効果時間は行動時間で進むため、その間の命中は結果で同じ計測時刻に並ぶ。他の星極は行動時間をそのまま計測時間に含める。 [ルビーナの実戦][ruby-clock]・[ルルカの実戦][luruka-clock]・[蘭香子の実戦][lan-clock]

通常の連続入力は初撃と最終撃の時刻から見積もる。キボの特殊スキルから次の入力までの待ち時間は通常1秒。夢華の九尾の特殊スキルに続けて星響を使う場合は、実戦映像に合わせて蘭香子は約0.33秒、ルルカは0.20秒とする。 [蘭香子と夢華の九尾の実戦][lan-kibo]・[ルルカと夢華の九尾の実戦][luruka-kibo]

命中時刻には正式版の判定フレームを60 fpsで換算して使う。資料に判定時刻がない技は映像や前後の判定をもとに推定する。弾の飛翔時間は0秒とし、交代や次の入力で消える途中の判定も、技ごとの確認がない箇所では元の時刻に残す。 [中国正式版の判定データの例][native-evidence]

## ダメージと結果の見方

通常ダメージとEXダメージの会心は期待値で計算する。戦闘前の攻撃力に戦闘中の攻撃力補正を掛け、防御力低下と防御貫通、汎用の増減と属性ごとの増減をそれぞれ適用する。継続ダメージの烈火は、発動時の攻撃側の能力を保持し、各命中時の敵の効果を参照する。刻印の時間経過による減衰は未反映。 [ダメージの参照式][damage-formula]・[正式版のダメージ、刻印、継続効果の検証][damage-study]・[日本語版の刻印の説明][marks]

ブレイクは行動時間で11秒続き、通常・EX・真ダメージに共通の被ダメージ倍率1.5倍を適用する。追い打ちはEXダメージを除く命中に反映する。最後の協力攻撃ポイントでのスターリンク攻撃は、残った体勢ゲージを削り切る。キボの体勢削りには、正式版と対応を確認できた中国CBT3の判定値も使う。 [通常・EX・真ダメージの検証][break-damage]・[ブレイクと追い打ちの検証][break-study]・[スターリンク攻撃のチュートリアル][joint-tutorial]・[CBT3のキボデータ][cbt-pets]

総ダメージは、計測時間内に成立したキャラクターとキボの命中の合計。平均DPSは総ダメージを計測時間で割る。タイムラインの時刻は行動開始を表し、各行のダメージにはその行動から発生した計測時間内の命中を含む。

## 編成比較表の再計算

ブレイク20編成、純直傷17編成、欄外のEX編成1件を転記した。`node scripts/compare-damage.ts` で、総ダメージ、平均DPS、参考値との差を出力する。 [転記したTSV](../scripts/damage-reference.tsv)・[比較表の画像][reference-issue]・[比較表の元動画と計算条件][reference-video]

比較表の計測秒数を使い、記載があるキボ・アニマ・装備セットを適用する。星臨者は4凸で、開始時の刻印は0、全員の星極チャージは100とする。体勢ゲージはブレイク編成にだけ設定する。キボ自身のダメージを合計から外し、キボがキャラクターに与える効果は含める。参考値は画像の因子ありの列を使い、欄外のEX編成は因子なしの値を使う。

元動画は事前準備を済ませた短い手動の行動順で計算している。このシミュレーターでは自動で出場順を決め、キボの効果は発動・蓄積に応じて反映する。初期値、技順、ブレイク時刻、効果の重なりが違うと、同じ編成と計測秒数でも結果が変わる。 [元動画の計算条件と実戦との差][reference-assumptions]

## キャラクター別の出典と仮定

### 主力

- [塗山小玉](characters/tushan-xiaoyu.md)
- [ルビーナ](characters/rubina.md)
- [シャル](characters/shalle.md)
- [ペイペイ](characters/peipei.md)

### サポート

- [メーツァ](characters/metsa.md)
- [メイプル](characters/maple.md)
- [蘭香子](characters/lan-xiangzi.md)
- [寒悠悠](characters/han-youyou.md)
- [ミィティ](characters/mitty.md)
- [キャスベル](characters/cathbelle.md)
- [ファランタ](characters/faridah.md)
- [アビィ](characters/abby.md)
- [ノノ](characters/nono.md)
- [星臨者](characters/starborn.md)
- [ルルカ](characters/luruka.md)
- [アニス](characters/anais.md)
- [カタル](characters/katalua.md)
- [ポンポン](characters/pengpeng.md)

[difficulty]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/template_difficulty.json
[base-values]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/template_value.json
[heroes]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero.json
[ascension]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/talent_rank.json
[blessings]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/talent_rune.json
[favorability]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_favorability_info.json
[tuning]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_grade.json
[anima]: https://promilia.ennead.cc/ja/anima
[gear]: https://game8.jp/azurpromilia/847912
[gear-recommendations]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/accessory_recommend.json
[gear-stats]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/accessory_main.json
[gear-affixes]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/skill_entry.json
[kibodex]: https://github.com/karin0624/AzurPro-Kibodex
[kibo-bond]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/pet_favorability.json
[kibo-inheritance]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/pet_attributeinheritance.json
[kibo-potential]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/apc/kibo_potentials.json
[kibo-pulse]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/pet_starsoul.json
[ruby-clock]: https://www.bilibili.com/video/BV1H9kizcE1x/?t=34
[luruka-clock]: https://www.bilibili.com/video/BV1JfCgzREt8/?t=52
[luruka-kibo]: https://www.bilibili.com/video/BV1JfCgzREt8/?t=49
[lan-clock]: https://www.bilibili.com/video/BV1H9kizcE1x/?t=26
[lan-kibo]: https://www.bilibili.com/video/BV1H9kizcE1x/?t=58
[native-evidence]: https://promilia.wiki/content/v2/details/hero/109002.json.gz
[damage-formula]: https://promilia.wiki/damage
[damage-study]: https://www.bilibili.com/video/BV1cYCuz9EXR/
[marks]: https://game8.jp/azurpromilia/847950
[break-damage]: https://www.bilibili.com/video/BV1KH1HzqECe/?t=132
[break-study]: https://www.bilibili.com/video/BV1xmCgzAE7y/?t=290
[joint-tutorial]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/guide_pic.json
[cbt-pets]: https://ap-cbt3.csxylic.com/pet/
[reference-issue]: https://github.com/karin0624/AzurPro-DPS-Simulator/issues/13
[reference-video]: https://www.bilibili.com/video/BV1gBCgzgECG/?t=257
[reference-assumptions]: https://www.bilibili.com/video/BV1gBCgzgECG/?t=2356
