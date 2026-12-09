# アズールプロミリア DPSシミュレーター

[Web版](https://karin0624.github.io/AzurPro-DPS-Simulator/) · [計算仕様](docs/simulation.md) · [正当性検証](docs/validation/README.md)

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

AIへの指示例

> READMEの手順で基準を保存してから、ブレイク中もペイペイの強化チャージ攻撃4段の後に星極スキルを回すよう変えて、全キャラのDPS増減を表にして。

共通の交代・行動選択は `src/simulation/simulate.ts`、キャラ固有の行動は `src/simulation/characters/` にあります。AIにはケースの指定と変更の指示を渡し、結果はCLIの表を使います。各ケースのJSONやタイムラインは、内訳が必要なときに参照できます。

## Codexで戦闘を検証する

リポジトリを開いたCodexで `/skills` から `validate-battle` を選ぶか、`$validate-battle` をメッセージに含めます。

> $validate-battle に基づいて、validationの中から差が大きい編成を一つ選び、シミュレーターに問題がないか検証して。

文中の「/validate-battle に基づいて」も[検証スキル](.agents/skills/validate-battle/SKILL.md)を使う指示として扱います。映像だけ転記するときは [`$video-timeline`](.agents/skills/video-timeline/SKILL.md) を使います。
