# 戦闘仕様の検証

現行の判定条件は[計算仕様](../simulation.md)を参照。ここでは、正式版データで確認できる値、映像で観測できる範囲、計算に使う仮定を記録する。映像時刻は動画の再生位置、「残り」は画面の戦闘時計を指す。

## 戦闘時計と効果の期限

| 対象 | 観測条件と分かったこと | 出典 |
| --- | --- | --- |
| 星極スキル中の戦闘時計 | 同じ戦闘でノノ1.10〜1.17秒、アビィ2.53〜2.60秒、ルビーナ1.90〜1.97秒の遅れを読める。ノノのHUD非表示は約1.30秒。正式版の初撃はノノが発動後1.567秒、アビィが2.517秒で、時計の遅れとは別の時刻。全技に同じ停止秒数を当てる根拠は得られなかった。 | [同一戦闘の12秒台](https://www.bilibili.com/video/BV1GLkUz1Ej1/?t=12)・[ノノ](https://promilia.wiki/content/v2/details/hero/199003.json.gz)・[アビィ](https://promilia.wiki/content/v2/details/hero/107003.json.gz) |
| ダウンと起き上がり | シャルの同一戦闘で「×150%」の表示は、星極を使った初回と第3回が約14.03秒と14.44秒、使わなかった第2回が約11.93秒。初回の残り08:32から08:31までは映像25.701〜28.768秒。補正が時計の停止分だけ長く続く説明と整合する。表示が消える正確なフレームには幅がある。 | [初回](https://www.bilibili.com/video/BV1Kmk4z5EQQ/?t=24)・[第2回](https://www.bilibili.com/video/BV1Kmk4z5EQQ/?t=74)・[第3回](https://www.bilibili.com/video/BV1Kmk4z5EQQ/?t=110) |
| バフ・デバフ | シャルの星極前26.50秒とHUD復帰直後28.73秒では、同じ味方・敵アイコンに複数秒の減少が見られず、29.70秒には約1秒減った。蘭香子の敵アイコンは26.167秒と29.367秒に11秒、復帰後に10秒。ファランタの例も演出の前後で16秒、復帰約0.5秒後に15秒。アイコンの効果名、演出中の再付与、固有の期限や全効果への一般化は未確認。 | [シャル](https://www.bilibili.com/video/BV1Kmk4z5EQQ/?t=26)・[蘭香子](https://www.bilibili.com/video/BV1H9kizcE1x/?t=26)・[ファランタ](https://www.bilibili.com/video/BV11f1QzXEsm/?t=8) |
| 星響スキルの再使用 | 蘭香子は映像26.167〜29.367秒で残り07:50のまま、星響の表示が24→21秒。アニスは映像5.267〜7.267秒に残り04:59のまま17→16→15秒。キボ特殊の進捗弧が変わる例はあるが秒数は読めない。キボの個別・共有クールタイム、装備・因子・EXの再発動待ち、控えや複数回分の再充填は個別の実戦根拠が揃っていない。 | [蘭香子](https://www.bilibili.com/video/BV1H9kizcE1x/?t=26)・[アニス](https://www.bilibili.com/video/BV1G11MzCEmQ/?t=5)・[シャルのキボ表示](https://www.bilibili.com/video/BV1Kmk4z5EQQ/?t=26) |
| 命中と定期効果 | アニスのHUD復帰後、映像5.27〜7.57秒に残り04:59のまま多段の命中とコンボ数が進む。観測したのは星極に伴う判定。別の予約攻撃、キボの連動、定期回復、周期効果の時計は未確認で、計算では行動時間を使う。 | [アニスの命中](https://www.bilibili.com/video/BV1G11MzCEmQ/?t=5) |
| 停止時間の読み方 | 秒表示の切替を両側で読める場合は、映像の経過から表示が進んだ秒数を引く。同じ秒表示の前後だけが読める場合は、その間隔から整数表示に隠れる最大1秒を引く。別の行動が重なる場合はHUD復帰までなど観測区間を絞る。正式版の命中データから停止・再開フレームは確定できていない。 | [秒表示の比較](https://www.bilibili.com/video/BV1NHCTzWE2q/?t=3)・[正式版の判定例](https://promilia.wiki/content/v2/details/hero/109002.json.gz)・[旧クライアントの表示処理](https://github.com/PotRooms/AzurPromiliaData/blob/422f7d9a2550f0b83af335edfd0ea7b1d2e2318c/Lua/src/ui/pages/battle/moduleBattleLimitTime.lua#L46-L63) |

旧版 0a53529 は停止を締切と表示に反映し、ブレイク補正や効果の期限には演出中の経過も含めていた。現行は補正と効果の期限に計測時間を使う。上表の映像で読めた効果と、観測が残る効果を区別する。 [計算仕様](../simulation.md#行動と計測時間)

### 星極スキルの停止時間の根拠

採用値は観測に基づく保守的な下限。モデルでは発動から適用する。命中、HUD復帰、他の行動の開始、戦闘時計の秒切替は別の時点として記録した。

| キャラクター | 採用値 | 映像の読み取り | 出典 |
| --- | ---: | --- | --- |
| アビィ | 2.53秒 | 17.333〜20.867秒に残り09:53。 | [17秒台](https://www.bilibili.com/video/BV1GLkUz1Ej1/?t=17) |
| アニス | 1.70秒 | 6.200〜8.900秒に残り09:57。HUD復帰までを使用。別の戦闘で復帰後も同じ秒が続くが、追加分を星極単独に帰せるかは未確認。 | [6秒台](https://www.bilibili.com/video/BV17TkDzfE5R/?t=6)・[復帰後](https://www.bilibili.com/video/BV1G11MzCEmQ/?t=5) |
| カタル | 2.00秒 | 53.767〜56.853秒に時計が隠れ、その前後は残り09:19。 | [53秒台](https://www.bilibili.com/video/BV1hQk2zGEad/?t=53)・[別の発動](https://www.bilibili.com/video/BV1hQk2zGEad/?t=154) |
| キャスベル | 2.77秒 | 14.348〜18.118秒に残り08:42。 | [14秒台](https://www.bilibili.com/video/BV1TS1BzpEhH/?t=14)・[別の発動](https://www.bilibili.com/video/BV1TS1BzpEhH/?t=98) |
| シャル | 2.03秒 | 残り07:44を挟む秒表示の遷移が映像で約3.03〜3.10秒。 | [51秒台](https://www.bilibili.com/video/BV1PAkpzZE3a/?t=51) |
| 星臨者 | 0.60秒 | 4.960〜6.660秒に時計が隠れ、その前後は残り09:59。 | [4秒台](https://www.bilibili.com/video/BV11f1QzXEsm/?t=4)・[別の実戦](https://www.bilibili.com/video/BV1Pqkrz7Ezc/?t=7) |
| 塗山小玉 | 2.12秒 | 40.520〜43.640秒に残り09:27。別の戦闘では秒切替から2.20〜2.27秒の遅れを読める。 | [40秒台](https://www.bilibili.com/video/BV1NHCTzWE2q/?t=40)・[別の実戦](https://www.bilibili.com/video/BV1Grk9zAE6H/?t=30) |
| ノノ | 1.10秒 | 12.167〜14.267秒に残り09:57。 | [12秒台](https://www.bilibili.com/video/BV1GLkUz1Ej1/?t=12) |
| 寒悠悠 | 1.73秒 | 266.400〜269.133秒に残り06:28。HUD復帰までを使用。 | [266秒台](https://www.bilibili.com/video/BV1VdCwzREyv/?t=266)・[別の発動](https://www.bilibili.com/video/BV1VdCwzREyv/?t=145) |
| ファランタ | 1.30秒 | 残り09:58を挟み、8.460〜10.893秒に時計が隠れる。 | [8秒台](https://www.bilibili.com/video/BV11f1QzXEsm/?t=8)・[別の実戦](https://www.bilibili.com/video/BV1Pqkrz7Ezc/?t=10) |
| ペイペイ | 2.70秒 | 3本で残り08:03、08:20、03:24をそれぞれ3.70秒以上表示。前後の秒切替を取ると3本とも映像112フレーム（30 fps、約3.733秒）で戦闘時計が1秒進む。 | [27秒台](https://www.bilibili.com/video/BV1VfCPzhE6T/?t=27)・[145秒台](https://www.bilibili.com/video/BV11KCgzcEGw/?t=145)・[128秒台](https://www.bilibili.com/video/BV1H11DzCEHx/?t=128) |
| ポンポン | 2.50秒 | 104.033〜107.533秒に残り03:43。 | [104秒台](https://www.bilibili.com/video/BV1H11DzCEHx/?t=104) |
| ミィティ | 0.85秒 | 101.870〜103.797秒に時計が隠れ、その前後は残り08:43。別の実戦でも演出の長さを確認。 | [101秒台](https://www.bilibili.com/video/BV1Urk4z7Eum/?t=101)・[別の実戦](https://www.bilibili.com/video/BV1tj19zcE3b/?t=1) |
| メイプル | 1.84秒 | 4.000〜6.840秒に残り09:58。別の戦闘では秒切替から1.83〜1.90秒。 | [4秒台](https://www.bilibili.com/video/BV1NHCTzWE2q/?t=3)・[別の実戦](https://www.bilibili.com/video/BV1Grk9zAE6H/?t=30) |
| メーツァ | 1.73秒 | 26.067〜28.800秒に残り09:37。 | [26秒台](https://www.bilibili.com/video/BV1Grk9zAE6H/?t=26) |
| 蘭香子 | 2.20秒 | 26.167〜29.367秒に残り07:50。 | [26秒台](https://www.bilibili.com/video/BV1H9kizcE1x/?t=26) |
| ルビーナ | 1.90秒 | 26.633〜29.533秒に残り09:48。同じ戦闘の秒切替から1.90〜1.97秒。 | [26秒台](https://www.bilibili.com/video/BV1GLkUz1Ej1/?t=26) |
| ルルカ | 2.63秒 | 7.900〜11.533秒に残り09:03。HUD復帰後に09:02で続く区間を星極単独の停止と確定できていない。 | [8秒台](https://www.bilibili.com/video/BV15rk9zAEbx/?t=8)・[復帰後](https://www.bilibili.com/video/BV15rk9zAEbx/?t=11) |

## 入力受付と命中の仮定

| 対象 | 観測・仮定と残る差 | 出典 |
| --- | --- | --- |
| 共通の連続入力 | 星響・星極・交代の受付は「基準判定の0.10秒後」と「最終判定」の早い方。通常・チャージには、基準から最終判定までの55%を追加の下限とする。シャルの通常5→6の映像上の始動間隔は約0.85秒、モデルの受付は0.458秒。ペイペイの1→2→3段のチャージ完了間隔1.400・1.483秒は55%項で受付が決まる区間ではない。最速受付、先行入力、入力で中断した後に残る命中は技ごとに未確認。 | [正式版の入力設定](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/skillsub_logic.json)・[シャル試打](https://img.game8.jp/13275390/c4c99c9b265dbed2b780e5953d9a5485.mp4/show)・[ペイペイ試打](https://img.game8.jp/13278735/dbda06a3d6cefaea932fd394a3bbba61.mp4/show) |
| キボ特殊から星響・星極 | 共通の待ちは1秒の仮定。夢華の九尾→蘭香子の星響は0.17〜0.25秒と0.25〜0.33秒、ルルカの星響は0.10〜0.20秒で始まった例があり、計算には約0.33秒と0.20秒を使う。ルビーナのキボ特殊→星極は1.300〜1.367秒の例があり、最短受付は未確認。 | [蘭香子1回目](https://www.bilibili.com/video/BV1H9kizcE1x/?t=25)・[2回目](https://www.bilibili.com/video/BV1H9kizcE1x/?t=58)・[ルルカ](https://www.bilibili.com/video/BV1JfCgzREt8/?t=49)・[ルビーナ](https://www.bilibili.com/video/BV1H9kizcE1x/?t=34) |
| 通常キボスキルの再使用判定 | 計算では初撃時に装着者が出場し、個別・共有の再使用待ちが明けているかを確認する。入力時が再使用待ちでも初撃前に明ければ発動することは、シミュレーターの対照で確認した。実戦で各待ちを独立に読める資料は未確認。 | [計算仕様](../simulation.md#行動と計測時間)・[キボの技能資料](https://github.com/karin0624/AzurPro-Kibodex) |
| 連続交代・弾の到達 | 有志資料では連続交代に0.4秒の制限がある。計算では技能後の入力受付と別の制限を設けていない。正式版の判定フレームは60 fpsで換算し、飛翔時間は0秒と仮定する。 | [交代の検証](https://www.bilibili.com/video/BV1xmCgzAE7y/?t=533)・[正式版の判定例](https://promilia.wiki/content/v2/details/hero/109002.json.gz) |

### 個別の動作・判定

| 対象 | 観測・仮定と残る差 | 出典 |
| --- | --- | --- |
| 蘭香子の星響・木棺 | 30 fps映像で星響の再使用表示から星極演出開始まで0.233〜0.300秒、別の例では交代先のHUDまで0.400〜0.467秒。モデルの受付は0.600秒。正式版に初撃126%、後続3発各52.5%の記録があり、30・35・40・45フレームは推定。木棺は3秒周期とし、同じ周期・属性の多段を1回にまとめて召喚18秒時点まで数える。 | [星極へ接続](https://www.bilibili.com/video/BV1H9kizcE1x/?t=25)・[交代へ接続](https://www.bilibili.com/video/BV1H9kizcE1x/?t=58)・[正式版](https://promilia.wiki/content/v2/details/hero/101014.json.gz) |
| ルビーナの星閃・強化通常 | 登場HUDの19.267秒から星極演出19.967秒まで0.700秒。初撃58フレームを基準とするモデルの1.067秒より短い例で、中断後に残る各命中は未確認。強化通常1巡は12段42ヒット。残弾表示で読む1→3段目は1.066〜1.134秒、9→10段目は0.283〜0.367秒、1→12段目は5.133〜5.200秒で、通し時間が近くても途中の段間には差がある。 | [登場から星極](https://www.bilibili.com/video/BV1B9kazyERY/?t=19)・[技能と試打](https://game8.jp/azurpromilia/846249)・[正式版](https://promilia.wiki/content/v2/details/hero/103002.json.gz) |
| ペイペイの強化チャージ・星極 | 試打の1段目2着弾は0.250〜0.284秒間隔、モデルは0.100秒。3段目の最初の2着弾は両方約0.200秒。星極の地属性小弾は全体倍率と単発倍率から数を求め、着弾時刻は推定。刻印強化時の地属性単発は3段目352.8%、4段目441%、星極1228.5%が正式データと一致する。 | [試打](https://img.game8.jp/13278735/dbda06a3d6cefaea932fd394a3bbba61.mp4/show)・[正式版](https://promilia.wiki/content/v2/details/hero/101008.json.gz) |
| ルルカのチャージ・召喚 | チャージ解放から星極演出まで0.466〜0.534秒。映像からチャージ段階を識別できず、モデルの2段階0.650秒・3段階0.400秒との個別照合は未確定。勇気のアウラの行動間隔は推定。 | [実戦](https://www.bilibili.com/video/BV1JfCgzREt8/?t=49)・[正式版](https://promilia.wiki/content/v2/details/hero/108002.json.gz) |
| シャル・塗山小玉のチャージ | シャルの槍と追撃は正式版の判定を使い、構え始めから投げるまでは参考値。塗山小玉は強化チャージの最終46フレーム、星極の最終284フレームが正式版と一致。特殊チャージの最終1.8秒は仮定。通常3・4段目は時刻が未確認のため、各段の12フレーム目を使う。 | [シャル](https://promilia.wiki/content/v2/details/hero/109002.json.gz)・[塗山小玉の判定](https://promilia.wiki/content/v2/details/hero/101010.json.gz)・[塗山小玉の開発元資料](https://www.taptap.cn/moment/872989418015688261) |
| メイプル・メーツァの多段と設置 | メイプルは星響2段目の最終53フレーム、星極本体138フレームを使用し、星響1段目の強化は1秒後、法陣の初撃は設置0.3秒後と仮定し、法陣は1秒間隔で10回。メーツァの星響18発は仮の初撃0.25秒から最終114フレームに等配分し、種はチャージ終了時に一括回収と仮定。 | [メイプル](https://promilia.wiki/content/v2/details/hero/199008.json.gz)・[メーツァ](https://promilia.wiki/content/v2/details/hero/107002.json.gz) |
| ミィティ・寒悠悠の判定 | ミィティの短縮フルチャージは通常の半分の39フレームと置く。単体にはチャージ矢3本と雷球、星極の雷矢1本が当たる条件。寒悠悠は通常・チャージの一部の時刻が推定で、短尺の終端では起爆や後続弾の計上に影響する。 | [ミィティ](https://promilia.wiki/content/v2/details/hero/108003.json.gz)・[寒悠悠](https://promilia.wiki/content/v2/details/hero/101003.json.gz) |
| 刻印を使う派生 | キャスベルの星響→特殊チャージ、ファランタの追撃、ノノの地刻印消費を映像で確認した。ペイペイはブレイク中に強化チャージ3段から星極に切り替える実戦がある。これらは各映像の入力順・消費の例で、最速入力や別条件での技順を確定するものではない。 | [キャスベル](https://www.bilibili.com/video/BV1hvkizVEkv/?t=12)・[ファランタ](https://www.bilibili.com/video/BV11f1QzXEsm/?t=8)・[ノノ](https://www.bilibili.com/video/BV1B9kazyERY/?t=8)・[ペイペイ](https://www.bilibili.com/video/BV1H11DzCEHx/?t=118) |

## 星極チャージ・体勢・効果の判定

| 対象 | 確認できた範囲 | 出典 |
| --- | --- | --- |
| 星極チャージの自然回復 | 正式版の基礎値は出場中0.417、控え0.2084/秒。有志の検証では自然回復は回復効率の加算対象外。現行は自然回復にも効率を適用しており、照合課題として残る。 | [正式版の属性値](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/battle_info.json)・[回復効率の検証](https://www.bilibili.com/video/BV1xmCgzAE7y/?t=533) |
| 命中分の星極チャージ | 出場者の回復効率を反映した量の半分が各控えに入る。控え側の回復効率は重ねない。出場者が満タンになっても控えへの共有は続く。 | [共有と回復効率](https://www.bilibili.com/video/BV1xmCgzAE7y/?t=533)・[満タン後の共有](https://www.bilibili.com/video/BV1P5CAzkEuD/?t=111) |
| 体勢ゲージ・協力攻撃ポイント | 正式版にLv.100・防御1000・体勢20000の型があり、回復開始60秒、回復毎秒1000、ダウン11秒、補正1.5倍を確認した。ポイントは敵ごとで、70%・27.5%や70%・25%の設定がある。演出を挟む通常時の体勢回復は映像で未確認。 | [難易度](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/template_difficulty.json)・[体勢パラメータ](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/template_value.json)・[敵別の設定](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/enemy.json) |
| 起き上がり中の補正 | データ上の起き上がりは1秒。有志の検証ではこの間にも通常・EX・真ダメージの1.5倍と、EX以外の追い打ちが続く。ダウン終了で補正を打ち切る旧判定では、この間の着弾が補正から外れていた。 | [体勢パラメータ](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/template_value.json)・[起き上がりの検証](https://www.bilibili.com/video/BV1cYCuz9EXR/?t=470)・[追い打ちの検証](https://www.bilibili.com/video/BV1xmCgzAE7y/?t=290) |
| 最終スターリンク攻撃 | 一例で24.567秒に最後の目印が点灯し、蘭香子の星極を挟み、約32.2秒にルビーナ側でブレイク。別の例では最終RBが68.30〜69.50秒に表示された。正確な押下フレーム、キボの内部再使用待ち、ゲーム側の受付終了は読めない。現行の1秒は主力への引き渡し比較に使う値。 | [最終Fの保留](https://www.bilibili.com/video/BV1H9kizcE1x/?t=24)・[最終RBの表示](https://www.bilibili.com/video/BV1HCkrzVEW7/?t=68)・[正式版の説明](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/guide_pic.json) |
| スターリンク攻撃の着弾・キボの体勢削り | 入力と命中を同時とする近似に対し、トランゴは正式版で衝突40フレーム目。キボの体勢削りは正式版に対応する判定を照合できたものに中国CBT3の値も使う。 | [トランゴの判定](https://promilia.wiki/content/v2/details/pet/500206.json.gz)・[CBT3のキボデータ](https://ap-cbt3.csxylic.com/pet/) |
| 刻印・EXの期限 | 正式版の説明と火EXの1秒間隔・6秒、複数属性の15秒、光の保有効果の5秒を照合した。有志資料には保有刻印が40秒で順に減る例がある。減衰は未反映で、追加取得時の期限更新と演出中の進み方は未確認。 | [正式版の刻印説明](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/apc/element_marks.json)・[減衰の検証](https://www.bilibili.com/video/BV1cYCuz9EXR/?t=565) |
| 地・木・光EXの残る差 | 地EX「極圧」の命中した敵への15秒の体勢削り増加は未反映。有志の測定値は消費1枚あたり+0.2%、最大5回共存。木EXの付与対象は正式版ではチームで、有志の+0.6%/枚と現行+3%/枚の差が残る。光EXの追加チャージ0.3799の公開根拠は未確認。 | [正式版の刻印説明](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/apc/element_marks.json)・[極圧の検証](https://www.bilibili.com/video/BV1xmCgzAE7y/?t=374)・[EXの検証](https://www.bilibili.com/video/BV1cYCuz9EXR/?t=549) |
| ダメージ式と継続効果 | 通常・EXとブレイク有無の4例で、公開の参照計算と丸め前の値が一致。個々の効果の補正区分と適用時点は別に確認する。烈火は消費時の攻撃側の能力を保持し、各着弾時の敵の弱体とブレイクを参照する。 | [公開の参照式](https://promilia.wiki/damage)・[ダメージと刻印の検証](https://www.bilibili.com/video/BV1cYCuz9EXR/?t=549) |
| フィールド・シールド条件 | カタルの星響の被ダメージ増加は、所定のシールド中に最終撃が火か地の刻印を消費して成立する。調律2の与ダメージ+10%と退場星閃の攻撃力加算は操作キャラクターに働く。調律6の加算は正式日本版で基礎防御力の40%。被弾によるシールド消耗とジャストガードは、被弾のない計算条件の外にある。 | [正式版のカタル](https://promilia.wiki/hero/108005)・[日本版の調律](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_grade.json) |
| 刻印による強化と複製 | ペイペイの保有による強化と、カタルの消費による弱体は別条件。星臨者は技ごとの発生時点で直近の取得属性を複製する。参照先が上限のときは正式説明では別属性をランダム取得し、計算では再現可能な選び方に置く。 | [ペイペイの技能](https://game8.jp/azurpromilia/846252)・[カタルの技能](https://promilia.wiki/hero/108005)・[星臨者の正式技能](https://promilia.wiki/hero/199001) |
| キボの固有効果 | 最大源脈のEX強度を加算側に置く表示は、ProjectALEの正式版計算画面と一致した。参照画面のURLは未確認。ドラグブレイズの最初の3回の自己特殊ダメージ増加と自己基礎能力+4.7%、夢華の九尾自身の「燃焼」は未反映。 | [ドラグブレイズ](https://promilia.wiki/content/v2/details/pet/500766.json.gz)・[夢華の九尾](https://promilia.wiki/content/v2/details/pet/500611.json.gz) |

### 育成値の照合先

- Lv.100の基礎攻撃力・HP・会心、臨階・好感度、既定装備の部位を正式版データと照合した。星祝と調律は各設定表を参照する。 [キャラクター](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero.json)・[臨階](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/talent_rank.json)・[星祝](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/talent_rune.json)・[好感度](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_favorability_info.json)・[調律](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/hero_grade.json)
- 装備の部位、主ステータス、追加効果は個別の表を参照する。効果名と発動条件は日本語の表記と照合する。 [推奨装備](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/accessory_recommend.json)・[主ステータス](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/accessory_main.json)・[追加効果](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/skill_entry.json)・[セット効果](https://game8.jp/azurpromilia/847912)・[アニマ](https://promilia.ennead.cc/ja/anima)
- キボの継承値と効果量は、絆、能力継承、潜在能力、源脈変異、因子の設定を参照する。 [絆](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/pet_favorability.json)・[能力継承](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/pet_attributeinheritance.json)・[潜在能力](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/apc/kibo_potentials.json)・[源脈変異](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/JP/tables/pet_starsoul.json)・[キボ図鑑](https://github.com/karin0624/AzurPro-Kibodex)
