# 開発用コマンド一覧

Node.js 24 以上で `npm ci` を実行します。形式検証には [Dafny 4.11.0](https://github.com/dafny-lang/dafny/releases/tag/v4.11.0) を展開し、`dafny` が使えるように PATH を設定します。ブラウザテストの初回は `npx playwright install chromium` を実行します。

| コマンド                                   | 用途                                                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `npm run dev`                              | 開発サーバーを起動する                                                                               |
| `npm run check`                            | キャラクター定義、入力条件、書式、型を確認する                                                       |
| `npm run verify`                           | Dafny で証明の前提と実装を検証し、生成した JavaScript と本番用ファイルを照合する                     |
| `npm run generate:verified`                | Dafny のソースを変更した後、監査と検証を通った JavaScript で本番用ファイルを更新する                 |
| `npm test`                                 | 形式検証、Node.js のテスト、ビルド、ブラウザテストを順に実行する                                     |
| `npm run benchmark -- ../before 20`        | 変更前のソースがあるディレクトリを指定し、計算結果の一致と実行時間を比較する。測定回数の既定値は20回 |
| `npm run build` / `npm run preview`        | 公開用ファイルを作成する、または作成済みのサイトをローカルで開く                                     |
| `npx --yes aislop@0.24.2 scan . --changes` | Git の変更分を検査する。`--changes` を外すと対象全体を検査する                                       |
| `node scripts/dps.ts`                      | [編成を指定して計算する](../README.md#コマンドラインで計算する)                                      |

## 推奨編成を選び直す

`node scripts/optimize-party.ts` を実行すると、主力と戦闘時間ごとに、候補の中で編成全体の平均DPSが最も高かった編成を出力します。[推奨編成](../src/simulation/characters/presets.ts)の更新に使います。通常のDPS計算には影響しません。

## 複数の編成をまとめて計算する

Web版のURLかクエリを1行に1件ずつ `cases.txt` に書きます。たとえば、同じ編成で主力の調律だけを変える場合は次のように指定します。

```text
main=rubina&support1=han-youyou&support2=mitty&duration=60&main.characterStage=0
main=rubina&support1=han-youyou&support2=mitty&duration=60&main.characterStage=1
```

```sh
node scripts/dps.ts --cases cases.txt
```

結果は入力順にMarkdownの表で表示されます。キボも指定できます。たとえば、サポート1人目のキボをクローネックにするには、行末に `&support1.kibo=cloneck` を加えます。

| オプション       | 用途                                                                                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--by-character` | 各キャラクターが参加した編成について、本人とキボの合計DPSと編成全体のDPSをそれぞれ平均する                                                                                                   |
| `--jobs N`       | 同時に計算する件数を指定する                                                                                                                                                                 |
| `--json`         | 入力条件、編成全体のDPS、各メンバーのDPSをJSONで出力する                                                                                                                                     |
| `--regression`   | [変更前後の比較](../README.md#行動変更前後の比較)で行動順や時刻、効果の変化も調べる。保存時に `--roster` の代わりに指定する。編成と時間を指定しなければ、全編成を60秒と240秒の両方で計算する |

個々の攻撃を調べるには、[simulate()](../src/simulation/simulate.ts) の戻り値を参照してください。`timeline` に行動、`damageEvents` に命中ごとのダメージが記録されます。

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
