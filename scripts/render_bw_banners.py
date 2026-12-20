import os
import shutil
import subprocess
from playwright.sync_api import sync_playwright

OUT_DIR = r"D:\E-COM\output"
os.makedirs(OUT_DIR, exist_ok=True)

GS_CANDIDATES = [
    shutil.which("gswin64c"),
    shutil.which("gs"),
    r"C:\Program Files\gs\gs10.08.0\bin\gswin64c.exe",
]

TARGETS = [
    {
        "html": r"D:\E-COM\scripts\banner_bw.html",
        "png": os.path.join(OUT_DIR, "preview_4x3_bw.png"),
        "rgb_pdf": os.path.join(OUT_DIR, "banner_4x3_bw_rgb.pdf"),
        "cmyk_pdf": os.path.join(OUT_DIR, "banner_4x3_bw_cmyk.pdf"),
        "vp": {"width": 4608, "height": 3456},
        "w_mm": "1219.2mm",
        "h_mm": "914.4mm",
    },
    {
        "html": r"D:\E-COM\scripts\banner_1_5x3_bw.html",
        "png": os.path.join(OUT_DIR, "preview_1_5x3_bw.png"),
        "rgb_pdf": os.path.join(OUT_DIR, "banner_1_5x3_bw_rgb.pdf"),
        "cmyk_pdf": os.path.join(OUT_DIR, "banner_1_5x3_bw_cmyk.pdf"),
        "vp": {"width": 1728, "height": 3456},
        "w_mm": "457.2mm",
        "h_mm": "914.4mm",
    },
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

        for t in TARGETS:
            page = browser.new_page(viewport=t["vp"], device_scale_factor=1.5625)
            page.goto(f"file:///{t['html'].replace(os.sep, '/')}", wait_until="load", timeout=60000)
            page.evaluate("() => document.fonts.ready")
            page.wait_for_timeout(1200)

            page.screenshot(path=t["png"], full_page=False)
            print("Saved preview:", t["png"])

            page.pdf(
                path=t["rgb_pdf"],
                width=t["w_mm"],
                height=t["h_mm"],
                margin={"top": "0mm", "right": "0mm", "bottom": "0mm", "left": "0mm"},
                print_background=True,
                prefer_css_page_size=True,
            )
            print("Saved RGB PDF:", t["rgb_pdf"])
            page.close()

        browser.close()

    for t in TARGETS:
        convert_to_cmyk(t["rgb_pdf"], t["cmyk_pdf"])


if __name__ == "__main__":
    main()
