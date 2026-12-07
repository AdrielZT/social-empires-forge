import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));

function runPythonJson<T>(script: string): T {
  const out = execFileSync("python3", ["-c", script], {
    env: {
      ...process.env,
      PYTHONPATH: SRC_DIR
    },
    encoding: "utf-8"
  });
  return JSON.parse(out.trim()) as T;
}

describe("@sef/asset-pipeline — 4096 Atlas Packing, Deduplication & Native Terrain Frame-0", () => {
  it("configures DEFAULT_MAX_ATLAS_DIM=4096 and removes hardcoded 2048 max_dim across all 4 packers", () => {
    const dim = runPythonJson<{ defaultMaxDim: number }>(`
import json, extract_sprites
print(json.dumps({"defaultMaxDim": extract_sprites.DEFAULT_MAX_ATLAS_DIM}))
`);
    expect(dim.defaultMaxDim).toBe(4096);

    for (const filename of [
      "extract_sprites.py",
      "patch_animated_buildings.py",
      "pack_vector_frames.py",
      "patch_vector_units.py"
    ]) {
      const src = fs.readFileSync(path.join(SRC_DIR, filename), "utf-8");
      expect(src).not.toMatch(/max_dim\s*=\s*2048\b/);
    }
  });

  it("packs 9 large 1000x1000 frames at packScale=1.0 within 4096x4096", () => {
    const res = runPythonJson<{
      atlasW: number;
      atlasH: number;
      packScale: number;
      rects: Record<string, [number, number, number, number]>;
    }>(`
import json
from PIL import Image
import extract_sprites as es

items = [(f"f{i}", Image.new("RGBA", (1000, 1000), (i * 20, 100, 150, 255))) for i in range(9)]
atlas, rects, scale = es.shelf_pack(items, padding=2, soft_tiers=())
print(json.dumps({
    "atlasW": atlas.width,
    "atlasH": atlas.height,
    "packScale": scale,
    "rects": rects,
}))
`);
    expect(res.packScale).toBe(1.0);
    expect(res.atlasW).toBeLessThanOrEqual(4096);
    expect(res.atlasH).toBeLessThanOrEqual(4096);
    expect(Object.keys(res.rects)).toHaveLength(9);
  });

  it("packs a native 2160x1080 terrain frame at packScale=1.0 without downscaling", () => {
    const res = runPythonJson<{
      atlasW: number;
      atlasH: number;
      packScale: number;
      rect: [number, number, number, number];
    }>(`
import json
from PIL import Image
import extract_sprites as es

terrain = Image.new("RGBA", (2160, 1080), (40, 140, 60, 255))
atlas, rects, scale = es.shelf_pack([("t0", terrain)], padding=2, soft_tiers=())
print(json.dumps({
    "atlasW": atlas.width,
    "atlasH": atlas.height,
    "packScale": scale,
    "rect": rects["t0"],
}))
`);
    expect(res.packScale).toBe(1.0);
    expect(res.rect[2]).toBe(2160);
    expect(res.rect[3]).toBe(1080);
    expect(res.atlasW).toBeLessThanOrEqual(4096);
    expect(res.atlasH).toBeLessThanOrEqual(4096);
  });

  it("downscales oversized multi-frame sheets to stay strictly <= 4096x4096", () => {
    const res = runPythonJson<{
      atlasW: number;
      atlasH: number;
      packScale: number;
      count: number;
    }>(`
import json
from PIL import Image
import extract_sprites as es

items = [(f"big_{i}", Image.new("RGBA", (1200, 1200), (i * 9, 50, 200, 255))) for i in range(25)]
atlas, rects, scale = es.shelf_pack(items, padding=2)
print(json.dumps({
    "atlasW": atlas.width,
    "atlasH": atlas.height,
    "packScale": scale,
    "count": len(rects),
}))
`);
    expect(res.count).toBe(25);
    expect(res.atlasW).toBeLessThanOrEqual(4096);
    expect(res.atlasH).toBeLessThanOrEqual(4096);
    expect(res.packScale).toBeGreaterThan(0);
    expect(res.packScale).toBeLessThan(1);
  });

  it("deduplicates identical RGBA frames while keeping 1-pixel variations distinct", () => {
    const res = runPythonJson<{
      uniqueKeys: string[];
      aliasMap: Record<string, string>;
    }>(`
import json
from PIL import Image
import extract_sprites as es

a = Image.new("RGBA", (64, 64), (10, 20, 30, 255))
b = Image.new("RGBA", (64, 64), (10, 20, 30, 255))
c = Image.new("RGBA", (64, 64), (10, 20, 30, 255))
c.putpixel((63, 63), (11, 20, 30, 255))
d = Image.new("RGBA", (64, 64), (10, 20, 30, 255))

unique_items, alias_map = es.deduplicate_named_images([("f1", a), ("f2", b), ("f3", c), ("f4", d)])
print(json.dumps({
    "uniqueKeys": [k for k, _ in unique_items],
    "aliasMap": alias_map,
}))
`);
    expect(res.uniqueKeys).toEqual(["f1", "f3"]);
    expect(res.aliasMap).toEqual({
      f1: "f1",
      f2: "f1",
      f3: "f3",
      f4: "f1"
    });
  });

  it("extracts only frame 0 at native 2160x1080 (packScale=1.0) for multi-frame terrain SWFs", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sef_terrain_test_"));
    try {
      const res = runPythonJson<{
        status: string;
        packScale: number;
        rootFrames: number;
        animKeys: string[];
        frameDims: [number, number][];
      }>(`
import json, struct, zlib
from pathlib import Path
import extract_sprites as es

class BitWriter:
    def __init__(self):
        self.bits = []
    def write_ub(self, val, n):
        for i in range(n - 1, -1, -1):
            self.bits.append((val >> i) & 1)
    def write_sb(self, val, n):
        if val < 0:
            val = (1 << n) + val
        self.write_ub(val, n)
    def align(self):
        while len(self.bits) & 7:
            self.bits.append(0)
    def to_bytes(self):
        self.align()
        out = bytearray()
        for i in range(0, len(self.bits), 8):
            b = 0
            for j in range(8):
                b = (b << 1) | self.bits[i + j]
            out.append(b)
        return bytes(out)

def sb_bits(vals):
    if not any(vals):
        return 1
    m = max(abs(v) for v in vals)
    n = m.bit_length() + 1
    return max(2, n)

def pack_rect(x0, y0, x1, y1):
    bw = BitWriter()
    vals = [x0 * 20, x1 * 20, y0 * 20, y1 * 20]
    nb = sb_bits(vals)
    bw.write_ub(nb, 5)
    for v in vals:
        bw.write_sb(v, nb)
    return bw.to_bytes()

def pack_matrix(sx=1.0, sy=1.0):
    bw = BitWriter()
    if sx != 1.0 or sy != 1.0:
        bw.write_ub(1, 1)
        svals = [int(round(sx * 65536)), int(round(sy * 65536))]
        nb = sb_bits(svals)
        bw.write_ub(nb, 5)
        for v in svals:
            bw.write_sb(v, nb)
    else:
        bw.write_ub(0, 1)
    bw.write_ub(0, 1)  # no rotate
    bw.write_ub(0, 5)  # 0 translate bits
    return bw.to_bytes()

def swf_tag(tt, payload):
    if len(payload) < 63:
        return struct.pack("<H", (tt << 6) | len(payload)) + payload
    return struct.pack("<HI", (tt << 6) | 0x3F, len(payload)) + payload

def make_bitmap_tag(cid, w, h, argb_pixel):
    raw = argb_pixel * (w * h)
    payload = struct.pack("<HBHH", cid, 5, w, h) + zlib.compress(raw, level=1)
    return swf_tag(36, payload)

def make_shape_tag(cid, w, h, bid):
    payload = (
        struct.pack("<H", cid)
        + pack_rect(0, 0, w, h)
        + b"\\x01\\x41"
        + struct.pack("<H", bid)
        + pack_matrix(20.0, 20.0)
    )
    return swf_tag(2, payload)

def place_obj2(depth, ch):
    return swf_tag(26, struct.pack("<BHH", 0x02, depth, ch))

sprite_body = (
    struct.pack("<HH", 10, 6)
    + place_obj2(1, 3)
    + swf_tag(1, b"")
    + place_obj2(2, 4)
    + swf_tag(1, b"")
    + swf_tag(1, b"") * 4
    + swf_tag(0, b"")
)

tags = b"".join([
    make_bitmap_tag(1, 2160, 1080, b"\\xff\\x22\\x88\\x33"),
    make_bitmap_tag(2, 1200, 655, b"\\xff\\xaa\\x55\\x11"),
    make_shape_tag(3, 2160, 1080, 1),
    make_shape_tag(4, 1200, 655, 2),
    swf_tag(39, sprite_body),
    swf_tag(76, struct.pack("<HH", 1, 10) + b"terrenodesierto\\x00"),
    swf_tag(0, b""),
])

body_hdr = pack_rect(0, 0, 2160, 1080) + struct.pack("<HH", 24 * 256, 1)
full_len = 8 + len(body_hdr) + len(tags)
swf_bytes = b"FWS" + struct.pack("<BI", 10, full_len) + body_hdr + tags

tmp = Path(${JSON.stringify(tmpDir)})
swf_path = tmp / "terrenodesierto.swf"
out_dir = tmp / "out"
out_dir.mkdir(parents=True, exist_ok=True)
swf_path.write_bytes(swf_bytes)

res = es.process_one_swf((str(swf_path), str(out_dir), True))
meta = json.loads((out_dir / "terrenodesierto.atlas.json").read_text(encoding="utf-8"))
print(json.dumps({
    "status": res["status"],
    "packScale": meta["packScale"],
    "rootFrames": meta["rootFrames"],
    "animKeys": sorted(meta["animations"].keys()),
    "frameDims": [[f["w"], f["h"]] for f in meta["frames"].values()],
}))
`);
      expect(res.status).toBe("ok");
      expect(res.packScale).toBe(1.0);
      expect(res.rootFrames).toBe(1);
      expect(res.animKeys).toEqual(["f1"]);
      expect(res.frameDims).toEqual([[2160, 1080]]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("expands past soft tiers to max_dim=4096 when 3072 would drop packScale below 0.42", () => {
    const res = runPythonJson<{
      atlasW: number;
      atlasH: number;
      packScale: number;
      cap3072Scale: number;
    }>(`
import json
from PIL import Image
import extract_sprites as es

items = [(f"h_{i}", Image.new("RGBA", (1200, 1200), (i * 8, 70, 180, 255))) for i in range(30)]
atlas, _rects, scale = es.shelf_pack(items, padding=2)
_, _, cap3072_scale = es.shelf_pack(items, padding=2, max_dim=3072, soft_tiers=())
print(json.dumps({
    "atlasW": atlas.width,
    "atlasH": atlas.height,
    "packScale": scale,
    "cap3072Scale": cap3072_scale,
}))
`);
    expect(Math.max(res.atlasW, res.atlasH)).toBeGreaterThan(3072);
    expect(Math.max(res.atlasW, res.atlasH)).toBeLessThanOrEqual(4096);
    expect(res.packScale).toBeGreaterThan(res.cap3072Scale);
  });
});
