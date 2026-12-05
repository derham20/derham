# Derham Word Add-in (`apps/word-addin`)

Microsoft Word taskpane add-in (Office.js) connected directly to `apps/server` for Algerian contract compliance review, clause navigation, native Track Changes rewrites, and grounded AI legal chat.

## Local Development

1. **Install dependencies & trusted localhost HTTPS certificate** (once per machine):
   ```bash
   cd apps/word-addin
   pnpm install
   pnpm certs
   ```
   *(If `pnpm certs` is skipped, Vite automatically falls back to `@vitejs/plugin-basic-ssl`, which requires accepting the self-signed certificate at `https://localhost:3002` in your browser first.)*

2. **Start the add-in dev server** (from repo root):
   ```bash
   make dev-addin
   ```
   This serves the taskpane on `https://localhost:3002` and proxies `/api/*` to `http://localhost:8000/*`.

3. **Sideload `manifest.xml` into Word for the Web**:
   - Open a document in [Word for the Web](https://word.office.com).
   - Go to **Home → Add-ins → More Add-ins** (or **Insert → Office Add-ins**).
   - Switch to **My Add-ins → Upload My Add-in** and select `apps/word-addin/manifest.xml`.
   - Click **Derham Review** in the Home ribbon tab to open the 320px side panel.

   For **Word Desktop (macOS)** sideloading, copy `manifest.xml` to:
   `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/manifest.xml`

## Build & Typecheck

```bash
make check-addin
```
