#!/usr/bin/env python3
"""
Convert LROC NAC DTM (GeoTIFF) to GLB mesh for Three.js.

Extracts a patch around Tranquillity Base (0.6875°N, 23.4333°E),
builds a triangulated mesh, and optionally applies the orthophoto as texture.

Usage:
    python tools/dtm_to_glb.py [--size 2000] [--decimate 2]
"""

import argparse
import math
import struct
import json
import numpy as np

# ── Config ──────────────────────────────────────────────────────────────
MOON_RADIUS = 1737400  # meters
TB_LAT = 0.6875        # degrees N
TB_LON = 23.4333       # degrees E
STD_PARALLEL = 1.0     # from DTM CRS

DTM_PATH   = "downladed_models/NAC_DTM_APOLLO11.TIF"
ORTHO_PATH = "downladed_models/NAC_DTM_APOLLO11_M150368601_2M.TIF"
OUT_PATH   = "frontend/public/models/tranquillity_base_hires.glb"

# Moon sphere bending
BEND_TO_SPHERE = True          # project vertices onto Moon sphere for curvature


def projected_coords(lat_deg, lon_deg):
    """Convert lat/lon to Equirectangular Moon projection (central_meridian=180)."""
    x = (lon_deg - 180) * math.pi / 180 * MOON_RADIUS * math.cos(math.radians(STD_PARALLEL))
    y = lat_deg * math.pi / 180 * MOON_RADIUS
    return x, y


def extract_patch(dtm_path, center_x, center_y, size_m, decimate=1):
    """Extract a rectangular patch from the DTM centered on (center_x, center_y).
    size_m can be int (square) or tuple (width_m, height_m)."""
    import rasterio

    ds = rasterio.open(dtm_path)
    row_c, col_c = ds.index(center_x, center_y)

    res = ds.res[0]  # 2.0 m/px

    if isinstance(size_m, (list, tuple)):
        half_x = int(size_m[0] / 2 / res)
        half_z = int(size_m[1] / 2 / res)
    else:
        half_x = int(size_m / 2 / res)
        half_z = half_x

    r0 = max(0, row_c - half_z)
    r1 = min(ds.height, row_c + half_z)
    c0 = max(0, col_c - half_x)
    c1 = min(ds.width, col_c + half_x)

    window = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
    data = ds.read(1, window=window)

    # Replace nodata with local minimum
    nodata = ds.nodata
    if nodata is not None:
        mask = (data == nodata) | np.isnan(data)
        if mask.any():
            valid_min = np.nanmin(data[~mask]) if (~mask).any() else 0
            data[mask] = valid_min

    # Decimate (simple stride)
    if decimate > 1:
        data = data[::decimate, ::decimate]
        res *= decimate

    # Center heights around 0 (remove absolute elevation offset)
    data = data - np.mean(data)

    rows, cols = data.shape
    print(f"  Patch: {cols}×{rows} vertices, res={res:.1f} m/px")
    print(f"  Height range: {data.min():.1f} to {data.max():.1f} m (centered)")

    return data, res


def extract_ortho(ortho_path, center_x, center_y, size_m, target_size):
    """Extract and resize orthophoto to match mesh grid."""
    import rasterio

    ds = rasterio.open(ortho_path)
    row_c, col_c = ds.index(center_x, center_y)

    res = ds.res[0]

    if isinstance(size_m, (list, tuple)):
        half_x = int(size_m[0] / 2 / res)
        half_z = int(size_m[1] / 2 / res)
    else:
        half_x = int(size_m / 2 / res)
        half_z = half_x

    r0 = max(0, row_c - half_z)
    r1 = min(ds.height, row_c + half_z)
    c0 = max(0, col_c - half_x)
    c1 = min(ds.width, col_c + half_x)

    window = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
    data = ds.read(1, window=window)

    # Resize to power-of-2 for GPU, but at least 1024 for visible detail
    from PIL import Image
    img = Image.fromarray(data)
    tex_size = min(4096, max(1024, target_size))
    # Round up to power of 2
    tex_size = 2 ** math.ceil(math.log2(tex_size))
    img = img.resize((tex_size, tex_size), Image.LANCZOS)

    print(f"  Ortho texture: {tex_size}×{tex_size}")
    return np.array(img), tex_size


