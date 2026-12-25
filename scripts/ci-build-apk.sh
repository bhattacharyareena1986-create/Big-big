#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="${GITHUB_WORKSPACE:-$(pwd)}"
PROJECT_MODE="${PROJECT_MODE:-web-capacitor}"
WEB_DIR="${WEB_DIR:-}"

ensure_debug_keystore() {
  local keystore_path="${HOME}/.android/debug.keystore"
  if [[ ! -f "${keystore_path}" ]]; then
    mkdir -p "${HOME}/.android"
    "${JAVA_HOME}/bin/keytool" -genkeypair -v \
      -keystore "${keystore_path}" \
      -storepass android \
      -alias androiddebugkey \
      -keypass android \
      -keyalg RSA \
      -keysize 2048 \
      -validity 10000 \
      -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
  fi
  if [[ ! -s "${keystore_path}" ]]; then
    echo "::error::Failed to verify Android debug keystore."
    exit 1
  fi
  echo "Verified temporary Android debug keystore."
}

find_sdkmanager() {
  if [[ -x "${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager" ]]; then
    echo "${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager"
  elif [[ -x "${ANDROID_HOME}/cmdline-tools/bin/sdkmanager" ]]; then
    echo "${ANDROID_HOME}/cmdline-tools/bin/sdkmanager"
  elif command -v sdkmanager >/dev/null 2>&1; then
    command -v sdkmanager
  else
    echo ""
  fi
}

prepare_android_sdk() {
  local compile_sdk="$1"
  local sdkmanager_bin
  sdkmanager_bin="$(find_sdkmanager)"
  if [[ -n "${sdkmanager_bin}" ]]; then
    set +o pipefail
    yes | "${sdkmanager_bin}" --sdk_root="${ANDROID_HOME}" --licenses >/dev/null 2>&1 || true
    set -o pipefail

    if [[ ! -d "${ANDROID_HOME}/platforms/android-${compile_sdk}" || ! -d "${ANDROID_HOME}/build-tools/${compile_sdk}.0.0" ]]; then
      echo "Installing Android SDK platform android-${compile_sdk} and build-tools ${compile_sdk}.0.0..."
      "${sdkmanager_bin}" --sdk_root="${ANDROID_HOME}" \
        "platforms;android-${compile_sdk}" \
        "build-tools;${compile_sdk}.0.0"
    else
      echo "Android SDK platform android-${compile_sdk} and build-tools ${compile_sdk}.0.0 are already installed."
    fi
  else
    echo "sdkmanager not found on runner; using preinstalled Android SDK at ${ANDROID_HOME}."
  fi
}

install_gradle_maven_mirror() {
  mkdir -p "${HOME}/.gradle/init.d"
  cat > "${HOME}/.gradle/init.d/maven-mirror.gradle" <<'GRADLE'
import org.gradle.api.artifacts.dsl.RepositoryHandler
import org.gradle.api.artifacts.repositories.MavenArtifactRepository

def GOOGLE_MAVEN_CENTRAL = "https://maven-central.storage-download.googleapis.com/maven2"
def MAVEN_CENTRAL_FALLBACK = "https://repo.maven.apache.org/maven2"

def configureMirrorRepos = { RepositoryHandler repos ->
    if (repos == null) return
    def mirrorRepo = repos.maven {
        name = "GoogleMavenCentralMirror"
        setUrl(GOOGLE_MAVEN_CENTRAL)
    }
    repos.remove(mirrorRepo)
    repos.addFirst(mirrorRepo)

    repos.all { repo ->
        if (repo instanceof MavenArtifactRepository && repo.name != "MavenCentralFallback") {
            def urlStr = repo.url?.toString() ?: ""
            if (urlStr.contains("repo.maven.apache.org/maven2") || urlStr.contains("repo1.maven.org/maven2")) {
                repo.setUrl(GOOGLE_MAVEN_CENTRAL)
            }
        }
    }

    repos.google()
    repos.maven {
        name = "MavenCentralFallback"
        setUrl(MAVEN_CENTRAL_FALLBACK)
    }
}

gradle.settingsEvaluated { settings ->
    try {
        if (settings.pluginManagement != null) {
            configureMirrorRepos(settings.pluginManagement.repositories)
        }
    } catch (Exception ignored) {
    }
    try {
        if (settings.dependencyResolutionManagement != null) {
            configureMirrorRepos(settings.dependencyResolutionManagement.repositories)
        }
    } catch (Exception ignored) {
    }
}

allprojects {
    buildscript {
        configureMirrorRepos(repositories)
    }
    try {
        configureMirrorRepos(repositories)
    } catch (Exception ignored) {
    }
}
GRADLE
  echo "Installed Google Maven Central mirror init script at ${HOME}/.gradle/init.d/maven-mirror.gradle"
}

