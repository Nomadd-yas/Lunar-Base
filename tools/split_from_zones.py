"""
split_from_zones.py — GLB splitter (pygltflib, preserves UV + materials)
=========================================================================
Reads tools/zones.json (produced by zone_painter.py) and exports one GLB
per module to frontend/public/models/.

Uses pygltflib to read/write raw GLTF binary buffers — all vertex attributes
(POSITION, NORMAL, TEXCOORD_0, ...) and material references are preserved.
Node transform hierarchy is baked into output vertices (identity transform out).
Unassigned faces → module_base.glb (corridors, shared structure).

Usage:
    uv add trimesh pygltflib matplotlib   # first time only
    python tools/split_from_zones.py
"""

import json
import sys
from pathlib import Path
from collections import defaultdict

import numpy as np

try:
    import trimesh
    import pygltflib
    from matplotlib.path import Path as MplPath
except ImportError as e:
    print(f"Missing dependency: {e}")
    print("Run:  uv add trimesh pygltflib matplotlib")
    sys.exit(1)

ROOT       = Path(__file__).parent.parent
MODEL_PATH = ROOT / "frontend/public/models/base_lunar_lo.glb"
ZONES_PATH = ROOT / "tools/zones.json"
OUTPUT_DIR = ROOT / "frontend/public/models"

MODULES = ['habitat', 'lab', 'energy', 'airlock', 'storage', 'ship', 'pad']

# ── GLTF constants ────────────────────────────────────────────────────────────
_TYPE_COUNT  = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4,
                'MAT2': 4, 'MAT3': 9, 'MAT4': 16}
_COMP_DTYPE  = {5120: np.int8, 5121: np.uint8, 5122: np.int16,
                5123: np.uint16, 5125: np.uint32, 5126: np.float32}
_TYPE_STR    = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}


# ── Quaternion / matrix helpers ───────────────────────────────────────────────

def quat_to_mat3(x, y, z, w):
    return np.array([
        [1-2*(y*y+z*z),   2*(x*y-w*z),   2*(x*z+w*y)],
        [  2*(x*y+w*z), 1-2*(x*x+z*z),   2*(y*z-w*x)],
        [  2*(x*z-w*y),   2*(y*z+w*x), 1-2*(x*x+y*y)],
    ], dtype=np.float64)


def node_matrix(node) -> np.ndarray:
    """4×4 local transform for a pygltflib Node."""
    if node.matrix:
        return np.array(node.matrix, dtype=np.float64).reshape(4, 4).T
    M = np.eye(4)
    if node.scale:
        M[0,0], M[1,1], M[2,2] = node.scale
    if node.rotation:
        R4 = np.eye(4)
        R4[:3, :3] = quat_to_mat3(*node.rotation)
        M = R4 @ M
    if node.translation:
        T = np.eye(4)
        T[:3, 3] = node.translation
        M = T @ M
    return M


def world_matrices(gltf) -> list:
    """Compute world-space 4×4 matrix for every node."""
    n = len(gltf.nodes)
    parent = [-1] * n
    for i, node in enumerate(gltf.nodes):
        for c in (node.children or []):
            parent[c] = i

    cache = [None] * n

    def world(i):
        if cache[i] is not None:
            return cache[i]
        local = node_matrix(gltf.nodes[i])
        p = parent[i]
        cache[i] = local if p == -1 else world(p) @ local
        return cache[i]

    for i in range(n):
        world(i)
    return cache


# ── GLTF accessor reading ─────────────────────────────────────────────────────

def read_accessor(gltf, blob, idx) -> np.ndarray:
    acc     = gltf.accessors[idx]
    bv      = gltf.bufferViews[acc.bufferView]
    n_comp  = _TYPE_COUNT[acc.type]
    dtype   = _COMP_DTYPE[acc.componentType]
    item_sz = n_comp * np.dtype(dtype).itemsize
    stride  = bv.byteStride or item_sz
    start   = (bv.byteOffset or 0) + (acc.byteOffset or 0)

    if stride == item_sz:
        raw = blob[start: start + acc.count * item_sz]
        return np.frombuffer(raw, dtype=dtype).reshape(acc.count, n_comp).copy()

    rows = []
    for i in range(acc.count):
        off = start + i * stride
        rows.append(np.frombuffer(blob[off: off + item_sz], dtype=dtype))
    return np.array(rows)


# ── GLTF primitive ordering (matches trimesh scene.dump()) ────────────────────

