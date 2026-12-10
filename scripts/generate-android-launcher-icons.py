#!/usr/bin/env python3
"""
Deterministic Android Launcher Icon & Adaptive Icon Generator
Project: THRONE OF IMMORTALS (com.throneofimmortals.game)

Generates:
  - Canonical app icon (public/assets/app-icon.png, 1024x1024) + PWA 512/192 PNGs
  - Legacy mipmap icons (ic_launcher.png, ic_launcher_round.png) for mdpi..xxxhdpi
  - Adaptive foreground PNGs (ic_launcher_foreground.png) centered in safe zone (~67%)
  - mipmap-anydpi-v26/ic_launcher.xml & ic_launcher_round.xml
  - values/ic_launcher_background.xml (#05070b)
  - Removes stale Capacitor default drawable*/ic_launcher_foreground.xml & webp icons
  - Validates every generated PNG & XML artifact deterministically.

Supports Pillow (primary, used in GitHub Actions) with an automatic ImageMagick
`convert` fallback for environments without Pillow installed.
"""

from __future__ import annotations

import argparse
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

LEGACY_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

ADAPTIVE_FG_SIZES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}

BG_HEX = "#05070b"

ADAPTIVE_ICON_XML = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
"""

BACKGROUND_COLOR_XML = f"""<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">{BG_HEX}</color>
</resources>
"""

STALE_RES_PATHS = [
    "drawable/ic_launcher_foreground.xml",
    "drawable-v24/ic_launcher_foreground.xml",
    "drawable/ic_launcher_background.xml",
    "drawable-v24/ic_launcher_background.xml",
]


def read_png_dimensions(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Invalid PNG signature in {path}")
    if data[12:16] != b"IHDR":
        raise ValueError(f"Missing IHDR chunk in {path}")
    width, height = struct.unpack(">II", data[16:24])
    if width <= 0 or height <= 0:
        raise ValueError(f"Invalid PNG dimensions {width}x{height} in {path}")
    return width, height


def compute_crop_box(width: int, height: int) -> tuple[int, int, int, int]:
    """
    For wide landscape key art (e.g. 3200x1784 with bottom title banner),
    crop a centered upper square capturing the winged crowned skull on throne
    while cleanly excluding the bottom title text.
    For already-square canonical icons, preserve the full frame.
    """
    if abs(width - height) <= max(4, int(min(width, height) * 0.03)):
        side = min(width, height)
        left = (width - side) // 2
        top = (height - side) // 2
        return (left, top, side, side)

    # Wide banner art: winged crowned skull & throne occupy top ~66.5% vertically,
    # centered horizontally, completely excluding the bottom title text banner.
    side = int(round(min(width, height * 0.665)))
    side = max(128, min(side, width, height))
    left = max(0, (width - side) // 2)
    top = 0
    return (left, top, side, side)


def generate_with_pillow(
    source_path: Path,
    res_dir: Path,
    public_dir: Path | None,
) -> None:
    from PIL import Image, ImageDraw

    with Image.open(source_path) as raw:
        img = raw.convert("RGBA")
        w, h = img.size
        left, top, side, _ = compute_crop_box(w, h)
        cropped = img.crop((left, top, left + side, top + side))
        master = cropped.resize((1024, 1024), Image.Resampling.LANCZOS)

    if public_dir is not None:
        app_icon_out = public_dir / "assets" / "app-icon.png"
        app_icon_out.parent.mkdir(parents=True, exist_ok=True)
        master.save(app_icon_out, format="PNG", optimize=True)

        for pwa_name, pwa_size in (("pwa-512x512.png", 512), ("pwa-192x192.png", 192)):
            pwa_out = public_dir / pwa_name
            master.resize((pwa_size, pwa_size), Image.Resampling.LANCZOS).save(
                pwa_out, format="PNG", optimize=True
            )

    for folder, size in LEGACY_SIZES.items():
        target_dir = res_dir / folder
        target_dir.mkdir(parents=True, exist_ok=True)

        square = master.resize((size, size), Image.Resampling.LANCZOS)
        square.save(target_dir / "ic_launcher.png", format="PNG", optimize=True)

        # Circular mask for ic_launcher_round.png (supersampled 4x for crisp AA edge)
        hi = size * 4
        mask = Image.new("L", (hi, hi), 0)
        draw = ImageDraw.Draw(mask)
        draw.ellipse((0, 0, hi - 1, hi - 1), fill=255)
        mask = mask.resize((size, size), Image.Resampling.LANCZOS)
        round_img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        round_img.paste(square, (0, 0), mask)
        round_img.save(target_dir / "ic_launcher_round.png", format="PNG", optimize=True)

    # Adaptive icon foregrounds: artwork occupies ~68% centered on transparent canvas
    # so Android circular/squircle/teardrop masks (66% safe zone) never clip the emblem.
    for folder, canvas_size in ADAPTIVE_FG_SIZES.items():
        target_dir = res_dir / folder
        target_dir.mkdir(parents=True, exist_ok=True)

        inner_size = max(16, int(round(canvas_size * 0.68)))
        fg_art = master.resize((inner_size, inner_size), Image.Resampling.LANCZOS)

        hi = inner_size * 2
        vignette = Image.new("L", (hi, hi), 0)
        vdraw = ImageDraw.Draw(vignette)
        vdraw.ellipse((0, 0, hi - 1, hi - 1), fill=255)
        vignette = vignette.resize((inner_size, inner_size), Image.Resampling.LANCZOS)
        fg_masked = Image.new("RGBA", (inner_size, inner_size), (0, 0, 0, 0))
        fg_masked.paste(fg_art, (0, 0), vignette)

        canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
        offset = (canvas_size - inner_size) // 2
        canvas.paste(fg_masked, (offset, offset), fg_masked)
        canvas.save(target_dir / "ic_launcher_foreground.png", format="PNG", optimize=True)


def run_cmd(cmd: list[str]) -> str:
    proc = subprocess.run(cmd, check=True, capture_output=True, text=True)
    return proc.stdout.strip()


def generate_with_imagemagick(
    source_path: Path,
    res_dir: Path,
    public_dir: Path | None,
) -> None:
    convert_bin = shutil.which("convert") or shutil.which("magick")
    identify_bin = shutil.which("identify")
    if not convert_bin:
        raise RuntimeError(
            "Neither Python Pillow nor ImageMagick `convert` is available to generate Android launcher icons."
        )

    if identify_bin:
        dims = run_cmd([identify_bin, "-format", "%w %h", str(source_path)])
    else:
        dims = run_cmd([convert_bin, str(source_path), "-format", "%w %h", "info:"])
    w_str, h_str = dims.split()[:2]
    w, h = int(w_str), int(h_str)
    left, top, side, _ = compute_crop_box(w, h)

    with tempfile.TemporaryDirectory(prefix="toi_icons_") as tmp_str:
        tmp_dir = Path(tmp_str)
        master_png = tmp_dir / "master_1024.png"
        run_cmd(
            [
                convert_bin,
                str(source_path),
                "-crop",
                f"{side}x{side}+{left}+{top}",
                "+repage",
                "-filter",
                "Lanczos",
                "-resize",
                "1024x1024!",
                "-alpha",
                "on",
                f"PNG32:{master_png}",
            ]
        )

        if public_dir is not None:
            app_icon_out = public_dir / "assets" / "app-icon.png"
            app_icon_out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(master_png, app_icon_out)

            for pwa_name, pwa_size in (("pwa-512x512.png", 512), ("pwa-192x192.png", 192)):
                run_cmd(
                    [
                        convert_bin,
                        str(master_png),
                        "-filter",
                        "Lanczos",
                        "-resize",
                        f"{pwa_size}x{pwa_size}!",
                        f"PNG32:{public_dir / pwa_name}",
                    ]
                )

        def make_circle_masked(src_png: Path, dst_png: Path, target_size: int) -> None:
            mask_png = tmp_dir / f"mask_{target_size}.png"
            resized_png = tmp_dir / f"resized_{target_size}.png"
            half = (target_size - 1) / 2.0
            run_cmd(
                [
                    convert_bin,
                    str(src_png),
                    "-filter",
                    "Lanczos",
                    "-resize",
                    f"{target_size}x{target_size}!",
                    "-alpha",
                    "off",
                    f"PNG24:{resized_png}",
                ]
            )
            run_cmd(
                [
                    convert_bin,
                    "-size",
                    f"{target_size}x{target_size}",
                    "xc:black",
                    "-fill",
                    "white",
                    "-draw",
                    f"circle {half:.2f},{half:.2f} {half:.2f},0.5",
                    str(mask_png),
                ]
            )
            run_cmd(
                [
                    convert_bin,
                    str(resized_png),
                    str(mask_png),
                    "-alpha",
                    "off",
                    "-compose",
                    "CopyOpacity",
                    "-composite",
                    f"PNG32:{dst_png}",
                ]
            )

        for folder, size in LEGACY_SIZES.items():
            target_dir = res_dir / folder
            target_dir.mkdir(parents=True, exist_ok=True)
            sq_path = target_dir / "ic_launcher.png"
            rd_path = target_dir / "ic_launcher_round.png"

            run_cmd(
                [
                    convert_bin,
                    str(master_png),
                    "-filter",
                    "Lanczos",
                    "-resize",
                    f"{size}x{size}!",
                    f"PNG32:{sq_path}",
                ]
            )
            make_circle_masked(master_png, rd_path, size)

        for folder, canvas_size in ADAPTIVE_FG_SIZES.items():
            target_dir = res_dir / folder
            target_dir.mkdir(parents=True, exist_ok=True)
            fg_path = target_dir / "ic_launcher_foreground.png"
            inner_size = max(16, int(round(canvas_size * 0.68)))
            inner_png = tmp_dir / f"fg_inner_{canvas_size}.png"
            make_circle_masked(master_png, inner_png, inner_size)
            run_cmd(
                [
                    convert_bin,
                    str(inner_png),
                    "-background",
                    "none",
                    "-gravity",
                    "center",
                    "-extent",
                    f"{canvas_size}x{canvas_size}",
                    f"PNG32:{fg_path}",
                ]
            )


def write_xml_resources(res_dir: Path) -> None:
    anydpi_dir = res_dir / "mipmap-anydpi-v26"
    values_dir = res_dir / "values"
    anydpi_dir.mkdir(parents=True, exist_ok=True)
    values_dir.mkdir(parents=True, exist_ok=True)

    (anydpi_dir / "ic_launcher.xml").write_text(ADAPTIVE_ICON_XML, encoding="utf-8")
    (anydpi_dir / "ic_launcher_round.xml").write_text(ADAPTIVE_ICON_XML, encoding="utf-8")
    (values_dir / "ic_launcher_background.xml").write_text(
        BACKGROUND_COLOR_XML, encoding="utf-8"
    )


def remove_stale_capacitor_icons(res_dir: Path) -> list[str]:
    removed: list[str] = []
    for rel in STALE_RES_PATHS:
        candidate = res_dir / rel
        if candidate.exists():
            candidate.unlink()
            removed.append(rel)

    for folder in LEGACY_SIZES:
        target_dir = res_dir / folder
        if not target_dir.exists():
            continue
        for webp_file in target_dir.glob("ic_launcher*.webp"):
            webp_file.unlink()
            removed.append(str(webp_file.relative_to(res_dir)))
    return removed


def validate_outputs(res_dir: Path, public_dir: Path | None) -> None:
    if public_dir is not None:
        expected_public = [
            (public_dir / "assets" / "app-icon.png", 1024, 1024),
            (public_dir / "pwa-512x512.png", 512, 512),
            (public_dir / "pwa-192x192.png", 192, 192),
        ]
        for path, exp_w, exp_h in expected_public:
            if not path.is_file():
                raise RuntimeError(f"Missing generated public icon: {path}")
            w, h = read_png_dimensions(path)
            if (w, h) != (exp_w, exp_h):
                raise RuntimeError(f"Unexpected dimensions for {path}: {w}x{h} != {exp_w}x{exp_h}")

    for folder, size in LEGACY_SIZES.items():
        for name in ("ic_launcher.png", "ic_launcher_round.png"):
            path = res_dir / folder / name
            if not path.is_file():
                raise RuntimeError(f"Missing Android legacy icon: {path}")
            w, h = read_png_dimensions(path)
            if (w, h) != (size, size):
                raise RuntimeError(f"Unexpected dimensions for {path}: {w}x{h} != {size}x{size}")

    for folder, size in ADAPTIVE_FG_SIZES.items():
        path = res_dir / folder / "ic_launcher_foreground.png"
        if not path.is_file():
            raise RuntimeError(f"Missing Android adaptive foreground icon: {path}")
        w, h = read_png_dimensions(path)
        if (w, h) != (size, size):
            raise RuntimeError(f"Unexpected dimensions for {path}: {w}x{h} != {size}x{size}")

    for rel in (
        "mipmap-anydpi-v26/ic_launcher.xml",
        "mipmap-anydpi-v26/ic_launcher_round.xml",
        "values/ic_launcher_background.xml",
    ):
        xml_path = res_dir / rel
        if not xml_path.is_file():
            raise RuntimeError(f"Missing Android XML resource: {xml_path}")
        ET.parse(xml_path)

    for rel in STALE_RES_PATHS:
        if (res_dir / rel).exists():
            raise RuntimeError(f"Stale default Capacitor icon still exists: {res_dir / rel}")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Generate Throne of Immortals custom Android launcher & adaptive icons."
    )
    parser.add_argument(
        "--source",
        default="public/assets/app-icon.png",
        help="Path to source skull-throne artwork or canonical app-icon.png",
    )
    parser.add_argument(
        "--res-dir",
        default="android-resources/res",
        help="Target Android res directory",
    )
    parser.add_argument(
        "--public-dir",
        default="public",
        help="Public directory for app-icon.png and PWA icons (pass empty string to skip)",
    )
    args = parser.parse_args()

    source_path = Path(args.source)
    if not source_path.is_file():
        fallback_sources = [
            Path("public/assets/app-icon.png"),
            Path("public/assets/aistudio/IMG_20261210_100616_1828aff6.jpg"),
        ]
        found = next((p for p in fallback_sources if p.is_file()), None)
        if found is None:
            print(f"ERROR: Source artwork not found: {source_path}", file=sys.stderr)
            return 1
        source_path = found

    res_dir = Path(args.res_dir)
    public_dir = Path(args.public_dir) if args.public_dir else None

    backend = "pillow"
    try:
        import PIL  # noqa: F401
        generate_with_pillow(source_path, res_dir, public_dir)
    except ImportError:
        backend = "imagemagick"
        generate_with_imagemagick(source_path, res_dir, public_dir)

    write_xml_resources(res_dir)
    removed = remove_stale_capacitor_icons(res_dir)
    validate_outputs(res_dir, public_dir)

    print(
        f"[OK] Generated Android launcher & adaptive icons using {backend} "
        f"(source={source_path}, res={res_dir}, stale_removed={len(removed)})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
