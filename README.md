# アズールプロミリア DPSシミュレーター

[Web版](https://karin0624.github.io/AzurPro-DPS-Simulator/) · [ドキュメント](docs/README.md)

## ローカルで計算する

Node.js 24以上で、リポジトリ直下から実行します。CLIはWeb版と同じ計算エンジンを追加インストールなしで実行し、編成ごとの結果をMarkdown表で出します。

```sh
node scripts/dps.ts
node scripts/dps.ts 'main=rubina&support1=han-youyou&support2=mitty&duration=240'
node scripts/dps.ts --cases /tmp/azurpro-cases.txt
```

ケースはWeb版の共有URLかクエリで指定します。クエリには `main.characterStage=1` や `support1.kibo=cloneck` などの条件も指定できます。ケースファイルは1行に1件で、戦闘時間や装備が異なるケースを一緒に実行できます。

`--json` で各ケースの条件と編成・メンバー別DPSを保存できます。`--by-character` はキャラごとに本人＋キボDPSと、そのキャラが入った編成のDPSを平均します。`--jobs N` で並列数を調整できます。行動順や命中の内訳を調べる場合は、ローカルスクリプトから [simulate()](src/simulation/simulate.ts) の `timeline` や `damageEvents` を使えます。

## 行動変更前後の比較

編集前に基準JSONを保存し、行動を変えた後に比較します。`--baseline` は保存した条件を読み込み、変更後の計算と差分集計を実行します。次は全キャラを比較する例です。

```sh
node scripts/dps.ts --roster --json > /tmp/azurpro-before.json
# 行動条件を変更
node scripts/dps.ts --baseline /tmp/azurpro-before.json
```

`--roster` は各主力の推奨サポートの先頭を固定し、もう1枠を入れ替えて全キャラを網羅します。任意の条件で比較する場合は、基準保存時に `--cases` または共有URLを使います。

## 連携を更新する

[キャラクター定義](src/simulation/characters/) の `combos.optimalCombos` に技の順番と必要な調律を記載し、[連携一覧](docs/combos.md)も更新します。

- 通常攻撃や派生は、まとまった攻撃が完了するところまで登録します。途中段から始められる場合や準備済みのリソースを消費する場合は、その開始位置からの連携も登録します。
- 星響・星極の片方だけを使える場合と両方使える場合を区別します。支援役には、同じ出場中に重ねられる主要な効果をまとめて付与する連携を含めます。
- 編成ごとの優先順位は設定しません。繰り返し回数はリソースの獲得や派生条件に基づいて決めます。

技や連携を変更したら、次のコマンドで入力条件の判定に使うデータを再生成し、変更に含めます。クールタイム短縮やチャージ回復の上限を確認できない場合は `inputBounds` を省略すると、該当キャラを含む編成ではこの事前判定を使いません。

```sh
node scripts/generate-input-facts.mjs
```
