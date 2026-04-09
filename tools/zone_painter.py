"""
Zone Painter — Lunar Base
=========================
Interactive zone editor with real geometry view.
Draw lasso regions to assign mesh faces to modules,
then save zones.json for use by split_from_zones.py.

Usage:
    uv add trimesh matplotlib          # first time only
    python tools/zone_painter.py

Controls:
    Left-drag     — draw lasso, assigns faces to selected module
    Undo          — reverts last lasso
    Clear mod     — clears all faces of selected module
    Save          — writes tools/zones.json
    XZ / XY / YZ  — switch view plane if model looks wrong

zones.json stores the raw lasso contours (not face indices), so zones
survive mesh loader changes and GLB file updates.
"""

import json
import sys
from pathlib import Path

import numpy as np

try:
    import trimesh
    import matplotlib
    matplotlib.use('TkAgg')
    import matplotlib.pyplot as plt
    from matplotlib.collections import PolyCollection
    from matplotlib.widgets import LassoSelector, Button, RadioButtons
    from matplotlib.path import Path as MplPath
except ImportError as e:
    print(f"Missing dependency: {e}")
    print("Run:  uv add trimesh matplotlib")
    sys.exit(1)

ROOT       = Path(__file__).parent.parent
MODEL_PATH = ROOT / "frontend/public/models/base_lunar_lo.glb"
ZONES_PATH = ROOT / "tools/zones.json"

MODULES  = ['habitat', 'lab', 'energy', 'airlock', 'storage', 'ship', 'pad']
MOD_HEX  = ['#4CAF50', '#2196F3', '#FF9800', '#9C27B0', '#F44336', '#00BCD4', '#FFEB3B']
VIEWS    = {'XZ': (0, 2, 1), 'XY': (0, 1, 2), 'YZ': (1, 2, 0)}
AX_NAMES = ['X', 'Y', 'Z']


def hex_rgba(h: str, a: float = 0.85) -> list:
    h = h.lstrip('#')
    return [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)] + [a]


MOD_RGBA = np.array([hex_rgba(c) for c in MOD_HEX])


# ── Mesh ─────────────────────────────────────────────────────────────────────

def load_mesh(path: Path) -> trimesh.Trimesh:
    loaded = trimesh.load(str(path))
    if isinstance(loaded, trimesh.Scene):
        parts = [m for m in loaded.dump() if isinstance(m, trimesh.Trimesh)]
        if not parts:
            raise ValueError(f"No triangle meshes found in {path}")
        return trimesh.util.concatenate(parts)
    return loaded


# ── Main ─────────────────────────────────────────────────────────────────────

