# 星と暦（menehune）

[![CI](https://github.com/t-totsuka/menehune/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/t-totsuka/menehune/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/t-totsuka/menehune/graph/badge.svg)](https://codecov.io/gh/t-totsuka/menehune)

日本の暦と天文の情報を日付ごとに見られ、ログインしたユーザがその日付に紐づけて記事を投稿し、コメントでやりとりできる Web サービスです。UI は日本語と英語で表示します。

- **暦**：六曜、旧暦、月齢、二十四節気、七十二候、雑節、祝日
- **天文**：惑星現象、月の満ち欠けと位置、日月の出没、全天星図
- **投稿とコメント**：日付に紐づく記事、ツリー状のコメント、位置と天気

## 技術構成

| 領域 | 使っているもの |
|---|---|
| Web | Next.js（`apps/web`） |
| API | Hono（`apps/api`） |
| DB | PostgreSQL 18 + PostGIS、Drizzle（`packages/db`） |
| 共有 | 辞書（`packages/i18n`）、デザイントークン（`packages/design-tokens`）、共通の型（`packages/shared`） |
| テスト | Vitest（単体、結合）、Playwright（E2E） |
| 開発環境 | Docker Compose、pnpm ワークスペース |

## はじめかた

ホストに要るのは Docker（Compose v2）だけです。Node.js と pnpm は開発用のイメージに入っています。

```bash
cp .env.example .env
docker compose up -d
```

`api` と `web` が `healthy` になったら http://localhost:3000 を開きます（状態は `docker compose ps` で確かめます）。

## 検査

```bash
docker compose run --rm -w /workspace api pnpm typecheck          # 型
docker compose run --rm -w /workspace api pnpm lint               # ESLint
docker compose run --rm -w /workspace api pnpm test               # 単体テスト
docker compose run --rm -w /workspace api pnpm test:coverage      # 単体テスト＋カバレッジ（coverage/）
docker compose run --rm -w /workspace api pnpm test:integration   # 結合テスト（DB を使う）
docker compose --profile e2e run --rm e2e                         # E2E
```

PR を出すと、GitHub Actions が型、lint、単体テスト、結合テスト、モック集の検査を実行し、カバレッジを Codecov に送ります。

## 開発の進め方

- `main` には直接コミットしません。ブランチを切り、PR を出して **Squash and merge** します。CI がすべて通らないとマージできません。
- 機能は仕様駆動で作ります。仕様は `.kiro/specs/`、プロジェクト全体の取り決めは `.kiro/steering/` にあります。
- 起動、検査、機能の足し方、規約の詳細は [docs/development.md](docs/development.md) を見てください。

## ディレクトリ

```
apps/        web（Next.js）、api（Hono）
packages/    db、i18n、design-tokens、shared
e2e/         Playwright の E2E
mockups/     確定済みの UI モック集（画面と用語の基準）
docs/        開発の手順書
.kiro/       仕様と steering
```
