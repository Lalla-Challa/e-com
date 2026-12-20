import os
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

SRC_DIR = r"D:\E-COM\src\uploads\products\2026\12"
OUT_DIR = r"D:\E-COM\output\assets"
os.makedirs(OUT_DIR, exist_ok=True)

# (filename, brightness_threshold, max_chroma_diff, erode_size)
PRODUCTS = {
    "tailors_chalk": ("prod_993208002aa10f88.webp", 230, 22, 5),
    "madina_buckram": ("prod_3335515ed6ac08d0.webp", 226, 20, 5),
    "kohinoor_threads": ("prod_1a2e6965a4931e58.webp", 228, 22, 5),
    "orange_needles": ("prod_620f3a879ccb3714.webp", 232, 16, 5),
    "butterfly_blue_elastic": ("prod_8e7d768595c67bb8.webp", 160, 20, 5),
    "white_elastic_1_25": ("prod_76c7a5846d1f3a86.webp", 249, 14, 5),
}


def strip_disconnected_right_diagram(im: Image.Image) -> Image.Image:
    """Remove disconnected right-side dimension arrow from white_elastic_1_25."""
    arr = np.array(im)
    col_has_fg = (arr[:, :, 3] > 30).any(axis=0)
    for x in range(arr.shape[1] // 2, arr.shape[1]):
        if not col_has_fg[x]:
            cropped = im.crop((0, 0, x, im.height))
            bbox = cropped.getbbox()
            return cropped.crop(bbox) if bbox else cropped
    return im


def remove_white_bg_clean(
    im: Image.Image,
    threshold: int = 232,
    max_chroma: int = 18,
    erode_size: int = 5,
) -> Image.Image:
    """Flood-fill border background, erode 2px to kill white edge halos, and feather."""
    rgba = im.convert("RGBA")
    arr = np.array(rgba, dtype=np.uint8)
    h, w, _ = arr.shape

    rgb = arr[:, :, :3].astype(np.int16)
    cmax = rgb.max(axis=2)
    cmin = rgb.min(axis=2)
    is_bg_candidate = (cmin >= threshold) & ((cmax - cmin) <= max_chroma)

    visited = np.zeros((h, w), dtype=bool)
    bg_mask = np.zeros((h, w), dtype=bool)

    q = deque()
    for x in range(w):
        if is_bg_candidate[0, x]:
            q.append((0, x))
            visited[0, x] = True
        if is_bg_candidate[h - 1, x] and not visited[h - 1, x]:
            q.append((h - 1, x))
            visited[h - 1, x] = True
    for y in range(h):
        if is_bg_candidate[y, 0] and not visited[y, 0]:
            q.append((y, 0))
            visited[y, 0] = True
        if is_bg_candidate[y, w - 1] and not visited[y, w - 1]:
            q.append((y, w - 1))
            visited[y, w - 1] = True

    while q:
        cy, cx = q.popleft()
        bg_mask[cy, cx] = True
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_candidate[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    alpha_raw = np.where(bg_mask, 0, 255).astype(np.uint8)
    alpha_im = Image.fromarray(alpha_raw, mode="L")
    # Inward matte shrink (erode_size=5 -> 2px inward) removes bright white anti-alias halos
    if erode_size >= 3:
        alpha_im = alpha_im.filter(ImageFilter.MinFilter(erode_size))
    alpha_soft = alpha_im.filter(ImageFilter.GaussianBlur(radius=0.75))
    arr[:, :, 3] = np.minimum(np.array(alpha_im), np.array(alpha_soft))

    fg = arr[:, :, 3] > 24
    ys = np.where(fg.sum(axis=1) >= 4)[0]
    xs = np.where(fg.sum(axis=0) >= 4)[0]

    out = Image.fromarray(arr, mode="RGBA")
    if len(ys) > 0 and len(xs) > 0:
        out = out.crop((int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1))
    return out


def clean_white_elastic_bottom_shadow(im: Image.Image) -> Image.Image:
    """Remove faint light-gray floor reflection below the bottom dark rim of white_elastic_1_25."""
    arr = np.array(im, dtype=np.uint8)
    h, w, _ = arr.shape
    # In the bottom 25px, any bright neutral pixel (>210) outside the dark rim is floor shadow
    y_start = max(0, h - 24)
    rgb = arr[y_start:, :, :3].astype(np.int16)
    is_floor = (rgb.min(axis=2) >= 210) & ((rgb.max(axis=2) - rgb.min(axis=2)) <= 12)
    arr[y_start:, :, 3] = np.where(is_floor, 0, arr[y_start:, :, 3])
    out = Image.fromarray(arr, mode="RGBA")
    bbox = out.getbbox()
    return out.crop(bbox) if bbox else out


def main():
    for key, (fname, thresh, max_chroma, erode) in PRODUCTS.items():
        src_path = os.path.join(SRC_DIR, fname)
        im = Image.open(src_path)
        cleaned = remove_white_bg_clean(im, threshold=thresh, max_chroma=max_chroma, erode_size=erode)
        if key == "white_elastic_1_25":
            cleaned = strip_disconnected_right_diagram(cleaned)
            cleaned = clean_white_elastic_bottom_shadow(cleaned)
        out_path = os.path.join(OUT_DIR, f"{key}.png")
        cleaned.save(out_path, "PNG")
        print(f"{key}: {fname} | orig={im.size} -> trimmed={cleaned.size}")


if __name__ == "__main__":
    main()