run_gradle_assemble_debug() {
  local gradle_cmd="$1"
  local attempt
  local wait_secs
  for attempt in 1 2 3; do
    echo "Running Gradle :app:assembleDebug (attempt ${attempt}/3, --no-daemon --max-workers=2)..."
    if "${gradle_cmd}" :app:assembleDebug \
      --no-daemon \
      --max-workers=2 \
      --stacktrace \
      -Dorg.gradle.java.home="${JAVA_HOME}" \
      -Dorg.gradle.internal.http.connectionTimeout=60000 \
      -Dorg.gradle.internal.http.socketTimeout=60000; then
      echo "Gradle :app:assembleDebug succeeded on attempt ${attempt}/3."
      return 0
    fi
    if [[ "${attempt}" -eq 1 ]]; then
      wait_secs=20
    elif [[ "${attempt}" -eq 2 ]]; then
      wait_secs=45
    else
      wait_secs=0
    fi
    if [[ "${wait_secs}" -gt 0 ]]; then
      echo "::warning::Gradle :app:assembleDebug failed on attempt ${attempt}/3; sleeping ${wait_secs}s before retry..."
      sleep "${wait_secs}"
    fi
  done
  echo "::error::Gradle :app:assembleDebug failed after 3 attempts."
  return 1
}

if [[ "${PROJECT_MODE}" == "native-android" ]]; then
  echo "Building Mode B (Native Android Gradle project)..."
  printf 'sdk.dir=%s\n' "${ANDROID_HOME}" > local.properties
  prepare_android_sdk "35"
  ensure_debug_keystore
  install_gradle_maven_mirror

  if [[ -f "./gradlew" ]]; then
    chmod +x ./gradlew
    run_gradle_assemble_debug "./gradlew"
  else
    run_gradle_assemble_debug "gradle"
  fi

  echo "apk_path=${REPO_ROOT}/app/build/outputs/apk/debug/app-debug.apk" >> "${GITHUB_OUTPUT}"
  exit 0
fi

if [[ -z "${WEB_DIR}" || ! -d "${WEB_DIR}" ]]; then
  echo "::error::WEB_DIR is missing or does not exist: '${WEB_DIR}'."
  exit 1
fi

if [[ ! -s "${WEB_DIR}/index.html" ]]; then
  echo "::error::WEB_DIR is missing root index.html at '${WEB_DIR}/index.html'."
  exit 1
fi

package_verified_ota_zip() {
  local src_dir="$1"
  local out_zip="$2"
  rm -f "${out_zip}"
  python3 "${REPO_ROOT}/scripts/package-ota-zip.py" \
    --dist-dir "${src_dir}" \
    --out-zip "${out_zip}" \
    --repo-root "${REPO_ROOT}" \
    --print-metrics
  if ! unzip -tq "${out_zip}"; then
    echo "FATAL: ZIP integrity test (unzip -tq) failed for ${out_zip}" >&2
    exit 1
  fi
  if ! unzip -Z1 "${out_zip}" | grep -qx "index.html"; then
    echo "FATAL: index.html is not at the root of ${out_zip}" >&2
    exit 1
  fi
  local zip_bytes
  zip_bytes="$(stat -c%s "${out_zip}")"
  if [[ ! "${zip_bytes}" =~ ^[0-9]+$ || "${zip_bytes}" -le 51200 ]]; then
    echo "FATAL: OTA archive ${out_zip} is too small (${zip_bytes} bytes <= 51200)" >&2
    exit 1
  fi
  echo "[OK] Verified OTA archive (${zip_bytes} bytes, unzip -tq clean, root index.html, zero EXT descriptors): ${out_zip}"
}

