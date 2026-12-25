import json
import math
import re
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
asset_id, out = args[0], Path(args[1]).resolve()
spec = json.loads(Path(f"assets/specs/{asset_id}.json").read_text(encoding="utf-8"))
art = spec["art"]
files = art.get("files") or spec["files"]
src = args[2] if len(args) > 2 else next(f for f in files if f.lower().endswith(".glb"))
collider = art.get("collider", "")
ignored = collider[5:] if collider.startswith("mesh:") else None
out.mkdir(parents=True, exist_ok=True)

for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=str(Path(src).resolve()))
scene = bpy.context.scene
layer = bpy.context.view_layer
layer.update()
if ignored and ignored in scene.objects:
    scene.objects[ignored].hide_render = True
meshes = [o for o in scene.objects if o.type == "MESH" and o.visible_get() and not o.hide_render]
if not meshes:
    raise RuntimeError("沒有可見的網格")
armatures = [o for o in scene.objects if o.type == "ARMATURE"]

tracks = {}
owners = list(scene.objects) + [o.data.shape_keys for o in meshes if o.data.shape_keys]
for owner in owners:
    data = owner.animation_data
    if data:
        data.action = None
        for track in data.nla_tracks:
            track.mute = True
            tracks.setdefault(track.name, []).append(track)

world = bpy.data.worlds.new("Review")
world.use_nodes = True
background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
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

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 32
scene.cycles.use_denoising = False
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "Standard"


def override(name, node_type, color):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    nodes.clear()
    shader = nodes.new(node_type)
    shader.inputs[0].default_value = color
    output = nodes.new("ShaderNodeOutputMaterial")
    material.node_tree.links.new(shader.outputs[0], output.inputs["Surface"])
    return material


clay = override("Clay", "ShaderNodeBsdfDiffuse", (0.45, 0.45, 0.45, 1))
black = override("Silhouette", "ShaderNodeEmission", (0, 0, 0, 1))


def points():
    deps = bpy.context.evaluated_depsgraph_get()
    result = []
    for obj in meshes:
        ev = obj.evaluated_get(deps)
        result += [ev.matrix_world @ Vector(c) for c in ev.bound_box]
    return result


def frame_view(values):
    low = Vector([min(p[i] for p in values) for i in range(3)])
    high = Vector([max(p[i] for p in values) for i in range(3)])
    radius = max((high - low).length / 2, 0.001)
    distance = radius / math.sin(camera.data.angle / 2) * 1.05
    camera.data.clip_start = distance / 100
    camera.data.clip_end = distance * 10
    return (low + high) / 2, distance


def shot(name, direction, view, size=768, material=None):
    center, distance = view
    offset = Vector(direction).normalized() * distance
    camera.location = center + offset
    camera.rotation_euler = (-offset).to_track_quat("-Z", "Y").to_euler()
    layer.material_override = material
    white = material == black
    background.inputs[0].default_value = (1, 1, 1, 1) if white else (0.35, 0.35, 0.35, 1)
    background.inputs[1].default_value = 1.0 if white else 0.6
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.filepath = str(out / f"{name}.png")
    bpy.ops.render.render(write_still=True)


views = {
    "front": (0, -1, 0.1),
    "side_pos_x": (1, 0, 0.1),
    "back": (0, 1, 0.1),
    "side_neg_x": (-1, 0, 0.1),
    "top": (0, -0.01, 1),
    "three_quarter": (0.8, -1, 0.5),
    "back_three_quarter": (-0.8, 1, 0.5),
}
for armature in armatures:
    armature.data.pose_position = "REST"
layer.update()
still = frame_view(points())
for name, direction in views.items():
    shot(f"color_{name}", direction, still)
for name in ("three_quarter", "back_three_quarter"):
    shot(f"clay_{name}", views[name], still, material=clay)
for name in ("front", "side_pos_x", "three_quarter"):
    shot(f"silhouette128_{name}", views[name], still, size=128, material=black)

for armature in armatures:
    armature.data.pose_position = "POSE"
fps = scene.render.fps / scene.render.fps_base
for clip, group in tracks.items():
    strips = [s for t in group for s in t.strips]
    if not strips:
        continue
    for armature in armatures:
        for bone in armature.pose.bones:
            bone.matrix_basis = Matrix()
    for track in group:
        track.mute = False
    start = min(s.frame_start for s in strips)
    end = max(s.frame_end for s in strips)
    samples = [(start + (end - start) * i / 7, f"{i + 1:02d}") for i in range(8)]
    for event in art.get("events", []):
        if event["clip"] == clip:
            samples.append((start + event["seconds"] * fps, f"event_{event['event']}"))
    combined = []
    for frame, _ in samples:
        scene.frame_set(int(frame), subframe=frame - int(frame))
        combined += points()
    view = frame_view(combined)
    for frame, label in samples:
        scene.frame_set(int(frame), subframe=frame - int(frame))
        safe = re.sub(r"[^\w-]+", "_", f"anim_{clip}_{label}_{(frame - start) / fps:.3f}s")
        shot(safe, views["three_quarter"], view, size=512)
    for track in group:
        track.mute = True
missing = sorted(set(art.get("clips", [])) - set(tracks))
if missing:
    print("WARN 此 GLB 未包含動畫:", ", ".join(missing))
print("REVIEW_RENDER_OK", out)
