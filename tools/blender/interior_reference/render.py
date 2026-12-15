"""Render one exported Marlne camera on CPU in a disposable Blender session."""

import hashlib
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).parent))
from cameras import check_cameras
from materials import surface


def attach(scene, data):
    obj = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(obj)
    return obj


def geometry(scene, part, textures, light):
    mesh = bpy.data.meshes.new(part['role'])
    indices = np.array(part['indices'], dtype=np.int32)
    positions = np.array(part['positions'], dtype='f').reshape(-1, 3)
    mesh.from_pydata(positions.tolist(), [], indices.reshape(-1, 3).tolist())
    mesh.update()
    if len(mesh.loops) != len(indices):
        raise ValueError(f"Triangle count changed for {mesh.name}")
    if part['uvs']:
        uv = np.array(part['uvs'], dtype='f').reshape(-1, 2)[indices]
        mesh.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.ravel())
    colors = mesh.color_attributes.new(name='tint', type='FLOAT_COLOR', domain='POINT')
    colors.data.foreach_set('color', np.array(part['colors'], dtype='f'))
    mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), dtype=bool))
    mesh.normals_split_custom_set_from_vertices(np.array(part['normals']).reshape(-1, 3).tolist())
    mesh.materials.append(surface(part, textures, light))
    obj = attach(scene, mesh)
    if part['role'] == "flame":
        obj.visible_shadow = False
        obj.visible_diffuse = False


def lighting(scene, lights, spec):
    scene.world = bpy.data.worlds.new('Sky')
    scene.world.color = lights['ambient']
    model = lights['sun']
    sun = bpy.data.lights.new('Sun', 'SUN')
    sun.energy = model['energy']
    sun.color = model['color']
    attach(scene, sun).rotation_euler = (-Vector(model['direction'])).to_track_quat('-Z', 'Y').to_euler()
    for source in lights['sources']:
        lamp = bpy.data.lights.new('Practical', 'POINT')
        lamp.color = source['color']
        lamp.energy = 4 * math.pi**2 * source['strength'] * source['radius']**2 * spec['gain']
        lamp.shadow_soft_size = source['radius'] * spec['softRadius']
        attach(scene, lamp).location = source['position']


def display(scene, exr, exposure):
    # Same ACES fit and exposure scale as Three's acesFilmicToneMapping.
    image = bpy.data.images.load(str(exr))
    pixels = np.empty(len(image.pixels), dtype='f')
    image.pixels.foreach_get(pixels)
    rgb = pixels.reshape(-1, 4)[:, :3]
    if not np.isfinite(rgb).all() or rgb.max() <= 0:
        raise ValueError('Empty or non-finite frame')
    v = (rgb * exposure / .6) @ np.array([
        [.59719, .35458, .04823], [.076, .90834, .01566], [.0284, .13383, .83777],
    ]).T
    fit = (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .432951) + .238081)
    rgb[:] = np.clip(fit @ np.array([
        [1.60475, -.53108, -.07367], [-.10208, 1.10813, -.00605], [-.00327, -.07276, 1.07602],
    ]).T, 0, 1)
    image.pixels.foreach_set(pixels)
    scene.view_settings.view_transform = 'Standard'
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_depth = '8'
    image.save_render(str(exr.with_suffix('.png')), scene=scene)


def main():
    if not bpy.app.background:
        raise RuntimeError('Use a separate background Blender process')
    source, name = sys.argv[sys.argv.index('--') + 1:]
    path = Path(source).resolve()
    data = json.loads(path.read_bytes())
    config = data['config']
    poses = data['cameras']
    for role, maps in data['textures'].items():
        for channel, file in maps.items():
            if hashlib.sha256(Path(file).read_bytes()).hexdigest() != data['hashes'][role][channel]:
                raise ValueError(f'Asset changed since export: {file}')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    quality = config['preview']
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = quality['samples']
    scene.cycles.max_bounces = quality['bounces']
    scene.cycles.seed = quality['seed']
    scene.cycles.use_denoising = False
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = quality['width']
    scene.render.resolution_y = quality['height']
    lens = bpy.data.cameras.new(name)
    lens.sensor_fit = 'VERTICAL'
    lens.clip_start = .03
    scene.camera = attach(scene, lens)
    check_cameras(scene, poses, scene.camera)
    if name == 'check':
        return
    pose = poses[name]
    lens.angle_y = math.radians(pose['fov'])
    scene.camera.matrix_world = Matrix(np.array(pose['matrix']).reshape(4, 4).T.tolist())
    for part in data['meshes']:
        if part['role'] != 'sparks':
            geometry(scene, part, data['textures'], config['light'])
    lighting(scene, data['lights'], config['light'])
    output = path.parent / f"{config['store']}-{name}.exr"
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    scene.render.filepath = str(output)
    bpy.ops.render.render(write_still=True)
    display(scene, output, data['lights']['exposure'])
    print('Rendered', name, data['fingerprint'], bpy.app.version_string)


if __name__ == '__main__':
    main()