validate_ota_manifest_json() {
  local manifest_file="$1"
  python3 - "${manifest_file}" <<'PY'
import json
import sys

path = sys.argv[1]
with open(path, "r", encoding="utf-8") as f:
    data = json.load(f)

required_keys = (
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
missing = [k for k in required_keys if k not in data]
if missing:
    raise SystemExit(f"FATAL: ota-manifest.json missing required keys: {', '.join(missing)}")
forbidden = "-".join(["Big", "big"])
raw_text = json.dumps(data)
if forbidden in raw_text:
    raise SystemExit(f"FATAL: ota-manifest.json contains forbidden mixed-case repo slug '{forbidden}'")
print(f"[OK] Validated ota-manifest.json JSON syntax and 12-key contract: {path}")
PY
}

if [[ -n "${OTA_ZIP_OUT:-}" ]]; then
  package_verified_ota_zip "${WEB_DIR}" "${OTA_ZIP_OUT}"
fi
if [[ -n "${OTA_MANIFEST_OUT:-}" && -f "${OTA_MANIFEST_OUT}" ]]; then
  validate_ota_manifest_json "${OTA_MANIFEST_OUT}"
fi

CAP_DIR="${RUNNER_TEMP}/cap-wrapper"
rm -rf "${CAP_DIR}"
mkdir -p "${CAP_DIR}/www"
cp -a "${WEB_DIR}/." "${CAP_DIR}/www/"
rm -f "${CAP_DIR}/www/sw.js" "${CAP_DIR}/www/registerSW.js"
find "${CAP_DIR}/www" -type f \( -name "workbox-*.js" -o -name "*.map" \) -delete
echo "[OK] Stripped sw.js, registerSW.js, workbox-*.js, and *.map from Capacitor www bundle."

REPO_NAME="${GITHUB_REPOSITORY#*/}"
SAFE_SLUG="$(printf '%s' "${REPO_NAME}" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
if [[ -z "${SAFE_SLUG}" || "${SAFE_SLUG}" =~ ^[0-9] ]]; then
  SAFE_SLUG="g${SAFE_SLUG}"
fi

APP_ID="$(python3 - "${REPO_ROOT}/capacitor.config.json" "com.aistudio.${SAFE_SLUG}" <<'PY'
import json
import os
import re
import sys

cfg_path, fallback_id = sys.argv[1:3]
app_id = ""
if os.path.isfile(cfg_path):
    try:
        cfg = json.load(open(cfg_path, "r", encoding="utf-8"))
        cand = str(cfg.get("appId", "")).strip()
        if re.match(r"^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$", cand):
            app_id = cand
    except Exception:
        pass
print(app_id or fallback_id)
PY
)"

APP_NAME="$(python3 - "${REPO_ROOT}/capacitor.config.json" "${CAP_DIR}/www/index.html" "${REPO_ROOT}/package.json" "${REPO_NAME}" <<'PY'
import html
import json
import os
import re
import sys

cfg_path, index_path, pkg_path, repo_name = sys.argv[1:5]
raw_name = ""

if os.path.isfile(cfg_path):
    try:
        cfg = json.load(open(cfg_path, "r", encoding="utf-8"))
        if isinstance(cfg.get("appName"), str) and cfg["appName"].strip():
            raw_name = cfg["appName"]
    except Exception:
        pass

if not raw_name.strip() and os.path.isfile(index_path):
    try:
        content = open(index_path, "r", encoding="utf-8", errors="ignore").read()
        m = re.search(r"<title[^>]*>(.*?)</title>", content, flags=re.IGNORECASE | re.DOTALL)
        if m:
            raw_name = html.unescape(m.group(1))
    except Exception:
        pass

if not raw_name.strip() and os.path.isfile(pkg_path):
    try:
        pkg = json.load(open(pkg_path, "r", encoding="utf-8"))
        if isinstance(pkg.get("name"), str):
            raw_name = pkg["name"]
    except Exception:
        pass

if not raw_name.strip():
    raw_name = repo_name or "GameApp"

cleaned = re.sub(r"[\r\n\t]+", " ", raw_name)
cleaned = re.sub(r'["\'<>\\&`$;]', "", cleaned)
cleaned = re.sub(r"\s+", " ", cleaned).strip()
if not cleaned:
    cleaned = "GameApp"
print(cleaned[:60])
PY
)"

echo "Derived Android App Name: ${APP_NAME}"
echo "Derived Android App ID: ${APP_ID}"

cd "${CAP_DIR}"
npm init -y >/dev/null
npm install --no-audit --no-fund @capacitor/core@^7.4.4 @capacitor/cli@^7.4.4 @capacitor/android@^7.4.4 @capgo/capacitor-updater@^7.34.0

