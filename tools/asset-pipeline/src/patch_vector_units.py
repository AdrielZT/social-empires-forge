#!/usr/bin/env python3
"""
Generalized patcher for pure-vector / deeply-nested animated units (e.g. Dragon Nest dragons,
dragon riders, golem, yeti, bosses) whose initial extraction collapsed each state (`f1..fN`)
to 1 static frame because the actual animation lives inside each root frame's child DefineSprite.

Auto-discovers ALL frozen unit atlases (`len(f6) <= 1 and len(f11) <= 1`), maps every root
frame `f1..fN` to its animated child DefineSprite, exports unique child sprites via JPEXS FFDec
in a single FFDec call per SWF, samples cleanly to keep atlases compact (<= 4096px), and updates
the generated `.webp`, `.atlas.json`, and `manifest.json`.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
import math
import os
import struct
import subprocess
import tempfile
import zlib
from pathlib import Path
from typing import Any

from PIL import Image
from extract_sprites import (
    DEFAULT_MAX_ATLAS_DIM,
    deduplicate_named_images,
    parse_sprite_timeline,
    save_atlas_webp,
    shelf_pack,
)
from patch_animated_buildings import (
    ITEMS_JSON_PATH,
    MANIFEST_PATH,
    REPO_ROOT,
    SPRITES_OUT,
    locate_ffdec_jar,
    locate_upstream_buildingsprites,
    numeric_stem,
)

MAX_FRAMES_PER_CLIP = 8
REPORTS_PATH = REPO_ROOT / "assets" / "generated" / "sprites-extract-report.json"


def inspect_unit_swf_clips(
    swf_path: Path,
) -> tuple[float, int | None, dict[int, tuple[str, int, float, float]], dict[int, int]]:
    """
    Returns (fps, root_cid, frame_idx_to_spec, child_cid_to_frame_count) for a unit SWF.
    frame_idx is 1-based (`f1..fN`).
    spec is either:
      - ("child", child_cid, sx, sy) when root frame holds a single animated child DefineSprite wrapper
      - ("root_frame", frame_idx, 1.0, 1.0) when root frame holds shapes or multiple objects (e.g. shadow + body)
    """
    raw = swf_path.read_bytes()
    if len(raw) < 12:
        return 24.0, None, {}, {}
    if raw[:3] == b"CWS":
        data = b"FWS" + raw[3:8] + zlib.decompress(raw[8:])
    elif raw[:3] == b"FWS":
        data = raw
    else:
        return 24.0, None, {}, {}

    nbits = data[8] >> 3
    rect_bytes = (5 + nbits * 4 + 7) // 8
    fps_raw = struct.unpack_from("<H", data, 8 + rect_bytes)[0]
    fps = max(8.0, min(30.0, fps_raw / 256.0)) if fps_raw > 0 else 24.0
    pos = 8 + rect_bytes + 4

    sprites: dict[int, tuple[int, list[list[tuple[int, int, tuple[float, float, float, float, float, float]]]]]] = {}
    symbols: list[tuple[int, str]] = []

    while pos + 2 <= len(data):
        hdr = struct.unpack_from("<H", data, pos)[0]
        pos += 2
        tt, tl = hdr >> 6, hdr & 0x3F
        if tl == 0x3F:
            if pos + 4 > len(data):
                break
            tl = struct.unpack_from("<I", data, pos)[0]
            pos += 4
        if pos + tl > len(data):
            break
        td = data[pos : pos + tl]
        pos += tl
        if tt == 39:
            cid, fcnt, sf = parse_sprite_timeline(td)
            sprites[cid] = (max(fcnt, len(sf)), sf)
        elif tt == 76 and len(td) >= 2:
            n = struct.unpack_from("<H", td, 0)[0]
            p = 2
            for _ in range(n):
                if p + 2 > len(td):
                    break
                cid = struct.unpack_from("<H", td, p)[0]
                p += 2
                try:
                    e = td.index(0, p)
                except ValueError:
                    break
                nm = td[p:e].decode("utf-8", errors="replace")
                p = e + 1
                symbols.append((cid, nm))
        elif tt == 0:
            break

    stem_lower = swf_path.stem.lower()
    root_cid = next((cid for cid, nm in symbols if cid in sprites and nm.lower() == stem_lower), None)
    if root_cid is None:
        root_cid = next((cid for cid, nm in symbols if cid in sprites and cid != 0), None)
    if root_cid is None:
        return fps, None, {}, {}

    _rf, rsf = sprites[root_cid]
    frame_specs: dict[int, tuple[str, int, float, float]] = {}
    cid_fcnt: dict[int, int] = {}

    for idx, frame_objs in enumerate(rsf, 1):
        if len(frame_objs) == 1 and frame_objs[0][1] in sprites:
            ch = frame_objs[0][1]
            cmat = frame_objs[0][2]
            sx = abs(cmat[0]) if abs(cmat[0]) > 0.05 else 1.0
            sy = abs(cmat[1]) if abs(cmat[1]) > 0.05 else 1.0
            if (
                sprites[ch][0] <= 1
                and sprites[ch][1]
                and len(sprites[ch][1][0]) == 1
                and sprites[ch][1][0][0][1] in sprites
            ):
                sub_ch = sprites[ch][1][0][0][1]
                sub_mat = sprites[ch][1][0][0][2]
                sx *= abs(sub_mat[0]) if abs(sub_mat[0]) > 0.05 else 1.0
                sy *= abs(sub_mat[1]) if abs(sub_mat[1]) > 0.05 else 1.0
                ch = sub_ch
            if sprites[ch][0] > 1:
                frame_specs[idx] = ("child", ch, sx, sy)
                cid_fcnt[ch] = sprites[ch][0]
            else:
                frame_specs[idx] = ("root_frame", idx, 1.0, 1.0)
        elif frame_objs:
            frame_specs[idx] = ("root_frame", idx, 1.0, 1.0)

    return fps, root_cid, frame_specs, cid_fcnt


def discover_frozen_unit_sprites() -> list[str]:
    """Auto-discovers pure-vector or frozen unit sprites needing FFDec clip patching."""
    if not ITEMS_JSON_PATH.exists():
        return []
    items = json.loads(ITEMS_JSON_PATH.read_text(encoding="utf-8"))
    unit_imgs = sorted({i["imgName"] for i in items if i.get("type") == "u" and i.get("imgName")})
    vector_only_ids: set[str] = set()
    if REPORTS_PATH.exists():
        try:
            rep = json.loads(REPORTS_PATH.read_text(encoding="utf-8"))
            vector_only_ids = {e["id"] for e in rep.get("vectorOnly", []) if e.get("id")}
        except Exception:
            pass

    force = os.environ.get("SE_UNIT_ANIM_FORCE") == "1"
    frozen: list[str] = []
    for img in unit_imgs:
        p = SPRITES_OUT / f"{img}.atlas.json"
        if not p.exists():
            continue
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
            anims = d.get("animations", {})
            frames = d.get("frames", {})
            fkeys = list(frames.keys())
            is_pack_vec = any(k.startswith("v") and k[1:].isdigit() for k in fkeys)
            is_patch_vec = any((k.startswith("c") and not k.startswith("c_")) or (k.startswith("r") and k[1:].isdigit()) for k in fkeys)
            is_vector_unit = img in vector_only_ids or is_pack_vec or is_patch_vec
            f1_list = anims.get("f1", {}).get("frames", [])
            f6_list = anims.get("f6", {}).get("frames", [])
            f11_list = anims.get("f11", {}).get("frames", [])

            is_missing_core = len(f1_list) == 0 or (len(f6_list) <= 1 and len(f11_list) <= 1 and len(anims) >= 6)
            if force and (is_vector_unit or is_missing_core):
                frozen.append(img)
                continue
            if is_missing_core:
                frozen.append(img)
            elif is_vector_unit:
                is_old_2048_downscaled = d.get("packScale", 1.0) < 0.95 and max(d.get("atlasWidth", 0), d.get("atlasHeight", 0)) <= 2048
                if d.get("packScale") is None or not f1_list or is_old_2048_downscaled:
                    frozen.append(img)
                elif f6_list and f1_list[0] in frames and f6_list[0] in frames:
                    f1_max = max(frames[f1_list[0]]["w"], frames[f1_list[0]]["h"])
                    f6_max = max(frames[f6_list[0]]["w"], frames[f6_list[0]]["h"])
                    if f6_max > 0 and f1_max < f6_max * 0.65:
                        frozen.append(img)
        except Exception:
            continue
    return frozen


def export_and_pack_unit(sprite_id: str, swf_path: Path, ffdec_jar: Path) -> dict[str, Any] | None:
    fps, root_cid, frame_specs, cid_fcnt = inspect_unit_swf_clips(swf_path)
    if not frame_specs or root_cid is None:
        return None
    if max(cid_fcnt.values(), default=1) <= 1:
        return None

    core_specs = {fidx: spec for fidx, spec in frame_specs.items() if 1 <= fidx <= 20}
    if not core_specs:
        core_specs = frame_specs

    selected_cids_set: set[int] = set()
    need_root_frames = False
    for spec in core_specs.values():
        if spec[0] == "child":
            selected_cids_set.add(spec[1])
        else:
            need_root_frames = True
    if need_root_frames:
        selected_cids_set.add(root_cid)

    selected_cids = sorted(selected_cids_set)
    select_arg = ",".join(str(c) for c in selected_cids)

    with tempfile.TemporaryDirectory(prefix=f"sef_unit_{sprite_id}_") as tmp:
        out_dir = Path(tmp)
        try:
            subprocess.run(
                [
                    "java",
                    "-Xmx1g",
                    "-jar",
                    str(ffdec_jar),
                    "-selectid",
                    select_arg,
                    "-format",
                    "sprite:png",
                    "-export",
                    "sprite",
                    str(out_dir),
                    str(swf_path),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=120,
            )
        except Exception as exc:
            print(f"[patch-vector-units] WARN FFDec failed for {sprite_id}: {exc}")
            return None

        cid_to_pngs: dict[int, list[Path]] = {}
        for d in out_dir.iterdir():
            if not d.is_dir():
                continue
            parts = d.name.split("_")
            if len(parts) >= 2 and parts[1].isdigit():
                cid = int(parts[1])
                pngs = sorted(d.glob("*.png"), key=numeric_stem)
                if pngs:
                    cid_to_pngs[cid] = pngs

        if not cid_to_pngs:
            return None

        imgs: list[tuple[str, Image.Image]] = []
        anchors: dict[str, tuple[float, float]] = {}
        cid_frame_keys: dict[tuple[int, float, float], list[str]] = {}
        root_frame_key: dict[int, str] = {}

        # Export any needed root frames (e.g. f1..f5 idle poses composed on root timeline)
        if need_root_frames and root_cid in cid_to_pngs:
            root_png_by_num = {numeric_stem(p): p for p in cid_to_pngs[root_cid]}
            for fidx, spec in sorted(core_specs.items()):
                if spec[0] != "root_frame":
                    continue
                p = root_png_by_num.get(fidx)
                if not p:
                    continue
                try:
                    im = Image.open(p).convert("RGBA")
                    bb = im.getbbox()
                    if not bb:
                        continue
                    c = im.crop(bb)
                    key = f"r{fidx}"
                    imgs.append((key, c))
                    anchors[key] = (round(c.width * 0.5, 2), round(c.height * 0.88, 2))
                    root_frame_key[fidx] = key
                except Exception:
                    continue

        child_specs = {(spec[1], round(spec[2], 3), round(spec[3], 3)) for spec in core_specs.values() if spec[0] == "child"}
        max_per_clip = MAX_FRAMES_PER_CLIP if len(child_specs) <= 22 else 6

        for cid, sx, sy in sorted(child_specs):
            pngs = cid_to_pngs.get(cid)
            if not pngs:
                continue
            stride = max(1, math.ceil(len(pngs) / max_per_clip))
            sampled = pngs[::stride]
            if len(pngs) > 1 and len(sampled) < 2:
                sampled = [pngs[0], pngs[-1]]

            loaded: list[Image.Image] = []
            union_bbox: list[int] | None = None
            for p in sampled:
                try:
                    im = Image.open(p).convert("RGBA")
                    loaded.append(im)
                    bb = im.getbbox()
                    if bb:
                        if union_bbox is None:
                            union_bbox = [bb[0], bb[1], bb[2], bb[3]]
                        else:
                            union_bbox[0] = min(union_bbox[0], bb[0])
                            union_bbox[1] = min(union_bbox[1], bb[1])
                            union_bbox[2] = max(union_bbox[2], bb[2])
                            union_bbox[3] = max(union_bbox[3], bb[3])
                except Exception:
                    continue

            if not loaded or union_bbox is None:
                continue

            ux0, uy0, ux1, uy1 = union_bbox
            clip_keys: list[str] = []
            need_child_scale = abs(sx - 1.0) > 0.03 or abs(sy - 1.0) > 0.03
            for fi, im in enumerate(loaded, 1):
                c = im.crop((ux0, uy0, ux1, uy1))
                if need_child_scale:
                    c = c.resize(
                        (max(1, int(round(c.width * sx))), max(1, int(round(c.height * sy)))),
                        Image.Resampling.LANCZOS,
                    )
                key = f"c{cid}_{fi}" if not need_child_scale else f"c{cid}_{int(round(sx*100))}_{fi}"
                imgs.append((key, c))
                anchors[key] = (round(c.width * 0.5, 2), round(c.height * 0.88, 2))
                clip_keys.append(key)
            cid_frame_keys[(cid, sx, sy)] = clip_keys

        if not imgs:
            return None

        animations: dict[str, dict[str, Any]] = {}
        for fidx, spec in sorted(core_specs.items()):
            is_die = 16 <= fidx <= 20
            if spec[0] == "root_frame":
                rk = root_frame_key.get(fidx)
                if rk:
                    animations[f"f{fidx}"] = {"frames": [rk], "loop": not is_die}
            else:
                keys = cid_frame_keys.get((spec[1], round(spec[2], 3), round(spec[3], 3)))
                if keys:
                    animations[f"f{fidx}"] = {"frames": keys, "loop": not is_die}

        if not animations:
            return None

        unique_imgs, key_alias = deduplicate_named_images(imgs)
        for anim in animations.values():
            anim["frames"] = [key_alias[k] for k in anim["frames"]]

        atlas, rects, scale = shelf_pack(unique_imgs, padding=2, max_dim=DEFAULT_MAX_ATLAS_DIM)
        webp_name = f"{sprite_id}.webp"
        json_name = f"{sprite_id}.atlas.json"
        save_atlas_webp(atlas, SPRITES_OUT / webp_name)

        eff_fps = round(max(8.0, min(18.0, fps * 0.55)), 1)
        frames_meta = {
            k: {
                "x": x,
                "y": y,
                "w": w,
                "h": h,
                "anchorX": round(anchors[k][0] * scale, 2),
                "anchorY": round(anchors[k][1] * scale, 2),
            }
            for k, (x, y, w, h) in rects.items()
        }
        meta = {
            "id": sprite_id,
            "fps": eff_fps,
            "atlasImage": f"sprites/{webp_name}",
            "atlasWidth": atlas.width,
            "atlasHeight": atlas.height,
            "rootFrames": len(animations),
            "packScale": round(scale, 4),
            "frames": frames_meta,
            "animations": animations,
        }
        (SPRITES_OUT / json_name).write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8")
        return {
            "id": sprite_id,
            "clips": len(animations),
            "frames": len(unique_imgs),
            "f6": len(animations.get("f6", {}).get("frames", [])),
            "f11": len(animations.get("f11", {}).get("frames", [])),
            "bytes": (SPRITES_OUT / webp_name).stat().st_size,
            "scale": round(scale, 3),
        }


def update_manifest_hashes(patched_ids: list[str]) -> None:
    if not MANIFEST_PATH.exists() or not patched_ids:
        return
    try:
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        sprites = manifest.get("sprites", {})
        for sid in patched_ids:
            webp = SPRITES_OUT / f"{sid}.webp"
            if webp.exists():
                sha = hashlib.sha256(webp.read_bytes()).hexdigest()
                sprites[sid] = {
                    "atlasJson": f"sprites/{sid}.atlas.json",
                    "atlasImage": f"sprites/{sid}.webp",
                    "sha256": sha,
                    "sourceType": "vector",
                }
        manifest["sprites"] = sprites
        MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    except Exception as exc:
        print(f"[patch-vector-units] WARN updating manifest: {exc}")


def main() -> None:
    SPRITES_OUT.mkdir(parents=True, exist_ok=True)
    bs_dir = locate_upstream_buildingsprites()
    ffdec_jar = locate_ffdec_jar()
    if not bs_dir or not ffdec_jar:
        print(f"[patch-vector-units] Skipping (upstream={bs_dir}, ffdec={ffdec_jar}).")
        return

    frozen = discover_frozen_unit_sprites()
    print(f"[patch-vector-units] Found {len(frozen)} frozen unit sprites to animate via FFDec...")
    patched_ids: list[str] = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        futs = {}
        for sid in frozen:
            swf = bs_dir / f"{sid}.swf"
            if swf.exists():
                futs[pool.submit(export_and_pack_unit, sid, swf, ffdec_jar)] = sid
        for fut in as_completed(futs):
            sid = futs[fut]
            try:
                res = fut.result()
                if res:
                    patched_ids.append(sid)
                    print(
                        f"  patched {sid}: {res['clips']} clips, {res['frames']} frames "
                        f"(f6={res['f6']}, f11={res['f11']}, {res['bytes'] // 1024} KB, scale={res['scale']})"
                    )
            except Exception as exc:
                print(f"  WARN {sid}: {exc}")

    update_manifest_hashes(patched_ids)
    print(f"[patch-vector-units] Done: {len(patched_ids)}/{len(frozen)} unit sprites animated.")


if __name__ == "__main__":
    main()
