#!/usr/bin/env python3
"""
Forensic OTA Guard Auditor — Throne of Immortals.

Verifies all 13 OTA files and invariants across TypeScript, Java, ProGuard,
Capacitor config, Android network security config, CI scripts, and GitHub Actions.
Exits 0 ONLY when every single guard passes.
"""

from __future__ import annotations

import json
import os
import re
import sys

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
FORBIDDEN_MIXED_SLUG = "Big" + "-big"
FORBIDDEN_OWNER_TYPO = "ree" + "ma"
CANONICAL_REPO = "bhattacharyareena1986-create/big-big"
REQUIRED_12_KEYS = [
    "version",
    "tag",
    "commitSha",
    "buildNumber",
    "minNativeBuildCode",
    "directBundleUrl",
    "latestBundleUrl",
    "apkDownloadUrl",
    "sizeBytes",
    "sha256",
    "changelog",
    "publishedAt",
]


def read_text(rel_path: str) -> str:
    full = os.path.join(REPO_ROOT, rel_path)
    if not os.path.isfile(full):
        raise AssertionError(f"Missing required OTA file: {rel_path}")
    with open(full, "r", encoding="utf-8") as f:
        return f.read()


def main() -> int:
    failures: list[str] = []
    passed: list[str] = []

    def check(name: str, fn) -> None:
        try:
            fn()
            passed.append(name)
            print(f"[PASS] {name}")
        except Exception as exc:
            failures.append(f"{name}: {exc}")
            print(f"[FAIL] {name}: {exc}")

    # 1. Zero forbidden mixed-case slug or owner typo across all OTA files
    ota_files = [
        "src/game/otaVersion.ts",
        "src/game/otaUpdateService.ts",
        "src/main.tsx",
        "src/App.tsx",
        "src/components/UpdateModal.tsx",
        "capacitor.config.json",
        "android/app/proguard-rules.pro",
        "android/app/src/main/java/com/throneofimmortals/game/MainActivity.java",
        "android-resources/res/xml/network_security_config.xml",
        "scripts/package-ota-zip.py",
        "scripts/ci-build-apk.sh",
        ".github/workflows/build-apk.yml",
        "vite.config.ts",
    ]

    def guard_slugs() -> None:
        for rel in ota_files:
            txt = read_text(rel)
            if FORBIDDEN_MIXED_SLUG in txt:
                # Ignore intentional runtime/guard detection string literals
                cleaned = txt.replace('["Big", "big"].join("-")', "").replace('"Big" + "-big"', "")
                if FORBIDDEN_MIXED_SLUG in cleaned:
                    raise AssertionError(f"Found forbidden '{FORBIDDEN_MIXED_SLUG}' in {rel}")
            if re.search(rf"\b[a-z0-9_-]*{FORBIDDEN_OWNER_TYPO}[a-z0-9_-]*\b", txt, re.IGNORECASE):
                cleaned = re.sub(r"bhattacharya" + FORBIDDEN_OWNER_TYPO + r"\w*", "", txt, flags=re.IGNORECASE)
                # Verify original didn't actually contain owner typo
                if re.search(r"bhattacharya" + FORBIDDEN_OWNER_TYPO, txt, re.IGNORECASE):
                    raise AssertionError(f"Found forbidden owner typo containing '{FORBIDDEN_OWNER_TYPO}' in {rel}")

    check("Zero forbidden Big-big/reema slugs across 13 OTA files", guard_slugs)

    # 2. capacitor.config.json 7 required CapacitorUpdater keys
    def guard_capacitor_config() -> None:
        cfg = json.loads(read_text("capacitor.config.json"))
        assert cfg.get("appId") == "com.throneofimmortals.game", f"Unexpected appId: {cfg.get('appId')}"
        upd = cfg.get("plugins", {}).get("CapacitorUpdater", {})
        expected = {
            "autoUpdate": False,
            "appReadyTimeout": 30000,
            "responseTimeout": 60,
            "autoDeleteFailed": True,
            "autoDeletePrevious": True,
            "resetWhenUpdate": True,
            "statsUrl": "",
        }
        for k, v in expected.items():
            assert k in upd, f"Missing CapacitorUpdater.{k}"
            assert upd[k] == v, f"CapacitorUpdater.{k} expected {v!r}, got {upd[k]!r}"

    check("capacitor.config.json 7-key CapacitorUpdater lock", guard_capacitor_config)

    # 3. proguard-rules.pro & network_security_config.xml
    def guard_native_security() -> None:
        pg = read_text("android/app/proguard-rules.pro")
        assert "AndroidNativeOtaBridge" in pg, "proguard-rules.pro must keep AndroidNativeOtaBridge"
        assert "@android.webkit.JavascriptInterface" in pg, "proguard-rules.pro must keep @JavascriptInterface methods"
        nsc = read_text("android-resources/res/xml/network_security_config.xml")
        assert 'cleartextTrafficPermitted="false"' in nsc, "network_security_config.xml must enforce HTTPS-only"

    check("ProGuard @JavascriptInterface & HTTPS-only network_security_config.xml", guard_native_security)

    # 4. MainActivity.java <-> TS bridge parity + sync commit + wildcard allowlist + redirects
    def guard_java_bridge() -> None:
        java = read_text("android/app/src/main/java/com/throneofimmortals/game/MainActivity.java")
        m_red = re.search(r"OTA_MAX_REDIRECTS\s*=\s*(\d+)", java)
        assert m_red and int(m_red.group(1)) >= 8, "OTA_MAX_REDIRECTS must be >= 8"
        assert '.endsWith(".githubusercontent.com")' in java, "isAllowedOtaUrl must allow *.githubusercontent.com"
        assert "uri.getUserInfo()" in java, "isAllowedOtaUrl must reject userinfo URL tricks"
        for method in (
            "public boolean isAvailable()",
            "public String getStatusJson()",
            "public boolean notifyAppReady()",
            "public boolean confirmBundleReady()",
            "public boolean rollbackToBuiltin()",
            "public boolean clearActiveOverride()",
            "public boolean clearPendingBundleOnly()",
            "public boolean restartApp()",
            "public boolean startUpdate(",
            "public boolean downloadAndApply(",
        ):
            assert method in java, f"MainActivity.java missing bridge method: {method}"
        # Verify synchronous .commit() inside prefs sync helpers called by bridge methods
        for helper_name in ("clearActiveOverridePrefsSync", "clearPendingBundlePrefsSync"):
            idx = java.index(f"{helper_name}()")
            body = java[idx : idx + 900]
            assert ".commit();" in body, f"{helper_name}() must use synchronous SharedPreferences.commit()"
        assert "clearActiveOverridePrefsSync();" in java, "clearActiveOverride must call clearActiveOverridePrefsSync()"
        assert "clearPendingBundlePrefsSync();" in java, "clearPendingBundleOnly must call clearPendingBundlePrefsSync()"

    check("MainActivity.java bridge parity, >=8 redirects, wildcard HTTPS, sync commit()", guard_java_bridge)

    # 5. otaUpdateService.ts invariants
    def guard_ts_service() -> None:
        ts = read_text("src/game/otaUpdateService.ts")
        assert "clearPendingBundleOnly?: () => boolean;" in ts, "Interface missing clearPendingBundleOnly"
        # supersedeStaleStagedBundleIfNeeded must NOT call clearActiveOverride
        s_idx = ts.index("export async function supersedeStaleStagedBundleIfNeeded")
        s_end = ts.index("async function runApplyOtaUpdateInternal")
        supersede_block = ts[s_idx:s_end]
        assert "clearActiveOverride" not in supersede_block, "supersedeStaleStagedBundleIfNeeded must NOT call clearActiveOverride"
        assert "clearPendingBundleOnly" in supersede_block, "supersedeStaleStagedBundleIfNeeded must call clearPendingBundleOnly"
        # Bounded Capgo reset before Engine 2 fallback
        assert "resetBundleFn" in ts and "CapacitorUpdater.reset()" in ts, "Missing Capgo reset before Engine 2 fallback"
        # No premature recordOtaApplySuccess inside Engine 2 event handlers or applyOnNextRestart
        native_idx = ts.index("// ENGINE 2 (Automatic Streaming Fallback)")
        web_idx = ts.index("// Web / PWA browser live update path")
        native_section = ts[native_idx:web_idx]
        assert "recordOtaApplySuccess(" not in native_section, "Native apply path must NOT call recordOtaApplySuccess before verified boot"
        # verifyPendingOtaUpdate must record success upon verified match
        v_idx = ts.index("export function verifyPendingOtaUpdate")
        v_end = ts.index("export async function clearWebViewCachesOnNativeStartup")
        verify_block = ts[v_idx:v_end]
        assert "recordOtaApplySuccess(" in verify_block, "verifyPendingOtaUpdate must call recordOtaApplySuccess when verified"
        # Never wipe localStorage / IndexedDB inside clearWebViewCachesOnNativeStartup
        c_idx = ts.index("export async function clearWebViewCachesOnNativeStartup")
        c_end = ts.index("export function recordOtaApplySuccess")
        cache_block = ts[c_idx:c_end]
        assert "localStorage.clear" not in cache_block and "indexedDB.deleteDatabase" not in cache_block

    check("otaUpdateService.ts FIX 1/2/3 & save-data hygiene", guard_ts_service)

    # 6. build-apk.yml ordering (RELEASE_TAG created BEFORE ota-latest upload)
    def guard_workflow() -> None:
        yml = read_text(".github/workflows/build-apk.yml")
        assert "python3 scripts/audit-ota-guard.py" in yml, "Workflow must run scripts/audit-ota-guard.py"
        idx_create_tag = yml.index('gh release create "${RELEASE_TAG}"')
        idx_upload_latest = yml.index("gh release upload ota-latest")
        assert idx_create_tag < idx_upload_latest, "RELEASE_TAG must be created BEFORE uploading to ota-latest"
        assert "releases/download/ota-latest/ota-manifest.json" in yml, "verify_live_ota must check ota-latest/ota-manifest.json"
        assert "--latest=false" in yml, "ota-latest must use --latest=false"

    check("build-apk.yml atomic RELEASE_TAG-before-ota-latest & guard wired", guard_workflow)

    # 7. ci-build-apk.sh SW strip, CapacitorUpdater assertions, unconditional network_security_config
    def guard_ci_script() -> None:
        sh = read_text("scripts/ci-build-apk.sh")
        assert 'rm -f "${CAP_DIR}/www/sw.js" "${CAP_DIR}/www/registerSW.js"' in sh, "ci-build-apk.sh must strip sw.js & registerSW.js"
        assert 'workbox-*.js' in sh and '*.map' in sh, "ci-build-apk.sh must strip workbox-*.js and *.map"
        assert "required_updater_checks" in sh, "ci-build-apk.sh must assert all 7 CapacitorUpdater keys"
        assert "Generated strict HTTPS-only default network_security_config.xml" in sh, "ci-build-apk.sh must unconditionally install network_security_config.xml"

    check("ci-build-apk.sh SW strip, 7-key assert & unconditional network_security_config", guard_ci_script)

    # 8. package-ota-zip.py 12-key schema & canonical URL checks
    def guard_packager() -> None:
        py = read_text("scripts/package-ota-zip.py")
        for key in REQUIRED_12_KEYS:
            assert f'"{key}"' in py, f"package-ota-zip.py missing key '{key}'"
        assert "expected_url_contracts" in py, "package-ota-zip.py must validate canonical HTTPS URL contracts"

    check("package-ota-zip.py 12-key schema & HTTPS URL contract validation", guard_packager)

    # 9. main.tsx idle cleanup & UpdateModal Diagnostics / Android 11 CSS hygiene
    def guard_ui_and_boot() -> None:
        main_tsx = read_text("src/main.tsx")
        assert "1800" not in main_tsx, "main.tsx must not delay cache cleanup by 1800ms"
        assert "notifyOtaAppReadyOnce" in main_tsx and "clearWebViewCachesOnNativeStartup" in main_tsx
        modal = read_text("src/components/UpdateModal.tsx")
        assert "Diagnostics / Self-Test" in modal and "Run Live OTA Self-Test" in modal
        for banned in ("oklch(", "oklab(", "color-mix(", "backdrop-blur"):
            assert banned not in modal, f"UpdateModal.tsx contains banned CSS token '{banned}'"

    check("main.tsx fast idle cleanup & UpdateModal Diagnostics CSS hygiene", guard_ui_and_boot)

    print(f"\nOTA Guard Summary: {len(passed)} PASS / {len(failures)} FAIL")
    if failures:
        for f in failures:
            print(f"  - {f}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
