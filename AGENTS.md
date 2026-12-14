## 開発ルール

作業を始める前に、https://raw.githubusercontent.com/philtzjp/startingpoint/main/START.md を curl で取得して全文を読み、書かれている手順に従ってください。

`vp` コマンドがなければ、[Vite+](https://viteplus.dev/) を入れてください。

スキルは、リポジトリの直下で次を実行して入れます。

```sh
DISABLE_TELEMETRY=1 vp dlx skills add philtzjp/skills -a claude-code -a codex -a cursor -s github -s japanese -s monorepo -s conventions -y
```

commit-msg hook は、clone したあとにリポジトリの直下で `vp config` を一度実行して有効にします。

## コメント

コードそのものを、唯一の正本の仕様とします。メモや説明のコメントを書きません。仕様を別の Markdown ドキュメントに複製して増やしません。

Issue、PR、各コメントには、変更履歴として残す価値のある情報だけを書きます。重複として閉じるときにコメントは要らず、状況の実況や差分の言い換えも書きません。エージェントのモデル名の署名は、誰がどのエージェントでやったかが Git から読み取れないため、必ず付けます。書式は github スキルに従います。

## デプロイ

ロールバック不可能な作業のみ確認を行う。ビルドステップがデプロイを含む場合などに注意し、意図せぬ変更によるダウンタイムを発生させないように心がけつつ、コンテキスト的に、自律的な作業を求められている・包括的な許可を与えられていると判断できる場合は作業を継続する。

エージェントがすでに実行できる操作（`pulumi up` や、Actions の `workflow_dispatch` によるデプロイなど）の許可を求めても、何も増えません。守りは確認ではなく、次の技術的な規則に置きます。デプロイやリリースのワークフローは `workflow_dispatch` の手動実行だけです。方針は START.md の「デプロイの方針」に従います。
