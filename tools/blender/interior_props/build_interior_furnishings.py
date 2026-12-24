"""Bake the Sketchfab furnishings into one runtime pack (docs/guides/assets/authored-props-placement-2026-12-24.md).

blender -b --factory-startup --python build_interior_furnishings.py -- --config tmp/interior-furnishings/sources.json

Each piece was already split, grounded, sized and budgeted by the authored-asset
extractor. Here it is turned to face +z, decimated to its budget, graded to the
rooms' neutral timber and clay, and laid into one albedo atlas: a full cell for
furniture, a quarter cell for small wares. One mesh per piece, named by its key,
all sharing one material, so a room draws the whole kit in one batch.
"""
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np

THIS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(THIS_DIR, '..', 'understory_scans'))

from scan_common import activate, coords, decimate, import_scan_parts, join_mesh_objects, tri_count, write_px  # noqa: E402

ROOT = os.path.abspath(os.path.join(THIS_DIR, '..', '..', '..'))
OUT = os.path.join(ROOT, 'public', 'assets', 'settlement-props', 'interior-furnishings.glb')
WORK = os.path.join(ROOT, 'tmp', 'interior-furnishings')
LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
# A quarter turn about the vertical that brings a piece's front to glTF +z (Blender -Y).
TURN = {'+z': 0.0, '+x': -math.pi / 2, '-x': math.pi / 2, '-z': math.pi}