python3 - "${CAP_DIR}/capacitor.config.json" "${APP_ID}" "${APP_NAME}" "${REPO_ROOT}/capacitor.config.json" <<'PY'
import json
import os
import sys

cfg_path, app_id, app_name, repo_cfg_path = sys.argv[1:5]
repo_cfg = {}
if os.path.isfile(repo_cfg_path):
    try:
        with open(repo_cfg_path, "r", encoding="utf-8") as rf:
            loaded = json.load(rf)
            if isinstance(loaded, dict):
                repo_cfg = loaded
    except Exception:
        repo_cfg = {}

repo_server = repo_cfg.get("server") if isinstance(repo_cfg.get("server"), dict) else {}
repo_android = repo_cfg.get("android") if isinstance(repo_cfg.get("android"), dict) else {}
repo_plugins = repo_cfg.get("plugins") if isinstance(repo_cfg.get("plugins"), dict) else {}
repo_updater = (
    repo_plugins.get("CapacitorUpdater")
    if isinstance(repo_plugins.get("CapacitorUpdater"), dict)
    else {}
)

cfg = {
    "appId": app_id,
    "appName": app_name,
    "webDir": "www",
    "server": {
        "androidScheme": str(repo_server.get("androidScheme") or "https"),
        "cleartext": bool(repo_server.get("cleartext", False)),
    },
    "android": {
        "allowMixedContent": bool(repo_android.get("allowMixedContent", False)),
        "captureInput": bool(repo_android.get("captureInput", True)),
        "webContentsDebuggingEnabled": bool(repo_android.get("webContentsDebuggingEnabled", False)),
        "backgroundColor": str(repo_android.get("backgroundColor") or "#080b0e"),
    },
    "plugins": {
        "CapacitorUpdater": {
            "autoUpdate": False,
            "appReadyTimeout": int(repo_updater.get("appReadyTimeout", 30000)),
            "responseTimeout": int(repo_updater.get("responseTimeout", 60)),
            "autoDeleteFailed": bool(repo_updater.get("autoDeleteFailed", True)),
            "autoDeletePrevious": bool(repo_updater.get("autoDeletePrevious", True)),
            "resetWhenUpdate": bool(repo_updater.get("resetWhenUpdate", True)),
            "statsUrl": str(repo_updater.get("statsUrl") or ""),
        },
    },
}
with open(cfg_path, "w", encoding="utf-8") as f:
    json.dump(cfg, f, indent=2)
    f.write("\n")

with open(cfg_path, "r", encoding="utf-8") as vf:
    verified = json.load(vf)
vu = verified.get("plugins", {}).get("CapacitorUpdater", {})
required_updater_checks = {
    "autoUpdate": False,
    "appReadyTimeout": 30000,
    "responseTimeout": 60,
    "autoDeleteFailed": True,
    "autoDeletePrevious": True,
    "resetWhenUpdate": True,
    "statsUrl": "",
}
for k, expected_val in required_updater_checks.items():
    if k not in vu:
        raise SystemExit(f"FATAL: CapacitorUpdater missing required key '{k}' in {cfg_path}")
    if k == "autoUpdate" and vu[k] is not False:
        raise SystemExit(f"FATAL: CapacitorUpdater.autoUpdate must be false, got {vu[k]!r}")
    if k == "statsUrl" and not isinstance(vu[k], str):
        raise SystemExit(f"FATAL: CapacitorUpdater.statsUrl must be a string, got {vu[k]!r}")
    if k == "resetWhenUpdate" and vu[k] is not True:
        raise SystemExit(f"FATAL: CapacitorUpdater.resetWhenUpdate must be true, got {vu[k]!r}")
print("[OK] Verified all 7 required CapacitorUpdater keys in generated capacitor.config.json")
PY

npx cap add android
npx cap sync android

echo "Resolving universal custom Android launcher & adaptive icons..."
python3 - "${REPO_ROOT}" "${CAP_DIR}/android/app/src/main/res" <<'PY'
import glob
import os
import shutil
import subprocess
import sys

repo_root, target_res = sys.argv[1:3]

def has_custom_mipmaps(res_root: str) -> bool:
    if not os.path.isdir(res_root):
        return False
    matches = glob.glob(os.path.join(res_root, "mipmap-*", "ic_launcher*.png"))
    return len(matches) >= 5

