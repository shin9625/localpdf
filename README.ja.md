<div align="center">

[English](./README.md) | **日本語**

# LocalPDF

**100% ブラウザ完結・アップロード不要のプライバシー重視 PDF スタジオ**

PDF の結合・分割・ビジュアルページ整理・透かし追加・ページ番号付与・メタデータ編集＆削除・最適化・画像相互変換・テキスト抽出を、すべてお使いの端末内だけで完結。大切なファイルが外部サーバーへ送信されることは一切ありません。

### [今すぐブラウザで使う（Live Demo）— https://shin9625.github.io/localpdf/](https://shin9625.github.io/localpdf/)

_インストールや `npm run` は不要です。ブラウザを開くだけですぐ使え、**100% オフライン対応 PWA アプリ**として端末にインストールもできます。_

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-6366f1.svg)](https://shin9625.github.io/localpdf/)
[![PWA: Offline Ready](https://img.shields.io/badge/PWA-100%25%20Offline%20Ready-10b981.svg)](#すぐに使うセットアップ不要)
[![Privacy: 100% Local](https://img.shields.io/badge/Privacy-100%25%20Browser--Local-emerald.svg)](#プライバシー保証)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![CI](https://github.com/shin9625/localpdf/actions/workflows/ci.yml/badge.svg)](https://github.com/shin9625/localpdf/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/shin9625/localpdf/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/shin9625/localpdf/actions/workflows/deploy-pages.yml)

</div>

---

## なぜ LocalPDF なのか？

一般的なオンライン PDF ツールでは、契約書・確定申告書類・社内資料などの機密ファイルを第三者のサーバーへアップロードする必要があります。**LocalPDF** は、モダンな Web API とクライアントサイド PDF エンジンを組み合わせることで、ブラウザ上だけで本格的な PDF 編集を実現します。

- **セットアップ不要ですぐ使える**: [Live Demo](https://shin9625.github.io/localpdf/) を開くだけで即利用可能。さらに **PWA として端末にインストール**すれば、完全にオフラインでも動作します。
- **アップロード一切なし**: ファイルはブラウザのメモリ上（`ArrayBuffer` / `Uint8Array`）で直接処理され、そのまま端末へダウンロードされます。
- **バックエンド不要**: GitHub Pages 上の静的サイトとして配信され、Service Worker が全アセットをキャッシュします。
- **アカウント・トラッキングなし**: 会員登録・ファイルサイズ課金・行動追跡は一切ありません。
- **日本語ファースト対応**: 日本語 / 英語のバイリンガル UI に加え、日本語・Unicode テキストの透かし描画にも対応しています。

---

## 機能一覧

| ツール / 機能 | 内容 |
| --- | --- |
| **PDF 結合 (Merge)** | 複数の PDF をドラッグ＆ドロップで並べ替えて 1 つのファイルに結合。ページ数やファイルサイズの事前確認にも対応。 |
| **PDF 分割 (Split)** | ページ範囲指定（例: `1-3, 5, 8-10`）、_N_ ページごとの自動分割、全ページの個別抽出に対応。ZIP で一括ダウンロード可能。 |
| **ビジュアルページ整理 (Organize)** | サムネイル一覧を見ながらドラッグ＆ドロップでページ並べ替え、90° / 180° / 270° の回転、不要ページの削除、選択ページだけの抽出が可能。 |
| **透かし追加 (Watermark)** | **斜め（対角）**・**中央**・**タイル状**レイアウトに対応。不透明度・文字サイズ・角度・色・対象ページを調整でき、**日本語 / Unicode 文字を綺麗に描画**。 |
| **ページ番号付与 (Page Numbers)** | 上下×左中右の 6 箇所に配置可能。`{page} / {total}` などの書式テンプレート、開始番号、表紙（1ページ目）のスキップ、余白・フォントサイズ・色・不透明度を設定可能。 |
| **メタデータ編集＆プライバシー削除 (Metadata & Scrubber)** | タイトル・作成者・サブタイトル・キーワード・作成アプリケーション・PDF 変換ツールを確認・編集。配布前のワンクリック全消去（プライバシースクラブ）にも対応。 |
| **PDF 最適化 (Optimize)** | クライアントサイドでオブジェクトストリームを再構築・圧縮し、最適化前後のファイルサイズと削減率を表示。 |
| **画像 ↔ PDF 変換 (Convert)** | **PNG / JPEG → PDF**（A4 / Letter / 画像サイズフィット、縦横/自動向き、余白調整）と **PDF → PNG / JPEG**（解像度スケール・JPEG 品質・ページ範囲指定・ZIP 一括出力）の双方向変換。 |
| **テキスト抽出 (Extract Text)** | ページ単位または全文のテキストを抽出し、文字数を表示。クリップボードコピーやプレーンテキスト（`.txt`）・Markdown（`.md`）での保存に対応。 |
| **オフライン対応 PWA** | Workbox によりアプリ本体とローカルバンドル済み `pdfjs-dist` Worker を事前キャッシュ。PC・スマホにアプリとしてインストールし、**完全オフライン**で利用可能。 |
| **ダークモード** | Tailwind CSS v4 によるライト / ダークテーマの即時切り替え。 |
| **日本語 / 英語 i18n** | `localStorage` に設定を保存する日英切り替え機能、キーボードショートカット、アクセシブルな操作設計。 |

---

## アーキテクチャ

LocalPDF は**バックエンドを持たない完全静的 PWA（Progressive Web App）**です。

```text
ブラウザ（100% ローカル実行 + オフライン Service Worker キャッシュ）
├── React 19 + TypeScript + Tailwind CSS v4（UI シェル & 8 種のツール画面）
├── PWA Service Worker（Workbox による全アセット + pdf.worker.min.mjs 事前キャッシュ）
├── src/core/
│   ├── mergeSplit.ts  ──▶ pdf-lib（解析・結合・分割・ページ整理・抽出）
│   ├── transform.ts   ──▶ pdf-lib + Canvas API（日本語対応透かし・ページ番号・
│   │                                            メタデータ編集/削除・最適化）
│   └── convert.ts     ──▶ pdfjs-dist v5（ローカルバンドル済み pdf.worker.min.mjs）
│                          + pdf-lib（画像 → PDF 変換）
│                          + jszip（複数ファイル ZIP 生成）
└── src/i18n/, src/hooks/, src/utils/（日英 i18n・ショートカット・ローカル保存）
```

### 技術スタック

- **UI・ビルド**: React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide React
- **オフライン・PWA**: [`vite-plugin-pwa`](https://vite-pwa-org.netlify.app/)（Workbox による事前キャッシュ＆自動更新 Service Worker）
- **PDF 構造操作**: [`pdf-lib`](https://pdf-lib.js.org/)
- **PDF 描画・テキスト抽出**: [`pdfjs-dist`](https://mozilla.github.io/pdf.js/) v5（**ローカルバンドル Worker** `pdfjs-dist/build/pdf.worker.min.mjs` を使用し、外部 CDN へ一切アクセスしません）
- **ZIP アーカイブ生成**: [`jszip`](https://stuk.github.io/jszip/)
- **テスト**: Vitest 3, Testing Library, jsdom

---

## クイックスタート

### すぐに使う（セットアップ不要）

1. Chrome / Edge / Safari / Firefox で **[https://shin9625.github.io/localpdf/](https://shin9625.github.io/localpdf/)** を開きます。
2. PDF や画像をドラッグ＆ドロップするだけですぐに編集できます（アカウント登録や `npm run` は不要）。
3. *（任意）* ヘッダーの **アプリをインストール** ボタン（またはブラウザのインストールアイコン）から端末に追加すると、いつでも **100% オフライン**で起動できます。

### ローカル開発手順（コントリビューター向け）

#### 動作要件

- **Node.js** 20 以上（Node.js 22 推奨）
- **npm** 10 以上

```bash
# 1. リポジトリをクローン
git clone https://github.com/shin9625/localpdf.git
cd localpdf

# 2. 依存関係をインストール
npm install

# 3. 開発サーバーを起動
npm run dev
```

### 利用可能なスクリプト

| コマンド | 説明 |
| --- | --- |
| `npm run dev` | HMR 対応の Vite 開発サーバーを起動します。 |
| `npm run typecheck` | TypeScript の厳格な型チェック（`tsc --noEmit`）を実行します。 |
| `npm test` | Vitest の単体・コンポーネントテストを一括実行します。 |
| `npm run test:watch` | Vitest をウォッチモードで起動します。 |
| `npm run build` | 本番用の静的 PWA バンドルを `dist/` にビルドします。 |
| `npm run preview` | ビルド済み成果物をローカルでプレビューします。 |

---

## プライバシー保証

LocalPDF は、ユーザーのドキュメントが外部へ流出しない設計を徹底しています。

1. **ファイルアップロードゼロ**: すべての PDF・画像はブラウザの `File` / `ArrayBuffer` API でメモリ上に読み込まれ、端末内でのみ処理されます。
2. **外部 CDN への依存なし**: PDF レンダリング用の `pdf.worker.min.mjs` はアプリ本体にローカルバンドルされ、Service Worker によって端末内にキャッシュされるため、外部ホストからスクリプトを取得しません。
3. **アナリティクス・テレメトリなし**: 行動計測スクリプトや外部エラー収集サービスへユーザーデータが送信されることはありません。
4. **開発者ツールで検証可能**: ブラウザの **Network（ネットワーク）** タブを開いた状態で PDF を読み込んで編集しても、ファイルデータを含む通信が一切発生しないことを確認できます。読み込み後や PWA インストール後は、ネットワークを完全に切断した状態でも動作します。

セキュリティ設計の詳細や脆弱性の報告方法については [SECURITY.md](./SECURITY.md) をご覧ください。

---

## コントリビューション

バグ修正、新機能の追加、アクセシビリティ改善、翻訳のブラッシュアップなど、あらゆる貢献を歓迎します。Pull Request を送る前に [CONTRIBUTING.md](./CONTRIBUTING.md) をご確認ください。

## ライセンス

LocalPDF は [MIT License](./LICENSE) のもとで公開されているオープンソースソフトウェアです。
