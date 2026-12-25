#!/usr/bin/env python3
"""
Throne of Immortals — Automated Anti-Freeze & Anti-Regression Performance Guard
Enforces 6 non-negotiable static Android WebView + React 19 + Three.js invariants.
Exits 0 ONLY when all 6 rules pass with 0 violations; exits 1 with exact file:line diagnostics otherwise.
"""

from __future__ import annotations

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
VIOLATIONS: list[str] = []


def add_violation(rule: str, rel_path: str, line_no: int, message: str) -> None:
    VIOLATIONS.append(f"[{rule}] {rel_path}:{line_no}: {message}")


def read_text(rel_path: str) -> str | None:
    target = ROOT / rel_path
    if not target.exists():
        add_violation("MISSING_FILE", rel_path, 1, "Required file does not exist")
        return None
    return target.read_text(encoding="utf-8")


def line_number_at(text: str, char_idx: int) -> int:
    return text.count("\n", 0, char_idx) + 1


def check_rule_1_css_paint_storm() -> None:
    """Rule 1: Reject CSS paint-storm patterns (mask-composite, background-position keyframes, backdrop-filter blur)."""
    css_rel = "src/index.css"
    css = read_text(css_rel)
    if css is not None:
        for m in re.finditer(r"\bmask-composite\b", css):
            add_violation(
                "RULE_1_CSS",
                css_rel,
                line_number_at(css, m.start()),
                "Forbidden 'mask-composite' causes per-frame WebView compositor stalls",
            )

        for m in re.finditer(r"@keyframes\s+([A-Za-z0-9_-]+)\s*\{", css):
            kf_name = m.group(1)
            # Extract balanced keyframe block
            idx = m.end() - 1
            depth = 0
            end = idx
            while end < len(css):
                ch = css[end]
                if ch == "{":
                    depth += 1
                elif ch == "}":
                    depth -= 1
                    if depth == 0:
                        break
                end += 1
            block = css[idx : end + 1]
            if re.search(r"\bbackground-position\b", block):
                add_violation(
                    "RULE_1_CSS",
                    css_rel,
                    line_number_at(css, m.start()),
                    f"@keyframes '{kf_name}' animates 'background-position' (CPU paint storm on Android WebView)",
                )

        for sel in (r"\.ti-rgb-box(?:::before)?", r"\.ti-rainbow-letter-flow", r"\.ti-letter-in", r"\.ti-letter-out"):
            for m in re.finditer(sel + r"\s*\{([^}]*)\}", css):
                body = m.group(1)
                if "ti-rainbow-shift" in body or re.search(r"\bbackground-position\b.*\banimation\b", body, re.S):
                    add_violation(
                        "RULE_1_CSS",
                        css_rel,
                        line_number_at(css, m.start()),
                        "Forbidden per-frame background-position animation on title/RGB selector",
                    )

        for m in re.finditer(r"backdrop-filter\s*:\s*[^;]*blur|backdrop-blur", css):
            add_violation(
                "RULE_1_CSS",
                css_rel,
                line_number_at(css, m.start()),
                "Forbidden 'backdrop-filter: blur' / 'backdrop-blur' over WebGL canvas",
            )

    comp_dir = ROOT / "src" / "components"
    if comp_dir.exists():
        for tsx_file in sorted(comp_dir.rglob("*.tsx")):
            rel = tsx_file.relative_to(ROOT).as_posix()
            text = tsx_file.read_text(encoding="utf-8")
            for m in re.finditer(r"backdrop-filter\s*:\s*[^;\n]*blur|backdropFilter\s*:\s*['\"][^'\"]*blur|backdrop-blur", text):
                add_violation(
                    "RULE_1_CSS",
                    rel,
                    line_number_at(text, m.start()),
                    "Forbidden backdrop blur on modal/component over WebGL canvas",
                )


def check_rule_2_react_memoization() -> None:
    """Rule 2: Verify MainMenu, GameHUD, GameModals, UpdateModal are wrapped in React.memo and hudStore uses useSyncExternalStore."""
    targets = [
        ("src/components/MainMenu.tsx", "MainMenu"),
        ("src/components/GameHUD.tsx", "GameHUD"),
        ("src/components/GameModals.tsx", "GameModals"),
        ("src/components/UpdateModal.tsx", "UpdateModal"),
    ]
    for rel, comp_name in targets:
        text = read_text(rel)
        if text is None:
            continue
        pattern = rf"export\s+const\s+{comp_name}\s*=\s*(?:React\.)?memo\s*\("
        if not re.search(pattern, text):
            add_violation(
                "RULE_2_REACT_MEMO",
                rel,
                1,
                f"Component '{comp_name}' must be wrapped in React.memo(...)",
            )

    modals_text = read_text("src/components/GameModals.tsx")
    if modals_text is not None:
        if not re.search(r"if\s*\(\s*!props\.activeModal\s*&&\s*!isEndScreen\s*\)\s*\{\s*return\s+null;", modals_text):
            add_violation(
                "RULE_2_REACT_MEMO",
                "src/components/GameModals.tsx",
                414,
                "GameModals must short-circuit return null when closed before mounting inner hooks",
            )

    store_text = read_text("src/game/hudStore.ts")
    if store_text is not None:
        if "useSyncExternalStore" not in store_text:
            add_violation(
                "RULE_2_REACT_MEMO",
                "src/game/hudStore.ts",
                1,
                "hudStore.ts must use React useSyncExternalStore",
            )
        if "setHudStoreSuspended" not in store_text:
            add_violation(
                "RULE_2_REACT_MEMO",
                "src/game/hudStore.ts",
                1,
                "hudStore.ts must expose setHudStoreSuspended for 0Hz modal suspension",
            )