def remove_default_capacitor_vectors(res_root: str) -> None:
    for rel in (
        "drawable/ic_launcher_foreground.xml",
        "drawable-v24/ic_launcher_foreground.xml",
        "drawable/ic_launcher_background.xml",
        "drawable-v24/ic_launcher_background.xml",
    ):
        p = os.path.join(res_root, rel)
        if os.path.isfile(p):
            os.remove(p)

installed_custom_icons = False

# Priority 1: Pre-built Android resources in repo
for cand_res in (
    os.path.join(repo_root, "android-resources", "res"),
    os.path.join(repo_root, "android", "app", "src", "main", "res"),
):
    if has_custom_mipmaps(cand_res):
        for entry in os.listdir(cand_res):
            if entry.startswith("mipmap-"):
                src_dir = os.path.join(cand_res, entry)
                dst_dir = os.path.join(target_res, entry)
                if os.path.isdir(src_dir):
                    os.makedirs(dst_dir, exist_ok=True)
                    for fname in os.listdir(src_dir):
                        sfile = os.path.join(src_dir, fname)
                        if os.path.isfile(sfile):
                            shutil.copy2(sfile, os.path.join(dst_dir, fname))
        bg_xml = os.path.join(cand_res, "values", "ic_launcher_background.xml")
        if os.path.isfile(bg_xml):
            os.makedirs(os.path.join(target_res, "values"), exist_ok=True)
            shutil.copy2(bg_xml, os.path.join(target_res, "values", "ic_launcher_background.xml"))
        installed_custom_icons = True
        print(f"[OK] Priority 1: Installed pre-built Android launcher icons from {cand_res}")
        break

# Unconditionally install network_security_config.xml (strict HTTPS-only, system CAs)
net_xml_installed = False
for net_cand in (
    os.path.join(repo_root, "android-resources", "res", "xml", "network_security_config.xml"),
    os.path.join(repo_root, "android", "app", "src", "main", "res", "xml", "network_security_config.xml"),
):
    if os.path.isfile(net_cand):
        os.makedirs(os.path.join(target_res, "xml"), exist_ok=True)
        shutil.copy2(net_cand, os.path.join(target_res, "xml", "network_security_config.xml"))
        print(f"[OK] Installed network_security_config.xml from {net_cand}")
        net_xml_installed = True
        break
if not net_xml_installed:
    os.makedirs(os.path.join(target_res, "xml"), exist_ok=True)
    default_net_xml = os.path.join(target_res, "xml", "network_security_config.xml")
    with open(default_net_xml, "w", encoding="utf-8") as nf:
        nf.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<network-security-config>\n'
            '    <base-config cleartextTrafficPermitted="false">\n'
            '        <trust-anchors>\n'
            '            <certificates src="system" />\n'
            '        </trust-anchors>\n'
            '    </base-config>\n'
            '</network-security-config>\n'
        )
    print(f"[OK] Generated strict HTTPS-only default network_security_config.xml at {default_net_xml}")

