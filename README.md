<div align="center">

**English** | [日本語](./README.ja.md)

# LocalPDF

**100% browser-local, zero-upload, privacy-first PDF studio.**

Merge, split, visually organize, watermark, paginate, scrub metadata, optimize, convert images, and extract text — entirely on your device. Your documents never leave your browser.

### [Try Live Demo — https://shin9625.github.io/localpdf/](https://shin9625.github.io/localpdf/)

_Try instantly in your browser — no installation or `npm run` required. Installable as a **100% offline PWA**._

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-6366f1.svg)](https://shin9625.github.io/localpdf/)
[![PWA: Offline Ready](https://img.shields.io/badge/PWA-100%25%20Offline%20Ready-10b981.svg)](#use-immediately-no-setup)
[![Privacy: 100% Local](https://img.shields.io/badge/Privacy-100%25%20Browser--Local-emerald.svg)](#privacy-guarantee)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![CI](https://github.com/shin9625/localpdf/actions/workflows/ci.yml/badge.svg)](https://github.com/shin9625/localpdf/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/shin9625/localpdf/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/shin9625/localpdf/actions/workflows/deploy-pages.yml)

</div>

---

## Why LocalPDF?

Most online PDF tools ask you to upload contracts, tax filings, medical records, or internal documents to someone else's server. **LocalPDF** brings a full-featured PDF toolkit directly into your browser using modern Web APIs and client-side PDF engines:

- **Instant & zero-setup**: Open the [Live Demo](https://shin9625.github.io/localpdf/) in any modern browser, or install it as a standalone **offline PWA** directly from your browser.
- **Zero uploads**: Files are read into browser memory (`ArrayBuffer` / `Uint8Array`), processed locally, and downloaded directly to disk.
- **No backend required**: Hosted as a static site on GitHub Pages and precached by a Service Worker for full offline use.
- **No tracking or accounts**: No sign-ups, no file-size paywalls, no telemetry.
- **Bilingual by design**: Built-in Japanese (`日本語`) and English (`English`) UI, plus full Japanese/Unicode watermark support.

---

## Features

| Tool / Capability | What It Does |
| --- | --- |
| **Merge PDF** | Combine multiple PDF files into a single document with drag-and-drop reordering and file inspection (page counts & sizes). |
| **Split PDF** | Split by custom page ranges (e.g. `1-3, 5, 8-10`), split every _N_ pages, or extract every page individually — with one-click ZIP download. |
| **Visual Page Organizer** | Interactive thumbnail grid to drag-and-drop reorder pages, rotate clockwise (90° / 180° / 270°), delete pages, or extract selected pages into a new PDF. |
| **Watermark** | Stamp text watermarks in **diagonal**, **center**, or **tiled** layouts with custom opacity, font size, rotation, color, page selection, and **full Japanese / Unicode support**. |
| **Page Numbers** | Add customizable page numbers in 6 positions (top/bottom × left/center/right) with templates (`{page} / {total}`), custom starting number, cover-page skip, margin, font size, opacity, and color. |
| **Metadata Editor & Privacy Scrubber** | Inspect and edit PDF metadata (`Title`, `Author`, `Subject`, `Keywords`, `Creator`, `Producer`) or scrub all identifying metadata in one click before sharing. |
| **Optimize PDF** | Rebuild and compress PDF object streams client-side with before/after size comparison and percentage saved metrics. |
| **Images ↔ PDF Converter** | Convert **PNG / JPEG → PDF** (A4, Letter, or Fit-to-image; portrait/landscape/auto; configurable margins) and **PDF → PNG / JPEG** (configurable render scale/DPI, JPEG quality, page selection, and ZIP archive export). |
| **Text Extractor** | Extract text per page or across the entire document, inspect character counts, and copy or export as plain text (`.txt`) or Markdown (`.md`). |
| **Installable Offline PWA** | Precaches all app bundles and the local `pdfjs-dist` worker via Workbox so LocalPDF can be installed on desktop/mobile and used **100% offline**. |
| **Dark Mode** | First-class light and dark themes powered by Tailwind CSS v4. |
| **Japanese / English i18n** | Instant `JA` / `EN` language toggle persisted in `localStorage`, plus keyboard shortcuts and accessible UI controls. |

---

## Architecture

LocalPDF is a purely static Progressive Web App (PWA) with **zero server-side components**:

```text
Browser (100% Local Execution + Offline Service Worker Cache)
├── React 19 + TypeScript + Tailwind CSS v4 (UI Shell & 8 Tool Views)
├── PWA Service Worker (Workbox precaching app assets + pdf.worker.min.mjs)
├── src/core/
│   ├── mergeSplit.ts  ──▶ pdf-lib (inspect, merge, split, organize, extract)
│   ├── transform.ts   ──▶ pdf-lib + Canvas API (watermark w/ CJK support,
│   │                                          page numbers, metadata, optimize)
│   └── convert.ts     ──▶ pdfjs-dist v5 (local bundled worker: pdf.worker.min.mjs)
│                          + pdf-lib (images → PDF)
│                          + jszip (batch ZIP downloads)
└── src/i18n/, src/hooks/, src/utils/ (JA/EN i18n, keyboard shortcuts, local downloads)
```

### Tech Stack

- **UI & Build**: React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide React
- **Offline & PWA**: [`vite-plugin-pwa`](https://vite-pwa-org.netlify.app/) (Workbox precaching & auto-updating Service Worker)
- **PDF Manipulation**: [`pdf-lib`](https://pdf-lib.js.org/)
- **PDF Rendering & Text Extraction**: [`pdfjs-dist`](https://mozilla.github.io/pdf.js/) v5 with a **locally bundled worker** (`pdfjs-dist/build/pdf.worker.min.mjs`) — no external CDN requests
- **Archive Packaging**: [`jszip`](https://stuk.github.io/jszip/)
- **Testing**: Vitest 3, Testing Library, jsdom

---

## Quick Start

### Use Immediately (No Setup)

1. Open **[https://shin9625.github.io/localpdf/](https://shin9625.github.io/localpdf/)** in Chrome, Edge, Safari, or Firefox.
2. Drop your PDFs or images and start editing immediately — no account or `npm run` needed.
3. *(Optional)* Click **Install App** in the header (or your browser's install prompt) to add LocalPDF to your desktop or home screen for **100% offline** access anytime.

### Local Development (for Contributors)

#### Prerequisites

- **Node.js** 20+ (Node.js 22 recommended)
- **npm** 10+

```bash
# 1. Clone the repository
git clone https://github.com/shin9625/localpdf.git
cd localpdf

# 2. Install dependencies
npm install

# 3. Start the development server
npm run dev
```

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server with HMR. |
| `npm run typecheck` | Run strict TypeScript type checking (`tsc --noEmit`). |
| `npm test` | Run the Vitest unit & component test suite once. |
| `npm run test:watch` | Run Vitest in interactive watch mode. |
| `npm run build` | Build the production static PWA bundle into `dist/`. |
| `npm run preview` | Preview the production build locally. |

---

## Privacy Guarantee

LocalPDF is engineered so that your documents **cannot** be leaked to a server:

1. **No file uploads**: Every PDF and image is read via browser `File` / `ArrayBuffer` APIs and processed strictly in memory.
2. **No external worker CDNs**: `pdf.worker.min.mjs` is bundled with the app and precached locally by the Service Worker rather than fetched from a third-party host.
3. **No analytics or telemetry**: No third-party tracking scripts, beacons, or error-reporting services receive user file contents.
4. **Verifiable in DevTools**: Open your browser's **Network** tab, load a PDF, run any tool, and confirm that **zero** network requests are sent with your file data. Once loaded or installed as a PWA, the app continues working even with your network completely disconnected.

For security architecture details and vulnerability reporting, see [SECURITY.md](./SECURITY.md).

---

## Contributing

Contributions are welcome! Whether you are fixing a bug, adding a PDF capability, improving accessibility, or refining translations, please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.

## License

LocalPDF is open-source software licensed under the [MIT License](./LICENSE).