def main():
    print(f"Loading {MODEL_PATH} ...")
    mesh = load_mesh(MODEL_PATH)
    n          = len(mesh.faces)
    face_verts = mesh.vertices[mesh.faces]   # (N, 3, 3)
    centroids  = face_verts.mean(axis=1)     # (N, 3)
    print(f"  {n} faces")

    vrange  = mesh.vertices.max(axis=0) - mesh.vertices.min(axis=0)
    up_axis = int(np.argmin(vrange))
    default = {0: 'YZ', 1: 'XZ', 2: 'XY'}.get(up_axis, 'XZ')
    print(f"  up axis: {'XYZ'[up_axis]}  →  default view: {default}")

    # ── State ─────────────────────────────────────────────────────────────────
    assignments  = np.full(n, -1, dtype=np.int32)
    cur_module   = [0]
    cur_view     = [default]
    cur_axes     = [list(VIEWS[default][:2])]    # [[ha, va]]
    pts2d        = centroids[:, VIEWS[default][:2]].copy()

    # Polygon store: polygons[name] = list of {'axes': [ha,va], 'verts': [[x,y],...]}
    polygons = {name: [] for name in MODULES}
    history  = []   # (assignments_copy, polygons_deep_copy)

    def _snap_poly():
        return {k: [dict(e) for e in v] for k, v in polygons.items()}

    def _apply_polygons(poly_dict):
        """Recompute assignments from polygon outlines.
        Same-view polygons → OR (union).  Cross-view polygons → AND (intersection).
        This enables 3D box selection: top lasso + side lasso = bounded volume.
        """
        assignments[:] = -1
        for i, name in enumerate(MODULES):
            entries = poly_dict.get(name, [])
            if not entries:
                continue
            # Group polygons by view axes
            by_axes = {}
            for entry in entries:
                key = tuple(entry['axes'])
                by_axes.setdefault(key, []).append(entry)
            # Union within same view, intersection across views
            combined = np.ones(n, dtype=bool)
            for (ha, va), axis_entries in by_axes.items():
                pts = centroids[:, [ha, va]]
                view_mask = np.zeros(n, dtype=bool)
                for entry in axis_entries:
                    path = MplPath(np.array(entry['verts']))
                    view_mask |= path.contains_points(pts)
                combined &= view_mask
            assignments[combined] = i

    # Load existing zones.json
    if ZONES_PATH.exists():
        with open(ZONES_PATH) as f:
            saved = json.load(f)
        if '_axes' in saved:
            for name in MODULES:
                polygons[name] = saved.get(name, [])
            _apply_polygons(polygons)
            print(f"  Loaded polygon zones from {ZONES_PATH.name}")
        else:
            # Legacy face-index format — load display only, can't convert
            for i, name in enumerate(MODULES):
                idxs = np.array([j for j in saved.get(name, []) if j < n], np.int32)
                if len(idxs):
                    assignments[idxs] = i
            print(f"  Loaded legacy zones (face indices) — save to upgrade format")

    # ── Color helpers ──────────────────────────────────────────────────────────

    def height_gradient(up: int) -> np.ndarray:
        h = face_verts[:, :, up].mean(axis=1)
        t = (h - h.min()) / (h.max() - h.min() + 1e-8)
        c = np.zeros((n, 4))
        c[:, 0] = 0.12 + 0.28 * t
        c[:, 1] = 0.15 + 0.33 * t
        c[:, 2] = 0.25 + 0.45 * t
        c[:, 3] = 0.90
        return c

    def face_colors(up: int) -> np.ndarray:
        c = height_gradient(up)
        for i in range(len(MODULES)):
            mask = assignments == i
            if mask.any():
                c[mask] = MOD_RGBA[i]
        return c

    # ── Figure ────────────────────────────────────────────────────────────────
    fig = plt.figure(figsize=(16, 9), facecolor='#0a0a18')

    ax = fig.add_axes([0.02, 0.08, 0.73, 0.88])
    ax.set_facecolor('#0d0d20')
    ax.set_aspect('equal')
    ax.tick_params(colors='#666677')
    for sp in ax.spines.values():
        sp.set_edgecolor('#1a1a3a')

    ha0, va0, ua0 = VIEWS[default]
    coll = PolyCollection(
        face_verts[:, :, [ha0, va0]],
        facecolors=face_colors(ua0),
        edgecolors='none',
        linewidths=0,
        antialiaseds=False,
    )
    ax.add_collection(coll)
    xs0, ys0 = centroids[:, ha0], centroids[:, va0]
    pad = max(xs0.max() - xs0.min(), ys0.max() - ys0.min()) * 0.05
    ax.set_xlim(xs0.min() - pad, xs0.max() + pad)
    ax.set_ylim(ys0.min() - pad, ys0.max() + pad)
    ax.set_xlabel(AX_NAMES[ha0], color='#888899')
    ax.set_ylabel(AX_NAMES[va0], color='#888899')

    # ── Refresh ───────────────────────────────────────────────────────────────

    def _refresh(msg: str = '', color: str = '#aaccff'):
        _, _, ua = VIEWS[cur_view[0]]
        coll.set_facecolor(face_colors(ua))
        _update_stats()
        ax.set_title(msg, color=color, fontsize=9, pad=4)
        plt.draw()

    # ── Lasso ─────────────────────────────────────────────────────────────────

    def on_lasso(verts):
        path   = MplPath(verts)
        inside = path.contains_points(pts2d)
        count  = int(inside.sum())
        print(f"  lasso: {count} faces hit")
        if count == 0:
            ax.set_title('Lasso hit 0 faces — try another area or switch view',
                         color='#ff8888', fontsize=9, pad=4)
            plt.draw()
            return
        history.append((assignments.copy(), _snap_poly()))
        name = MODULES[cur_module[0]]
        ha, va = cur_axes[0]
        polygons[name].append({'axes': [ha, va], 'verts': np.array(verts).tolist()})
        # Recompute all assignments with intersection logic
        _apply_polygons(polygons)
        actual = int(np.sum(assignments == cur_module[0]))
        _refresh(f'{name}: {actual} faces (lasso hit {count})')

    lasso = LassoSelector(ax, on_lasso, button=1)   # noqa: F841

    # ── Right panel ───────────────────────────────────────────────────────────
    BG   = '#0a0a18'
    BTN  = dict(color='#181830', hovercolor='#252550')
    VBTN = dict(color='#1a2040', hovercolor='#2a3060')

    ax_radio = fig.add_axes([0.77, 0.50, 0.21, 0.45], facecolor=BG)
    ax_radio.set_title('Module', color='white', fontsize=10, pad=6)
    radio = RadioButtons(ax_radio, MODULES, active=0, activecolor=MOD_HEX[0])
    for lbl in radio.labels:
        lbl.set_color('white')
        lbl.set_fontsize(10)

    def on_module(label):
        cur_module[0] = MODULES.index(label)
        radio.activecolor = MOD_HEX[cur_module[0]]
    radio.on_clicked(on_module)

    ax_stats = fig.add_axes([0.77, 0.25, 0.21, 0.23], facecolor=BG)
    ax_stats.axis('off')
    stats_txt = ax_stats.text(0.05, 0.97, '', transform=ax_stats.transAxes,
                               va='top', color='#aaaacc', fontsize=8.5,
                               family='monospace')

    def _update_stats():
        view_names = {}
        for vname, (ha, va, _) in VIEWS.items():
            view_names[(ha, va)] = vname
        lines = ['Face counts\n' + '─' * 26]
        for i, name in enumerate(MODULES):
            cnt = int(np.sum(assignments == i))
            # Which views have polygons for this module
            views = set()
            for entry in polygons.get(name, []):
                vn = view_names.get(tuple(entry['axes']), '?')
                views.add(vn)
            vstr = '+'.join(sorted(views)) if views else ''
            tag = ' 3D' if len(views) > 1 else ''
            bar = '█' * min(cnt // max(n // 40, 1), 8)
            lines.append(f'{name:8s} {cnt:5d} {bar:8s} {vstr}{tag}')
        lines.append(f'\nunassign {int(np.sum(assignments < 0)):5d}')
        stats_txt.set_text('\n'.join(lines))

    _update_stats()

    # View buttons
    ax_xz = fig.add_axes([0.77, 0.19, 0.07, 0.05])
    ax_xy = fig.add_axes([0.85, 0.19, 0.06, 0.05])
    ax_yz = fig.add_axes([0.92, 0.19, 0.06, 0.05])
    b_xz  = Button(ax_xz, 'XZ top', **VBTN)
    b_xy  = Button(ax_xy, 'XY',     **VBTN)
    b_yz  = Button(ax_yz, 'YZ',     **VBTN)
    for b in (b_xz, b_xy, b_yz):
        b.label.set_color('white')
        b.label.set_fontsize(8)

    def switch_view(v):
        def _cb(_):
            ha, va, ua = VIEWS[v]
            cur_view[0]  = v
            cur_axes[0]  = [ha, va]
            coll.set_verts(face_verts[:, :, [ha, va]])
            coll.set_facecolor(face_colors(ua))
            pts2d[:] = centroids[:, [ha, va]]
            xs, ys = centroids[:, ha], centroids[:, va]
            pad = max(xs.max() - xs.min(), ys.max() - ys.min()) * 0.05
            ax.set_xlim(xs.min() - pad, xs.max() + pad)
            ax.set_ylim(ys.min() - pad, ys.max() + pad)
            ax.set_xlabel(AX_NAMES[ha], color='#888899')
            ax.set_ylabel(AX_NAMES[va], color='#888899')
            ax.set_title(f'View: {v}', color='#aaaacc', fontsize=9, pad=4)
            plt.draw()
        return _cb

    b_xz.on_clicked(switch_view('XZ'))
    b_xy.on_clicked(switch_view('XY'))
    b_yz.on_clicked(switch_view('YZ'))

    # Action buttons
    ax_save  = fig.add_axes([0.77, 0.10, 0.10, 0.07])
    ax_clear = fig.add_axes([0.88, 0.10, 0.10, 0.07])
    ax_undo  = fig.add_axes([0.77, 0.02, 0.21, 0.07])
    b_save   = Button(ax_save,  'Save',      **BTN)
    b_clear  = Button(ax_clear, 'Clear mod', **BTN)
    b_undo   = Button(ax_undo,  'Undo',      **BTN)
    for b in (b_save, b_clear, b_undo):
        b.label.set_color('white')

    def on_save(_):
        zones = {'_axes': cur_axes[0]}
        for name in MODULES:
            zones[name] = polygons[name]
        with open(ZONES_PATH, 'w') as f:
            json.dump(zones, f)
        total = int(np.sum(assignments >= 0))
        _refresh(f'Saved {ZONES_PATH.name}  ({total} faces assigned)', '#88ff99')
        print(f"Saved {ZONES_PATH}  ({total} faces)")

    def on_clear(_):
        mod  = cur_module[0]
        name = MODULES[mod]
        count = int(np.sum(assignments == mod))
        if not count:
            return
        history.append((assignments.copy(), _snap_poly()))
        assignments[assignments == mod] = -1
        polygons[name] = []
        _refresh(f'Cleared {count} faces from {name}', '#ffaa66')

    def on_undo(_):
        if history:
            saved_a, saved_p = history.pop()
            assignments[:] = saved_a
            for k in polygons:
                polygons[k] = saved_p[k]
            _refresh('Undo', '#aaaacc')

    b_save.on_clicked(on_save)
    b_clear.on_clicked(on_clear)
    b_undo.on_clicked(on_undo)

    fig.text(0.77, 0.97, 'Zone Painter', color='white',
             fontsize=11, va='top', weight='bold')
    fig.text(0.77, 0.94,
             'Left-drag = lasso\nIf 0 faces → try another\nview button',
             color='#777788', fontsize=7.5, va='top')

    plt.show()


if __name__ == '__main__':
    main()
