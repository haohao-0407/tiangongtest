"""Bake the authored FBXs and render the new catalog thumbnails with Blender."""
import argparse
import runpy
import sys
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "assets" / "models"
ICONS = ROOT / "assets" / "ui" / "facility-icons"
STATIONS = {
    "extractionStationStone": "GatheringStation_Stone",
    "extractionStationIron": "GatheringStation_Iron",
}
VIEW = Vector((1, -1, 1)).normalized()


def export_stations(sources):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bake = runpy.run_path(str(Path(__file__).with_name("export-buildings.py")))["bake"]
    palettes = {}
    for kind, source in STATIONS.items():
        lo, hi = bake(kind, sources / source / f"{source}.fbx", palettes)
        width, depth, height = hi - lo
        assert abs(width - 1) < 1e-4 and abs(depth - 1) < 1e-4 and 0 < height <= 1, kind
    bpy.ops.export_scene.gltf(filepath=str(MODELS / "gathering-stations.glb"), export_format="GLB",
                              export_vertex_color="ACTIVE", export_yup=True, export_animations=False)


def render_icons():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(MODELS / "gathering-stations.glb"))
    bpy.ops.import_scene.gltf(filepath=str(MODELS / "homestead.glb"))
    meshes = {obj.name: obj for obj in bpy.context.scene.objects if obj.type == "MESH"}
    for obj in meshes.values():
        obj.hide_render = True
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    camera.rotation_euler = (-VIEW).to_track_quat("-Z", "Y").to_euler()
    camera.data.type = "ORTHO"
    right = VIEW.cross(Vector((0, 0, -1))).normalized()
    up = VIEW.cross(right)
    scene = bpy.context.scene
    scene.camera = camera
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = scene.render.resolution_y = 128
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = .36
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.color_type = "VERTEX"
    shading.show_cavity = True
    shading.cavity_type = "BOTH"
    shading.show_shadows = False
    scene.display.render_aa = "16"
    ICONS.mkdir(exist_ok=True)
    for name, subject in (("extractionStation", "extractionStationStone"), ("milker", "milker"), ("henNest", "henNest")):
        obj = meshes[subject]
        corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
        ranges = [(min(p.dot(axis) for p in corners), max(p.dot(axis) for p in corners)) for axis in (right, up)]
        center = sum((axis * ((lo + hi) / 2) for axis, (lo, hi) in zip((right, up), ranges)), Vector())
        camera.location = center + VIEW * 5
        camera.data.ortho_scale = max(hi - lo for lo, hi in ranges) / .85
        obj.hide_render = False
        scene.render.filepath = str(ICONS / f"{name}.png")
        bpy.ops.render.render(write_still=True)
        obj.hide_render = True


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path, help="Folder containing the GatheringStation_Stone and GatheringStation_Iron directories")
    export_stations(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]).source)
    render_icons()
