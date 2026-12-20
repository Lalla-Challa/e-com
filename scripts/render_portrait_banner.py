import os
import shutil
import subprocess
from playwright.sync_api import sync_playwright

HTML_PATH = r"D:\E-COM\scripts\banner_1_5x3.html"
OUT_DIR = r"D:\E-COM\output"
os.makedirs(OUT_DIR, exist_ok=True)

PREVIEW_PNG = os.path.join(OUT_DIR, "preview_1_5x3_rgb.png")
RGB_PDF = os.path.join(OUT_DIR, "banner_1_5x3_rgb.pdf")
CMYK_PDF = os.path.join(OUT_DIR, "banner_1_5x3_cmyk.pdf")

GS_CANDIDATES = [
    shutil.which("gswin64c"),
    shutil.which("gs"),
    r"C:\Program Files\gs\gs10.08.0\bin\gswin64c.exe",
]


def convert_to_cmyk(rgb_pdf: str, cmyk_pdf: str) -> None:
    gs_exe = next((p for p in GS_CANDIDATES if p and os.path.exists(p)), None)
    if not gs_exe:
        raise FileNotFoundError("Ghostscript executable not found.")
    cmd = [
        gs_exe,
        "-dSAFER",
        "-dBATCH",
        "-dNOPAUSE",
        "-sDEVICE=pdfwrite",
        "-sColorConversionStrategy=CMYK",
        "-dProcessColorModel=/DeviceCMYK",
        "-dCompatibilityLevel=1.4",
        f"-sOutputFile={cmyk_pdf}",
        rgb_pdf,
    ]
    subprocess.run(cmd, check=True)
    print("Saved CMYK PDF:", cmyk_pdf)


def main():
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(channel="msedge")
        except Exception:
            browser = p.chromium.launch(channel="chrome")

        # 457.2mm x 914.4mm at 96 DPI = 1728 x 3456 CSS px
        # device_scale_factor=1.5625 -> 2700 x 5400 px (exact 150 DPI for 18" x 36")
        page = browser.new_page(
            viewport={"width": 1728, "height": 3456},
            device_scale_factor=1.5625,
        )
        page.goto(f"file:///{HTML_PATH.replace(os.sep, '/')}", wait_until="load", timeout=60000)
        page.evaluate("() => document.fonts.ready")
        page.wait_for_timeout(1200)

        page.screenshot(path=PREVIEW_PNG, full_page=False)
        print("Saved preview:", PREVIEW_PNG)

        page.pdf(
            path=RGB_PDF,
            width="457.2mm",
            height="914.4mm",
            margin={"top": "0mm", "right": "0mm", "bottom": "0mm", "left": "0mm"},
            print_background=True,
            prefer_css_page_size=True,
        )
        print("Saved RGB PDF:", RGB_PDF)
        browser.close()

    convert_to_cmyk(RGB_PDF, CMYK_PDF)


if __name__ == "__main__":
    main()
