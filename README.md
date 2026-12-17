# アズールプロミリア DPSシミュレーター

『アズールプロミリア』の編成ごとに、総ダメージと平均DPSを計算します。

[Web版を開く](https://karin0624.github.io/AzurPro-DPS-Simulator/)

シミュレーターは、動かない敵1体を攻撃し続けると仮定します。アルゴリズムの詳細は[行動の選び方とDPSの計算方法](docs/specs/simulation.md)、[計算に使う数値と出典](docs/specs/mechanics.md)を参照してください。

## コマンドラインで計算する

Node.js 24以上があれば、依存パッケージのインストールは不要です。リポジトリのルートで次のコマンドを実行すると、初期編成のDPSを表示します。

```sh
node scripts/dps.ts
```

編成を指定するには、Web版のURLを引用符で囲んで渡します。URLの `?` より後の部分だけでも指定できます。次の例では、ルビーナ、寒悠悠、ミィティの編成で240秒間戦います。

```sh
node scripts/dps.ts 'main=rubina&support1=han-youyou&support2=mitty&duration=240'
```

## 行動変更前後の比較

キャラクターの行動を変更する前に、比較する編成と計算結果を保存します。

```sh
node scripts/dps.ts --roster --json > /tmp/azurpro-before.json
```

変更後に次のコマンドを実行すると、保存した条件で再計算します。比較するのは、各キャラクターが参加した編成での「本人＋キボDPS」と「編成DPS」の平均です。

```sh
node scripts/dps.ts --baseline /tmp/azurpro-before.json
```

`--roster` は主力ごとに推奨編成のサポート1人目を固定し、2人目を順に入れ替えます。特定の編成だけを比べるには、保存時に `--roster` の代わりにWeb版のURLを指定します。この場合は編成ごとのDPSの増減を表示します。

[複数の編成の一括計算と連携の更新手順](docs/development.md)

## ライセンス

本プロジェクトの自作コードには [PolyForm Shield License 1.0.0](LICENSE) が適用されます。
個人利用や改変、競合しない目的での商用利用が可能です。このコードを使って本シミュレーターと競合する製品やサービスを提供する場合は、別途許可が必要です。

- [シミュレーターの利用規約](TERMS.md)
- [第三者の権利表記](THIRD-PARTY-NOTICES.md)
