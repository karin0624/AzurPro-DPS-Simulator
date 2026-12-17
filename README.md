# アズールプロミリア DPSシミュレーター

『アズールプロミリア』の編成ごとに、総ダメージと平均DPSを計算します。

[Web版を開く](https://karin0624.github.io/AzurPro-DPS-Simulator/)

アルゴリズムの詳細は[行動の選び方とDPSの計算方法](docs/specs/simulation.md)、[計算に使う数値と出典](docs/specs/mechanics.md)を参照してください。

## コマンド一覧

各コマンドの詳細やオプションは `node scripts/dps.ts -h` で確認できます。

### 初期編成のDPSを計算する

```sh
node scripts/dps.ts
```

### 編成を指定してDPSを計算する

Web版のURLまたはクエリパラメータを指定します。

```sh
node scripts/dps.ts 'main=rubina&support1=han-youyou&support2=mitty&duration=240'
```

### 複数の編成をまとめて計算する

`cases.txt` にWeb版のURLまたはクエリパラメータを1行に1件ずつ書きます。同じ編成で主力の調律だけを変えて比較することもできます。

```text
main=rubina&support1=han-youyou&support2=mitty&duration=60&main.characterStage=0
main=rubina&support1=han-youyou&support2=mitty&duration=60&main.characterStage=1
```

```sh
node scripts/dps.ts --cases cases.txt
```

### 計算条件と結果を保存する

計算コマンドに `--json` を追加します。

```sh
node scripts/dps.ts --json > before.json
```

### 保存した結果と比較する

保存した条件で再計算し、編成ごとのDPSの増減を表示します。

```sh
node scripts/dps.ts --baseline before.json
```

シミュレーターの変更を検証する手順は[開発ガイド](docs/development.md)を参照してください。

## ライセンス

本プロジェクトの自作コードには [PolyForm Shield License 1.0.0](LICENSE) が適用されます。
個人利用や改変、競合しない目的での商用利用が可能です。このコードを使って本シミュレーターと競合する製品やサービスを提供する場合は、別途許可が必要です。

- [シミュレーターの利用規約](TERMS.md)
- [第三者の権利表記](THIRD-PARTY-NOTICES.md)
