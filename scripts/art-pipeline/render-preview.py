import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
src, out = Path(args[0]).resolve(), Path(args[1]).resolve()
out.mkdir(parents=True, exist_ok=True)

for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=str(src))
scene = bpy.context.scene
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()

points = []
for obj in scene.objects:
    if obj.type == "MESH" and obj.visible_get():
        ev = obj.evaluated_get(deps)
        points += [ev.matrix_world @ Vector(c) for c in ev.bound_box]
if not points:
    raise RuntimeError("沒有可見的網格")
low = Vector([min(p[i] for p in points) for i in range(3)])
high = Vector([max(p[i] for p in points) for i in range(3)])
center = (low + high) / 2
radius = max((high - low).length / 2, 0.001)

world = bpy.data.worlds.new("Preview")
world.use_nodes = True
background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
background.inputs[0].default_value = (0.35, 0.35, 0.35, 1)
background.inputs[1].default_value = 0.6
scene.world = world

for direction, energy in [((-1, -1.2, 1.5), 3.0), ((1.5, -0.6, 0.6), 1.0), ((0.4, 1.5, 1.2), 2.0)]:
    light = bpy.data.objects.new("Light", bpy.data.lights.new("Light", "SUN"))
    light.data.energy = energy
    light.data.angle = 0.15
    light.rotation_euler = (-Vector(direction)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(light)

camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
scene.collection.objects.link(camera)
scene.camera = camera
distance = radius / math.sin(camera.data.angle / 2) * 1.05
camera.data.clip_start = distance / 100
camera.data.clip_end = distance * 10

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 48
scene.cycles.use_denoising = False
scene.render.resolution_x = scene.render.resolution_y = 1024
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "Standard"

views = {
    "01_front": (0, -1, 0.1),
    "02_side": (1, 0, 0.1),
    "03_back": (0, 1, 0.1),
    "04_three_quarter": (0.8, -1, 0.5),
}
for name, direction in views.items():
    offset = Vector(direction).normalized() * distance
    camera.location = center + offset
    camera.rotation_euler = (-offset).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(out / f"{name}.png")
    bpy.ops.render.render(write_still=True)
print("PREVIEW_OK", out)