# Priority 2: Auto-generate from repo icon/logo image
if not installed_custom_icons:
    icon_candidates = [
        "public/assets/app-icon.png",
        "public/app-icon.png",
        "public/pwa-512x512.png",
        "public/pwa-maskable-512x512.png",
        "public/icon-512.png",
        "public/icon.png",
        "public/apple-touch-icon.png",
        "public/assets/logo.png",
        "public/assets/logo.webp",
        "assets/icon.png",
    ]
    found_icon = ""
    for rel in icon_candidates:
        full = os.path.join(repo_root, rel)
        if os.path.isfile(full):
            found_icon = full
            break

    if found_icon:
        try:
            from PIL import Image, ImageDraw
        except ImportError:
            subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "pillow"])
            from PIL import Image, ImageDraw

        src_img = Image.open(found_icon).convert("RGBA")
        w, h = src_img.size
        side = min(w, h)
        left = (w - side) // 2
        top = (h - side) // 2
        square_img = src_img.crop((left, top, left + side, top + side))

        legacy_sizes = {
            "mipmap-mdpi": 48,
            "mipmap-hdpi": 72,
            "mipmap-xhdpi": 96,
            "mipmap-xxhdpi": 144,
            "mipmap-xxxhdpi": 192,
        }
        adaptive_sizes = {
            "mipmap-mdpi": 108,
            "mipmap-hdpi": 162,
            "mipmap-xhdpi": 216,
            "mipmap-xxhdpi": 324,
            "mipmap-xxxhdpi": 432,
        }

        for folder, size in legacy_sizes.items():
            out_dir = os.path.join(target_res, folder)
            os.makedirs(out_dir, exist_ok=True)
            resized = square_img.resize((size, size), Image.Resampling.LANCZOS)
            resized.save(os.path.join(out_dir, "ic_launcher.png"), format="PNG")

            mask = Image.new("L", (size, size), 0)
            draw = ImageDraw.Draw(mask)
            draw.ellipse((0, 0, size - 1, size - 1), fill=255)
            round_img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
            round_img.paste(resized, (0, 0), mask)
            round_img.save(os.path.join(out_dir, "ic_launcher_round.png"), format="PNG")

        for folder, canvas_size in adaptive_sizes.items():
            out_dir = os.path.join(target_res, folder)
            os.makedirs(out_dir, exist_ok=True)
            fg_canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
            safe_size = int(round(canvas_size * 0.72))
            fg_icon = square_img.resize((safe_size, safe_size), Image.Resampling.LANCZOS)
            offset = (canvas_size - safe_size) // 2
            fg_canvas.paste(fg_icon, (offset, offset), fg_icon)
            fg_canvas.save(os.path.join(out_dir, "ic_launcher_foreground.png"), format="PNG")

        anydpi_dir = os.path.join(target_res, "mipmap-anydpi-v26")
        os.makedirs(anydpi_dir, exist_ok=True)
        adaptive_xml = (
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            '    <background android:drawable="@color/ic_launcher_background"/>\n'
            '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
            '</adaptive-icon>\n'
        )
        for xml_name in ("ic_launcher.xml", "ic_launcher_round.xml"):
            with open(os.path.join(anydpi_dir, xml_name), "w", encoding="utf-8") as f:
                f.write(adaptive_xml)

        values_dir = os.path.join(target_res, "values")
        os.makedirs(values_dir, exist_ok=True)
        bg_color_xml = (
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<resources>\n'
            '    <color name="ic_launcher_background">#05070b</color>\n'
            '</resources>\n'
        )
        with open(os.path.join(values_dir, "ic_launcher_background.xml"), "w", encoding="utf-8") as f:
            f.write(bg_color_xml)

        installed_custom_icons = True
        print(f"[OK] Priority 2: Auto-generated Android launcher icons from {found_icon}")

if installed_custom_icons:
    remove_default_capacitor_vectors(target_res)
    print("[OK] Removed default Capacitor launcher vector drawables.")
else:
    print("[INFO] No custom launcher icon found; retaining default Capacitor icons.")
PY

echo "Checking for custom MainActivity.java in repository..."
python3 - "${REPO_ROOT}/android/app/src/main/java" "${CAP_DIR}/android/app/src/main/java" "${APP_ID}" <<'PY'
import os
import re
import sys

repo_java_root, cap_java_root, app_id = sys.argv[1:4]
custom_main = ""

if os.path.isdir(repo_java_root):
    for root_dir, _, files in os.walk(repo_java_root):
        if "MainActivity.java" in files:
            candidate = os.path.join(root_dir, "MainActivity.java")
            content = open(candidate, "r", encoding="utf-8", errors="ignore").read()
            non_empty_lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
            if (
                "@JavascriptInterface" in content
                or "TextToSpeech" in content
                or "onCreate" in content
                or len(non_empty_lines) > 8
            ):
                custom_main = candidate
                break

if custom_main:
    src = open(custom_main, "r", encoding="utf-8").read()
    patched, count = re.subn(
        r"^package\s+[A-Za-z0-9_.]+\s*;",
        f"package {app_id};",
        src,
        count=1,
        flags=re.MULTILINE,
    )
    if count == 0:
        patched = f"package {app_id};\n\n" + src

    target_dir = os.path.join(cap_java_root, *app_id.split("."))
    os.makedirs(target_dir, exist_ok=True)
    target_main = os.path.join(target_dir, "MainActivity.java")
    with open(target_main, "w", encoding="utf-8") as f:
        f.write(patched)
    print(f"[OK] Injected custom MainActivity.java from {custom_main} -> {target_main} (package {app_id})")
else:
    print("[INFO] No custom MainActivity.java found; using standard Capacitor BridgeActivity.")
