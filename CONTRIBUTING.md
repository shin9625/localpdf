# Contributing to LocalPDF

Thank you for your interest in contributing to **LocalPDF**! We welcome bug reports, feature suggestions, documentation improvements, translations, accessibility fixes, and pull requests.

## Core Principles

Before making changes, please keep LocalPDF's core invariants in mind:

1. **100% browser-local privacy**: Never upload user files, metadata, or extracted text to any server. Never introduce external CDN dependencies for PDF processing, fonts, or `pdfjs-dist` workers.
2. **Zero backend**: Everything must run cleanly in modern browsers from a static `dist/` bundle.
3. **Bilingual support (`ja` & `en`)**: Any new user-facing copy must be added to both Japanese (`ja`) and English (`en`) dictionaries in `src/i18n/translations.ts`.
4. **Accessible & responsive**: Support keyboard navigation, clear ARIA labels, and both light and dark modes.

---

## Local Development Setup

### Prerequisites

- Node.js 20+ (Node.js 22 recommended)
- npm 10+

### Setup & Run

```bash
git clone https://github.com/shin9625/localpdf.git
cd localpdf
npm install
npm run dev
```

### Project Layout

```text
src/
├── core/            # Pure client-side PDF & archive engines (no React dependency)
│   ├── index.ts     # Central public exports for core functions
│   ├── mergeSplit.ts
│   ├── transform.ts
│   └── convert.ts
├── components/      # Shared UI components (Layout, Sidebar, DropZone, Toast, etc.)
│   └── tools/       # Individual tool views (Merge, Split, Organize, Watermark, etc.)
├── hooks/           # Reusable React hooks (e.g. keyboard shortcuts)
├── i18n/            # Japanese/English translations and I18nProvider
├── styles/          # Tailwind CSS v4 entry point and custom tokens
├── types/           # Shared TypeScript interfaces & types (`pdf.ts`)
└── utils/           # Download helpers and file size formatting
```

---

## Coding Conventions

- **TypeScript strict mode**: `tsconfig.json` enforces `strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, and `noFallthroughCasesInSwitch: true`. Avoid `any` unless strictly unavoidable and documented.
- **Keep core logic UI-agnostic**: PDF manipulation functions in `src/core/` should accept `Uint8Array | ArrayBuffer` (`PdfSource`) and return typed results (`Uint8Array`, metadata objects, etc.) so they remain straightforward to unit-test without a DOM where possible.
- **Shared types**: Add or update cross-module contracts in `src/types/pdf.ts`.
- **Styling**: Use Tailwind CSS v4 utility classes and ensure every component looks clean in both light and dark (`dark:`) themes.
- **Clean up object URLs**: Whenever creating `URL.createObjectURL(...)` or temporary canvases for thumbnails/downloads, revoke or release resources promptly to avoid memory leaks on large PDFs.

---

## Running Checks & Tests

Before pushing your branch, verify that all CI checks pass locally:

```bash
# TypeScript typecheck
npm run typecheck

# Unit & component tests
npm test

# Production bundle build
npm run build
```

For rapid iteration on tests, use watch mode:

```bash
npm run test:watch
```

### Writing Tests

- Place test files alongside the code they test using the `*.test.ts` or `*.test.tsx` naming convention inside `src/`.
- Core PDF functions should generate or load real minimal PDFs via `pdf-lib` and verify page counts, rotations, metadata, ranges, and error handling for invalid inputs.
- UI tests use Vitest + `@testing-library/react` + `jsdom`.

---

## Submitting a Pull Request

1. Fork the repository and create a descriptive branch from `main` (e.g. `feat/pdf-bookmark-viewer` or `fix/watermark-rotation`).
2. Keep commits focused and write clear commit messages explaining **why** the change is needed.
3. Update `README.md` / `README.ja.md` if you add a new tool or change user-facing behavior.
4. Run `npm run typecheck`, `npm test`, and `npm run build` locally and confirm all pass.
5. Open a Pull Request against `main` with:
   - A concise summary of the change.
   - Testing notes (and screenshots/GIFs for UI changes in both light and dark mode if applicable).
   - Links to any related issues.

## Reporting Bugs & Requesting Features

- Search existing issues first to avoid duplicates.
- For bug reports, include your browser version, OS, reproduction steps, and (if safe to share) a minimal non-sensitive sample PDF that reproduces the issue.
- **Do not** open public issues for security vulnerabilities — follow [SECURITY.md](./SECURITY.md) instead.
