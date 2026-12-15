"""Validate the exported vertical lens and camera matrices in Blender."""

import math

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector


def check_cameras(scene, poses, camera):
    width, height = scene.render.resolution_x, scene.render.resolution_y
    worst = 0
    for name, pose in poses.items():
        camera.data.angle_y = math.radians(pose['fov'])
        matrix = Matrix(np.array(pose['matrix']).reshape(4, 4).T.tolist())
        camera.matrix_world = matrix
        bpy.context.view_layer.update()
        half = math.tan(math.radians(pose['fov']) / 2)
        for u, v in ((0, 0), (1, 0), (.5, .5), (0, 1), (1, 1)):
            local = Vector(((2 * u - 1) * half * width / height, (2 * v - 1) * half, -1))
            p = world_to_camera_view(scene, camera, matrix @ local)
            error = math.hypot((p.x - u) * width, (p.y - v) * height)
            if not math.isfinite(error) or error > .01 or p.z <= 0:
                raise ValueError(f'{name} projection error {error:.6f} px')
            worst = max(worst, error)
    print(f'{len(poses)} cameras, largest projection error {worst:.6f} px')