def base_color(material):
    """The slot's base colour image and factor, from its Principled BSDF."""
    if not material or not material.use_nodes:
        return None, (0.5, 0.5, 0.5, 1)
    bsdf = next((n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf:
        return None, (0.5, 0.5, 0.5, 1)
    socket = bsdf.inputs['Base Color']
    factor = tuple(socket.default_value)
    stack = [link.from_node for link in socket.links]
    while stack:
        node = stack.pop()
        if node.type == 'TEX_IMAGE' and node.image:
            return node.image, factor
        if node.type == 'MIX' or node.type == 'MIX_RGB':  # the importer multiplies a factor in with a mix node
            for value in node.inputs:
                if not value.is_linked and value.type == 'RGBA':
                    factor = tuple(value.default_value)
        stack.extend(link.from_node for value in node.inputs for link in value.links)
    return None, factor


def image_px(image, w, h):
    """An image's stored (sRGB-encoded) values as a bottom-up float array (h, w, 4)."""
    copy = image.copy()
    copy.colorspace_settings.name = 'Non-Color'
    copy.scale(w, h)
    a = np.empty(w * h * 4, np.float32)
    copy.pixels.foreach_get(a)
    bpy.data.images.remove(copy)
    return a.reshape(h, w, 4)


def srgb(linear):
    linear = np.clip(np.asarray(linear, np.float32), 0, 1)
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.power(linear, 1 / 2.4) - 0.055)


def grade(rgb, prop):
    """Tone, then cap the saturation, then lift a dark albedo to the piece's floor by one gamma."""
    if prop.get('tone'):
        rgb = rgb * np.array(prop['tone'], np.float32)
    luma = (rgb @ LUMA)[..., None]
    chroma = rgb - luma
    spread = np.abs(chroma).max(axis=-1, keepdims=True) / np.maximum(luma, 1e-3)
    rgb = luma + chroma * np.minimum(1, prop['saturation'] / np.maximum(spread, 1e-4))
    rgb = np.clip(rgb, 1e-4, 1)
    mean = lambda c: float((c @ LUMA).mean())
    if mean(rgb) < prop['floor']:
        lo, hi = 0.15, 1.0
        for _ in range(24):
            g = (lo + hi) / 2
            lo, hi = (g, hi) if mean(np.power(rgb, g)) > prop['floor'] else (lo, g)
        rgb = np.power(rgb, (lo + hi) / 2)
    return rgb


def slot_strips(obj, prop, size):
    """One strip per material slot: its texture, or its flat colour, graded."""
    slots = obj.material_slots or [None]
    strip = size // max(1, len(slots))
    out = np.zeros((size, size, 4), np.float32)
    out[..., 3] = 1
    for index, slot in enumerate(slots):
        image, factor = base_color(slot.material if slot else None)
        if prop.get('color'):
            rgb = np.broadcast_to(np.array(prop['color'], np.float32), (strip, size, 3)).copy()
        elif image:
            rgb = image_px(image, size, strip)[..., :3] * srgb(factor[:3])
        else:
            rgb = np.broadcast_to(srgb(factor[:3]), (strip, size, 3)).copy()
        out[index * strip:(index + 1) * strip, :, :3] = grade(rgb, prop)
    return out, len(slots)


def one_sheet(obj, index):
    """Keeps one of several loose rectangles strewn in a scene, laid flat with its long side along x."""
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    left, islands = set(mesh.faces), []
    while left:
        stack, island = [left.pop()], []
        while stack:
            face = stack.pop()
            island.append(face)
            for other in {f for vert in face.verts for f in vert.link_faces} & left:
                left.discard(other)
                stack.append(other)
        islands.append(island)
    # By where they lie, so the choice does not hang on the import's order.
    islands.sort(key=lambda faces: sum(f.calc_center_median().x for f in faces) / len(faces))
    keep = set(islands[index])
    bmesh.ops.delete(mesh, geom=[f for f in mesh.faces if f not in keep], context='FACES')
    corners = sorted((edge for edge in mesh.edges if len(edge.link_faces) == 1), key=lambda edge: edge.calc_length())
    along = corners[-1].verts[1].co - corners[-1].verts[0].co
    turn = -math.atan2(along.y, along.x)
    c, s = math.cos(turn), math.sin(turn)
    for vert in mesh.verts:
        x, y = vert.co.x, vert.co.y
        vert.co = (x * c - y * s, x * s + y * c, 0.0)
    mesh.to_mesh(obj.data)
    mesh.free()


def orient(obj, prop):
    """Front to +z (Blender -Y), pages up for a piece laid on its back; then grounded and centred."""
    co = coords(obj.data)
    if prop.get('lay'):
        y, z = co[:, 1].copy(), co[:, 2].copy()
        co[:, 1], co[:, 2] = z, -y
    turn = TURN[prop['front']]
    if turn:
        c, s = math.cos(turn), math.sin(turn)
        x, y = co[:, 0].copy(), co[:, 1].copy()
        co[:, 0], co[:, 1] = x * c - y * s, x * s + y * c
    lo, hi = co.min(0), co.max(0)
    co -= np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]], np.float32)
    obj.data.vertices.foreach_set('co', co.ravel())
    obj.data.update()
    return co.min(0), co.max(0)


def remap_uvs(obj, strips, rect, margin):
    """Every UV into its slot's strip of the piece's rect, each face shifted into one tile first."""
    mesh = obj.data
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers[0].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    starts = np.empty(len(mesh.polygons), np.int32)
    totals = np.empty(len(mesh.polygons), np.int32)
    material = np.empty(len(mesh.polygons), np.int32)
    mesh.polygons.foreach_get('loop_start', starts)
    mesh.polygons.foreach_get('loop_total', totals)
    mesh.polygons.foreach_get('material_index', material)
    face = np.repeat(np.arange(len(starts)), totals)
    # A tiled texture's faces sit in other tiles: bring each face back by its own whole offset.
    lowest = np.full((len(starts), 2), np.inf, np.float32)
    np.minimum.at(lowest, face, uv)
    uv = np.clip(uv - np.floor(lowest)[face], 0, 1)
    strip = np.minimum(material, strips - 1)[face]
    v = (uv[:, 1] + strip) / strips
    u0, v0, u1, v1 = rect
    uv[:, 0] = u0 + margin + uv[:, 0] * (u1 - u0 - 2 * margin)
    uv[:, 1] = v0 + margin + v * (v1 - v0 - 2 * margin)
    mesh.uv_layers[0].data.foreach_set('uv', uv.ravel())


