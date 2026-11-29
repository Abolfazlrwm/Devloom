#!/usr/bin/env python3
"""Regenerates the DEVLOOM extension icon (``media/icon.png``).

Design: a rounded square with a diagonal teal-to-indigo gradient and a white
heartbeat line — the "workspace doctor". The script is deterministic: running
it twice produces byte-identical output.

Usage::

    python3 scripts/generate-icon.py

Requires Pillow (``pip install pillow``); the generator itself never runs in
CI — only its committed output is shipped.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

MASTER = 512
OUT = Path(__file__).resolve().parent.parent / "media" / "icon.png"
CORNER_RADIUS = 116
STROKE = 46

TOP_LEFT = (20, 184, 166)  # teal   #14b8a6
BOTTOM_RIGHT = (99, 102, 241)  # indigo #6366f1

# Heartbeat polyline on a 24x24 grid (shared with media/devloom-view.svg).
PULSE = [
    (2.0, 12.0),
    (5.5, 12.0),
    (7.5, 8.5),
    (9.5, 17.0),
    (11.5, 5.0),
    (13.5, 18.5),
    (15.5, 10.0),
    (17.5, 12.5),
    (22.0, 12.5),
]


def mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))  # type: ignore[return-value]


def to_pixels(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    return [(x / 24 * MASTER, y / 24 * MASTER) for x, y in points]


def gradient() -> Image.Image:
    """Bilinear diagonal gradient built by upscaling four corner colors."""
    corners = Image.new("RGB", (2, 2))
    corners.putpixel((0, 0), TOP_LEFT)
    corners.putpixel((1, 1), BOTTOM_RIGHT)
    corners.putpixel((1, 0), mix(TOP_LEFT, BOTTOM_RIGHT, 0.55))
    corners.putpixel((0, 1), mix(TOP_LEFT, BOTTOM_RIGHT, 0.45))
    return corners.resize((MASTER, MASTER), Image.Resampling.BILINEAR)


def rounded_mask() -> Image.Image:
    mask = Image.new("L", (MASTER, MASTER), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, MASTER - 1, MASTER - 1], radius=CORNER_RADIUS, fill=255
    )
    return mask


def heartbeat_overlay() -> Image.Image:
    overlay = Image.new("RGBA", (MASTER, MASTER), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    points = to_pixels(PULSE)
    white = (255, 255, 255, 255)
    draw.line(points, fill=white, width=STROKE, joint="curve")
    radius = STROKE / 2
    for x, y in (points[0], points[-1]):
        draw.ellipse([x - radius, y - radius, x + radius, y + radius], fill=white)
    return overlay


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    icon = Image.new("RGBA", (MASTER, MASTER), (0, 0, 0, 0))
    icon.paste(gradient(), (0, 0), rounded_mask())
    icon.alpha_composite(heartbeat_overlay())
    icon = icon.resize((256, 256), Image.Resampling.LANCZOS)
    icon.save(OUT, format="PNG", optimize=True)
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
