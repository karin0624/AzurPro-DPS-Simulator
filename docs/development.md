# 編成の比較と連携の更新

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

| オプション | 用途 |
| --- | --- |
| `--by-character` | 各キャラクターが参加した編成について、本人とキボの合計DPSと編成全体のDPSをそれぞれ平均する |
| `--jobs N` | 同時に計算する件数を指定する |
| `--json` | 入力条件、編成全体のDPS、各メンバーのDPSをJSONで出力する |
| `--regression` | [変更前後の比較](../README.md#行動変更前後の比較)で行動順や時刻、効果の変化も調べる。保存時に `--roster` の代わりに指定する。編成と時間を指定しなければ、全編成を60秒と240秒の両方で計算する |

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
