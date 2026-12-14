# AI Studio Permanent QA & Zero-Drift Auto-Sync ZIP Protocol — Throne of Immortals

This repository enforces a permanent **10-Pair Agent + Supreme Supervisor Double-Verification Protocol** and a **Zero-Drift Live Filesystem Source ZIP Exporter** for **Throne of Immortals**.

---

## 1. Canonical Locked Baseline (Zero-Regression Lock)

Every code change, bug fix, UI adjustment, or refactor MUST preserve 100% of these invariants:

1. **Canonical GitHub Repository**
   - URL: `https://github.com/bhattacharyareena1986-create/big-big`
   - Owner: strictly `bhattacharyareena1986-create` (`reena` with `n`, never with `m`).
   - Repository slug: strictly lowercase `big-big` (never capitalized).
   - Enforced automatically by `scripts/block-junk.mjs` and `scripts/verify-all.mjs`.

2. **Main Menu & Visual Core**
   - Files: `src/components/MainMenu.tsx`, `src/components/RainbowKineticText.tsx`, `src/components/TitleLockup.tsx`, `src/components/GameModals.tsx`, `src/index.css`, `src/game/models.ts`.
   - 3-column Main Menu (`SETTINGS | GEMINI TESTING | CREDITS`), 3D Rainbow Title, Spiders, Silk Web, RGB Borders, Credits Banner, Fireflies (`--ff-x`/`--ff-y`/`--ff-x2`/`--ff-y2`), Tap Sparks (`--tx`/`--ty`), and `isBundledLocalAssetPresent` portrait guard.

3. **Owner Lock & VIP Recovery**
   - Files: `src/components/GeminiTestingModal.tsx`, `src/game/geminiTelemetryStore.ts`, `src/game/geminiTesting.test.ts`.
   - `"ONLY FOR THE OWNER"` lock screen, passcode `"sandeep"`, 5-tap stealth hint, and red `"FORGOT PASSWORD"` VIP recovery supporting exact names: `Sandeep`, `Shreyan`, `Kairabh`.

4. **GEMINI TESTING Diagnostic OS**
   - Files: `src/components/GeminiLiveTelemetryOverlay.tsx`, `src/game/geminiAutoTester.ts`, `src/game/geminiPdfReport.ts`.
   - Live Telemetry HUD, 7-Phase Auto Screen Test, PDF 1.4 & Copy export.

5. **Android 11 & Mobile CSS Hygiene**
   - File: `src/compat/android11CssCompat.ts`.
   - Strict Hex / `rgba()` CSS ONLY in runtime `src/**` — ZERO `oklch()`, `oklab()`, `color-mix()`, or `backdrop-blur`.
   - Player save data (`localStorage` / `IndexedDB`) 100% preserved.
   - Root-anchored `.gitignore` (`/build/`, `/dist/`, `/android/app/build/`).

6. **18-Control Android OTA & CI Guards**
   - `src/main.tsx` (`notifyOtaAppReadyOnce`, `clearWebViewCachesOnNativeStartup`)
   - `src/game/otaUpdateService.ts`, `src/game/otaVersion.ts`, `src/components/UpdateModal.tsx`, `src/game/otaUpdateService.test.ts`
   - `vite.config.ts` (`base: './'` + `__APP_WEB_VERSION__`, `__APP_OTA_VERSION__`, `__APP_GIT_SHA__`, `__APP_BUILD_NUMBER__`, `__APP_BUILD_TIMESTAMP__`, `__APP_NATIVE_BUILD_CODE__`)
   - `capacitor.config.json` (`autoUpdate: false`, `appReadyTimeout: 30000`, `responseTimeout: 60`)
   - `android/app/proguard-rules.pro` (`ee.forgr.capacitor_updater.**`, `com.getcapacitor.**`)
   - `android/app/src/main/java/com/throneofimmortals/game/MainActivity.java`
   - `scripts/block-junk.mjs`, `scripts/ci-build-apk.sh`, `scripts/verify-all.mjs`
   - `.github/workflows/build-apk.yml`, `.github/workflows/backup-snapshot.yml` (`--latest=false`)
   - `package.json` (`geminiTesting.test.ts`, `otaUpdateService.test.ts`, `quickSourceZipExporter.test.ts` in `npm test`, plus `"verify:all": "node scripts/verify-all.mjs"`).

---

## 2. Permanent Zero-Drift Preview-Only Source ZIP Exporter

Maintained across `src/dev/QuickSourceZipExporter.tsx`, `src/dev/devSourceZipMiddleware.ts`, `src/dev/zipExporterUtils.ts`, `src/main.tsx`, and `vite.config.ts`:

