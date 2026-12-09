"""Build the Poly Haven room props into one runtime pack (skill: drusniel-interior-lighting).

blender -b --factory-startup --python build_interior_props.py -- --config tmp/interior-props/sources.json

Every prop is decimated to its budget and lands in one GLB, one mesh per prop
named by its key, all sharing one material whose albedo atlas holds each prop's
texture (AO multiplied in) in its own cell. Rooms copy the meshes into their
batches, so the whole kit costs one material and one draw per town cell.
"""
import json
import os
import sys

import bmesh
import bpy
import numpy as np

THIS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(THIS_DIR, '..', 'understory_scans'))

from scan_common import activate, decimate, import_scan, normalise, read_px, tri_count, write_px  # noqa: E402

ROOT = os.path.abspath(os.path.join(THIS_DIR, '..', '..', '..'))
CACHE = os.path.join(ROOT, 'assets', 'source-cache', 'polyhaven')
OUT = os.path.join(ROOT, 'public', 'assets', 'settlement-props', 'interior-props.glb')
WORK = os.path.join(ROOT, 'tmp', 'interior-props')
COLS, ROWS, CELL = 6, 4, 512
# Each cell keeps a border its mipmaps can bleed into without reaching a neighbour.
MARGIN = 8 / CELL
# Stored (sRGB) mean luma a prop's albedo is lifted to, about what the tinted timber of the procedural
# furniture comes to: a dark-stained cask scan (mean 25/255) otherwise reads black indoors.
FLOOR_LUMA = 0.42
LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def texture_sets(obj):
    """Per distinct diffuse texture on the scan: its diffuse and ARM files; slot index → set index."""
    sets, slot_set = [], []
    for slot in obj.material_slots:
        files = {}
        for node in (slot.material.node_tree.nodes if slot.material and slot.material.use_nodes else []):
            if node.type == 'TEX_IMAGE' and node.image:
                path = bpy.path.abspath(node.image.filepath)
                name = os.path.basename(path).lower()
                for key in ('diff', 'arm'):
                    if f'_{key}_' in name:
                        files[key] = path
        if 'diff' not in files:
            slot_set.append(-1)
            continue
        known = next((i for i, s in enumerate(sets) if s['diff'] == files['diff']), None)
        if known is None:
            sets.append(files)
            known = len(sets) - 1
        slot_set.append(known)
    return sets, slot_set


def cell_texture(sets):
    """The prop's albedo in one cell: its texture sets stacked as strips, AO multiplied in."""
    strip = CELL // max(1, len(sets))
    out = np.full((CELL, CELL, 4), 0.5, np.float32)
    out[..., 3] = 1
    for index, files in enumerate(sets):
        diff = read_px(files['diff'], CELL, strip)
        ao = read_px(files['arm'], CELL, strip)[..., 0:1] if 'arm' in files else np.ones((strip, CELL, 1), np.float32)
        if ao.mean() < 0.05:  # an unbaked AO channel would black the prop out
            ao = np.ones_like(ao)
        out[index * strip:(index + 1) * strip, :, :3] = diff[..., :3] * np.power(np.clip(ao, 0, 1), 0.6)
    return lift(out)


def lift(cell, floor_luma=FLOOR_LUMA):
    """A scan darker on average than `floor_luma` is lifted to it by one gamma; lighter ones are left alone."""
    rgb = np.clip(cell[..., :3], 1e-4, 1)
    luma = lambda c: float((c @ LUMA).mean())
    if luma(rgb) >= floor_luma:
        return cell
    lo, hi = 0.15, 1.0  # mean luma falls as gamma rises
    for _ in range(24):
        g = (lo + hi) / 2
        lo, hi = (g, hi) if luma(np.power(rgb, g)) > floor_luma else (lo, g)
    cell[..., :3] = np.power(rgb, (lo + hi) / 2)
    return cell


