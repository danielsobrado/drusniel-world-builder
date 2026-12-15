"""Static Cycles equivalents for the exported material roles."""

import bpy
import numpy as np


def flame_mask():
    # Keep the crossed cards transparent outside a tapered flame.
    width = 64
    y, x = np.mgrid[0:width, 0:width] / (width - 1)
    side = np.abs(x - .5 + .07 * np.sin(y * 7))
    coverage = np.clip((.38 * (1 - y) ** .65 - side) * 9, 0, 1)
    image = bpy.data.images.new("Flame coverage", width, width, float_buffer=True)
    pixels = np.stack([coverage, coverage, coverage, np.ones_like(y)], axis=-1)
    image.pixels.foreach_set(pixels.astype('f').ravel())
    return image


def surface(part, textures, light):
    role = part['role']
    material = bpy.data.materials.new(role)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    link = material.node_tree.links.new
    shader = nodes['Principled BSDF']
    tint = nodes.new('ShaderNodeVertexColor')
    tint.layer_name = 'tint'
    color = tint.outputs['Color']
    maps = textures.get(part.get('map'), {})

    def texture(slot):
        node = nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(maps[slot], check_existing=True)
        if slot != 'color':
            node.image.colorspace_settings.name = 'Non-Color'
        return node.outputs['Color']

    if 'color' in maps:
        multiply = nodes.new('ShaderNodeMixRGB')
        multiply.blend_type = 'MULTIPLY'
        multiply.inputs[0].default_value = 1
        link(color, multiply.inputs[1])
        link(texture('color'), multiply.inputs[2])
        color = multiply.outputs[0]
    link(color, shader.inputs['Base Color'])
    shader.inputs['Metallic'].default_value = part['metalness']
    if 'arm' in maps and role != 'street':
        split = nodes.new('ShaderNodeSeparateColor')
        link(texture('arm'), split.inputs[0])
        link(split.outputs['Green'], shader.inputs['Roughness'])
        normal = nodes.new('ShaderNodeNormalMap')
        link(texture('normal'), normal.inputs['Color'])
        link(normal.outputs['Normal'], shader.inputs['Normal'])
    else:
        shader.inputs['Roughness'].default_value = part.get('roughness', 1)

    if role == 'sky':
        link(color, shader.inputs['Emission Color'])
        shader.inputs['Emission Strength'].default_value = light['paneEmission']
    if role in ('flame', 'ember'):
        shader.inputs['Emission Color'].default_value = (1, .34, .065, 1)
        shader.inputs['Emission Strength'].default_value = light[role + 'Emission']
    if role == 'flame':
        material.cycles.emission_sampling = 'NONE'
        coverage = nodes.new('ShaderNodeTexImage')
        coverage.image = flame_mask()
        link(coverage.outputs['Color'], shader.inputs['Alpha'])
    return material