def primitive_order(gltf) -> list:
    """(node_idx, mesh_idx, prim_idx) in scene-graph depth-first order."""
    result = []

    def visit(node_idx):
        node = gltf.nodes[node_idx]
        if node.mesh is not None:
            for j in range(len(gltf.meshes[node.mesh].primitives)):
                result.append((node_idx, node.mesh, j))
        for c in (node.children or []):
            visit(c)

    for r in (gltf.scenes[gltf.scene].nodes or []):
        visit(r)
    return result


# ── Zone assignment ───────────────────────────────────────────────────────────

def assign_faces(centroids_world: np.ndarray, zones: dict) -> np.ndarray:
    """Same-view polygons → OR (union).  Cross-view → AND (intersection)."""
    asgn = np.full(len(centroids_world), -1, dtype=np.int32)
    for i, name in enumerate(MODULES):
        entries = zones.get(name, [])
        if not entries:
            continue
        by_axes = {}
        for entry in entries:
            key = tuple(entry['axes'])
            by_axes.setdefault(key, []).append(entry)
        combined = np.ones(len(centroids_world), dtype=bool)
        for (ha, va), axis_entries in by_axes.items():
            pts = centroids_world[:, [ha, va]]
            view_mask = np.zeros(len(centroids_world), dtype=bool)
            for entry in axis_entries:
                view_mask |= MplPath(np.array(entry['verts'])).contains_points(pts)
            combined &= view_mask
        asgn[combined] = i
    return asgn


# ── Split one GLTF primitive by face mask ─────────────────────────────────────

def split_primitive(gltf, blob, node_idx, mesh_idx, prim_idx,
                    face_mask: np.ndarray, wm: list) -> dict | None:
    """
    Extract selected faces from a GLTF primitive.
    Vertices are transformed to world space (baking the node hierarchy).
    Returns dict with 'indices', 'attrs' (name→float32 array), 'material'.
    """
    prim = gltf.meshes[mesh_idx].primitives[prim_idx]

    # Read face indices
    raw_idx  = read_accessor(gltf, blob, prim.indices)
    all_tris = raw_idx.reshape(-1, 3).astype(np.int64)   # (N, 3)
    sel_tris = all_tris[face_mask]                        # (M, 3)
    if len(sel_tris) == 0:
        return None

    # Remap to contiguous vertex indices
    flat              = sel_tris.flatten()
    unique_v, inverse = np.unique(flat, return_inverse=True)
    new_tris          = inverse.reshape(-1, 3).astype(np.uint32)

    # World transform (4×4)
    W = wm[node_idx].astype(np.float32)
    R = W[:3, :3]   # rotation+scale part (for normals)

    attrs = {}
    for attr_name in ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1',
                      'COLOR_0', 'TANGENT']:
        attr_idx = getattr(prim.attributes, attr_name, None)
        if attr_idx is None:
            continue
        data = read_accessor(gltf, blob, attr_idx)[unique_v].astype(np.float32)

        if attr_name == 'POSITION':
            # Apply full affine transform: W * [x,y,z,1]^T
            ones = np.ones((len(data), 1), dtype=np.float32)
            data = (W @ np.hstack([data, ones]).T).T[:, :3]

        elif attr_name == 'NORMAL':
            # Normals use inverse-transpose of the rotation block
            # For pure rotation (no non-uniform scale) that equals R itself
            data = (R @ data.T).T
            norms = np.linalg.norm(data, axis=1, keepdims=True)
            data  = np.where(norms > 1e-8, data / norms, data)

        elif attr_name == 'TANGENT':
            # xyz part transforms like normals; w (handedness) is unchanged
            xyz = data[:, :3]
            w   = data[:, 3:4]
            xyz = (R @ xyz.T).T
            data = np.hstack([xyz, w])

        attrs[attr_name] = data

    return {'indices': new_tris, 'attrs': attrs, 'material': prim.material}


# ── Build output GLTF ─────────────────────────────────────────────────────────