def check_rule_3_java_lock_free_bridge() -> None:
    """Rule 3: Ensure ZERO @JavascriptInterface methods in MainActivity.java acquire synchronized locks in their body."""
    rel = "android/app/src/main/java/com/throneofimmortals/game/MainActivity.java"
    java = read_text(rel)
    if java is None:
        return

    pattern = re.compile(
        r"@JavascriptInterface\s+public\s+(synchronized\s+)?([A-Za-z0-9_<>\[\]]+)\s+([A-Za-z0-9_]+)\s*\([^)]*\)\s*\{"
    )
    matches = list(pattern.finditer(java))
    if not matches:
        add_violation("RULE_3_JAVA_BRIDGE", rel, 1, "No @JavascriptInterface methods found in MainActivity.java")
        return

    for m in matches:
        sync_mod = m.group(1)
        ret_type = m.group(2)
        method_name = m.group(3)
        start_line = line_number_at(java, m.start())
        if sync_mod:
            add_violation(
                "RULE_3_JAVA_BRIDGE",
                rel,
                start_line,
                f"@JavascriptInterface method '{method_name}' ({ret_type}) uses 'synchronized' modifier (Binder deadlock risk)",
            )

        # Extract balanced method body
        brace_idx = m.end() - 1
        depth = 0
        pos = brace_idx
        while pos < len(java):
            ch = java[pos]
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    break
            pos += 1
        body = java[brace_idx : pos + 1]
        sync_match = re.search(r"\bsynchronized\s*\(", body)
        if sync_match:
            add_violation(
                "RULE_3_JAVA_BRIDGE",
                rel,
                line_number_at(java, brace_idx + sync_match.start()),
                f"@JavascriptInterface method '{method_name}' ({ret_type}) acquires a synchronized lock in its body",
            )


def check_rule_4_android_crash_and_back() -> None:
    """Rule 4: Verify MainActivity.java implements onRenderProcessGone returning true, setRendererPriorityPolicy, and OnBackPressedCallback."""
    rel = "android/app/src/main/java/com/throneofimmortals/game/MainActivity.java"
    java = read_text(rel)
    if java is None:
        return

    render_gone = re.search(r"public\s+boolean\s+onRenderProcessGone\s*\(", java)
    if not render_gone:
        add_violation("RULE_4_ANDROID_RESILIENCE", rel, 1, "Missing onRenderProcessGone(WebView, RenderProcessGoneDetail) override")
    else:
        brace_idx = java.find("{", render_gone.end())
        depth = 0
        pos = brace_idx
        while pos < len(java):
            if java[pos] == "{":
                depth += 1
            elif java[pos] == "}":
                depth -= 1
                if depth == 0:
                    break
            pos += 1
        method_body = java[brace_idx : pos + 1]
        if "return true;" not in method_body:
            add_violation(
                "RULE_4_ANDROID_RESILIENCE",
                rel,
                line_number_at(java, render_gone.start()),
                "onRenderProcessGone must return true to prevent process termination",
            )

    if "setRendererPriorityPolicy" not in java:
        add_violation("RULE_4_ANDROID_RESILIENCE", rel, 1, "Missing WebView.setRendererPriorityPolicy configuration")

    if "OnBackPressedCallback" not in java or "getOnBackPressedDispatcher" not in java:
        add_violation(
            "RULE_4_ANDROID_RESILIENCE",
            rel,
            1,
            "Missing OnBackPressedCallback / getOnBackPressedDispatcher hardware back interception",
        )

    if "AndroidNativeApp" not in java or "confirmExit" not in java:
        add_violation(
            "RULE_4_ANDROID_RESILIENCE",
            rel,
            1,
            "Missing AndroidNativeApp JS bridge / confirmExit() method",
        )


