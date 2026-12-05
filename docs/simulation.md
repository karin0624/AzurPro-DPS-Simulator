# 初期版の計算仕様

## 戦闘条件

固定編成はLv.100、無凸、スキルLv.12の塗山小玉・メイプル・メーツァで構成する。各キャラクターはLv.100の無凸モチーフアニマと、伝説品質・強化+15・重ね+6の推奨装備を使う。キボはLv.100、スキルLv.5、絆Lv.10で、表の因子を装備する。 [アニマ](https://azuprohub.com/zh-cn/lingzi/)・[キボ](https://github.com/karin0624/AzurPro-Kibodex)・[絆](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/pet_favorability.json)・[能力継承](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/pet_attributeinheritance.json)

| キャラクター | 行動方針 | アニマ／装備             | キボ         | 因子                     |
| ------------ | -------- | ------------------------ | ------------ | ------------------------ |
| 塗山小玉     | 主力     | 花ノ舞／大空の調べ       | モルフォーレ | 破竹の勢い、抜け目ない   |
| メイプル     | 刻印供給 | 未来のスター／破陣の勇志 | モフリーネ   | 享楽主義、焦燥           |
| メーツァ     | バフ維持 | 新生／慈悲の光           | フログレーミ | 応援上手・卓越、頭脳明晰 |

敵はLv.100・防御力1,000・属性相性等倍の単体で、戦闘中は静止し、通常の体勢を維持する。防御力は正式版Lv.100の基礎防御と無属性のメイズゲイザーの防御係数1.00に基づく。 [難易度テーブル](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/template_difficulty.json)・[基礎値テーブル](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/template_value.json)・[敵データ](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/enemy.json)

## 行動選択

戦闘は刻印・星極チャージともに0で開始する。行動や一連の連携が終わるたびに、バフ・デバフ維持、刻印供給、主力の順に出場者を選ぶ。同順位では固定編成の並び順を使う。

- メイプルは小玉の技に必要な光の刻印が不足すると、チャージ攻撃または星極から星響2段につなぎ、退場時に星閃を発動する。
- メーツァは担当効果の更新時に、使用可能な星極、星響、チャージ攻撃の順に動く。
- 小玉は登場時に星閃を発動する。縁結びまではチャージ攻撃を使い、縁結び値が100に達した命中で風の刻印を2枚得る。通常時の通常攻撃は5段で、5段目の命中で風を1枚得る。 [開発元のキャラ資料](https://www.taptap.cn/moment/872989418015688261)
- 小玉は連携を終えるたびに、使用可能な星極と縁結び中の星響を優先する。縁結び中の合間は、風の刻印があり連携が間に合うときに通常3段から強化特殊チャージへつなぎ、それ以外は強化チャージを使う。星響・星極の後の特殊チャージは、派生時点の縁結びに応じた形態で発動する。特殊チャージと強化特殊チャージは、風を1枚消費できるときにEXダメージを追加する。 [日本語スキル説明](https://game8.jp/azurpromilia/846241)・[正式版の実戦ガイド](https://azuprohub.com/zh-cn/guides/tushan-xiaoyu-build/)
- 支援キボは担当効果の終了とクールタイムの回復が揃うと、効果を発動できる行動を要求する。頭脳明晰はフログレーミの攻撃が命中すると発動する。モフリーネ自身の効果はメイプルの出場中に更新する。モルフォーレは小玉の出場中に特殊スキルを使う。通常のキボスキルは出場キャラクターの攻撃から自動発動する。

## 集計と推定条件

計算ボタンは、60秒までに命中した通常・EX・真ダメージを集計する。通常とEXの集計は会心率に基づく期待値を使う。タイムラインの時刻は行動の開始時点を示し、各行のダメージはその行動に由来する時間内の命中を合計する。 中国正式版の公開データに基づく星原档案室の参照式を使う。 [参照式](https://promilia.wiki/damage)

技能倍率と確認できる命中・刻印判定は中国正式版（PC 3217420）に基づく。判定フレームは60 fpsで換算する。小玉の通常攻撃は連携単位で表示する。通常時の3・4段は合算し、弾の生成フレームは着弾時刻の近似とする。通常攻撃1段は0.5秒、強化チャージ1回は1.5秒として扱う。 [小玉の判定データ](https://promilia.wiki/content/v2/details/hero/101010.json.gz)・[メイプルの判定データ](https://promilia.wiki/content/v2/details/hero/199008.json.gz)・[メーツァの判定データ](https://promilia.wiki/content/v2/details/hero/107002.json.gz)

星極チャージの自然回復は、正式版の出場・控え別の基礎速度を毎秒集計する。攻撃の命中回復は命中したキャラクターに計上する。風・木の消費時の追加効果はCBT3の検証値を使う。光刻印の追撃は5秒間隔で発動可能になる。 [自然回復の基礎値](https://github.com/X-Zero-L/AzurPromiliaData/blob/9af959edb37ddbd432402ade149afcbf05c15963/CN/tables/template_value.json)・[刻印の検証](https://ap-cbt3.csxylic.com/strategy/damage-formula/)

一部の操作間隔・命中間隔と焦燥のCT換算は推定値を使う。もふもふ爆弾は単体に小爆弾4発が当たる条件で計算する。出場者はメイプルの法陣内に留まり、メーツァの回復はチーム全員に届く。蝶生の種による継続回復の判定間隔は1秒とする。 [モフリーネ](https://promilia.wiki/pet/500313)・[メイプル](https://promilia.wiki/hero/199008)・[メーツァ](https://promilia.wiki/hero/107002)