def build_glb(heights, res, ortho_data=None, tex_size=None, out_path=OUT_PATH):
    """Build a GLB (binary glTF) from height grid + optional texture."""
    rows, cols = heights.shape
    n_verts = rows * cols
    n_tris = (rows - 1) * (cols - 1) * 2

    # ── Vertices ────────────────────────────────────────────────────
    # Center mesh at origin; x = col direction, z = row direction, y = up
    positions = np.zeros((n_verts, 3), dtype=np.float32)
    uvs = np.zeros((n_verts, 2), dtype=np.float32)

    half_x = (cols - 1) * res / 2
    half_z = (rows - 1) * res / 2

    for r in range(rows):
        for c in range(cols):
            idx = r * cols + c
            positions[idx, 0] = c * res - half_x    # x
            positions[idx, 1] = heights[r, c]        # y (height)
            positions[idx, 2] = -(r * res - half_z)  # z (negative = north)
            uvs[idx, 0] = c / (cols - 1)
            uvs[idx, 1] = r / (rows - 1)

    # ── Rotate mesh 180° around Y to align ortho shadows with scene light ──
    # NAC ortho was photographed with sun from one side; our scene light is opposite
    positions[:, 0] *= -1  # flip X
    positions[:, 2] *= -1  # flip Z
    # UVs stay the same (texture rotates with geometry)

    # ── Bend to Moon sphere ────────────────────────────────────────
    if BEND_TO_SPHERE:
        # Project flat vertices onto sphere surface.
        # Vertex at (x, relief, z) on flat plane → radial projection from Moon center.
        # Moon center at (0, -R, 0) in scene coords (before scene-unit scaling).
        R = MOON_RADIUS  # meters
        for i in range(n_verts):
            x, relief, z = positions[i]
            # Direction from Moon center to vertex position on surface
            dx = x
            dy = relief - (-R)  # = relief + R
            dz = z
            dist = math.sqrt(dx*dx + dy*dy + dz*dz)
            if dist < 1:
                continue
            # New distance = R + relief (preserves crater depth)
            new_dist = R + relief
            s = new_dist / dist
            positions[i, 0] = dx * s
            positions[i, 1] = (-R) + dy * s
            positions[i, 2] = dz * s
        # Re-center Y so surface is near Y=0
        y_mean = np.mean(positions[:, 1])
        positions[:, 1] -= y_mean
        print(f"  Sphere bend applied (R={R}m), Y re-centered by {y_mean:.1f}m")

    # ── Indices ─────────────────────────────────────────────────────
    indices = np.zeros(n_tris * 3, dtype=np.uint32)
    idx = 0
    for r in range(rows - 1):
        for c in range(cols - 1):
            tl = r * cols + c
            tr = tl + 1
            bl = (r + 1) * cols + c
            br = bl + 1
            # Two triangles per quad (CCW winding → normals face +Y up)
            indices[idx]     = tl
            indices[idx + 1] = tr
            indices[idx + 2] = bl
            indices[idx + 3] = tr
            indices[idx + 4] = br
            indices[idx + 5] = bl
            idx += 6

    # ── Compute normals ─────────────────────────────────────────────
    normals = np.zeros_like(positions)
    for i in range(0, len(indices), 3):
        i0, i1, i2 = indices[i], indices[i+1], indices[i+2]
        v0, v1, v2 = positions[i0], positions[i1], positions[i2]
        e1 = v1 - v0
        e2 = v2 - v0
        n = np.cross(e1, e2)
        ln = np.linalg.norm(n)
        if ln > 0:
            n /= ln
        normals[i0] += n
        normals[i1] += n
        normals[i2] += n

    # Normalize
    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    lengths[lengths == 0] = 1
    normals /= lengths

    # ── Compute bounds ──────────────────────────────────────────────
    pos_min = positions.min(axis=0).tolist()
    pos_max = positions.max(axis=0).tolist()

    print(f"  Mesh: {n_verts} vertices, {n_tris} triangles")
    print(f"  Bounds: x=[{pos_min[0]:.0f}, {pos_max[0]:.0f}], y=[{pos_min[1]:.1f}, {pos_max[1]:.1f}], z=[{pos_min[2]:.0f}, {pos_max[2]:.0f}]")

    # ── Build binary GLB ────────────────────────────────────────────
    # Binary buffer: positions + normals + uvs + indices [+ texture]
    pos_bytes = positions.tobytes()
    norm_bytes = normals.astype(np.float32).tobytes()
    uv_bytes = uvs.astype(np.float32).tobytes()
    idx_bytes = indices.tobytes()

    buffer_data = pos_bytes + norm_bytes + uv_bytes + idx_bytes

    # Buffer views and accessors
    offset = 0
    buffer_views = []
    accessors = []

    # Positions
    buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(pos_bytes), "target": 34962})
    accessors.append({"bufferView": 0, "componentType": 5126, "count": n_verts, "type": "VEC3", "min": pos_min, "max": pos_max})
    offset += len(pos_bytes)

    # Normals
    buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(norm_bytes), "target": 34962})
    accessors.append({"bufferView": 1, "componentType": 5126, "count": n_verts, "type": "VEC3"})
    offset += len(norm_bytes)

    # UVs
    buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(uv_bytes), "target": 34962})
    accessors.append({"bufferView": 2, "componentType": 5126, "count": n_verts, "type": "VEC2"})
    offset += len(uv_bytes)

    # Indices
    buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(idx_bytes), "target": 34963})
    accessors.append({"bufferView": 3, "componentType": 5125, "count": n_tris * 3, "type": "SCALAR"})
    offset += len(idx_bytes)

    # Material
    material = {
        "pbrMetallicRoughness": {
            "baseColorFactor": [0.45, 0.43, 0.40, 1.0],  # lunar regolith gray
            "metallicFactor": 0.0,
            "roughnessFactor": 0.95,
        }
    }

    # Texture (if ortho provided)
    images = []
    textures = []
    samplers = []
    if ortho_data is not None:
        from PIL import Image
        import io

        # Convert grayscale to RGB (lunar surface)
        img = Image.fromarray(ortho_data).convert("RGB")
        png_buf = io.BytesIO()
        img.save(png_buf, format="PNG", optimize=True)
        png_bytes = png_buf.getvalue()

        # Pad to 4-byte alignment
        pad = (4 - len(png_bytes) % 4) % 4
        png_bytes_padded = png_bytes + b'\x00' * pad

        # Add image buffer view
        img_bv_idx = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(png_bytes)})
        buffer_data += png_bytes_padded
        offset += len(png_bytes_padded)

        images.append({"bufferView": img_bv_idx, "mimeType": "image/png"})
        samplers.append({"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071})
        textures.append({"source": 0, "sampler": 0})

        material["pbrMetallicRoughness"]["baseColorTexture"] = {"index": 0, "texCoord": 0}
        material["pbrMetallicRoughness"]["baseColorFactor"] = [1, 1, 1, 1]

        print(f"  Texture embedded: {len(png_bytes)} bytes PNG")

    # ── glTF JSON ───────────────────────────────────────────────────
    mesh_primitive = {
        "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
        "indices": 3,
        "material": 0,
    }

    gltf = {
        "asset": {"version": "2.0", "generator": "lunar_base dtm_to_glb"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "tranquillity_base_hires"}],
        "meshes": [{"primitives": [mesh_primitive], "name": "terrain_hires"}],
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(buffer_data)}],
        "materials": [material],
    }
    if images:
        gltf["images"] = images
        gltf["textures"] = textures
        gltf["samplers"] = samplers

    json_str = json.dumps(gltf, separators=(',', ':'))
    # Pad JSON to 4-byte alignment
    json_pad = (4 - len(json_str) % 4) % 4
    json_bytes = (json_str + ' ' * json_pad).encode('ascii')

    # ── GLB binary format ───────────────────────────────────────────
    # Header: magic(4) + version(4) + length(4)
    # Chunk 0 (JSON): length(4) + type(4) + data
    # Chunk 1 (BIN):  length(4) + type(4) + data
    bin_pad = (4 - len(buffer_data) % 4) % 4
    buffer_data_padded = buffer_data + b'\x00' * bin_pad

    total_length = 12 + (8 + len(json_bytes)) + (8 + len(buffer_data_padded))

    with open(out_path, 'wb') as f:
        # Header
        f.write(struct.pack('<III', 0x46546C67, 2, total_length))  # glTF magic, version 2
        # JSON chunk
        f.write(struct.pack('<II', len(json_bytes), 0x4E4F534A))  # JSON type
        f.write(json_bytes)
        # BIN chunk
        f.write(struct.pack('<II', len(buffer_data_padded), 0x004E4942))  # BIN type
        f.write(buffer_data_padded)

    import os
    size_mb = os.path.getsize(out_path) / 1024 / 1024
    print(f"  Output: {out_path} ({size_mb:.1f} MB)")


