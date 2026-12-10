# キボ図鑑の資料

最終進化の範囲は、図鑑の進化先がない成熟期と超限体を対象とした。成熟期85体、超限体8体。絆報酬のフラミー、キクギ、大白大黒、ブルル、アザレイ、ハイディは進化先がない幼体期だった。図鑑番号013と013Aのキャバードは、別の個体IDと画像を持つ。 [キボ図鑑のデータ](https://github.com/karin0624/AzurPro-Kibodex/blob/422dcd9eb776dc51868f4ca4764639eb600875c1/public/kibo.sqlite)・[中国版の個体設定](https://github.com/X-Zero-L/AzurPromiliaData/blob/629eb112976d309c0f288b7fa77594ff2ee618a3/CN/tables/pet.json)

図鑑の日本語名、戦闘効果タグ、因子名と説明を用い、輝く因子の候補は中国版の個体別 `specialDna` と照合した。基礎能力値は、星原档案室の中国正式版ビルド3217420のレベル100の値を使った。画面に整数で表示される値は、詳細データの小数を切り捨てた値と照合した。ドラグブレイズの調査報酬にある二つの設定は、どちらもLv.1〜10の同一報酬のため、一組分を計上した。 [日本語原文](https://github.com/KiboTL/text/tree/c78a7b02d1af1569a77e48b32302773fc682b49c/official/table)・[図鑑の資料と収集方法](https://github.com/karin0624/AzurPro-Kibodex/blob/422dcd9eb776dc51868f4ca4764639eb600875c1/docs/architecture.md)・[メイルジャークの正式版データ](https://promilia.wiki/content/v2/details/pet/500295.json.gz)・[ドラグブレイズの正式版データ](https://promilia.wiki/content/v2/details/pet/500766.json.gz)

追加した画像の出典は、図鑑の画像台帳でゲーム内の個体IDから確認できる。 [画像台帳](https://github.com/karin0624/AzurPro-Kibodex/blob/422dcd9eb776dc51868f4ca4764639eb600875c1/data/kibo-image-sources.json)

固定版の図鑑を手元に取得してデータを再生成するには、`npm ci` の後に `node --use-env-proxy scripts/import-kibo-catalog.mjs <図鑑リポジトリのパス>` を実行する。

## 戦闘スキル

追加した78体は、図鑑の戦闘用スキルの枠から特殊スキル、通常のキボスキル、スターリンク攻撃を取得した。名称、再使用時間、刻印の付与・消費、ダメージと支援効果の対象は日本語のLv.5説明と照合した。各段の攻撃力倍率と体勢削りは、中国正式版ビルド3217420の該当する攻撃判定を参照した。例えば、フィンヴォルフの「フロストブレード」は30・35・40フレームに各768.2%で、説明上の合計2304.6%と一致する。 [日本語原文](https://github.com/KiboTL/text/blob/c78a7b02d1af1569a77e48b32302773fc682b49c/official/table/skill_level.jsonl)・[フィンヴォルフの正式版データ](https://promilia.wiki/content/v2/details/pet/500022.json.gz)

判定が有効になるフレームを60 fpsで換算した。継続時間と攻撃回数のみ判明している攻撃は、判定区間内に等間隔に置いた。時刻を確認できなかった弾は原則として入力から0.5秒で命中すると仮定し、同じ時刻の複数の命中も一撃ずつ計算した。広がる弾、跳ね返り、地面に残る攻撃の命中数は、ボスの大きさと立ち位置に左右される。例えば「焔羽の鋭矢」は中央の羽1枚、「増殖雷弾」は大きな弾と小さな弾各1発が接触・爆発するとした。 [サラマンド](https://promilia.wiki/content/v2/details/pet/500058.json.gz)・[エレキカッター](https://promilia.wiki/content/v2/details/pet/500070.json.gz)

「光耀連撃」の最大824.8%は、44・63フレームに各41.2%、268フレームに82.4%、その間に16.5%の光線が40回命中すると再現できる。40回という内訳と配分時刻は、説明の最大値と単発倍率からの推定で、単体に対する実測値は未確認。「種まきの季節」は、成熟まで5秒待ち、その時点の出場キャラクターが5粒を拾うと仮定した。 [光耀連撃の正式版データ](https://promilia.wiki/content/v2/details/pet/500309.json.gz)・[種まきの季節](https://promilia.wiki/pet/500421)

「暗影の鎌」の最後の一撃には、エネミーが失ったHPの32%、上限がキボの攻撃力の488.6%の追加ダメージがある。計測対象のボスには残りHPの設定がないため、この追加ダメージは集計していない。200フレームの同じ判定に設定された24.2%分の体勢削りは計算する。味方のHPが80%を超えることを条件とする効果には満タンの状態を使う。回復量、行動不能、敵の攻撃力や移動速度の低下は、静止した単体ボスへの与ダメージに直接加算しない。 [ニートミットの正式版データ](https://promilia.wiki/content/v2/details/pet/500816.json.gz)・[アズドラーン](https://promilia.wiki/pet/500026)

## 固有効果

追加した78体に図鑑で設定された固有効果は56種類。個体への割り当ては `fPropertyskillList` を参照し、効果文は日本語のスキルデータと照合した。「星灯り」は戦闘時計の20秒ごとに増え、発動時の段階数に応じて光弾を6発ずつ追加する。「聖なる懲戒」の段階数は「光耀連撃」の命中数の推定に依存する。 [正式版の個体設定](https://github.com/X-Zero-L/AzurPromiliaData/blob/629eb112976d309c0f288b7fa77594ff2ee618a3/CN/tables/pet.json)・[固有効果の原文](https://github.com/KiboTL/text/blob/c78a7b02d1af1569a77e48b32302773fc682b49c/official/table/skill_level.jsonl)・[スターミィ](https://promilia.wiki/pet/500118)・[ロイレー](https://promilia.wiki/pet/500309)

「引き裂きの爪」は命中ごとに攻撃力の9.2%分を無属性ダメージの期待値として計算し、「知恵の眼差し」は特殊スキルの与ダメージ補正に期待値4%分を加える。毒・裂傷・燃焼などを確率で付与する効果、裂傷中に発動する「影舞」、会心でブレイク効率が上がる「鉄の蹄」は未反映。キボ自身のエネルギーを回復する「チャージの紋様」は、キボがエネルギーを使う処理がないため集計外。 [ニィトール](https://promilia.wiki/pet/500355)・[イエローアルビ](https://promilia.wiki/pet/500933)・[ヘヴィーロ](https://promilia.wiki/pet/500468)・[クックルク](https://promilia.wiki/pet/500306)