PY

echo "Applying universal Android WebView, orientation, and Gradle hardening..."
python3 - "${REPO_ROOT}" "${CAP_DIR}/android/app/src/main/AndroidManifest.xml" "${CAP_DIR}/android/app/build.gradle" <<'PY'
import os
import re
import sys
import xml.etree.ElementTree as ET

repo_root, manifest_path, gradle_path = sys.argv[1:4]
ANDROID_NS = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ANDROID_NS)

def a_attr(name: str) -> str:
    return f"{{{ANDROID_NS}}}{name}"

def detect_landscape_target(root_dir: str) -> bool:
    repo_manifest = os.path.join(root_dir, "android", "app", "src", "main", "AndroidManifest.xml")
    if os.path.isfile(repo_manifest):
        txt = open(repo_manifest, "r", encoding="utf-8", errors="ignore").read()
        if re.search(r"screenOrientation\s*=\s*[\"'][^\"']*landscape", txt, re.IGNORECASE):
            return True

    for candidate in (
        "public/manifest.webmanifest",
        "public/manifest.json",
        "vite.config.ts",
        "vite.config.js",
        "vite.config.mjs",
    ):
        p = os.path.join(root_dir, candidate)
        if os.path.isfile(p):
            txt = open(p, "r", encoding="utf-8", errors="ignore").read()
            if re.search(r'["\']?orientation["\']?\s*:\s*["\']landscape', txt, re.IGNORECASE):
                return True

    src_dir = os.path.join(root_dir, "src")
    if os.path.isdir(src_dir):
        for r, _, files in os.walk(src_dir):
            for fname in files:
                if "LandscapeGuard" in fname:
                    return True
                if fname.endswith((".ts", ".tsx", ".js", ".jsx")):
                    fpath = os.path.join(r, fname)
                    try:
                        if "LandscapeGuard" in open(fpath, "r", encoding="utf-8", errors="ignore").read():
                            return True
                    except Exception:
                        pass
    return False

is_landscape = detect_landscape_target(repo_root)

tree = ET.parse(manifest_path)
root = tree.getroot()

# 1. Ensure INTERNET, ACCESS_NETWORK_STATE, and RECORD_AUDIO permissions
for required_perm in (
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.RECORD_AUDIO",
):
    has_perm = any(
        el.tag == "uses-permission" and el.get(a_attr("name")) == required_perm
        for el in root
    )
    if not has_perm:
        perm = ET.Element("uses-permission")
        perm.set(a_attr("name"), required_perm)
        root.insert(0, perm)

# 2. Ensure Android 11+ TTS & Speech Recognition package visibility block (<queries>)
queries_nodes = [el for el in list(root) if el.tag == "queries"]
if not queries_nodes:
    q = ET.SubElement(root, "queries")
    queries_nodes = [q]
primary_queries = queries_nodes[0]
for extra_q in queries_nodes[1:]:
    for child in list(extra_q):
        primary_queries.append(child)
    root.remove(extra_q)

for query_action in (
    "android.intent.action.TTS_SERVICE",
    "android.speech.RecognitionService",
):
    has_intent = any(
        act.get(a_attr("name")) == query_action
        for intent in primary_queries.findall("intent")
        for act in intent.findall("action")
    )
    if not has_intent:
        intent_el = ET.SubElement(primary_queries, "intent")
        action_el = ET.SubElement(intent_el, "action")
        action_el.set(a_attr("name"), query_action)

# 3. Patch <application>
app_el = root.find("application")
if app_el is None:
    raise SystemExit("ERROR: <application> element missing in AndroidManifest.xml")

app_el.set(a_attr("allowBackup"), "false")
app_el.set(a_attr("hardwareAccelerated"), "true")
app_el.set(a_attr("usesCleartextTraffic"), "false")
app_el.set(a_attr("networkSecurityConfig"), "@xml/network_security_config")
app_el.set(a_attr("largeHeap"), "true")
app_el.set(a_attr("icon"), "@mipmap/ic_launcher")
app_el.set(a_attr("roundIcon"), "@mipmap/ic_launcher_round")

# 4. Patch main <activity>
activities = app_el.findall("activity")
if not activities:
    raise SystemExit("ERROR: No <activity> found in AndroidManifest.xml")

