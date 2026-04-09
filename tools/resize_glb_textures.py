"""
resize_glb_textures.py
======================
Post-process exported GLBs: resize all embedded textures to MAX_SIZE × MAX_SIZE
using Lanczos resampling and re-encode as JPEG (quality 80).

Height/normal maps benefit from higher quality; basecolor can go lower.
All maps are capped at MAX_SIZE.

Usage:
    uv run python tools/resize_glb_textures.py
    uv run python tools/resize_glb_textures.py --size 128
"""

import argparse
import io
import struct
import sys
from pathlib import Path

try:
    from PIL import Image
    import pygltflib
except ImportError as e:
    print(f"Missing dependency: {e}")
    print("Run:  uv add Pillow pygltflib")
    sys.exit(1)

ROOT       = Path(__file__).parent.parent
MODELS_DIR = ROOT / "frontend/public/models"

KB3D_GLBS = [
    "kb3d_habitat.glb",
    "kb3d_lab.glb",
    "kb3d_storage.glb",
    "kb3d_pad.glb",
    "kb3d_life_support.glb",
    "kb3d_airlock.glb",
    "kb3d_energy.glb",
]


def resize_texture(data: bytes, mime: str, max_size: int, quality: int) -> bytes:
    """Decode image, resize to fit within max_size, re-encode as JPEG."""
    img = Image.open(io.BytesIO(data))
    orig_w, orig_h = img.size

    # Skip if already small enough
    if orig_w <= max_size and orig_h <= max_size:
        return data

    # Resize proportionally
    scale = max_size / max(orig_w, orig_h)
    new_w = max(1, int(orig_w * scale))
    new_h = max(1, int(orig_h * scale))
    img = img.resize((new_w, new_h), Image.LANCZOS)

    # JPEG requires RGB (not RGBA)
    if img.mode in ('RGBA', 'LA', 'P'):
        img = img.convert('RGB')
    elif img.mode != 'RGB':
        img = img.convert('RGB')

    buf = io.BytesIO()
    img.save(buf, format='JPEG', quality=quality, optimize=True)
    result = buf.getvalue()
    ratio = len(result) / len(data)
    return result


def process_glb(path: Path, max_size: int, quality: int):
    print(f"\n{path.name}  ({path.stat().st_size / 1024**2:.1f} MB)")

    gltf = pygltflib.GLTF2().load(str(path))
    blob = bytearray(gltf.binary_blob() or b"")

    if not gltf.images:
        print("  no embedded images, skipping")
        return

    # Track which bufferViews are texture data and need replacement
    bv_replacements: dict[int, bytes] = {}

    for img_idx, img in enumerate(gltf.images):
        bv_idx = img.bufferView
        if bv_idx is None:
            continue

        bv = gltf.bufferViews[bv_idx]
        mime = img.mimeType or "image/jpeg"
        raw = bytes(blob[bv.byteOffset: bv.byteOffset + bv.byteLength])

        # Check original size
        try:
            pil_img = Image.open(io.BytesIO(raw))
            orig_w, orig_h = pil_img.size
        except Exception:
            print(f"  img[{img_idx}] failed to decode, skipping")
            continue

        if orig_w <= max_size and orig_h <= max_size:
            print(f"  img[{img_idx}] {orig_w}×{orig_h} — already small, skip")
            continue

        resized = resize_texture(raw, mime, max_size, quality)
        bv_replacements[bv_idx] = resized

        new_img = Image.open(io.BytesIO(resized))
        print(f"  img[{img_idx}] {orig_w}×{orig_h} → {new_img.size[0]}×{new_img.size[1]}"
              f"  ({len(raw)//1024}KB → {len(resized)//1024}KB)")

        # Update mime type to JPEG
        img.mimeType = "image/jpeg"

    if not bv_replacements:
        print("  nothing to resize")
        return

    # Rebuild binary blob with replaced texture bufferViews
    # Strategy: build new blob, remap all bufferView offsets
    new_blob = bytearray()
    new_bv_offsets: dict[int, int] = {}

    # First pass: copy geometry bufferViews (not replaced textures) in order
    for bv_idx, bv in enumerate(gltf.bufferViews):
        if bv_idx in bv_replacements:
            continue
        # align to 4 bytes
        while len(new_blob) % 4:
            new_blob.append(0)
        new_bv_offsets[bv_idx] = len(new_blob)
        raw = bytes(blob[bv.byteOffset: bv.byteOffset + bv.byteLength])
        new_blob.extend(raw)

    # Second pass: append replaced texture data
    for bv_idx, tex_data in bv_replacements.items():
        while len(new_blob) % 4:
            new_blob.append(0)
        new_bv_offsets[bv_idx] = len(new_blob)
        new_blob.extend(tex_data)

    # Update bufferView offsets and lengths
    for bv_idx, bv in enumerate(gltf.bufferViews):
        bv.byteOffset = new_bv_offsets[bv_idx]
        if bv_idx in bv_replacements:
            bv.byteLength = len(bv_replacements[bv_idx])

    # Zero out accessor byteOffsets relative to their bufferViews (already absolute in blob)
    # (they are relative to the bufferView, so they stay the same)

    gltf.buffers[0].byteLength = len(new_blob)
    gltf.set_binary_blob(bytes(new_blob))

    gltf.save(str(path))
    print(f"  → saved  ({path.stat().st_size / 1024**2:.1f} MB)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--size', type=int, default=256,
                        help='Max texture dimension in pixels (default: 256)')
    parser.add_argument('--quality', type=int, default=82,
                        help='JPEG quality 1-95 (default: 82)')
    args = parser.parse_args()

    print(f"Resizing embedded textures to max {args.size}px  JPEG quality={args.quality}")
    print(f"Models dir: {MODELS_DIR}\n")

    for name in KB3D_GLBS:
        path = MODELS_DIR / name
        if not path.exists():
            print(f"\n{name}  — NOT FOUND, skipping")
            continue
        process_glb(path, args.size, args.quality)

    print("\nDone.")


if __name__ == '__main__':
    main()
