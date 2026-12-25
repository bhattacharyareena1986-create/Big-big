#!/usr/bin/env python3
"""
Deterministic Android-safe OTA ZIP & Cumulative Manifest Packager for Throne of Immortals.

Guarantees:
- Root `index.html` at exact ZIP root (zero `dist/` or `www/` nesting)
- Deterministic sorted `ZipInfo` entries with `ZIP_DEFLATED` (compresslevel=9)
- Hidden dotfiles / dot-directories excluded (`.DS_Store`, `.git`, etc.)
- Zero Android-incompatible EXT data descriptors (`(info.flag_bits & 0x08) == 0`)
- Verified via `zf.testzip() is None`
- Lowercase 64-char SHA-256 checksum & exact `sizeBytes`
- Generates `ota-manifest.json` preserving all 12 required top-level keys plus
  `commitHistory` (up to 60 commits) and `cumulativeRollup: true` for unlimited
  multi-push single-update rollup.
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from typing import Any

REQUIRED_MANIFEST_KEYS = (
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
)

CANONICAL_DEFAULT_REPO = "bhattacharyareena1986-create/big-big"
DEFAULT_ASSET_NAME = "throne-of-immortals-ota.zip"
DETERMINISTIC_ZIP_DATE = (2026, 1, 1, 0, 0, 0)


def compute_sha256_hex(file_path: str) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest().lower()


def build_verified_ota_zip(src_dir: str, out_zip: str) -> dict[str, Any]:
    src_abs = os.path.abspath(src_dir)
    out_abs = os.path.abspath(out_zip)

    if not os.path.isdir(src_abs):
        raise SystemExit(f"FATAL: Source dist directory does not exist: {src_abs}")
    if not os.path.isfile(os.path.join(src_abs, "index.html")):
        raise SystemExit(f"FATAL: Source dist directory is missing root index.html: {src_abs}")

    os.makedirs(os.path.dirname(out_abs) or ".", exist_ok=True)
    if os.path.exists(out_abs):
        os.remove(out_abs)

    # Collect sorted relative file paths excluding hidden dotfiles/dotdirs
    rel_files: list[tuple[str, str]] = []
    for root, dirs, files in os.walk(src_abs):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        for fname in sorted(files):
            if fname.startswith("."):
                continue
            if fname in ("sw.js", "registerSW.js") or fname.startswith("workbox-") or fname.endswith(".map"):
                continue
            full_path = os.path.join(root, fname)
            if not os.path.isfile(full_path):
                continue
            arc_name = os.path.relpath(full_path, src_abs).replace(os.sep, "/")
            rel_files.append((arc_name, full_path))

    rel_files.sort(key=lambda item: item[0])

    # Write deterministic ZipInfo entries using ZIP_DEFLATED so ZipFile writes
    # exact CRC + sizes in local file headers with ZERO EXT data descriptors (flag_bits & 0x08 == 0).
    with zipfile.ZipFile(
        out_abs,
        mode="w",
        compression=zipfile.ZIP_DEFLATED,
        compresslevel=9,
    ) as zf:
        for arc_name, full_path in rel_files:
            with open(full_path, "rb") as src_file:
                data = src_file.read()
            info = zipfile.ZipInfo(filename=arc_name, date_time=DETERMINISTIC_ZIP_DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3  # Unix
            info.external_attr = 0o644 << 16
            info.flag_bits = 0
            zf.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)

    return verify_ota_zip(out_abs)


def verify_ota_zip(zip_path: str) -> dict[str, Any]:
    with zipfile.ZipFile(zip_path, "r") as zf:
        bad = zf.testzip()
        if bad is not None:
            raise SystemExit(f"FATAL: Corrupted OTA ZIP entry in {zip_path}: {bad}")
        names = zf.namelist()
        if "index.html" not in names:
            raise SystemExit(f"FATAL: {zip_path} must contain index.html at exact ZIP root")
        if any(n.startswith("dist/") or n.startswith("www/") for n in names):
            raise SystemExit(f"FATAL: {zip_path} must not nest assets under dist/ or www/")
        if any(any(part.startswith(".") for part in n.split("/")) for n in names):
            raise SystemExit(f"FATAL: {zip_path} must not include hidden dotfiles or dot-directories")
        ext_entries = [info.filename for info in zf.infolist() if (info.flag_bits & 0x08) != 0]
        if ext_entries:
            raise SystemExit(
                "FATAL: OTA ZIP contains Android-incompatible EXT data descriptors "
                f"(flag_bits & 0x08): {ext_entries[:5]}"
            )

    size_bytes = os.path.getsize(zip_path)
    sha256_hex = compute_sha256_hex(zip_path)
    if len(sha256_hex) != 64:
        raise SystemExit(f"FATAL: Invalid SHA-256 digest length ({len(sha256_hex)}) for {zip_path}")

    return {
        "zip_path": zip_path,
        "entry_count": len(names),
        "testzip_result": "None",
        "root_index_html_exists": True,
        "ext_descriptor_count": 0,
        "size_bytes": size_bytes,
        "sha256": sha256_hex,
    }


def read_native_version_metadata(repo_root: str, fallback_code: int) -> tuple[int, str]:
    native_code = max(1, fallback_code)
    min_native_version = "1.0"
    ota_ver_file = os.path.join(repo_root, "src", "game", "otaVersion.ts")
    if os.path.isfile(ota_ver_file):
        try:
            txt = open(ota_ver_file, "r", encoding="utf-8").read()
            m_code = re.search(r"NATIVE_VERSION_CODE\s*=\s*[^\d]*(\d+)", txt)
            if m_code:
                native_code = max(1, int(m_code.group(1)))
            m_name = re.search(r"NATIVE_VERSION_NAME\s*=\s*['\"]([^'\"]+)['\"]", txt)
            if m_name and m_name.group(1).strip():
                min_native_version = m_name.group(1).strip()
        except Exception:
            pass
    return native_code, min_native_version


def collect_git_commit_history(repo_root: str, max_commits: int = 60) -> tuple[list[dict[str, str]], list[str]]:
    commit_history: list[dict[str, str]] = []
    changelog: list[str] = []
    try:
        out = subprocess.check_output(
            ["git", "-C", repo_root, "log", "-n", str(max_commits), "--pretty=format:%h\x1f%cI\x1f%s"],
            text=True,
            stderr=subprocess.DEVNULL,
        )
        for line in out.splitlines():
            parts = line.split("\x1f", 2)
            if len(parts) != 3:
                continue
            c_sha = parts[0].strip().lower()[:7]
            c_date = parts[1].strip()
            c_msg = parts[2].strip()
            if not c_sha or not c_msg:
                continue
            commit_history.append({"sha": c_sha, "date": c_date, "message": c_msg})
            if len(changelog) < 10 and c_msg not in changelog:
                changelog.append(c_msg)
    except Exception:
        pass
    if not changelog:
        changelog = ["Live in-game graphics, gameplay, and stability update."]
    return commit_history, changelog


def count_bundled_glb_models(dist_dir: str) -> int:
    char_dir = os.path.join(dist_dir, "models", "characters")
    if not os.path.isdir(char_dir):
        return 0
    count = 0
    for root, _dirs, files in os.walk(char_dir):
        for fname in files:
            if fname.lower().endswith(".glb") and os.path.getsize(os.path.join(root, fname)) > 1024:
                count += 1
    return count


def resolve_full_git_sha(repo_root: str, fallback_sha: str) -> str:
    try:
        out = subprocess.check_output(
            ["git", "-C", repo_root, "rev-parse", "HEAD"],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip().lower()
        if re.fullmatch(r"[a-f0-9]{40}", out):
            return out
    except Exception:
        pass
    clean = (fallback_sha or "local00").strip().lower()
    return clean if clean else "local00"


def collect_bundle_file_stats_and_critical_hashes(dist_abs: str) -> tuple[int, int, list[dict[str, Any]]]:
    total_bytes = 0
    file_count = 0
    critical_files: list[dict[str, Any]] = []
    priority_exact = {"index.html", "models/characters/index.json", "assets/hd/manifest.json"}
    all_entries: list[tuple[str, str]] = []

    for root, dirs, files in os.walk(dist_abs):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        for fname in sorted(files):
            if fname.startswith("."):
                continue
            if fname in ("sw.js", "registerSW.js", "ota-build-proof.json") or fname.startswith("workbox-") or fname.endswith(".map"):
                continue
            full_path = os.path.join(root, fname)
            if not os.path.isfile(full_path):
                continue
            arc_name = os.path.relpath(full_path, dist_abs).replace(os.sep, "/")
            all_entries.append((arc_name, full_path))

    all_entries.sort(key=lambda item: item[0])
    for arc_name, full_path in all_entries:
        size_b = os.path.getsize(full_path)
        total_bytes += size_b
        file_count += 1
        is_entry_asset = arc_name.startswith("assets/") and (
            arc_name.endswith(".css") or (arc_name.endswith(".js") and os.path.basename(arc_name).startswith("index-"))
        )
        if arc_name in priority_exact or is_entry_asset:
            critical_files.append(
                {
                    "path": arc_name,
                    "sha256": compute_sha256_hex(full_path),
                    "sizeBytes": size_b,
                }
            )
    return total_bytes, file_count, critical_files[:12]


def generate_ota_build_proof(
    *,
    dist_dir: str,
    repo_root: str,
    web_version: str,
    build_number: int,
    commit_sha: str,
    native_code_fallback: int,
    tsc_passed: bool,
    tests_passed: bool,
    ota_guard_passed: bool,
    perf_guard_passed: bool,
) -> dict[str, Any]:
    dist_abs = os.path.abspath(dist_dir)
    if not os.path.isdir(dist_abs):
        raise SystemExit(f"FATAL: Source dist directory does not exist for build proof: {dist_abs}")

    commit_history, changelog = collect_git_commit_history(repo_root, max_commits=10)
    fallback_sha = commit_sha.strip().lower() or (commit_history[0]["sha"] if commit_history else "local00")
    full_sha = resolve_full_git_sha(repo_root, fallback_sha)
    native_code, _min_native_ver = read_native_version_metadata(repo_root, native_code_fallback)
    built_at = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    glb_count = count_bundled_glb_models(dist_abs)
    bundle_size_bytes, file_count, critical_files = collect_bundle_file_stats_and_critical_hashes(dist_abs)

    proof: dict[str, Any] = {
        "schemaVersion": 2,
        "version": web_version.strip().lstrip("vV") or "1.0.0",
        "buildNumber": max(1, int(build_number)),
        "minNativeVersionCode": native_code,
        "gitSha": full_sha,
        "builtAt": built_at,
        "bundleSizeBytes": bundle_size_bytes,
        "fileCount": file_count,
        "entryPoint": "index.html",
        "criticalFiles": critical_files,
        "glbModelsBundled": glb_count,
        "ciGates": {
            "typecheckPassed": bool(tsc_passed),
            "unitTestsPassed": bool(tests_passed),
            "otaGuardPassed": bool(ota_guard_passed),
            "perfGuardPassed": bool(perf_guard_passed),
        },
        # Backward-compatible v1 mirrors
        "tscPassed": bool(tsc_passed),
        "testsPassed": bool(tests_passed),
        "otaGuardPassed": bool(ota_guard_passed),
        "perfGuardPassed": bool(perf_guard_passed),
        "fixesIncluded": changelog[:10],
    }

    proof_path = os.path.join(dist_abs, "ota-build-proof.json")
    with open(proof_path, "w", encoding="utf-8") as f:
        json.dump(proof, f, indent=2)
        f.write("\n")
    return proof


def generate_ota_manifest(
    *,
    zip_metrics: dict[str, Any],
    manifest_path: str,
    prev_manifest_path: str | None,
    repo_root: str,
    github_repo: str,
    web_version: str,
    release_tag: str,
    build_number: int,
    commit_sha: str,
    native_code_fallback: int,
) -> dict[str, Any]:
    canonical_repo = github_repo.strip().lower() or CANONICAL_DEFAULT_REPO
    forbidden_slug = "-".join(["Big", "big"])
    if forbidden_slug in canonical_repo:
        raise SystemExit(f"FATAL: Refusing mixed-case repo slug '{forbidden_slug}' in manifest URLs")

    native_code, min_native_version = read_native_version_metadata(repo_root, native_code_fallback)
    commit_history, changelog = collect_git_commit_history(repo_root, max_commits=60)
    released_at = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    size_bytes = int(zip_metrics["size_bytes"])
    size_mb = f"{size_bytes / (1024 * 1024):.2f}"
    sha256_hex = str(zip_metrics["sha256"]).lower()
    short_sha = (commit_sha.strip().lower() or (commit_history[0]["sha"] if commit_history else "local00"))[:7]

    new_entry = {
        "version": web_version,
        "commitSha": short_sha,
        "buildNumber": build_number,
        "releasedAt": released_at,
        "sizeMB": size_mb,
        "nativeVersionCode": native_code,
        "changelog": changelog,
    }

    prev_history: list[dict[str, Any]] = []
    if prev_manifest_path and os.path.isfile(prev_manifest_path):
        try:
            with open(prev_manifest_path, "r", encoding="utf-8") as f:
                prev_data = json.load(f)
            if isinstance(prev_data.get("history"), list):
                prev_history = prev_data["history"]
        except Exception:
            pass

    history: list[dict[str, Any]] = [new_entry]
    seen_versions = {web_version}
    for item in prev_history:
        if isinstance(item, dict):
            v = str(item.get("version", "")).strip()
            if v and v not in seen_versions:
                seen_versions.add(v)
                history.append(item)
    history = history[:50]

    asset_name = DEFAULT_ASSET_NAME
    direct_bundle_url = f"https://github.com/{canonical_repo}/releases/download/{release_tag}/{asset_name}"
    latest_bundle_url = f"https://github.com/{canonical_repo}/releases/latest/download/{asset_name}"
    fallback_bundle_url = f"https://github.com/{canonical_repo}/releases/download/ota-latest/ota-bundle.zip"
    apk_download_url = f"https://github.com/{canonical_repo}/releases/download/{release_tag}/app-debug.apk"
    apk_url = f"https://github.com/{canonical_repo}/releases/latest/download/app-debug.apk"

    manifest: dict[str, Any] = {
        "version": web_version,
        "webVersion": web_version,
        "tag": release_tag,
        "commitSha": short_sha,
        "buildNumber": build_number,
        "minNativeBuildCode": native_code,
        "nativeBuildCode": native_code,
        "nativeVersionCode": native_code,
        "minNativeVersion": min_native_version,
        "publishedAt": released_at,
        "releasedAt": released_at,
        "assetName": asset_name,
        "bundleFile": asset_name,
        "directBundleUrl": direct_bundle_url,
        "latestBundleUrl": latest_bundle_url,
        "bundleUrl": direct_bundle_url,
        "fallbackBundleUrl": fallback_bundle_url,
        "apkDownloadUrl": apk_download_url,
        "apkUrl": apk_url,
        "sizeBytes": size_bytes,
        "sizeMB": size_mb,
        "sha256": sha256_hex,
        "cumulativeRollup": True,
        "commitHistory": commit_history,
        "changelog": changelog,
        "history": history,
    }

    missing = [k for k in REQUIRED_MANIFEST_KEYS if k not in manifest]
    if missing:
        raise SystemExit(f"FATAL: Generated ota-manifest.json missing required keys: {', '.join(missing)}")

    expected_url_contracts = (
        ("directBundleUrl", f"/{canonical_repo}/releases/download/", "/throne-of-immortals-ota.zip"),
        ("latestBundleUrl", f"/{canonical_repo}/releases/latest/download/", "/throne-of-immortals-ota.zip"),
        ("apkDownloadUrl", f"/{canonical_repo}/releases/download/", "/app-debug.apk"),
    )
    forbidden_slug = "Big" + "-big"
    for url_key, required_segment, required_suffix in expected_url_contracts:
        url_val = str(manifest.get(url_key, "")).strip()
        if not url_val.startswith("https://"):
            raise SystemExit(f"FATAL: {url_key} must use https://, got '{url_val}'")
        if forbidden_slug in url_val:
            raise SystemExit(f"FATAL: {url_key} contains forbidden mixed-case slug '{forbidden_slug}'")
        if required_segment not in url_val:
            raise SystemExit(f"FATAL: {url_key} missing canonical lowercase segment '{required_segment}': '{url_val}'")
        if not url_val.endswith(required_suffix):
            raise SystemExit(f"FATAL: {url_key} must end with '{required_suffix}', got '{url_val}'")

    manifest_abs = os.path.abspath(manifest_path)
    os.makedirs(os.path.dirname(manifest_abs) or ".", exist_ok=True)
    with open(manifest_abs, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")

    return manifest


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Package Android-safe deterministic OTA ZIP and cumulative ota-manifest.json."
    )
    parser.add_argument("--dist-dir", default="dist", help="Path to built web bundle directory containing index.html")
    parser.add_argument("--out-zip", required=True, help="Output path for throne-of-immortals-ota.zip")
    parser.add_argument("--legacy-zip", default="", help="Optional legacy copy path (e.g. ota-bundle.zip)")
    parser.add_argument("--out-manifest", default="", help="Optional output path for ota-manifest.json")
    parser.add_argument("--prev-manifest", default="", help="Optional previous ota-manifest.json to preserve history")
    parser.add_argument("--repo-root", default=".", help="Repository root directory for git history & otaVersion.ts")
    parser.add_argument("--github-repo", default=CANONICAL_DEFAULT_REPO, help="Canonical lowercase owner/repo slug")
    parser.add_argument("--version", default="9.0.1-local00", help="Web OTA version string")
    parser.add_argument("--tag", default="debug-apk-build-1-1", help="GitHub release tag")
    parser.add_argument("--build-number", type=int, default=1, help="Monotonic CI build number")
    parser.add_argument("--commit-sha", default="local00", help="7-character short git SHA")
    parser.add_argument("--native-code", type=int, default=1, help="Minimum native Android versionCode")
    parser.add_argument("--write-build-proof", action="store_true", help="Write dist/ota-build-proof.json inside bundle before zipping")
    parser.add_argument("--tsc-passed", action="store_true", help="Mark tscPassed=true in ota-build-proof.json")
    parser.add_argument("--tests-passed", action="store_true", help="Mark testsPassed=true in ota-build-proof.json")
    parser.add_argument("--ota-guard-passed", action="store_true", help="Mark otaGuardPassed=true in ota-build-proof.json")
    parser.add_argument("--perf-guard-passed", action="store_true", help="Mark perfGuardPassed=true in ota-build-proof.json")
    parser.add_argument("--print-metrics", action="store_true", help="Print machine-readable verification metrics")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)

    build_proof: dict[str, Any] | None = None
    if args.write_build_proof:
        build_proof = generate_ota_build_proof(
            dist_dir=args.dist_dir,
            repo_root=os.path.abspath(args.repo_root),
            web_version=args.version,
            build_number=max(1, args.build_number),
            commit_sha=args.commit_sha,
            native_code_fallback=max(1, args.native_code),
            tsc_passed=bool(args.tsc_passed),
            tests_passed=bool(args.tests_passed),
            ota_guard_passed=bool(args.ota_guard_passed),
            perf_guard_passed=bool(args.perf_guard_passed),
        )

    zip_metrics = build_verified_ota_zip(args.dist_dir, args.out_zip)

    if args.legacy_zip:
        legacy_abs = os.path.abspath(args.legacy_zip)
        os.makedirs(os.path.dirname(legacy_abs) or ".", exist_ok=True)
        shutil.copy2(args.out_zip, legacy_abs)
        verify_ota_zip(legacy_abs)

    manifest: dict[str, Any] | None = None
    if args.out_manifest:
        manifest = generate_ota_manifest(
            zip_metrics=zip_metrics,
            manifest_path=args.out_manifest,
            prev_manifest_path=args.prev_manifest or None,
            repo_root=os.path.abspath(args.repo_root),
            github_repo=args.github_repo,
            web_version=args.version,
            release_tag=args.tag,
            build_number=max(1, args.build_number),
            commit_sha=args.commit_sha,
            native_code_fallback=max(1, args.native_code),
        )

    size_mb = f"{zip_metrics['size_bytes'] / (1024 * 1024):.2f}"
    if manifest is not None:
        print(
            f"[OK] Built cumulative OTA bundle {DEFAULT_ASSET_NAME} v{manifest['version']} "
            f"sha={manifest['commitSha']} tag={manifest['tag']} ({size_mb} MB, "
            f"entries={zip_metrics['entry_count']}, commits={len(manifest['commitHistory'])}, "
            f"history={len(manifest['history'])}, sha256={zip_metrics['sha256'][:12]}..., "
            f"nativeCode={manifest['minNativeBuildCode']}, minNative={manifest['minNativeVersion']})"
        )
    else:
        print(
            f"[OK] Python zipfile verified: {zip_metrics['entry_count']} entries, "
            f"root index.html, zero EXT descriptors (flag_bits & 0x08 == 0), "
            f"size={zip_metrics['size_bytes']} bytes, sha256={zip_metrics['sha256'][:12]}..."
        )

    if args.print_metrics:
        req_present = (
            all(k in manifest for k in REQUIRED_MANIFEST_KEYS) if manifest is not None else False
        )
        commit_count = len(manifest["commitHistory"]) if manifest is not None else 0
        print(f"ZIP_TESTZIP_RESULT={zip_metrics['testzip_result']}")
        print(f"ROOT_INDEX_HTML_EXISTS={str(zip_metrics['root_index_html_exists']).lower()}")
        print(f"EXT_DESCRIPTOR_COUNT={zip_metrics['ext_descriptor_count']}")
        print(f"MANIFEST_REQUIRED_12_KEYS_PRESENT={str(req_present).lower()}")
        print(f"COMMIT_HISTORY_COUNT={commit_count}")
        print(f"SHA256_LENGTH={len(zip_metrics['sha256'])}")
        print(f"ZIP_ENTRY_COUNT={zip_metrics['entry_count']}")
        print(f"ZIP_SIZE_BYTES={zip_metrics['size_bytes']}")
        if build_proof is not None:
            print("BUILD_PROOF_WRITTEN=true")
            print(f"BUILD_PROOF_SCHEMA_VERSION={build_proof['schemaVersion']}")
            print(f"BUILD_PROOF_CRITICAL_FILES={len(build_proof['criticalFiles'])}")
            print(f"BUILD_PROOF_GLB_COUNT={build_proof['glbModelsBundled']}")
            gates = build_proof["ciGates"]
            print(f"BUILD_PROOF_ALL_GATES={str(bool(gates['typecheckPassed'] and gates['unitTestsPassed'] and gates['otaGuardPassed'] and gates['perfGuardPassed'])).lower()}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