def build_gltf(orig: pygltflib.GLTF2, orig_blob: bytes,
               split_results: list) -> pygltflib.GLTF2 | None:
    """Assemble a new GLB from split primitive results, copying materials/textures."""
    results = [r for r in split_results if r is not None]
    if not results:
        return None

    new      = pygltflib.GLTF2()
    new.asset = orig.asset
    buf_data  = bytearray()
    bv_list   = []
    acc_list  = []

    # ── Copy image binary data (for future texture support) ───────────────────
    img_bv_map = {}   # orig bufferView idx → new idx
    for img in (orig.images or []):
        bv_idx = img.bufferView
        if bv_idx is None or bv_idx in img_bv_map:
            continue
        obv      = orig.bufferViews[bv_idx]
        img_data = orig_blob[obv.byteOffset: obv.byteOffset + obv.byteLength]
        while len(buf_data) % 4:
            buf_data.append(0)
        img_bv_map[bv_idx] = len(bv_list)
        bv_list.append(pygltflib.BufferView(
            buffer=0, byteOffset=len(buf_data), byteLength=obv.byteLength))
        buf_data.extend(img_data)

    new.images = [
        pygltflib.Image(
            bufferView=img_bv_map.get(img.bufferView, img.bufferView),
            mimeType=img.mimeType, name=img.name, uri=img.uri)
        for img in (orig.images or [])
    ]
    new.samplers  = list(orig.samplers  or [])
    new.textures  = list(orig.textures  or [])
    new.materials = list(orig.materials or [])

    # ── Geometry buffer helpers ───────────────────────────────────────────────
    def push(data_bytes: bytes, target=None) -> int:
        while len(buf_data) % 4:
            buf_data.append(0)
        bv_list.append(pygltflib.BufferView(
            buffer=0, byteOffset=len(buf_data),
            byteLength=len(data_bytes), target=target))
        buf_data.extend(data_bytes)
        return len(bv_list) - 1

    def push_accessor(bv_idx, data: np.ndarray, comp_type: int) -> int:
        n_comp   = data.shape[1] if data.ndim > 1 else 1
        type_str = _TYPE_STR[n_comp]
        acc = pygltflib.Accessor(
            bufferView=bv_idx, componentType=comp_type,
            count=len(data), type=type_str)
        if type_str in ('SCALAR', 'VEC2', 'VEC3'):
            flat = data.flatten()
            acc.min = data.min(axis=0).tolist() if data.ndim > 1 else [float(flat.min())]
            acc.max = data.max(axis=0).tolist() if data.ndim > 1 else [float(flat.max())]
        acc_list.append(acc)
        return len(acc_list) - 1

    # ── Build primitives ──────────────────────────────────────────────────────
    primitives = []
    for r in results:
        # Indices (uint32)
        idx_flat = r['indices'].flatten().astype(np.uint32)
        idx_acc  = push_accessor(
            push(idx_flat.tobytes(), target=pygltflib.ELEMENT_ARRAY_BUFFER),
            idx_flat.reshape(-1, 1), 5125)

        prim_attrs = pygltflib.Attributes()
        for attr_name, data in r['attrs'].items():
            arr = data.astype(np.float32)
            if arr.ndim == 1:
                arr = arr.reshape(-1, 1)
            acc_idx = push_accessor(
                push(arr.tobytes(), target=pygltflib.ARRAY_BUFFER),
                arr, 5126)   # FLOAT
            setattr(prim_attrs, attr_name, acc_idx)

        primitives.append(pygltflib.Primitive(
            attributes=prim_attrs,
            indices=idx_acc,
            material=r['material'],
        ))

    mesh  = pygltflib.Mesh(primitives=primitives)
    node  = pygltflib.Node(mesh=0)
    scene = pygltflib.Scene(nodes=[0])

    new.meshes       = [mesh]
    new.nodes        = [node]
    new.scenes       = [scene]
    new.scene        = 0
    new.bufferViews  = bv_list
    new.accessors    = acc_list
    new.buffers      = [pygltflib.Buffer(byteLength=len(buf_data))]
    new.set_binary_blob(bytes(buf_data))
    return new


# ── Main ──────────────────────────────────────────────────────────────────────

def world_centroids(gltf, blob, node_idx, mesh_idx, prim_idx, wm) -> np.ndarray:
    """Compute world-space face centroids for a GLTF primitive."""
    prim     = gltf.meshes[mesh_idx].primitives[prim_idx]
    pos_raw  = read_accessor(gltf, blob, prim.attributes.POSITION).astype(np.float32)
    W        = wm[node_idx].astype(np.float32)
    ones     = np.ones((len(pos_raw), 1), np.float32)
    world_pos = (W @ np.hstack([pos_raw, ones]).T).T[:, :3]   # (V, 3)

    raw_idx  = read_accessor(gltf, blob, prim.indices).flatten().astype(np.int64)
    tris     = raw_idx.reshape(-1, 3)                          # (F, 3)
    return world_pos[tris].mean(axis=1)                        # (F, 3)


