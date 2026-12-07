# シミュレーターの計算条件と出典

- [戦闘条件と育成](#戦闘条件と育成)
- [行動と計測時間](#行動と計測時間)
- [ダメージと結果の見方](#ダメージと結果の見方)
- [キャラクター別の出典と仮定](#キャラクター別の出典と仮定)

## 戦闘条件と育成

初期編成は塗山小玉、メーツァ、メイプル。刻印・星極チャージは0から開始し、60秒または240秒の計測時間を選ぶ。

相手は静止したLv.100の単体ボス。防御力1,000、属性相性は等倍、体勢ゲージは20,000とする。移動、被弾、回避、生存判定は対象外。回復やシールドは、装備などの発動条件として扱う。 [ボスの難易度テーブル][difficulty]・[基礎値][base-values]

| 対象         | 育成条件                                                                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| キャラクター | Lv.100、臨階・星祝最大、好感度のあるキャラクターはLv.10、スキルLv.12。調律は0〜6を選択でき、既定は星5が0凸、星4が6凸。                   |
| アニマ       | Lv.100。キャラクターと同じロールのアニマとランクを選べる。                                                                               |
| 装備         | 各キャラクターの推奨Lv.45装備の主ステータスと追加効果を伝説品質・強化+15・重ね+6で計算する。選択したセットの2部位・4部位効果を適用する。 |
| キボ         | Lv.100、スキルLv.5、絆Lv.10、潜在能力SSS。源脈変異と自身のキボ図鑑報酬を最大にし、先天因子1つと輝く因子1つを適用する。                   |

既定の装備とキボは、実戦ガイドとゲーム内の推奨をもとに選ぶ。 [ゲーム内の推奨編成][heroes]・[セット効果][gear]・[キボの技能と因子][kibodex]

- キャラクターの成長と調律は日本正式版を参照する。 [臨階][ascension]・[星祝][blessings]・[好感度][favorability]・[調律][tuning]
- アニマと装備の数値は日本語版の効果表記と正式版の設定値を照合する。 [アニマ図鑑][anima]・[推奨装備][gear-recommendations]・[装備の主ステータス][gear-stats]・[装備の追加効果][gear-affixes]
- キボから継承する能力は、絆、潜在能力、源脈変異、因子などを反映する。 [キボ図鑑][kibodex]・[絆][kibo-bond]・[能力継承][kibo-inheritance]・[潜在能力][kibo-potential]・[源脈変異][kibo-pulse]

## 行動と計測時間

サポートは、追加のバフやデバフを効果の対象になる命中に間に合わせる。準備の結果は、技の判定時刻、効果時間、対象の属性と技の種類で判定する。体勢が残っている間は追い打ちの準備も行う。ブレイクが始まってから支援を追加する場合は、主力の次の攻撃が補正に間に合うことを条件にする。 [ルビーナのブレイク前の支援手順][ruby-break-preparation]

主力が派生や連撃を始めた後、その場で次の入力が成立するなら、入力を1つ進めてから交代条件を見直す。派生の成立、次に入力できる技能、ブレイクまでの温存条件は、各キャラクターの技能に従う。

刻印を消費する技は、命中時に効果が成立する最低枚数と、効果が増える枚数の上限から供給の要否を決める。現在の刻印と予定された付与・消費を時刻順に反映し、不足を埋められる行動があれば先に選ぶ。主力や破壊役を含め、誰の行動でも刻印の付与が消費に間に合えば供給に使える。刻印の所持数で強化される技は、実際に入力した時点で判定する。 [日本語版の刻印と追い打ち][marks]

体勢が最後の協力攻撃ポイントに達した時点で、主力の次の技の初撃から最終撃までを確認する。その場でスターリンク攻撃を発動すると最終撃がブレイク補正に遅れ、主力が1秒以内に発動すれば全判定に補正が乗る場合は、主力に発動を渡す。出場中のキボが再使用待ちの場合も、同じ期限内に主力が先に発動でき、次の技が補正に収まる場合は交代する。体勢を0まで削った命中で即座にブレイクする。 [最後の入力を保留する実戦][joint-input]

技の進行には行動時間、戦闘の制限時間と結果の表示には計測時間を使う。ルビーナ、ルルカ、蘭香子の星極は、実戦で確認できた停止時間の下限を発動時からの停止区間として扱う。計測終了前に始まる星極に適用し、重なった停止区間は一度だけ数える。停止中も命中、クールタイム、効果時間は行動時間で進むため、その間の命中は結果で同じ計測時刻に並ぶ。他の星極は行動時間をそのまま計測時間に含める。 [ルビーナの実戦][ruby-clock]・[ルルカの実戦][luruka-clock]・[蘭香子の実戦][lan-clock]

通常の連続入力は初撃と最終撃の時刻から見積もる。キボの特殊スキルから次の入力までの待ち時間は通常1秒。夢華の九尾の特殊スキルに続けて星響を使う場合は、実戦映像に合わせて蘭香子は約0.33秒、ルルカは0.20秒とする。 [蘭香子と夢華の九尾の実戦][lan-kibo]・[ルルカと夢華の九尾の実戦][luruka-kibo]

命中時刻には正式版の判定フレームを60 fpsで換算して使う。資料に判定時刻がない技は映像や前後の判定をもとに推定する。弾の飛翔時間は0秒とし、交代や次の入力で消える途中の判定も、技ごとの確認がない箇所では元の時刻に残す。 [中国正式版の判定データの例][native-evidence]

出場中のキャラクターが命中で星極チャージを得たときは、出場者の回復効率を反映した量の半分が控えの各キャラクターに入る。受け取る側の回復効率は重ねず、チャージ上限は各キャラクターに適用する。出場者のチャージが満タンでも控えは受け取れる。刻印の消費やキボの特殊スキルなどが直接与えるチャージは、それぞれの効果に従う。 [命中とチャージ共有の検証][charge-sharing]・[出場者が満タンのときの挙動][charge-cap]

## ダメージと結果の見方

通常ダメージとEXダメージの会心は期待値で計算する。戦闘前の攻撃力に戦闘中の攻撃力補正を掛け、防御力低下と防御貫通、汎用の増減と属性ごとの増減をそれぞれ適用する。継続ダメージの烈火は、発動時の攻撃側の能力を保持し、各命中時の敵の効果を参照する。刻印の時間経過による減衰は未反映。 [ダメージの参照式][damage-formula]・[正式版のダメージ、刻印、継続効果の検証][damage-study]・[日本語版の刻印の説明][marks]

ブレイクでボスは行動時間で11秒ダウンし、その後1秒で起き上がる。被ダメージ倍率1.5倍は、体勢を削り切った次の命中から起き上がりが終わるまで、通常・EX・真ダメージに適用する。同じ期間、追い打ちはEXダメージを除く命中に反映する。累積ダメージの「ダウン区間」はボスが倒れている時間を示し、「ブレイク補正中」のダメージには起き上がり中の命中も含む。 [敵の体勢パラメータ][base-values]・[起き上がりまでのダメージ補正の検証][break-recovery]・[ブレイクと追い打ちの検証][break-study]

最後の協力攻撃ポイントでのスターリンク攻撃は、残った体勢ゲージを削り切る。キボの体勢削りには、正式版と対応を確認できた中国CBT3の判定値も使う。 [スターリンク攻撃のチュートリアル][joint-tutorial]・[CBT3のキボデータ][cbt-pets]

総ダメージは、計測時間内に成立したキャラクターとキボの命中の合計。平均DPSは総ダメージを計測時間で割る。タイムラインの時刻は行動開始を表し、各行のダメージにはその行動から発生した計測時間内の命中を含む。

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
[charge-sharing]: https://www.bilibili.com/video/BV1xmCgzAE7y/?t=533
[charge-cap]: https://www.bilibili.com/video/BV1P5CAzkEuD/?t=111
[damage-formula]: https://promilia.wiki/damage
[damage-study]: https://www.bilibili.com/video/BV1cYCuz9EXR/
[marks]: https://game8.jp/azurpromilia/847950
[break-recovery]: https://www.bilibili.com/video/BV1cYCuz9EXR/?t=470
[break-study]: https://www.bilibili.com/video/BV1xmCgzAE7y/?t=290
[joint-tutorial]: https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/guide_pic.json
[joint-input]: https://www.bilibili.com/video/BV1H9kizcE1x/?t=24
[cbt-pets]: https://ap-cbt3.csxylic.com/pet/
[ruby-break-preparation]: https://www.bilibili.com/video/BV1gBCgzgECG/?t=569