def main():
    parser = argparse.ArgumentParser(description="Convert LROC NAC DTM to GLB")
    parser.add_argument("--size", type=str, default="4000x10000",
                        help="Patch size in meters: WxH or single value for square (default: 4000x10000)")
    parser.add_argument("--decimate", type=int, default=2, help="Decimate factor (default: 2 = 4m/px)")
    parser.add_argument("--no-texture", action="store_true", help="Skip orthophoto texture")
    args = parser.parse_args()

    # Parse size: "4000x10000" or "2000"
    if 'x' in args.size:
        w, h = args.size.split('x')
        size_m = (int(w), int(h))
        size_label = f"{size_m[0]}×{size_m[1]}"
    else:
        size_m = int(args.size)
        size_label = f"{size_m}×{size_m}"

    print(f"Converting LROC NAC DTM → GLB")
    print(f"  Center: TB ({TB_LAT}°N, {TB_LON}°E)")
    print(f"  Patch: {size_label} m, decimate={args.decimate}")

    cx, cy = projected_coords(TB_LAT, TB_LON)

    print("\n[1/3] Extracting DTM patch...")
    heights, res = extract_patch(DTM_PATH, cx, cy, size_m, args.decimate)

    ortho = None
    tex_size = None
    if not args.no_texture:
        try:
            print("\n[2/3] Extracting orthophoto...")
            rows, cols = heights.shape
            ortho, tex_size = extract_ortho(ORTHO_PATH, cx, cy, size_m, max(rows, cols))
        except Exception as e:
            print(f"  Ortho failed: {e}, continuing without texture")

    print("\n[3/3] Building GLB...")
    build_glb(heights, res, ortho, tex_size)
    print("\nDone!")


if __name__ == "__main__":
    main()