def main():
    if not ZONES_PATH.exists():
        print("zones.json not found. Run zone_painter.py first.")
        sys.exit(1)

    with open(ZONES_PATH) as f:
        zones = json.load(f)

    if '_axes' not in zones:
        print("zones.json is legacy format. Repaint in zone_painter.py and save.")
        sys.exit(1)

    print(f"Loading {MODEL_PATH} ...")

    # ── Load GLTF raw binary (preserves all vertex attributes) ───────────────
    gltf     = pygltflib.GLTF2().load(str(MODEL_PATH))
    blob     = gltf.binary_blob()
    wm       = world_matrices(gltf)
    prim_ord = primitive_order(gltf)

    # ── Process each GLTF primitive directly (no trimesh ordering dependency) ─
    module_results     = defaultdict(list)
    unassigned_results = []
    n_total            = 0
    n_assigned         = 0

    for node_idx, mesh_idx, prim_idx in prim_ord:
        # World-space centroids computed via pygltflib + node transform
        centroids = world_centroids(gltf, blob, node_idx, mesh_idx, prim_idx, wm)
        n_faces   = len(centroids)
        n_total  += n_faces

        assignments = assign_faces(centroids, zones)

        for mod_i, name in enumerate(MODULES):
            mask = np.where(assignments == mod_i)[0]
            if len(mask) == 0:
                continue
            r = split_primitive(gltf, blob, node_idx, mesh_idx, prim_idx, mask, wm)
            if r:
                module_results[name].append(r)
                n_assigned += len(mask)

        u_mask = np.where(assignments < 0)[0]
        if len(u_mask):
            r = split_primitive(gltf, blob, node_idx, mesh_idx, prim_idx, u_mask, wm)
            if r:
                unassigned_results.append(r)

    print(f"  {n_total} faces in {len(prim_ord)} primitives\n")

    print(f"  {n_assigned} assigned, {n_total - n_assigned} unassigned\n")

    # ── Remove stale files ────────────────────────────────────────────────────
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for name in MODULES:
        f = OUTPUT_DIR / f"module_{name}.glb"
        if f.exists(): f.unlink()
    base_f = OUTPUT_DIR / "module_base.glb"
    if base_f.exists(): base_f.unlink()

    # ── Export ───────────────────────────────────────────────────────────────
    print(f"Exporting to {OUTPUT_DIR}/")

    for name in MODULES:
        results = module_results.get(name, [])
        if not results:
            print(f"  —  module_{name}.glb   (no zone, skipped)")
            continue
        out_gltf = build_gltf(gltf, blob, results)
        if out_gltf:
            out = OUTPUT_DIR / f"module_{name}.glb"
            out_gltf.save(str(out))
            n = sum(r['indices'].shape[0] for r in results)
            print(f"  ✓  module_{name}.glb   ({n} faces)")

    if unassigned_results:
        out_gltf = build_gltf(gltf, blob, unassigned_results)
        if out_gltf:
            out = OUTPUT_DIR / "module_base.glb"
            out_gltf.save(str(out))
            n = sum(r['indices'].shape[0] for r in unassigned_results)
            print(f"  ✓  module_base.glb     ({n} faces)  ← corridors")

    # ── Boundary metadata (for docking / programmatic use) ────────────────────
    bounds = {}
    for name in MODULES:
        results = module_results.get(name, [])
        if not results:
            continue
        all_pos = np.vstack([r['attrs']['POSITION'] for r in results
                             if 'POSITION' in r['attrs']])
        bbox_min = all_pos.min(axis=0)
        bbox_max = all_pos.max(axis=0)
        entry = {
            'bbox_min': bbox_min.tolist(),
            'bbox_max': bbox_max.tolist(),
            'center':   ((bbox_min + bbox_max) / 2).tolist(),
            'size':     (bbox_max - bbox_min).tolist(),
        }
        # For pad: detect top surface plane (highest-Y face normals)
        if name == 'pad':
            all_nrm = [r['attrs']['NORMAL'] for r in results
                       if 'NORMAL' in r['attrs']]
            if all_nrm:
                norms = np.vstack(all_nrm)
                # Faces near the top 10% of Y range → likely the landing surface
                y_thresh = bbox_max[1] - (bbox_max[1] - bbox_min[1]) * 0.1
                top_mask = all_pos[:, 1] >= y_thresh
                if top_mask.any() and len(norms) >= len(all_pos):
                    avg_normal = norms[top_mask[:len(norms)]].mean(axis=0)
                    avg_normal /= np.linalg.norm(avg_normal) + 1e-8
                    entry['surface_y'] = float(bbox_max[1])
                    entry['surface_normal'] = avg_normal.tolist()
        bounds[name] = entry

    if bounds:
        bounds_path = OUTPUT_DIR / 'module_bounds.json'
        with open(bounds_path, 'w') as f:
            json.dump(bounds, f, indent=2)
        print(f"\n  ✓  module_bounds.json  (bounds for {', '.join(bounds.keys())})")

    print("\nDone! Reload the browser to see changes.")


if __name__ == '__main__':
    main()