1. **Strict Preview-Only Isolation**
   - `shouldShowPreviewZipExporter({ isDev, isNativePlatform })` returns `true` ONLY when `isDev === true && isNativePlatform === false`.
   - Production `dist/` bundles strip `QuickSourceZipExporter` and `zipExporterUtils` via `vite.config.ts` (`apply: 'build'`). Installed Android APKs render ZERO ZIP DOM nodes and include ZERO dev middleware.

2. **Live Disk Sync (Zero Hardcoded File Lists)**
   - Dev-only Vite middleware (`apply: 'serve'`) serves:
     - `GET /__dev_source_zip/manifest` (`Cache-Control: no-store, no-cache, must-revalidate`)
     - `GET /__dev_source_zip/file?path=...` (`Cache-Control: no-store`, strict HTTP 403 path-traversal & secret defense, lossless binary + UTF-8 streaming).
   - Every click on `📦 ZIP` walks the live repository root on disk, capturing all real files (`src/**`, `public/**`, `scripts/**`, `.github/**`, `android/**` source/config, `AI_STUDIO_PERMANENT_QA_PROTOCOL.md`, root configs) while excluding `.git/`, `node_modules/`, `dist/`, `dev-dist/`, `/build/`, `android/build/`, `android/app/build/`, `android/.gradle/`, `.vite/`, `.cache/`, `coverage/`, `.aistudio/`, `.playwright-cli/`, `*.log`, `*.apk`, `*.aab`, `.DS_Store`, `Thumbs.db`, local `.env*` secrets (keeping `.env.example`), and `Throne-of-Immortals.zip`.

3. **Yellow-Track Rainbow Progress Bar & Live ETA**
   - Strict Hex / `rgba()` CSS only.
   - Yellow track (`#facc15` background, `#eab308` border, dark inner shadow) + smooth Rainbow fill (`#FF0055 -> #FF7A00 -> #FFE600 -> #00E676 -> #00C8FF -> #7C4DFF -> #FF00D4`).
   - Phase 1 (`0%`–`70%`): real byte-weighted file reads. Phase 2 (`70%`–`100%`): real async ZIP packing.
   - Live `%` + dynamic ETA (`Calculating...` -> `~Ns left` -> `0s — Ready!`), double-click lock, auto-download of `Throne-of-Immortals.zip` at `100%`, clean object-URL revocation, and `Retry` / `Dismiss` recovery.

---

## 3. 10-Pair Agent + Supreme Supervisor Double-Verification Pipeline

For every engineering change, execute Pairs 1–10 sequentially with adversarial Supreme review (up to 3 retry cycles on any rejection):

1. **Pair 1 (Agent 1 + Supreme 1)** — Live-Filesystem & Zero-Hardcoding Architect
2. **Pair 2 (Agent 2 + Supreme 2)** — Dynamic Mutation Proof Tester (`ADD v1-initial` -> `EDIT v2-updated` -> `DELETE` + 100% SHA-256 Disk Parity + `unzip -tq` EXIT 0)
3. **Pair 3 (Agent 3 + Supreme 3)** — Preview-Only & Android APK Isolation + CSS Hygiene Auditor
4. **Pair 4 (Agent 4 + Supreme 4)** — Live Chromium Rainbow Bar, ETA & Auto-Download Tester
5. **Pair 5 (Agent 5 + Supreme 5)** — Canonical Naming, Spelling & Typo Auto-Healer
6. **Pair 6 (Agent 6 + Supreme 6)** — Interactive Gameplay, Owner Lock (`sandeep`, 5-tap hint, VIP recovery `Sandeep`/`Shreyan`/`Kairabh`) & Diagnostics Playtester
7. **Pair 7 (Agent 7 + Supreme 7)** — 18-Control Android OTA & CI/Workflow Auditor
8. **Pair 8 (Agent 8 + Supreme 8)** — Full Build, Static Guards & Unit Test Gatekeeper
9. **Pair 9 (Agent 9 + Supreme 9)** — Permanent Protocol & `npm run verify:all` Gatekeeper
10. **Pair 10 (Agent 10 + Supreme 10)** — Final Zero-Defect Cross-Auditor & Certificate Compiler

---

## 4. One-Command Automated Verification

Run the unified repository verification runner at any time:

```bash
npm run verify:all
```

This executes TypeScript typechecking, `scripts/block-junk.mjs`, `bash -n scripts/ci-build-apk.sh`, GitHub Actions YAML validation, canonical naming & runtime CSS hygiene scans, 18-control Android OTA/CI checks, the full `npm test` suite, production `npm run build`, `dist/` isolation & relative-asset verification, and live source-tree inclusion verification for `AI_STUDIO_PERMANENT_QA_PROTOCOL.md` and `scripts/verify-all.mjs`.