main_activity = activities[0]
for act in activities:
    for flt in act.findall("intent-filter"):
        has_main = any(
            a.get(a_attr("name")) == "android.intent.action.MAIN"
            for a in flt.findall("action")
        )
        has_launcher = any(
            c.get(a_attr("name")) == "android.intent.category.LAUNCHER"
            for c in flt.findall("category")
        )
        if has_main and has_launcher:
            main_activity = act
            break

main_activity.set(
    a_attr("configChanges"),
    "orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode",
)
main_activity.set(a_attr("hardwareAccelerated"), "true")
main_activity.set(a_attr("launchMode"), "singleTask")
main_activity.set(a_attr("windowSoftInputMode"), "adjustPan|stateHidden")
# Compatible with scripts/generate-android-launcher-icons.py adaptive icon layout
if is_landscape:
    main_activity.set(a_attr("screenOrientation"), "sensorLandscape")
    print('[OK] Landscape target detected -> set android:screenOrientation="sensorLandscape"')
else:
    print("[INFO] Universal orientation target -> keeping flexible orientation")

ET.indent(tree, space="    ")
tree.write(manifest_path, encoding="utf-8", xml_declaration=True)

# 5. Patch android/app/build.gradle lint block + CI versionCode / versionName if provided
with open(gradle_path, "r", encoding="utf-8") as f:
    gradle_txt = f.read()

ci_native_code = os.environ.get("APP_NATIVE_BUILD_CODE", "").strip()
if ci_native_code.isdigit() and int(ci_native_code) >= 1:
    gradle_txt = re.sub(r"\bversionCode\s+\d+", f"versionCode {int(ci_native_code)}", gradle_txt, count=1)

ci_version_name = os.environ.get("NATIVE_VERSION_NAME", "").strip()
if ci_version_name:
    safe_vname = re.sub(r'[^0-9A-Za-z._-]', '', ci_version_name)
    if safe_vname:
        gradle_txt = re.sub(r'\bversionName\s+"[^"]*"', f'versionName "{safe_vname}"', gradle_txt, count=1)

if "abortOnError false" not in gradle_txt:
    gradle_txt = (
        gradle_txt.rstrip()
        + "\n\nandroid {\n    lint {\n        abortOnError false\n        checkReleaseBuilds false\n    }\n}\n"
    )

with open(gradle_path, "w", encoding="utf-8") as f:
    f.write(gradle_txt)

# 6. Ensure ProGuard/R8 keep rules protect @capgo/capacitor-updater & JavascriptInterface
cap_proguard = os.path.join(os.path.dirname(gradle_path), "proguard-rules.pro")
repo_proguard = os.path.join(repo_root, "android", "app", "proguard-rules.pro")
keep_rule = "-keep class ee.forgr.capacitor_updater.** { *; }"
existing_pg = open(cap_proguard, "r", encoding="utf-8").read() if os.path.isfile(cap_proguard) else ""
extra_pg = open(repo_proguard, "r", encoding="utf-8").read() if os.path.isfile(repo_proguard) else (keep_rule + "\n")
if keep_rule not in existing_pg:
    with open(cap_proguard, "w", encoding="utf-8") as pf:
        pf.write(existing_pg.rstrip() + "\n\n" + extra_pg.strip() + "\n")

print("[OK] Patched AndroidManifest.xml, android/app/build.gradle, and proguard-rules.pro")
PY

printf 'sdk.dir=%s\n' "${ANDROID_HOME}" > "${CAP_DIR}/android/local.properties"

COMPILE_SDK="35"
if [[ -f "${CAP_DIR}/android/variables.gradle" ]]; then
  PARSED_SDK="$(sed -n 's/.*compileSdkVersion[[:space:]]*=[[:space:]]*\([0-9][0-9]*\).*/\1/p' "${CAP_DIR}/android/variables.gradle" | head -n 1)"
  if [[ -n "${PARSED_SDK}" ]]; then
    COMPILE_SDK="${PARSED_SDK}"
  fi
fi
echo "Detected compileSdkVersion: ${COMPILE_SDK}"

prepare_android_sdk "${COMPILE_SDK}"
ensure_debug_keystore
install_gradle_maven_mirror

cd "${CAP_DIR}/android"
chmod +x gradlew
run_gradle_assemble_debug "./gradlew"

echo "apk_path=${CAP_DIR}/android/app/build/outputs/apk/debug/app-debug.apk" >> "${GITHUB_OUTPUT}"