def vertex_palette(obj, prop, pixels, atlas_px, atlas):
    """A piece coloured per vertex (the MegaKit's *_Vertex trims): its face colours, graded, as up to
    16 swatches in its own rect, each face's UVs on its swatch. False if the mesh has no colours, or
    if they ride on textured trims (the Barrel's and Stool's): those keep their slots' strips."""
    mesh = obj.data
    if not any(slot.material and '_Vertex' in slot.material.name for slot in obj.material_slots):
        return False
    attribute = mesh.color_attributes.active_color or (mesh.color_attributes[0] if len(mesh.color_attributes) else None)
    if attribute is None:
        return False
    values = np.empty(len(attribute.data) * 4, np.float32)
    attribute.data.foreach_get('color', values)
    values = values.reshape(-1, 4)[:, :3]
    if attribute.domain == 'POINT':
        verts = np.empty(len(mesh.loops), np.int32)
        mesh.loops.foreach_get('vertex_index', verts)
        values = values[verts]
    starts = np.empty(len(mesh.polygons), np.int32)
    totals = np.empty(len(mesh.polygons), np.int32)
    mesh.polygons.foreach_get('loop_start', starts)
    mesh.polygons.foreach_get('loop_total', totals)
    face = np.repeat(np.arange(len(starts)), totals)
    sums = np.zeros((len(starts), 3), np.float32)
    np.add.at(sums, face, values)
    colours = srgb(sums / totals[:, None])
    # Sixteen at most: the most used, every other face on its nearest.
    keys, inverse, counts = np.unique(np.round(colours * 12) / 12, axis=0, return_inverse=True, return_counts=True)
    inverse = inverse.ravel()
    order = np.argsort(-counts)[:16]
    kept = keys[order]
    nearest = np.argmin(((keys[:, None, :] - kept[None, :, :]) ** 2).sum(-1), axis=1)
    swatch = nearest[inverse]
    graded = grade(kept[None, :, :].copy(), prop)[0]
    px, py, size = pixels
    side = size // 4
    width, height = atlas['cols'] * atlas['cell'], atlas['rows'] * atlas['cell']
    centres = np.zeros((len(kept), 2), np.float32)
    for index, rgb in enumerate(graded):
        x0, y0 = px + (index % 4) * side, py + (index // 4) * side
        atlas_px[y0:y0 + side, x0:x0 + side, :3] = rgb
        centres[index] = ((x0 + side / 2) / width, (y0 + side / 2) / height)
    uv = centres[swatch][face]
    mesh.uv_layers[0].data.foreach_set('uv', uv.ravel())
    return True


def rects(props, atlas):
    """Each piece's rect in atlas UVs and pixels: full cells first, then quarter cells four to a cell."""
    cols, rows, cell = atlas['cols'], atlas['rows'], atlas['cell']
    placed, index, quarter = [], 0, 0
    for prop in props:
        if prop['cell'] == 'full':
            col, row, size, ox, oy = index % cols, index // cols, cell, 0, 0
            index += 1
        else:
            if quarter % 4 == 0:
                quarter_cell = index
                index += 1
            col, row, size = quarter_cell % cols, quarter_cell // cols, cell // 2
            ox, oy = (quarter % 2) * size, (quarter // 2 % 2) * size
            quarter += 1
        if index > cols * rows:
            raise RuntimeError(f'{len(props)} pieces do not fit a {cols}x{rows} atlas.')
        px, py = col * cell + ox, row * cell + oy
        placed.append(((px / (cols * cell), py / (rows * cell), (px + size) / (cols * cell), (py + size) / (rows * cell)), (px, py, size)))
    return placed


def build(prop, rect, pixels, atlas_px, material, atlas):
    parts = import_scan_parts(os.path.join(ROOT, prop['file']), keep_colors=True)
    obj = join_mesh_objects(parts) if len(parts) > 1 else parts[0]
    source = tri_count(obj)
    px, py, size = pixels
    cell, strips = slot_strips(obj, prop, size)
    atlas_px[py:py + size, px:px + size] = cell
    if prop.get('sheet') is not None:
        one_sheet(obj, prop['sheet'])
        source = tri_count(obj)
    bounds = orient(obj, prop)
    final = decimate(obj, prop['triangles']) if source > prop['triangles'] else source
    if final > prop['triangles'] * 1.5:
        activate(obj)
        mod = obj.modifiers.new('Decimate', 'DECIMATE')
        mod.decimate_type, mod.use_collapse_triangulate, mod.ratio = 'COLLAPSE', True, prop['triangles'] / final
        bpy.ops.object.modifier_apply(modifier=mod.name)
        final = tri_count(obj)
    # A piece coloured per vertex gets its palette in its rect; any other its slots' strips.
    if not vertex_palette(obj, prop, pixels, atlas_px, atlas):
        remap_uvs(obj, strips, rect, 6 / (atlas['cols'] * atlas['cell']))
    # The colours are in the atlas now; the pack carries none.
    for attr in list(obj.data.color_attributes):
        obj.data.color_attributes.remove(attr)
    # Rooms cull back faces: every face outward, smooth, split normals welded.
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(mesh, faces=mesh.faces)
    mesh.to_mesh(obj.data)
    mesh.free()
    for p in obj.data.polygons:
        p.use_smooth = True
    activate(obj)
    if obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    weld = obj.modifiers.new('Weld', 'WELD')
    weld.merge_threshold = 1e-5
    bpy.ops.object.modifier_apply(modifier=weld.name)
    obj.data.materials.clear()
    obj.data.materials.append(material)
    obj.name = obj.data.name = prop['key']
    sized = [round(float(hi - lo), 3) for lo, hi in zip(*bounds)]
    # Blender's (x, y, z) are glTF (x, -z, y): report the runtime's width, height, depth.
    return obj, {'key': prop['key'], 'role': prop['role'], 'file': prop['file'], 'sourceTriangles': source,
                 'triangles': final, 'sizeMetres': [sized[0], sized[2], sized[1]]}


def main():
    config = json.load(open(args[args.index('--config') + 1]))
    atlas, props = config['atlas'], config['props']
    # Full cells first so the quarter cells pack after them.
    props = sorted(props, key=lambda p: p['cell'] != 'full')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(WORK, exist_ok=True)
    width, height = atlas['cols'] * atlas['cell'], atlas['rows'] * atlas['cell']
    atlas_px = np.zeros((height, width, 4), np.float32)
    atlas_px[..., 3] = 1
    material = bpy.data.materials.new('interior-furnishings')
    material.use_nodes = True
    built, report = [], []
    for prop, (rect, pixels) in zip(props, rects(props, atlas)):
        obj, entry = build(prop, rect, pixels, atlas_px, material, atlas)
        built.append(obj)
        report.append(entry)
        print(f"{entry['key']}: {entry['sourceTriangles']} -> {entry['triangles']} tris, {entry['sizeMetres']} m", flush=True)
    image = write_px('interior-furnishings-albedo', atlas_px, os.path.join(WORK, 'interior-furnishings-albedo.png'), True)
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    texture = nodes.new('ShaderNodeTexImage')
    texture.image = image
    links.new(texture.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.8
    bsdf.inputs['Metallic'].default_value = 0
    bpy.ops.object.select_all(action='DESELECT')
    for obj in built:
        obj.select_set(True)
    activate(built[0])
    for obj in built:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_image_format='JPEG', export_jpeg_quality=88)
    json.dump(report, open(os.path.join(WORK, 'report.json'), 'w'), indent=2)
    print(f"{len(built)} pieces, {sum(r['triangles'] for r in report)} triangles, {os.path.getsize(OUT) / 2**20:.1f} MiB -> {OUT}")


if __name__ == '__main__':
    main()
