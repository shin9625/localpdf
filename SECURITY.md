# Security Policy

## Privacy-First Architecture

**LocalPDF** is designed from the ground up to keep user documents strictly private:

- **100% browser-local execution**: All PDF parsing, rendering, merging, splitting, watermarking, metadata editing/scrubbing, optimization, image conversion, and text extraction execute exclusively inside the user's browser.
- **No network upload of user files**: LocalPDF has no backend server and never transmits user PDFs, images, metadata, or extracted text over the network.
- **No external PDF worker CDN**: The `pdfjs-dist` worker (`pdf.worker.min.mjs`) is bundled locally into the application build rather than loaded from third-party CDNs.
- **No telemetry or tracking**: No analytics, error-tracking SDKs, or third-party scripts receive document content or filenames.

### Client-Side Security Considerations

Because LocalPDF opens and renders user-supplied PDF files in the browser, our primary security boundary is **client-side safety against maliciously crafted PDFs and browser-level attacks**:

- Avoid injecting unsanitized PDF metadata or extracted text into raw HTML (`dangerouslySetInnerHTML`, `innerHTML`).
- Keep `pdfjs-dist`, `pdf-lib`, `jszip`, and frontend dependencies up to date with upstream security advisories.
- When self-hosting LocalPDF, we recommend serving it with a strict `Content-Security-Policy` (e.g. `connect-src 'self' blob: data:; default-src 'self';`) so the browser itself enforces the zero-upload guarantee.

---

## Supported Versions

Security updates are applied to the latest release on the `main` branch.

| Version | Supported |
| --- | --- |
| `1.x` (`main`) | Yes |
| `< 1.0` | No |

---

## Reporting a Vulnerability

If you discover a security or privacy vulnerability in LocalPDF (for example: unexpected network exfiltration, XSS via crafted PDF metadata/text, prototype pollution, or a vulnerable dependency), **please do not disclose it in a public GitHub issue**.

Instead, please report it privately using one of the following methods:

1. **GitHub Security Advisories (preferred)**: Use the **"Report a vulnerability"** button on the repository's **Security** tab to open a private security advisory.
2. **Direct maintainer contact**: If GitHub Security Advisories are unavailable on a fork or mirror, contact the repository maintainers privately before any public disclosure.

### What to Include

To help us reproduce and resolve the issue quickly, please include:

- A clear description of the vulnerability and its potential impact.
- Step-by-step reproduction instructions (or a minimal, non-sensitive proof-of-concept PDF).
- Affected browser(s), operating system, and LocalPDF version or commit SHA.
- Any suggested mitigation or patch, if you have one.

### Response & Disclosure Timeline

- **Acknowledgment**: We aim to acknowledge receipt of vulnerability reports within **3 business days**.
- **Assessment & fix**: We will investigate, confirm severity, and work on a fix as quickly as possible.
- **Coordinated disclosure**: We ask for reasonable time to ship a patch before public disclosure, and we will gladly credit reporters in the release notes unless anonymity is requested.
