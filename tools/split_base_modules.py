"""
Lunar Base — Module Splitter
============================
Run this script in Blender's Scripting editor whenever base_lunar_lo.glb changes.
It re-imports the model, splits geometry by nearest module center, and exports
5 separate GLBs used by the Three.js frontend.

Usage:
  1. Open Blender
  2. Go to Scripting workspace
  3. Open this file and click Run Script
"""

import bpy
import bmesh
import math
import os

# ── Paths ─────────────────────────────────────────────────────────────────────
# Adjust if your project lives elsewhere
PROJECT_ROOT = r"\\wsl.localhost\Ubuntu\home\andre\projects\lunar_base"
INPUT_GLB    = PROJECT_ROOT + r"\frontend\public\models\base_lunar_lo.glb"
OUTPUT_DIR   = PROJECT_ROOT + r"\frontend\public\models"

# ── Module centers (game units × 10 = Blender local space) ───────────────────
# These match backend StationState.create_initial() positions.
# If you move a building in the model, update its center here too.
MODULE_CENTERS = {
    'habitat': (   0,    0),
    'lab':     ( 150, -100),
    'energy':  (-150, -100),
    'airlock': (   0,  150),
    'storage': (-120,  100),
}
# Order matters: last module gets all remaining faces (no separate step needed)
MODULE_ORDER = ['habitat', 'lab', 'energy', 'airlock', 'storage']


def nearest_module(x, z):
    best, best_d = None, 1e18
    for name, (mx, mz) in MODULE_CENTERS.items():
        d = (x - mx) ** 2 + (z - mz) ** 2
        if d < best_d:
            best_d = d
            best = name
    return best


def run():
    print("\n=== Lunar Base Module Splitter ===")

    # ── 1. Clear scene ────────────────────────────────────────────────────────
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)
    print(f"Scene cleared.")

    # ── 2. Import base model ──────────────────────────────────────────────────
    bpy.ops.import_scene.gltf(filepath=INPUT_GLB)
    orig = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    print(f"Imported: {len(orig)} meshes")

    # ── 3. Join all meshes into one ───────────────────────────────────────────
    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = orig[0]
    bpy.ops.object.join()
    base = bpy.context.active_object
    total = len(base.data.polygons)
    print(f"Joined: {total} polygons")

    # ── 4. Separate by module (bmesh, LOCAL space coords) ─────────────────────
    # Important: use face.calc_center_median() WITHOUT applying world matrix.
    # The GLTF importer stores coordinates in local space (same as game ×10).
    for module in MODULE_ORDER[:-1]:
        bpy.context.view_layer.objects.active = base
        bpy.ops.object.mode_set(mode='EDIT')

        bm = bmesh.from_edit_mesh(base.data)
        bm.faces.ensure_lookup_table()
        for f in bm.faces:
            f.select = False
        for f in bm.faces:
            c = f.calc_center_median()   # LOCAL space — do NOT apply mw
            if nearest_module(c.x, c.z) == module:
                f.select = True

        n = sum(1 for f in bm.faces if f.select)
        bmesh.update_edit_mesh(base.data)
        print(f"  {module:10s}: {n} faces")

        if n > 0:
            names_before = {o.name for o in bpy.context.scene.objects}
            bpy.ops.mesh.separate(type='SELECTED')
            bpy.ops.object.mode_set(mode='OBJECT')
            new = list({o.name for o in bpy.context.scene.objects} - names_before)
            if new:
                bpy.data.objects[new[0]].name = f"module_{module}"
        else:
            bpy.ops.object.mode_set(mode='OBJECT')

    # Remaining faces = storage
    base.name = "module_storage"
    print(f"  {'storage':10s}: {len(base.data.polygons)} faces (remainder)")

    # ── 5. Export each module as GLB ──────────────────────────────────────────
    print(f"\nExporting to: {OUTPUT_DIR}")
    for module in MODULE_ORDER:
        obj = bpy.data.objects.get(f"module_{module}")
        if not obj:
            print(f"  WARNING: module_{module} not found, skipping!")
            continue

        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj

        out_path = os.path.join(OUTPUT_DIR, f"module_{module}.glb")
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            use_selection=True,
            export_format='GLB',
            export_apply=True,
        )
        print(f"  ✓ module_{module}.glb  ({len(obj.data.polygons)} polys)")

    print("\n=== Done! Reload the browser to see changes. ===\n")


run()