def remap_uvs(obj, slot_set, strips, cell):
    """Every UV into the prop's strip of its atlas cell, inside the cell's margin."""
    mesh = obj.data
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers[0].data.foreach_get('uv', uv)
    uv = np.clip(uv.reshape(-1, 2), 0, 1)
    material = np.empty(len(mesh.polygons), np.int32)
    totals = np.empty(len(mesh.polygons), np.int32)
    mesh.polygons.foreach_get('material_index', material)
    mesh.polygons.foreach_get('loop_total', totals)
    strip = np.repeat(np.maximum(0, np.array(slot_set or [0], np.int32)[np.minimum(material, len(slot_set or [0]) - 1)]), totals)
    v = (uv[:, 1] + strip) / max(1, strips)
    col, row = cell % COLS, cell // COLS
    inner = 1 - 2 * MARGIN
    uv[:, 0] = (col + MARGIN + uv[:, 0] * inner) / COLS
    uv[:, 1] = (row + MARGIN + v * inner) / ROWS
    mesh.uv_layers[0].data.foreach_set('uv', uv.ravel())


def build(prop, cell, atlas, material):
    gltf = os.path.join(CACHE, prop['id'], f"{prop['id']}_2k.gltf")
    obj = import_scan(gltf)
    source = tri_count(obj)
    sets, slot_set = texture_sets(obj)
    if not sets:
        raise RuntimeError(f"{prop['id']} has no diffuse texture.")
    bounds = normalise(obj, prop.get('height'))
    final = decimate(obj, prop['triangles'])
    if final > prop['triangles'] * 1.5:
        # UV islands stop the collapse short on finely cut scans; let it cross them.
        activate(obj)
        mod = obj.modifiers.new('Decimate', 'DECIMATE')
        mod.decimate_type, mod.use_collapse_triangulate, mod.ratio = 'COLLAPSE', True, prop['triangles'] / final
        bpy.ops.object.modifier_apply(modifier=mod.name)
        final = tri_count(obj)
    remap_uvs(obj, slot_set, len(sets), cell)
    rows = slice((cell // COLS) * CELL, (cell // COLS + 1) * CELL)
    cols = slice((cell % COLS) * CELL, (cell % COLS + 1) * CELL)
    atlas[rows, cols] = cell_texture(sets)
    # Some scans are wound inside out (the wine cask): the room culls back faces, so turn every face outward.
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(mesh, faces=mesh.faces)
    mesh.to_mesh(obj.data)
    mesh.free()
    for p in obj.data.polygons:
        p.use_smooth = True
    # The scan's own split normals would keep every corner apart in the export: weld them, smooth.
    activate(obj)
    if obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    weld = obj.modifiers.new('Weld', 'WELD')
    weld.merge_threshold = 1e-5
    bpy.ops.object.modifier_apply(modifier=weld.name)
    obj.data.materials.clear()
    obj.data.materials.append(material)
    obj.name = obj.data.name = prop['key']
    size = [round(float(hi - lo), 3) for lo, hi in zip(*bounds)]
    return obj, {'key': prop['key'], 'id': prop['id'], 'role': prop['role'], 'sourceTriangles': source, 'triangles': final, 'sizeMetres': size}


def main():
    props = json.load(open(args[args.index('--config') + 1]))
    if len(props) > COLS * ROWS:
        raise RuntimeError(f'{len(props)} props do not fit a {COLS}×{ROWS} atlas.')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(WORK, exist_ok=True)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    atlas = np.zeros((ROWS * CELL, COLS * CELL, 4), np.float32)
    atlas[..., 3] = 1
    material = bpy.data.materials.new('interior-props')
    material.use_nodes = True
    built, report = [], []
    for cell, prop in enumerate(props):
        obj, entry = build(prop, cell, atlas, material)
        built.append(obj)
        report.append(entry)
        print(f"{entry['key']}: {entry['sourceTriangles']} -> {entry['triangles']} tris, {entry['sizeMetres']} m", flush=True)
    image = write_px('interior-props-albedo', atlas, os.path.join(WORK, 'interior-props-albedo.png'), True)
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    texture = nodes.new('ShaderNodeTexImage')
    texture.image = image
    links.new(texture.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.8
    bpy.ops.object.select_all(action='DESELECT')
    for obj in built:
        obj.select_set(True)
    activate(built[0])
    for obj in built:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_image_format='JPEG', export_jpeg_quality=88)
    json.dump(report, open(os.path.join(WORK, 'report.json'), 'w'), indent=2)
    print(f"{len(built)} props, {sum(r['triangles'] for r in report)} triangles, {os.path.getsize(OUT) / 2**20:.1f} MiB -> {OUT}")


if __name__ == '__main__':
    main()