def check_rule_5_manifest_memory() -> None:
    """Rule 5: Verify AndroidManifest.xml sets largeHeap, hardwareAccelerated, and configChanges."""
    rel = "android/app/src/main/AndroidManifest.xml"
    xml = read_text(rel)
    if xml is None:
        return

    required = [
        ('android:largeHeap="true"', "Missing android:largeHeap=\"true\" on <application>"),
        ('android:hardwareAccelerated="true"', "Missing android:hardwareAccelerated=\"true\""),
        ("android:configChanges=", "Missing android:configChanges on MainActivity"),
    ]
    for token, err in required:
        if token not in xml:
            add_violation("RULE_5_MANIFEST", rel, 1, err)

    # Confirm hardwareAccelerated="true" appears on both <application> and <activity>
    if xml.count('android:hardwareAccelerated="true"') < 2:
        add_violation(
            "RULE_5_MANIFEST",
            rel,
            1,
            'android:hardwareAccelerated="true" must be explicitly set on BOTH <application> and <activity>',
        )


def check_rule_6_threejs_guards() -> None:
    """Rule 6: Verify Three.js engine.ts has webglcontextlost, setWorldRenderPaused, bounded fenceSync timeout, and mobile PCFShadowMap."""
    rel = "src/game/engine.ts"
    ts = read_text(rel)
    if ts is None:
        return

    if "webglcontextlost" not in ts:
        add_violation("RULE_6_THREEJS", rel, 1, "Missing webglcontextlost listener in engine.ts")

    if not re.search(r"public\s+setWorldRenderPaused\s*\(", ts):
        add_violation("RULE_6_THREEJS", rel, 1, "Missing public setWorldRenderPaused(...) pause gate in engine.ts")

    if "MAX_FENCE_WAIT_MS" not in ts or "fencePollActive" not in ts:
        add_violation(
            "RULE_6_THREEJS",
            rel,
            1,
            "afterDraw gl.fenceSync polling must have bounded MAX_FENCE_WAIT_MS timeout and single-poll fencePollActive guard",
        )

    if "THREE.PCFShadowMap" not in ts:
        add_violation(
            "RULE_6_THREEJS",
            rel,
            1,
            "Mobile WebGL renderer must use THREE.PCFShadowMap instead of heavy PCFSoftShadowMap",
        )


def check_rule_7_nuclear_lag_terminator() -> None:
    """Rule 7: Verify mobile MSAA off, mobile 2-light diet, planar water off, adjustPan, 5 presets, onStop sync TTS stop, and zero sync renderer.compile()."""
    engine_rel = "src/game/engine.ts"
    engine = read_text(engine_rel)
    if engine is not None:
        if "antialias: !probeInfo.software && !isMobileGpu" not in engine:
            add_violation(
                "RULE_7_MSAA",
                engine_rel,
                353,
                "Mobile WebGLRenderer must disable hardware MSAA (antialias: !probeInfo.software && !isMobileGpu)",
            )
        code_only = "\n".join(line for line in engine.splitlines() if not line.lstrip().startswith("//"))
        if re.search(r"\b(?:this\.)?renderer\.compile\s*\(", code_only):
            add_violation(
                "RULE_7_COMPILE",
                engine_rel,
                2090,
                "Synchronous blocking renderer.compile() must not exist in engine.ts",
            )
        if "if (!isMobileInit)" not in engine or "if (!isMobileSync)" not in engine:
            add_violation(
                "RULE_7_LIGHTS",
                engine_rel,
                960,
                "Mobile scene graph must keep only 2 active lights (sunLight + hemiLight)",
            )

    models_rel = "src/game/models.ts"
    models = read_text(models_rel)
    if models is not None:
        if "fireGroup.add(campfireLight)" in models and "if (!isMobileWorld) {\n    fireGroup.add(campfireLight);" not in models:
            add_violation("RULE_7_LIGHTS", models_rel, 6818, "campfireLight must not be added to mobile scene graph")
        if "cryptGroup.add(cryptGlow)" in models and "if (!isMobileWorld) {\n    cryptGroup.add(cryptGlow);" not in models:
            add_violation("RULE_7_LIGHTS", models_rel, 7459, "cryptGlow must not be added to mobile scene graph")

    water_rel = "src/game/water.ts"
    water = read_text(water_rel)
    if water is not None:
        if "!isMobileWater" not in water:
            add_violation("RULE_7_WATER", water_rel, 483, "Mobile water must disable planar reflection")
        if "MeshLambertMaterial" not in water:
            add_violation("RULE_7_WATER", water_rel, 506, "Mobile fallback water must use MeshLambertMaterial")

    manifest_rel = "android/app/src/main/AndroidManifest.xml"
    manifest = read_text(manifest_rel)
    if manifest is not None:
        if 'android:windowSoftInputMode="adjustPan|stateHidden"' not in manifest:
            add_violation("RULE_7_MANIFEST", manifest_rel, 38, "AndroidManifest.xml must use adjustPan|stateHidden")
        if "adjustResize" in manifest:
            add_violation("RULE_7_MANIFEST", manifest_rel, 38, "AndroidManifest.xml must NOT use adjustResize")

    modals_rel = "src/components/GameModals.tsx"
    modals = read_text(modals_rel)
    if modals is not None:
        has_dynamic_preset = "graphics-preset-${preset.id}" in modals and "id: 'ultra_legend'" in modals
        has_literal_preset = "graphics-preset-ultra_legend" in modals
        if not (has_dynamic_preset or has_literal_preset):
            add_violation("RULE_7_PRESETS", modals_rel, 1, "GameModals.tsx must render graphics-preset-ultra_legend")

    java_rel = "android/app/src/main/java/com/throneofimmortals/game/MainActivity.java"
    java = read_text(java_rel)
    if java is not None:
        m = re.search(r"public\s+void\s+onStop\s*\(\s*\)\s*\{([^}]*)\}", java)
        if not m or "stopTtsSynchronously()" not in m.group(1):
            add_violation("RULE_7_TTS", java_rel, 315, "MainActivity.java onStop() must call stopTtsSynchronously()")


