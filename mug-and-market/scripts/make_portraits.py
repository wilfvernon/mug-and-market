#!/usr/bin/env python3
"""Crop the partner portraits to one uniform head-and-shoulders frame.

Every portrait comes out 480 x 544 with the head the same size and at
the same height, so the shop cards look consistent. Needs Pillow:
    pip install pillow
    python3 scripts/make_portraits.py <folder with the original PNGs>

To tune a portrait, edit its numbers below. All are fractions of the original image:
  top   = top of the head (skull/hair, not horns or mohawk tips)
  chin  = bottom of the chin
  cx    = horizontal centre of the face
  nudge = optional extra vertical shift of the whole frame (fraction of head height)
"""
import sys
from pathlib import Path
from PIL import Image

OUT_W, OUT_H = 480, 544
HEAD = 0.62 * OUT_W      # head height in the output
HEAD_TOP = 0.13 * 640  # where the top of the head sits

PORTRAITS = {
    "partner-ta-tow":            dict(top=0.065, chin=0.42, cx=0.48, nudge=0.12),
    "partner-hugo-the-diviner":  dict(top=0.05, chin=0.54, cx=0.49, nudge=0.05),
    "partner-bolvard-danville":  dict(top=0.10, chin=0.47, cx=0.50, nudge=-0.08),
    "partner-ozmeros-fulmorath": dict(top=0.064, chin=0.191, cx=0.49, nudge=-0.09),  # 2026 full-body art (EM), background removed
    "partner-steven":            dict(top=0.13, chin=0.66, cx=0.50, nudge=0.06),
}


def crop(src, top, chin, cx, nudge=0.0):
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    head_px = (chin - top) * h
    s = HEAD / head_px
    big = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
    left = cx * w * s - OUT_W / 2
    upper = top * h * s - HEAD_TOP + nudge * HEAD
    out = Image.new("RGBA", (OUT_W, OUT_H), (0, 0, 0, 0))
    out.alpha_composite(big, (round(-left), round(-upper)))
    return out


def main():
    src_dir = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    dest = Path(__file__).resolve().parent.parent / "assets" / "img"
    for name, box in PORTRAITS.items():
        out = crop(src_dir / f"{name}.png", **box)
        out.save(dest / f"{name}.webp", quality=84, method=6)
        print("wrote", f"{name}.webp")


if __name__ == "__main__":
    main()
