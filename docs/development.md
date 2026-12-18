# 開発ガイド

## 開発環境の準備

`npm ci` を実行します。形式検証には [Dafny 4.11.0](https://github.com/dafny-lang/dafny/releases/tag/v4.11.0) を展開し、`dafny` が使えるように PATH を設定します。ブラウザテストの初回は `npx playwright install chromium` を実行します。

## 開発用コマンド一覧

| コマンド                                   | 用途                                                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `npm run dev`                              | 開発サーバーを起動する                                                                               |
| `npm run check`                            | キャラクター定義、入力条件、書式、型を確認する                                                       |
| `npm run verify`                           | Dafny で証明の前提と実装を検証し、生成した JavaScript と本番用ファイルを照合する                     |
| `npm run generate:verified`                | Dafny のソースを変更した後、監査と検証を通った JavaScript で本番用ファイルを更新する                 |
| `npm test`                                 | 形式検証、Node.js のテスト、ビルド、ブラウザテストを順に実行する                                     |
| `npm run update:parties`                   | 全主力の1分・4分の推奨編成を再計算して更新する                                                       |
| `npm run benchmark -- ../before 20`        | 変更前のソースがあるディレクトリを指定し、計算結果の一致と実行時間を比較する。測定回数の既定値は20回 |
| `npm run build` / `npm run preview`        | 公開用ファイルを作成する、または作成済みのサイトをローカルで開く                                     |
| `npx --yes aislop@0.24.2 scan . --changes` | Git の変更分を検査する。`--changes` を外すと対象全体を検査する                                       |

## 推奨編成を選び直す

`npm run update:parties` は、全主力の1分・4分の探索が終わってから[推奨編成](../src/simulation/characters/recommended-parties.ts)をまとめて更新します。計算には数十分かかることがあります。

[候補の一覧](../src/simulation/characters/party-candidates.ts)は更新結果から独立しています。過去の推奨編成を基準に、破壊役とそれ以外のサポートをそれぞれ交代させ、各枠で最も成績のよい交代候補を組ませた場合も比較します。基準の2人と、交代後の編成で最も成績のよい2人について、主力用のキボ2体とサポート用のキボ4体から、3人に異なるキボを割り当てる全通りを試します。候補から外れた編成に、より高いDPSの組み合わせが残る可能性があります。

判定には体勢値19,000〜21,000の5条件での編成DPSの中央値を使います。3条件で通過ライン以下になれば、残りの計算を省きます。現在の推奨編成も比較し、同点首位なら維持します。

## シミュレーションの変更を検証する

### DPSの変化を確認する

変更前に、各主力の60秒の推奨編成と計算結果を保存します。

```sh
node scripts/dps.ts --recommended --duration 60 --json > before.json
```

変更後に、保存した編成でDPSを比較します。推奨編成の定義が変わっても、保存時のメンバーとキボを使います。

```sh
node scripts/dps.ts --baseline before.json
```

編成DPSが変化した編成だけを確認するには `--changed-only` を、比較結果をJSONで取得するには `--json` を比較コマンドに追加します。

### 行動順や発動時刻、効果の変化を確認する

変更前の保存コマンドに `--regression` を追加します。次の例では主力をルビーナに固定し、サポート2人の組み合わせをすべて検証します。サポートの並び順が違う場合は別の編成として扱います。

```sh
node scripts/dps.ts --all-parties --main rubina --duration 240 --regression --json > before.json
```

検証する範囲に合わせて、保存時のオプションを選びます。

- 全主力を対象にするには、`--main rubina` を省きます。
- 推奨編成に絞るには、`--all-parties` を `--recommended` に置き換えます。
- `--all-parties` で列挙するのはキャラクターの組み合わせだけです。調律やキボを変える場合は、[条件をファイルにまとめて](../README.md#複数の編成をまとめて計算する) `--cases cases.txt --regression` を使います。たとえば、サポート1人目のキボをクローネックにするには、クエリの末尾に `&support1.kibo=cloneck` を加えます。

変更後に、保存した条件で差分を確認します。

```sh
node scripts/dps.ts --baseline before.json
```

個々の攻撃を調べるには、[simulate()](../src/simulation/simulate.ts) の戻り値を参照してください。`timeline` に行動、`damageEvents` に命中ごとのダメージが記録されます。

### 実行速度を比較する

変更前に `--benchmark` を付けて、DPSとシミュレーションの実行時間を保存します。

```sh
node scripts/dps.ts --recommended --duration 60 --benchmark --json > before.json
```

変更後に同じ条件で計測し、編成ごとにDPSと実行時間の増減を確認します。

```sh
node scripts/dps.ts --baseline before.json
```

計測は1編成ずつ行い、3回のウォームアップ後に20回実行した時間の中央値を使います。マシンの負荷で実行時間が変わるため、変更前後で他の処理の負荷をそろえてください。

## 連携を更新する

[キャラクター定義](../src/simulation/characters/) の `combos.optimalCombos` に技の順番と調律の条件を記載し、[連携一覧](combos.md)も更新します。

- 通常攻撃は派生先まで含めて登録します。途中の段から始められる場合や、すでに必要なリソースがある場合は、準備を省いた連携も登録します。
- 星響スキルと星極スキルは、片方だけ使える場合と両方使える場合に分けます。サポートには、1回の出場で主要な効果を重ねられる連携も登録します。
- 技を繰り返す回数は、リソースの獲得量や派生条件に合わせます。[連携の選び方](specs/simulation.md)は全編成で共通です。

クールタイムの短縮量やチャージの回復量の上限が不明なときは、`inputBounds` を省略します。そのキャラクターを含む編成では、後続の技を使えるかどうかの事前判定を省きます。

技や連携を変更したら、次のコマンドで事前判定用のデータを再生成し、生成したファイルも一緒にコミットしてください。

```sh
node scripts/generate-input-facts.mjs
```
