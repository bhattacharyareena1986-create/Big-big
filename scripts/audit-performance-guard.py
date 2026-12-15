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


def main() -> int:
    check_rule_1_css_paint_storm()
    check_rule_2_react_memoization()
    check_rule_3_java_lock_free_bridge()
    check_rule_4_android_crash_and_back()
    check_rule_5_manifest_memory()
    check_rule_6_threejs_guards()

    if VIOLATIONS:
        print(f"[audit-performance-guard] FAIL — {len(VIOLATIONS)} violation(s) detected:", file=sys.stderr)
        for v in VIOLATIONS:
            print(f"  - {v}", file=sys.stderr)
        return 1

    print("[audit-performance-guard] PASS — ALL 6 ANTI-FREEZE & ANTI-REGRESSION GATES VERIFIED (0 violations).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
