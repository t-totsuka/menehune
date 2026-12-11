# @menehune/i18n

文言の辞書、文言の取り出し（`t`）、日付の書式、言語の決定を、Web のサーバとブラウザで同じコードで提供する。

## 中身

| ファイル | 役割 |
|---|---|
| `messages/{locale}.json` | 辞書の正本（平らなドット区切りのキー → 文言）。`ja.json` が基準の言語 |
| `src/locales.ts` | 使える言語の一覧 `LOCALES`、基準の言語 `DEFAULT_LOCALE`、表示名 `LOCALE_LABELS`、`isLocale` |
| `src/messages.ts` | `loadMessages`、`MessageKey`（`ja.json` のキーから作る型）、`Messages` |
| `src/translate.ts` | `createTranslator`（`{name}` の差し込み。辞書に無いキーは `⟦key⟧`） |
| `src/format-date.ts` | `formatDate`（日本時間・24 時間表記の 6 つの書式。別のタイムゾーンには `(GMT-5)` のようにオフセットを付ける） |
| `src/negotiate.ts` | `negotiateLocale`（保存した言語 → Accept-Language の q の順 → 日本語） |
| `scripts/check-i18n.ts` | 辞書の検査（`pnpm check`） |
| `scripts/import-mock-messages.ts` | モック集の辞書を JSON に移した一度きりのスクリプト。もう実行しない |

## 文言を足す

`messages/ja.json` と `messages/en.json` の両方に同じキーを足す。キーはドット区切りの英小文字・数字・ハイフンで、分類から始める（例：`nav.calendar`、`error.server`）。`pnpm check` がキーの集合の一致、キーの規約、空の値を検査する。

`t` には固定の文言のキーだけを渡す。投稿の本文や表示名など、利用者が書いた文は訳さずにそのまま表示する。

## 言語を足す

次の 4 か所を変える。画面のコードは変えない。

1. 辞書：`messages/{locale}.json` を足す（キーは `ja.json` と同じにする）
2. 一覧：`src/locales.ts` の `LOCALES` に足す（`src/messages.ts` の `MESSAGES` にも辞書を足す。足さないと型検査が失敗する）
3. 表示名：`src/locales.ts` の `LOCALE_LABELS` に、その言語自身で書いた名前を足す
4. 日付の書式：`src/format-date.ts` の `LOCALE_TAGS`（BCP 47 のタグ）と `ASSEMBLERS`（部品の並べ方）に足す