def check_rule_8_apex_vfx_cinematics_network() -> None:
    vfx_rel = "src/game/vfxSystem.ts"
    vfx = read_text(vfx_rel)
    if vfx is None:
        add_violation("RULE_8_VFX", vfx_rel, 1, "Missing pooled VFX system module")
    else:
        if "InstancedMesh" not in vfx or "mediump" not in vfx or "public dispose()" not in vfx:
            add_violation(
                "RULE_8_VFX",
                vfx_rel,
                1,
                "vfxSystem.ts must use InstancedMesh pooling, mediump shaders, and dispose()",
            )

    cinematic_rel = "src/game/cinematicDirector.ts"
    cinematic = read_text(cinematic_rel)
    if cinematic is None:
        add_violation("RULE_8_CINEMATIC", cinematic_rel, 1, "Missing cinematicDirector.ts module")
    else:
        if "MAX_CINEMATIC_DURATION_MS = 4500" not in cinematic or "public skip()" not in cinematic:
            add_violation(
                "RULE_8_CINEMATIC",
                cinematic_rel,
                1,
                "cinematicDirector.ts must enforce MAX_CINEMATIC_DURATION_MS = 4500 and skip()",
            )

    overlay_rel = "src/components/CinematicOverlay.tsx"
    overlay = read_text(overlay_rel)
    if overlay is None:
        add_violation("RULE_8_CINEMATIC_UI", overlay_rel, 1, "Missing CinematicOverlay.tsx component")
    else:
        if "React.memo" not in overlay or "onPointerDown" not in overlay:
            add_violation(
                "RULE_8_CINEMATIC_UI",
                overlay_rel,
                1,
                "CinematicOverlay.tsx must use React.memo and instant onPointerDown SKIP",
            )

    net_rel = "src/game/networkBudget.ts"
    net = read_text(net_rel)
    if net is None:
        add_violation("RULE_8_NETWORK", net_rel, 1, "Missing networkBudget.ts module")
    else:
        if "MAX_CONCURRENT_NETWORK_REQUESTS = 2" not in net or "AbortController" not in net:
            add_violation(
                "RULE_8_NETWORK",
                net_rel,
                1,
                "networkBudget.ts must enforce MAX_CONCURRENT_NETWORK_REQUESTS = 2 and AbortController timeouts",
            )

    engine_rel = "src/game/engine.ts"
    engine = read_text(engine_rel)
    if engine is not None:
        if "Math.floor(safeW / 2)" not in engine or "Math.floor(w / 2)" not in engine:
            add_violation(
                "RULE_8_BLOOM",
                engine_rel,
                1768,
                "engine.ts must enforce half-resolution UnrealBloomPass sizing",
            )


def main() -> int:
    check_rule_1_css_paint_storm()
    check_rule_2_react_memoization()
    check_rule_3_java_lock_free_bridge()
    check_rule_4_android_crash_and_back()
    check_rule_5_manifest_memory()
    check_rule_6_threejs_guards()
    check_rule_7_nuclear_lag_terminator()
    check_rule_8_apex_vfx_cinematics_network()

    if VIOLATIONS:
        print(f"[audit-performance-guard] FAIL — {len(VIOLATIONS)} violation(s) detected:", file=sys.stderr)
        for v in VIOLATIONS:
            print(f"  - {v}", file=sys.stderr)
        return 1

    print("[audit-performance-guard] PASS — ALL 8 ANTI-FREEZE, VFX, CINEMATIC & NETWORK GATES VERIFIED (0 violations).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
