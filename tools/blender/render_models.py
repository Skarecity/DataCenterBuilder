"""Pictures of the finished GLB files, rendered from what the web app will load.

  python tools/blender/render_models.py elevations [key ...]          front and rear images for 2D rack drawings
  python tools/blender/render_models.py sheet <folder> [key ...]      front, rear and opened views to look over by eye

Elevations are orthographic, evenly lit, on a transparent background, 1200 px wide, in public/textures.
"""
from __future__ import annotations

import contextlib
import json
import math
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
MODELS = os.path.join(ROOT, 'public', 'models')
TEXTURES = os.path.join(ROOT, 'public', 'textures')


def b(v):
    """Device frame to Blender frame."""
    return Vector((v[0], -v[2], v[1]))


def stage(key: str, *, samples: int, size, light: str):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with open(os.devnull, 'w') as quiet:
        with contextlib.redirect_stdout(quiet):
            bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, f'{key}.glb'))
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 5
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.film_transparent = light == 'flat'
    sc.view_settings.view_transform = 'Standard' if light == 'flat' else 'AgX'
    world = bpy.data.worlds.new('w')
    sc.world = world
    world.use_nodes = True
    tree = world.node_tree
    bg = next(n for n in tree.nodes if n.type == 'BACKGROUND')
    if light == 'flat':
        bg.inputs['Color'].default_value = (1, 1, 1, 1)
        bg.inputs['Strength'].default_value = 0.72
    else:  # a soft room: bright ceiling, dim floor
        coord, grad, ramp = (tree.nodes.new(n) for n in ('ShaderNodeTexCoord', 'ShaderNodeSeparateXYZ', 'ShaderNodeValToRGB'))
        tree.links.new(coord.outputs['Generated'], grad.inputs[0])
        tree.links.new(grad.outputs['Z'], ramp.inputs[0])
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.0, (0.30, 0.32, 0.35, 1)
        ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.8, (1, 1, 1, 1)
        tree.links.new(ramp.outputs[0], bg.inputs['Color'])
        bg.inputs['Strength'].default_value = 0.55
    return sc


def area_light(at, target, size, power):
    data = bpy.data.lights.new('key', 'AREA')
    data.size, data.energy = size, power
    ob = bpy.data.objects.new('key', data)
    ob.location = b(at)
    ob.rotation_euler = (b(target) - b(at)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(ob)


def camera(at, target, *, ortho=None, lens=50):
    data = bpy.data.cameras.new('cam')
    if ortho:
        data.type, data.ortho_scale = 'ORTHO', ortho
    data.lens, data.clip_start, data.clip_end = lens, 0.01, 100
    ob = bpy.data.objects.new('cam', data)
    ob.location = b(at)
    ob.rotation_euler = (b(target) - b(at)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.scene.camera = ob


def fit(sc, points, direction, lens=60, margin=1.06):
    """Back the camera off along `direction` until every point is in the picture."""
    d = Vector(direction).normalized()
    right = Vector((0, 1, 0)).cross(d).normalized()
    up = d.cross(right)
    pts = [Vector(p) for p in points]
    aspect = sc.render.resolution_x / sc.render.resolution_y
    tan_x = 18 / lens * min(1, aspect) if aspect < 1 else 18 / lens
    tan_y = tan_x / aspect
    c = sum(pts, Vector()) / len(pts)
    for _ in range(6):  # recentre, then measure again
        dist = max(max(abs((p - c).dot(right)) / tan_x, abs((p - c).dot(up)) / tan_y) + (p - c).dot(d) for p in pts)
        xs = [(p - c).dot(right) / (dist - (p - c).dot(d)) for p in pts]
        ys = [(p - c).dot(up) / (dist - (p - c).dot(d)) for p in pts]
        c += right * (max(xs) + min(xs)) / 2 * dist + up * (max(ys) + min(ys)) / 2 * dist
    camera(c + d * dist * margin, c, lens=lens)


def corners(ob):
    out = []
    for v in ob.bound_box:
        w = ob.matrix_world @ Vector(v)
        out.append((w.x, w.z, -w.y))
    return out


def render(sc, path):
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def elevations(keys):
    os.makedirs(TEXTURES, exist_ok=True)
    manifest = json.load(open(os.path.join(MODELS, 'manifest.json')))
    for key in keys or [k for k, v in manifest.items() if v['rackUnits']]:
        w, h, d = manifest[key]['size']
        for side, z in (('front', 2.0), ('rear', -d - 2.0)):
            sc = stage(key, samples=12, size=(1200, round(1200 * h / w)), light='flat')
            camera((0, h / 2, z), (0, h / 2, 0 if side == 'front' else -d), ortho=max(w, h))
            # a gentle key from above gives edges some relief without casting hard shadows
            area_light((0, h + 1.2, z), (0, h / 2, -d / 2), 2.5, 28)
            sc.render.image_settings.file_format = 'WEBP'
            sc.render.image_settings.color_mode = 'RGBA'
            sc.render.image_settings.quality = 80
            render(sc, os.path.join(TEXTURES, f'{key}-{side}.webp'))
        print(key, 'front and rear')


def sheet(folder, keys, size=(760, 560), samples=20):
    from PIL import Image
    os.makedirs(folder, exist_ok=True)
    manifest = json.load(open(os.path.join(MODELS, 'manifest.json')))
    for key in keys or list(manifest):
        w, h, d = manifest[key]['size']
        shots = []
        for view, direction, opened in (('front', (0.75, 0.62, 1.0), False), ('rear', (-0.75, 0.62, -1.0), False), ('open', (0.95, 0.95, 0.85), True)):
            sc = stage(key, samples=samples, size=size, light='room')
            objects = [o for o in sc.objects if o.type == 'MESH']
            if opened:
                for o in objects:
                    e = o.get('explode')
                    if e is not None:
                        o.location += b(list(e))
            bpy.context.view_layer.update()
            pts = [p for o in objects for p in corners(o)]
            big = max(max(p[k] for p in pts) - min(p[k] for p in pts) for k in range(3))
            mid = [(max(p[k] for p in pts) + min(p[k] for p in pts)) / 2 for k in range(3)]
            s = 1 if direction[2] > 0 else -1
            area_light((mid[0] + big * 0.9 * s, mid[1] + big * 1.6, mid[2] + big * 1.3 * s), mid, big * 1.2, 55 * big * big)
            area_light((mid[0] - big * 1.6 * s, mid[1] + big * 0.7, mid[2] + big * 0.9 * s), mid, big, 22 * big * big)
            fit(sc, pts, direction)
            path = os.path.join(folder, f'.{key}-{view}.png')
            render(sc, path)
            shots.append(Image.open(path).convert('RGB'))
            os.remove(path)
        strip = Image.new('RGB', (size[0] * 3, size[1]))
        for k, im in enumerate(shots):
            strip.paste(im, (k * size[0], 0))
        strip.save(os.path.join(folder, f'{key}.jpg'), quality=88)
        print(key, 'sheet')


if __name__ == '__main__':
    if len(sys.argv) < 2 or sys.argv[1] not in ('elevations', 'sheet'):
        sys.exit(__doc__)
    if sys.argv[1] == 'elevations':
        elevations(sys.argv[2:])
    else:
        sheet(sys.argv[2], sys.argv[3:])
