#!/usr/bin/env python3
"""Genera les icones PNG de Dividia des de la font vectorial public/logo.svg.

La mateixa marca (D partida índigo/coral, traç fi, punt central petit i
separat) s'usa a la capçalera, al favicon i a les icones de la PWA.
Requereix un Chromium headless (CHROMIUM_BIN o el de Playwright).
"""
import glob
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGO = os.path.join(ROOT, "public", "logo.svg")
ICONS = os.path.join(ROOT, "public", "icons")

# Variant maskable: fons a sang i marca reduïda dins la zona segura.
MASKABLE_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="256" height="512" fill="#3730a3"/>
  <rect x="256" width="256" height="512" fill="#ff6b6b"/>
  <g transform="translate(56.32 56.32) scale(0.78)">
    <path d="M160 366 V146 H246 C318 146 348 192 348 256 C348 320 318 366 246 366 H160 Z"
          fill="none" stroke="#ffffff" stroke-width="38" stroke-linejoin="round"/>
    <circle cx="256" cy="256" r="18" fill="#ffffff"/>
  </g>
</svg>
"""


def chromium():
    env = os.environ.get("CHROMIUM_BIN")
    if env:
        return env
    hits = sorted(glob.glob(os.path.expanduser(
        "~/.cache/ms-playwright/chromium_headless_shell-*/"
        "chrome-headless-shell-linux64/chrome-headless-shell")))
    if hits:
        return hits[-1]
    sys.exit("No s'ha trobat Chromium headless; defineix CHROMIUM_BIN.")


def render(svg_path, size, out_path):
    subprocess.run(
        [chromium(), "--headless", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
         "--default-background-color=00000000",
         f"--window-size={size},{size}",
         f"--screenshot={out_path}", f"file://{svg_path}"],
        check=True, capture_output=True)


def main():
    os.makedirs(ICONS, exist_ok=True)
    render(LOGO, 192, os.path.join(ICONS, "icon-192.png"))
    render(LOGO, 512, os.path.join(ICONS, "icon-512.png"))
    with tempfile.NamedTemporaryFile("w", suffix=".svg", delete=False) as f:
        f.write(MASKABLE_SVG)
        tmp = f.name
    try:
        render(tmp, 512, os.path.join(ICONS, "icon-maskable-512.png"))
    finally:
        os.unlink(tmp)
    print("Icones generades a public/icons/")


if __name__ == "__main__":
    main()
