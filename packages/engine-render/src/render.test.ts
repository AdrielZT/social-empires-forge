import { describe, expect, it, vi } from "vitest";
import { ImageSource, Rectangle, Text, Texture } from "pixi.js";
import {
  EXPANSION_SIZE_TILES,
  ISO_TILE_HEIGHT,
  ISO_TILE_WIDTH,
  MAP_SIZE_TILES,
  isPlayableExpansion,
  tileToScreen
} from "@sef/shared-types";
import {
  CameraController,
  IsoRenderer,
  computeAnimationFrameIndex,
  computeBuildingAnchor,
  computeTerrainTileFit,
  directionFrame,
  directionScaleX,
  getExpansionDiamond,
  getExpansionSignLabels,
  resolveBuildingAnimMode,
  resolveSpellAtlasFrames,
  type BuildingAnimMode,
  type LoadedSpriteAtlas,
  type RenderEntityData
} from "./index.js";

describe("@sef/engine-render — Animation Timing, 8D Mirrors, and Smooth Camera", () => {
  it("maps 8 canonical orientations to 5 SWF frames + horizontal mirrors", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(directionFrame)).toEqual([1, 2, 3, 4, 5, 2, 3, 4]);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(directionScaleX)).toEqual([1, 1, 1, 1, 1, -1, -1, -1]);
  });

  it("holds last frame on one-shot death/attack clips and scales walk speed with velocity", () => {
    // Dying (animState=3) with 10 frames @ 30fps must clamp at frame 9 after 1s (never loop!)
    expect(computeAnimationFrameIndex(3, 10, 0.0, 30)).toBe(0);
    expect(computeAnimationFrameIndex(3, 10, 1.0, 30)).toBe(9);
    expect(computeAnimationFrameIndex(3, 10, 5.0, 30)).toBe(9);

    // Walking (animState=1) loops and plays faster for vel=6 than vel=3
    const slowWalk = computeAnimationFrameIndex(1, 20, 0.2, 30, 3, false);
    const fastWalk = computeAnimationFrameIndex(1, 20, 0.2, 30, 6, false);
    expect(fastWalk).toBeGreaterThan(slowWalk);
  });

  it("converges smoothly on smoothCenterOnTile and smoothZoomAtScreenPoint, and computes minimap viewport quad", () => {
    const cam = new CameraController(1280, 720);
    cam.centerOnTile(50, 50);
    const targetPos = tileToScreen(62, 44);

    cam.smoothCenterOnTile(62, 44);
    for (let i = 0; i < 60; i++) cam.update(16.67);
    expect(cam.x).toBeCloseTo(targetPos.x, 0);
    expect(cam.y).toBeCloseTo(targetPos.y, 0);

    cam.smoothZoomAtScreenPoint(1.5, 640, 360);
    for (let i = 0; i < 60; i++) cam.update(16.67);
    expect(cam.zoom).toBeCloseTo(0.85 * 1.5, 2);

    const quad = cam.getViewportTileQuad();
    expect(quad).toHaveLength(4);
    expect(Number.isFinite(quad[0].tx)).toBe(true);
    expect(Number.isFinite(quad[2].ty)).toBe(true);
  });

  it("removes window keydown, keyup, and blur listeners on destroy() without leaking", () => {
    const activeListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const addEventListener = vi.fn((type: string, fn: EventListenerOrEventListenerObject) => {
      let set = activeListeners.get(type);
      if (!set) {
        set = new Set();
        activeListeners.set(type, set);
      }
      set.add(fn);
    });
    const removeEventListener = vi.fn((type: string, fn: EventListenerOrEventListenerObject) => {
      activeListeners.get(type)?.delete(fn);
    });

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { addEventListener, removeEventListener };

    try {
      const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
      const canvas = { addEventListener: vi.fn() } as unknown as HTMLCanvasElement;
      const renderer = new IsoRenderer(hostEl);

      (renderer as unknown as { bindInput: (c: HTMLCanvasElement) => void }).bindInput(canvas);

      expect(activeListeners.get("keydown")?.size).toBe(1);
      expect(activeListeners.get("keyup")?.size).toBe(1);
      expect(activeListeners.get("blur")?.size).toBe(1);

      renderer.destroy();

      expect(activeListeners.get("keydown")?.size).toBe(0);
      expect(activeListeners.get("keyup")?.size).toBe(0);
      expect(activeListeners.get("blur")?.size).toBe(0);
      expect(removeEventListener).toHaveBeenCalledTimes(3);

      // Idempotent on repeated destroy()
      renderer.destroy();
      expect(removeEventListener).toHaveBeenCalledTimes(3);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it("aligns expansion diamond geometry exactly with terrain sprites without vertical offset or seam overlap", () => {
    const d13 = getExpansionDiamond(2, 2);
    const d8 = getExpansionDiamond(2, 1);
    const d14 = getExpansionDiamond(3, 2);

    expect(d13.east.x - d13.west.x).toBe(EXPANSION_SIZE_TILES * ISO_TILE_WIDTH);
    expect(d13.south.y - d13.north.y).toBe(EXPANSION_SIZE_TILES * ISO_TILE_HEIGHT);

    // Terrain sprite south anchor at tile (59, 59) + half tile height must match diamond.south exactly
    const southTile = tileToScreen(59, 59);
    expect(d13.south.x).toBe(southTile.x);
    expect(d13.south.y).toBe(southTile.y + ISO_TILE_HEIGHT * 0.5);

    // Neighboring quadrants must meet edge-to-edge with zero gap or overflow
    expect(d8.west).toEqual(d13.north);
    expect(d8.south).toEqual(d13.east);
    expect(d14.north).toEqual(d13.east);
    expect(d14.west).toEqual(d13.south);
  });

  it("shows EN VENTA markers only for unowned central 3x3 plots and never fires both entity click and expansion click", () => {
    const canvasListeners = new Map<string, (ev: unknown) => void>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    };

    try {
      const onExpansionClick = vi.fn();
      const onTileClick = vi.fn();
      const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
      const canvas = {
        addEventListener: vi.fn((type: string, fn: (ev: unknown) => void) => {
          canvasListeners.set(type, fn);
        }),
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
        setPointerCapture: vi.fn(),
        hasPointerCapture: vi.fn(() => false),
        releasePointerCapture: vi.fn()
      } as unknown as HTMLCanvasElement;

      const renderer = new IsoRenderer(hostEl, { onExpansionClick, onTileClick });
      const internal = renderer as unknown as {
        buildTerrainSlots: () => void;
        bindInput: (c: HTMLCanvasElement) => void;
        expansionSignTargets: { expId: number; wx: number; wy: number }[];
        pickEntityAtWorld: (wx: number, wy: number) => RenderEntityData | null;
      };

      internal.buildTerrainSlots();
      renderer.setOwnedExpansions([13]);

      // All 8 central ring plots (including diagonal corners 7, 9, 17, 19) are offered; no outer border plots
      expect(internal.expansionSignTargets.map((t) => t.expId).sort((a, b) => a - b)).toEqual([
        7, 8, 9, 12, 14, 17, 18, 19
      ]);

      // Even after buying cross plots touching the outer border, outer border plots never appear
      renderer.setOwnedExpansions([13, 8, 12, 14, 18]);
      expect(internal.expansionSignTargets.map((t) => t.expId).sort((a, b) => a - b)).toEqual([
        7, 9, 17, 19
      ]);

      // Disabling purchase markers (e.g. battle/visit modes) clears all sign targets
      renderer.setOwnedExpansions([13], false);
      expect(internal.expansionSignTargets).toHaveLength(0);

      // Restore village markers and test unified click dispatch via bindInput
      renderer.setOwnedExpansions([13], true);
      internal.bindInput(canvas);

      const target8 = internal.expansionSignTargets.find((t) => t.expId === 8)!;
      const spSign = renderer.camera.worldToScreen(target8.wx, target8.wy);
      const fireClick = (clientX: number, clientY: number, button = 0) => {
        canvasListeners.get("pointerdown")?.({ clientX, clientY, button, pointerId: 1, shiftKey: false });
        canvasListeners.get("pointerup")?.({
          clientX,
          clientY,
          button,
          pointerId: 1,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false
        });
      };

      // 1. Left-click directly on signpost with no entity -> ONLY onExpansionClick(8)
      fireClick(spSign.x, spSign.y, 0);
      expect(onExpansionClick).toHaveBeenCalledTimes(1);
      expect(onExpansionClick).toHaveBeenCalledWith(8);
      expect(onTileClick).not.toHaveBeenCalled();

      // 2. Right-click on signpost -> ONLY onTileClick, never onExpansionClick
      fireClick(spSign.x, spSign.y, 2);
      expect(onExpansionClick).toHaveBeenCalledTimes(1);
      expect(onTileClick).toHaveBeenCalledTimes(1);

      // 3. Left-click on empty corner of buyable quadrant away from signpost -> ONLY onTileClick
      const spCorner = renderer.camera.worldToScreen(target8.wx + 300, target8.wy);
      fireClick(spCorner.x, spCorner.y, 0);
      expect(onExpansionClick).toHaveBeenCalledTimes(1);
      expect(onTileClick).toHaveBeenCalledTimes(2);

      // 4. Left-click on an entity overlapping the signpost -> ONLY onTileClick with entity, NEVER onExpansionClick
      const fakeEntity = { uid: 42, itemId: 26, name: "Town Hall", type: "b" } as RenderEntityData;
      internal.pickEntityAtWorld = () => fakeEntity;
      fireClick(spSign.x, spSign.y, 0);
      expect(onExpansionClick).toHaveBeenCalledTimes(1);
      expect(onTileClick).toHaveBeenCalledTimes(3);
      expect(onTileClick.mock.calls[2]![3]).toBe(fakeEntity);

      renderer.destroy();
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it("renders biome trees with fixed biome frames via entity or atlas animMode, while keeping true loop buildings animated", () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      visuals: Map<
        number,
        {
          data: RenderEntityData;
          atlas: LoadedSpriteAtlas | null;
          animElapsed: number;
          lastFrameKey: string;
        }
      >;
      updateSpriteAnimation: (vis: unknown, dtSec: number) => void;
    };

    const makeAtlas = (id: string, animMode?: BuildingAnimMode): LoadedSpriteAtlas => {
      const frameKeys = ["k0", "k1", "k2", "k3", "k4", "k5"];
      const frames: LoadedSpriteAtlas["meta"]["frames"] = {};
      const textures = new Map<string, { texture: Texture; rect: LoadedSpriteAtlas["meta"]["frames"][string] }>();
      for (const fk of frameKeys) {
        const rect = { x: 0, y: 0, w: 108, h: 120, anchorX: 0, anchorY: 0 };
        frames[fk] = rect;
        textures.set(fk, { texture: Texture.EMPTY, rect });
      }
      return {
        id,
        meta: {
          id,
          fps: 24,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: 256,
          atlasHeight: 256,
          rootFrames: 1,
          ...(animMode !== undefined ? { animMode } : {}),
          frames,
          animations: { f1: { frames: frameKeys, loop: true } }
        },
        source: Texture.EMPTY.source,
        textures,
        lastUsedAt: 0
      };
    };

    const baseEntity = (overrides: Partial<RenderEntityData>): RenderEntityData => ({
      uid: 1,
      itemId: 19,
      imgName: "arbol1",
      name: "Tree",
      type: "b",
      tx: 50,
      ty: 50,
      width: 1,
      height: 1,
      orientation: 0,
      animState: 0,
      hp: 100,
      maxHp: 100,
      flying: false,
      biomeIndex: 2,
      ...overrides
    });

    const treeEntity = baseEntity({ uid: 101, itemId: 19, imgName: "arbol1", animMode: "tree", biomeIndex: 2 });
    const sharedDecoTree = baseEntity({
      uid: 102,
      itemId: 1208,
      imgName: "arbol1",
      biomeIndex: 3
    });
    const animatedTreeDeco = baseEntity({
      uid: 103,
      itemId: 438,
      imgName: "arbolvidaelfo",
      name: "Elf Life Tree",
      biomeIndex: 0
    });

    renderer.setEntities([treeEntity, sharedDecoTree, animatedTreeDeco]);

    // Entity animMode="tree" takes precedence even if an atlas carried animMode="loop"
    const treeVis = internal.visuals.get(101)!;
    treeVis.atlas = makeAtlas("arbol1", "loop");
    for (let i = 0; i < 6; i++) {
      internal.updateSpriteAnimation(treeVis, 0.25);
      expect(treeVis.lastFrameKey).toBe("k2:1:1.00");
    }
    treeVis.data = { ...treeVis.data, biomeIndex: 0 };
    internal.updateSpriteAnimation(treeVis, 0.25);
    expect(treeVis.lastFrameKey).toBe("k0:1:1.00");

    // Shared decorative tree with no entity animMode obeys atlas.meta.animMode="tree" (no hardcoded sprite names)
    const sharedVis = internal.visuals.get(102)!;
    sharedVis.atlas = makeAtlas("arbol1", "tree");
    for (let i = 0; i < 6; i++) {
      internal.updateSpriteAnimation(sharedVis, 0.25);
      expect(sharedVis.lastFrameKey).toBe("k3:1:1.00");
    }

    const animVis = internal.visuals.get(103)!;
    animVis.atlas = makeAtlas("arbolvidaelfo", "loop");
    animVis.animElapsed = 0;
    internal.updateSpriteAnimation(animVis, 0);
    expect(animVis.lastFrameKey).toBe("k0:1:1.00");
    internal.updateSpriteAnimation(animVis, 0.1);
    expect(animVis.lastFrameKey).toBe("k2:1:1.00");
    internal.updateSpriteAnimation(animVis, 0.1);
    expect(animVis.lastFrameKey).toBe("k4:1:1.00");

    renderer.destroy();
  });

  it("compensates packScale in updateSpriteAnimation for units and buildings", () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      visuals: Map<
        number,
        {
          data: RenderEntityData;
          atlas: LoadedSpriteAtlas | null;
          lastFrameKey: string;
          animElapsed: number;
          spriteTopOffset: number;
          sprite: { scale: { x: number; y: number } };
        }
      >;
      updateSpriteAnimation: (vis: unknown, dt: number) => void;
    };

    const makeScaledAtlas = (id: string, packScale?: number): LoadedSpriteAtlas => {
      const rect = { x: 0, y: 0, w: 120, h: 160, anchorX: 60, anchorY: 140 };
      const textures = new Map<string, { texture: Texture; rect: typeof rect }>([
        ["k0", { texture: Texture.EMPTY, rect }]
      ]);
      return {
        id,
        meta: {
          id,
          fps: 24,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: 256,
          atlasHeight: 256,
          rootFrames: 1,
          animMode: "loop",
          ...(packScale !== undefined ? { packScale } : {}),
          frames: { k0: rect },
          animations: { f1: { frames: ["k0"], loop: true } }
        },
        source: Texture.EMPTY.source,
        textures,
        lastUsedAt: 0
      };
    };

    const unitDownscaled: RenderEntityData = {
      uid: 201,
      itemId: 745,
      imgName: "745_godzilla",
      name: "Godzilla",
      type: "u",
      tx: 50,
      ty: 50,
      width: 1,
      height: 1,
      orientation: 1,
      animState: 0,
      hp: 1000,
      maxHp: 1000,
      flying: false
    };
    const unitScaledMirrored: RenderEntityData = {
      ...unitDownscaled,
      uid: 202,
      orientation: 6,
      scale: 1.2
    };
    const unitDefaultScale: RenderEntityData = {
      ...unitDownscaled,
      uid: 203,
      itemId: 10,
      imgName: "aldeanohombre"
    };
    const buildingDownscaled: RenderEntityData = {
      ...unitDownscaled,
      uid: 204,
      itemId: 1394,
      imgName: "1394_temple_invocation_bahamut_supreme",
      type: "b",
      orientation: 0,
      width: 3,
      height: 3
    };

    renderer.setEntities([unitDownscaled, unitScaledMirrored, unitDefaultScale, buildingDownscaled]);

    const vis1 = internal.visuals.get(201)!;
    vis1.atlas = makeScaledAtlas("745_godzilla", 0.25);
    internal.updateSpriteAnimation(vis1, 0);
    expect(vis1.sprite.scale.x).toBeCloseTo(4, 5);
    expect(vis1.sprite.scale.y).toBeCloseTo(4, 5);
    expect(vis1.spriteTopOffset).toBe(360);

    const vis2 = internal.visuals.get(202)!;
    vis2.atlas = makeScaledAtlas("745_godzilla", 0.5);
    internal.updateSpriteAnimation(vis2, 0);
    expect(vis2.sprite.scale.x).toBeCloseTo(-2.4, 5);
    expect(vis2.sprite.scale.y).toBeCloseTo(2.4, 5);

    const vis3 = internal.visuals.get(203)!;
    vis3.atlas = makeScaledAtlas("aldeanohombre");
    internal.updateSpriteAnimation(vis3, 0);
    expect(vis3.sprite.scale.x).toBeCloseTo(1, 5);
    expect(vis3.sprite.scale.y).toBeCloseTo(1, 5);

    const vis4 = internal.visuals.get(204)!;
    vis4.atlas = makeScaledAtlas("1394_temple_invocation_bahamut_supreme", 0.5);
    internal.updateSpriteAnimation(vis4, 0);
    expect(vis4.sprite.scale.x).toBeCloseTo(2, 5);
    expect(vis4.sprite.scale.y).toBeCloseTo(2, 5);

    renderer.destroy();
  });

  it("extracts ordered frames from root-timeline and multi-phase magic atlases without duplicating phases", () => {
    const makeMetaAtlas = (
      id: string,
      animations: LoadedSpriteAtlas["meta"]["animations"]
    ): LoadedSpriteAtlas => {
      const frames: LoadedSpriteAtlas["meta"]["frames"] = {};
      const textures = new Map<string, { texture: Texture; rect: LoadedSpriteAtlas["meta"]["frames"][string] }>();
      for (const anim of Object.values(animations)) {
        for (const fk of anim.frames) {
          if (!frames[fk]) {
            const rect = { x: 0, y: 0, w: 64, h: 64, anchorX: 32, anchorY: 32 };
            frames[fk] = rect;
            textures.set(fk, { texture: Texture.EMPTY, rect });
          }
        }
      }
      return {
        id,
        meta: {
          id,
          fps: 24,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: 256,
          atlasHeight: 256,
          rootFrames: Object.keys(animations).length,
          frames,
          animations
        },
        source: Texture.EMPTY.source,
        textures,
        lastUsedAt: 0
      };
    };

    const rootTimelineAtlas = makeMetaAtlas("magic_fire", {
      f10: { frames: ["k10"], loop: true },
      f2: { frames: ["k2"], loop: true },
      f1: { frames: ["k1"], loop: true },
      f3: { frames: ["k3"], loop: true }
    });
    expect(resolveSpellAtlasFrames(rootTimelineAtlas)).toEqual(["k1", "k2", "k3", "k10"]);

    const multiPhaseAtlas = makeMetaAtlas("magic_black_hole", {
      f1: { frames: ["p1", "p2", "p3"], loop: true },
      f2: { frames: ["p1", "p2", "p3"], loop: true },
      f3: { frames: ["p1", "p2", "p3"], loop: true },
      f4: { frames: ["p1", "p2", "p3", "p1"], loop: true },
      f5: { frames: ["v1", "v2", "v3", "v4"], loop: true },
      f6: { frames: ["v1", "v2", "v3", "v4"], loop: true }
    });
    expect(resolveSpellAtlasFrames(multiPhaseAtlas)).toEqual(["p1", "p2", "p3", "v1", "v2", "v3", "v4"]);
  });

  it("plays cached spell sprite VFX with packScale/anchor, falls back when missing, and animates spellPreview marquee", async () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      vfxLayer: { children: unknown[] };
      spellEffects: {
        sprite: {
          visible: boolean;
          scale: { x: number; y: number };
          anchor: { x: number; y: number };
        } | null;
        lastFrameIdx: number;
      }[];
      spellPreviewSprite: { visible: boolean };
      spellPreviewLastFrameIdx: number;
      updateVfx: (dtMs: number) => void;
      drawHoverOverlay: (tx: number, ty: number) => void;
    };
    const cache = (renderer.atlasLoader as unknown as { cache: Map<string, LoadedSpriteAtlas> }).cache;

    const makeMagicAtlas = (
      id: string,
      frameRects: Record<string, { w: number; h: number; anchorX: number; anchorY: number }>,
      fps = 24,
      packScale?: number
    ): LoadedSpriteAtlas => {
      const keys = Object.keys(frameRects);
      const frames: LoadedSpriteAtlas["meta"]["frames"] = {};
      const animations: LoadedSpriteAtlas["meta"]["animations"] = {};
      const textures = new Map<string, { texture: Texture; rect: LoadedSpriteAtlas["meta"]["frames"][string] }>();
      keys.forEach((fk, idx) => {
        const r = { x: 0, y: 0, ...frameRects[fk]! };
        frames[fk] = r;
        animations[`f${idx + 1}`] = { frames: [fk], loop: true };
        textures.set(fk, { texture: Texture.EMPTY, rect: r });
      });
      return {
        id,
        meta: {
          id,
          fps,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: 512,
          atlasHeight: 512,
          rootFrames: keys.length,
          ...(packScale !== undefined ? { packScale } : {}),
          frames,
          animations
        },
        source: Texture.EMPTY.source,
        textures,
        lastUsedAt: 0
      };
    };

    // Case A: cached spell sprite with packScale=0.5 and anchorY > h (like magic_fire falling from above)
    cache.set(
      "magic_fire",
      makeMagicAtlas(
        "magic_fire",
        {
          k0: { w: 65, h: 134, anchorX: 27, anchorY: 318 },
          k1: { w: 80, h: 134, anchorX: 34, anchorY: 246 }
        },
        24,
        0.5
      )
    );
    renderer.spawnSpellBurst(50, 50, 5.5, 0xff5722, "magic_fire");
    expect(internal.spellEffects).toHaveLength(1);
    const fx = internal.spellEffects[0]!;
    expect(fx.sprite).not.toBeNull();
    expect(fx.sprite!.visible).toBe(true);
    expect(fx.sprite!.scale.x).toBeCloseTo(2, 5);
    expect(fx.sprite!.anchor.x).toBeCloseTo(27 / 65, 5);
    expect(fx.sprite!.anchor.y).toBeCloseTo(318 / 134, 5);
    expect(fx.sprite!.anchor.y).toBeGreaterThan(1);
    expect(fx.lastFrameIdx).toBe(0);

    internal.updateVfx(50);
    expect(fx.lastFrameIdx).toBe(1);

    internal.updateVfx(800);
    expect(internal.spellEffects).toHaveLength(0);
    expect(internal.vfxLayer.children).toHaveLength(0);

    // Case B: missing spell atlas falls back cleanly to procedural ring without errors
    const loadSpy = vi.spyOn(renderer.atlasLoader, "load").mockResolvedValue(null);
    renderer.spawnSpellBurst(52, 48, 5.5, 0x38bdf8, "magic_missing");
    await Promise.resolve();
    expect(loadSpy).toHaveBeenCalledWith("magic_missing");
    expect(internal.spellEffects).toHaveLength(1);
    expect(internal.spellEffects[0]!.sprite!.visible).toBe(false);
    internal.updateVfx(200);
    expect(internal.spellEffects).toHaveLength(1);
    internal.updateVfx(600);
    expect(internal.spellEffects).toHaveLength(0);

    // Case C: spellPreview marquee (magic_cast_marquee) animates and hides on clear
    cache.set(
      "magic_cast_marquee",
      makeMagicAtlas(
        "magic_cast_marquee",
        {
          m0: { w: 200, h: 100, anchorX: 100, anchorY: 88 },
          m1: { w: 200, h: 100, anchorX: 100, anchorY: 88 },
          m2: { w: 200, h: 100, anchorX: 100, anchorY: 88 }
        },
        20,
        0.5
      )
    );
    renderer.setSpellPreview({ magicId: 2, radiusTiles: 5.5, color: 0xff5722 });
    internal.drawHoverOverlay(50, 50);
    expect(internal.spellPreviewSprite.visible).toBe(true);
    expect(internal.spellPreviewLastFrameIdx).toBe(0);

    internal.updateVfx(60);
    expect(internal.spellPreviewLastFrameIdx).toBe(1);

    renderer.setSpellPreview(null);
    expect(internal.spellPreviewSprite.visible).toBe(false);

    renderer.destroy();
  });

  it("renders dizzy and burning status overlays and tint priorities in updateStatusOverlays", () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      visuals: Map<
        number,
        {
          sprite: { tint: number };
          statusOverlay: { visible: boolean };
        }
      >;
    };

    const baseUnit: RenderEntityData = {
      uid: 301,
      itemId: 508,
      imgName: "arquero",
      name: "Archer",
      type: "u",
      tx: 50,
      ty: 50,
      width: 1,
      height: 1,
      orientation: 1,
      animState: 0,
      hp: 100,
      maxHp: 100,
      flying: false
    };

    renderer.setEntities([baseUnit]);
    const vis = internal.visuals.get(301)!;
    expect(vis.sprite.tint).toBe(0xffffff);
    expect(vis.statusOverlay.visible).toBe(false);

    renderer.setEntities([{ ...baseUnit, burning: true }]);
    expect(vis.sprite.tint).toBe(0xff8a4c);
    expect(vis.statusOverlay.visible).toBe(true);

    renderer.setEntities([{ ...baseUnit, dizzy: true, burning: false }]);
    expect(vis.sprite.tint).toBe(0xfde68a);
    expect(vis.statusOverlay.visible).toBe(true);

    renderer.setEntities([{ ...baseUnit, frozen: true, burning: true, dizzy: true }]);
    expect(vis.sprite.tint).toBe(0x7dd3fc);
    expect(vis.statusOverlay.visible).toBe(true);

    renderer.setEntities([{ ...baseUnit, frozen: false, burning: false, dizzy: false }]);
    expect(vis.sprite.tint).toBe(0xffffff);
    expect(vis.statusOverlay.visible).toBe(false);

    renderer.destroy();
  });

  it("resolves building animMode with precedence data.animMode > atlas.animMode > buildingVisualState=loop", () => {
    expect(resolveBuildingAnimMode({}, undefined)).toBeUndefined();
    expect(resolveBuildingAnimMode({ buildingVisualState: "idle" }, undefined)).toBeUndefined();
    expect(resolveBuildingAnimMode({ buildingVisualState: "loop" }, undefined)).toBe("loop");
    expect(resolveBuildingAnimMode({ buildingVisualState: "loop" }, "tree")).toBe("tree");
    expect(resolveBuildingAnimMode({ animMode: "farm", buildingVisualState: "loop" }, "loop")).toBe("farm");
    expect(resolveBuildingAnimMode({ animMode: "static", buildingVisualState: "loop" }, "loop")).toBe("static");
  });

  it("drives 45-frame farm timeline via entity animMode (thematic farms without atlas tag) or atlas animMode", () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      visuals: Map<
        number,
        {
          data: RenderEntityData;
          atlas: LoadedSpriteAtlas | null;
          animElapsed: number;
          lastFrameKey: string;
        }
      >;
      updateSpriteAnimation: (vis: unknown, dtSec: number) => void;
    };

    const makeFarmAtlas = (id: string, animMode?: BuildingAnimMode): LoadedSpriteAtlas => {
      const frameKeys = Array.from({ length: 45 }, (_, i) => `k${i}`);
      const frames: LoadedSpriteAtlas["meta"]["frames"] = {};
      const textures = new Map<string, { texture: Texture; rect: LoadedSpriteAtlas["meta"]["frames"][string] }>();
      for (const fk of frameKeys) {
        const rect = { x: 0, y: 0, w: 108, h: 80, anchorX: 54, anchorY: 60 };
        frames[fk] = rect;
        textures.set(fk, { texture: Texture.EMPTY, rect });
      }
      return {
        id,
        meta: {
          id,
          fps: 24,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: 512,
          atlasHeight: 512,
          rootFrames: 1,
          ...(animMode !== undefined ? { animMode } : {}),
          frames,
          animations: { f1: { frames: frameKeys, loop: true } }
        },
        source: Texture.EMPTY.source,
        textures,
        lastUsedAt: 0
      };
    };

    const thematicFarm: RenderEntityData = {
      uid: 401,
      itemId: 1220,
      imgName: "1220_angelfarm",
      name: "Celestial Field",
      type: "b",
      tx: 50,
      ty: 50,
      width: 3,
      height: 3,
      orientation: 0,
      animState: 0,
      animMode: "farm",
      groundLayer: true,
      buildingVisualState: "idle",
      hp: 200,
      maxHp: 200,
      flying: false
    };
    const taggedFarm: RenderEntityData = {
      ...thematicFarm,
      uid: 402,
      itemId: 10,
      imgName: "granja3",
      name: "Farm Land",
      animMode: undefined,
      buildingVisualState: "ready_female"
    };

    renderer.setEntities([thematicFarm, taggedFarm]);

    const visThematic = internal.visuals.get(401)!;
    visThematic.atlas = makeFarmAtlas("1220_angelfarm"); // No atlas animMode in v5
    internal.updateSpriteAnimation(visThematic, 0);
    expect(visThematic.lastFrameKey).toBe("k0:1:1.00");

    visThematic.data = { ...visThematic.data, buildingVisualState: "working_male" };
    visThematic.animElapsed = 0;
    internal.updateSpriteAnimation(visThematic, 0.25);
    const maleIdx = Number(visThematic.lastFrameKey.split(":")[0]!.slice(1));
    expect(maleIdx).toBeGreaterThanOrEqual(1);
    expect(maleIdx).toBeLessThanOrEqual(20);

    visThematic.data = { ...visThematic.data, buildingVisualState: "working_female" };
    visThematic.animElapsed = 0;
    internal.updateSpriteAnimation(visThematic, 0.25);
    const femaleIdx = Number(visThematic.lastFrameKey.split(":")[0]!.slice(1));
    expect(femaleIdx).toBeGreaterThanOrEqual(21);
    expect(femaleIdx).toBeLessThanOrEqual(42);

    visThematic.data = { ...visThematic.data, buildingVisualState: "ready_male" };
    internal.updateSpriteAnimation(visThematic, 0);
    expect(visThematic.lastFrameKey).toBe("k43:1:1.00");

    visThematic.data = { ...visThematic.data, buildingVisualState: "ready_female" };
    internal.updateSpriteAnimation(visThematic, 0);
    expect(visThematic.lastFrameKey).toBe("k44:1:1.00");

    const visTagged = internal.visuals.get(402)!;
    visTagged.atlas = makeFarmAtlas("granja3", "farm");
    internal.updateSpriteAnimation(visTagged, 0);
    expect(visTagged.lastFrameKey).toBe("k44:1:1.00");

    renderer.destroy();
  });

  it("applies -20000 groundLayer zIndex offset to farms and groundLayer buildings (including on async atlas load)", async () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    renderer.camera.centerOnTile(50, 50);

    const internal = renderer as unknown as {
      visuals: Map<number, { container: { zIndex: number } }>;
      onRenderFrame: () => void;
    };

    const makeSimpleAtlas = (id: string, animMode?: BuildingAnimMode): LoadedSpriteAtlas => {
      const rect = { x: 0, y: 0, w: 108, h: 80, anchorX: 54, anchorY: 60 };
      return {
        id,
        meta: {
          id,
          fps: 24,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: 128,
          atlasHeight: 128,
          rootFrames: 1,
          ...(animMode !== undefined ? { animMode } : {}),
          frames: { k0: rect },
          animations: { f1: { frames: ["k0"], loop: true } }
        },
        source: Texture.EMPTY.source,
        textures: new Map([["k0", { texture: Texture.EMPTY, rect }]]),
        lastUsedAt: 0
      };
    };

    const unit: RenderEntityData = {
      uid: 501,
      itemId: 508,
      imgName: "arquero",
      name: "Archer",
      type: "u",
      tx: 50,
      ty: 50,
      width: 1,
      height: 1,
      orientation: 1,
      animState: 0,
      hp: 100,
      maxHp: 100,
      flying: false
    };
    const normalBuilding: RenderEntityData = {
      ...unit,
      uid: 502,
      itemId: 26,
      imgName: "ayuntamiento",
      name: "Town Hall",
      type: "b",
      orientation: 0
    };
    const groundFarm: RenderEntityData = {
      ...normalBuilding,
      uid: 503,
      itemId: 1220,
      imgName: "1220_angelfarm",
      name: "Celestial Field",
      animMode: "farm",
      groundLayer: true
    };
    const asyncAtlasFarm: RenderEntityData = {
      ...normalBuilding,
      uid: 504,
      itemId: 10,
      imgName: "granja3_async",
      name: "Async Farm"
    };

    const loadSpy = vi
      .spyOn(renderer.atlasLoader, "load")
      .mockImplementation(async (id) => (id === "granja3_async" ? makeSimpleAtlas(id, "farm") : null));

    renderer.setEntities([unit, normalBuilding, groundFarm, asyncAtlasFarm]);

    const unitZ = internal.visuals.get(501)!.container.zIndex;
    const normalZ = internal.visuals.get(502)!.container.zIndex;
    const farmZ = internal.visuals.get(503)!.container.zIndex;
    const asyncFarmVis = internal.visuals.get(504)!;

    expect(normalZ).toBeGreaterThan(0);
    expect(farmZ).toBeLessThan(unitZ);
    expect(normalZ - farmZ).toBeCloseTo(20000, 5);
    expect(asyncFarmVis.container.zIndex).toBe(normalZ);

    // Trigger atlas loading in onRenderFrame and confirm zIndex updates once farm atlas resolves
    internal.onRenderFrame();
    await Promise.resolve();
    await Promise.resolve();
    expect(loadSpy).toHaveBeenCalledWith("granja3_async");
    expect(asyncFarmVis.container.zIndex).toBeLessThan(unitZ);
    expect(normalZ - asyncFarmVis.container.zIndex).toBeCloseTo(20000, 5);

    renderer.destroy();
  });

  it("selects ranch frames by clamped garrisonCount via entity or atlas animMode", () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      visuals: Map<
        number,
        {
          data: RenderEntityData;
          atlas: LoadedSpriteAtlas | null;
          lastFrameKey: string;
        }
      >;
      updateSpriteAnimation: (vis: unknown, dtSec: number) => void;
    };

    const makeRanchAtlas = (id: string, animMode?: BuildingAnimMode): LoadedSpriteAtlas => {
      const frameKeys = ["r0", "r1", "r2", "r3"];
      const frames: LoadedSpriteAtlas["meta"]["frames"] = {};
      const textures = new Map<string, { texture: Texture; rect: LoadedSpriteAtlas["meta"]["frames"][string] }>();
      for (const fk of frameKeys) {
        const rect = { x: 0, y: 0, w: 120, h: 100, anchorX: 60, anchorY: 80 };
        frames[fk] = rect;
        textures.set(fk, { texture: Texture.EMPTY, rect });
      }
      return {
        id,
        meta: {
          id,
          fps: 24,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: 256,
          atlasHeight: 256,
          rootFrames: 1,
          ...(animMode !== undefined ? { animMode } : {}),
          frames,
          animations: { f1: { frames: frameKeys, loop: true } }
        },
        source: Texture.EMPTY.source,
        textures,
        lastUsedAt: 0
      };
    };

    const ranchViaEntity: RenderEntityData = {
      uid: 601,
      itemId: 226,
      imgName: "picaderoanimal",
      name: "Nursery",
      type: "b",
      tx: 50,
      ty: 50,
      width: 3,
      height: 3,
      orientation: 0,
      animState: 0,
      animMode: "ranch",
      garrisonCount: 2,
      hp: 200,
      maxHp: 200,
      flying: false
    };
    const ranchViaAtlas: RenderEntityData = {
      ...ranchViaEntity,
      uid: 602,
      itemId: 11,
      imgName: "rancho1_1",
      name: "Sheep Ranch I",
      animMode: undefined,
      garrisonCount: 99
    };

    renderer.setEntities([ranchViaEntity, ranchViaAtlas]);

    const vis1 = internal.visuals.get(601)!;
    vis1.atlas = makeRanchAtlas("picaderoanimal");
    internal.updateSpriteAnimation(vis1, 0);
    expect(vis1.lastFrameKey).toBe("r2:1:1.00");

    vis1.data = { ...vis1.data, garrisonCount: -3 };
    internal.updateSpriteAnimation(vis1, 0);
    expect(vis1.lastFrameKey).toBe("r0:1:1.00");

    const vis2 = internal.visuals.get(602)!;
    vis2.atlas = makeRanchAtlas("rancho1_1", "ranch");
    internal.updateSpriteAnimation(vis2, 0);
    expect(vis2.lastFrameKey).toBe("r3:1:1.00");

    renderer.destroy();
  });

  it("renders static buildings with damage-stage frames and lets entity animMode=static suppress atlas loop", () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      visuals: Map<
        number,
        {
          data: RenderEntityData;
          atlas: LoadedSpriteAtlas | null;
          animElapsed: number;
          lastFrameKey: string;
        }
      >;
      updateSpriteAnimation: (vis: unknown, dtSec: number) => void;
    };

    const frameKeys = ["d0", "d1", "d2", "d3"];
    const frames: LoadedSpriteAtlas["meta"]["frames"] = {};
    const textures = new Map<string, { texture: Texture; rect: LoadedSpriteAtlas["meta"]["frames"][string] }>();
    for (const fk of frameKeys) {
      const rect = { x: 0, y: 0, w: 100, h: 100, anchorX: 50, anchorY: 80 };
      frames[fk] = rect;
      textures.set(fk, { texture: Texture.EMPTY, rect });
    }
    const loopAtlas: LoadedSpriteAtlas = {
      id: "torre1",
      meta: {
        id: "torre1",
        fps: 24,
        atlasImage: "sprites/torre1.webp",
        atlasWidth: 256,
        atlasHeight: 256,
        rootFrames: 1,
        animMode: "loop",
        frames,
        animations: { f1: { frames: frameKeys, loop: true } }
      },
      source: Texture.EMPTY.source,
      textures,
      lastUsedAt: 0
    };

    const staticBuilding: RenderEntityData = {
      uid: 701,
      itemId: 30,
      imgName: "torre1",
      name: "Tower",
      type: "b",
      tx: 50,
      ty: 50,
      width: 2,
      height: 2,
      orientation: 0,
      animState: 0,
      animMode: "static",
      hp: 100,
      maxHp: 100,
      flying: false
    };

    renderer.setEntities([staticBuilding]);
    const vis = internal.visuals.get(701)!;
    vis.atlas = loopAtlas;

    // Healthy static building stays on frame 0 even across time steps (suppresses atlas animMode="loop")
    internal.updateSpriteAnimation(vis, 0.15);
    expect(vis.lastFrameKey).toBe("d0:1:1.00");
    internal.updateSpriteAnimation(vis, 0.25);
    expect(vis.lastFrameKey).toBe("d0:1:1.00");

    // Damaged static building selects frame proportional to (1 - hp / maxHp)
    vis.data = { ...vis.data, hp: 50 };
    internal.updateSpriteAnimation(vis, 0.1);
    expect(vis.lastFrameKey).toBe("d2:1:1.00");

    vis.data = { ...vis.data, hp: 5 };
    internal.updateSpriteAnimation(vis, 0.1);
    expect(vis.lastFrameKey).toBe("d3:1:1.00");

    renderer.destroy();
  });

  it("classifies 2:1 expansion terrains vs non-2:1 landmarks in computeTerrainTileFit without aspect distortion", () => {
    const slotW = EXPANSION_SIZE_TILES * ISO_TILE_WIDTH;
    const slotH = EXPANSION_SIZE_TILES * ISO_TILE_HEIGHT;

    const fullNative = computeTerrainTileFit(2160, 1080, 1.0, slotW, slotH);
    expect(fullNative.isFullTerrainTile).toBe(true);
    expect(fullNative.renderWidth).toBe(2160);
    expect(fullNative.renderHeight).toBe(1080);
    expect(fullNative.uniformScale).toBe(1);

    const fullHalf = computeTerrainTileFit(1080, 540, 0.5, slotW, slotH);
    expect(fullHalf.isFullTerrainTile).toBe(true);
    expect(fullHalf.renderWidth).toBe(2160);
    expect(fullHalf.renderHeight).toBe(1080);
    expect(fullHalf.uniformScale).toBe(2);

    const bossIsland = computeTerrainTileFit(433, 304, 1.0, slotW, slotH);
    expect(bossIsland.isFullTerrainTile).toBe(false);
    expect(bossIsland.uniformScale).toBe(1);
    expect(bossIsland.renderWidth).toBe(433);
    expect(bossIsland.renderHeight).toBe(304);
    expect(bossIsland.renderWidth / bossIsland.renderHeight).toBeCloseTo(433 / 304, 6);

    const oversizedLandmark = computeTerrainTileFit(1600, 1200, 1.0, slotW, slotH);
    expect(oversizedLandmark.isFullTerrainTile).toBe(false);
    expect(oversizedLandmark.uniformScale).toBeCloseTo(1080 / 1200, 6);
    expect(oversizedLandmark.renderWidth).toBeCloseTo(1440, 4);
    expect(oversizedLandmark.renderHeight).toBeCloseTo(1080, 4);
  });

  it("renders islandbigboss3 without distortion over mineral/sea base, supports fallback, and guards async biome races", async () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      buildTerrainSlots: () => void;
      terrainSprites: {
        expId: number;
        sprite: {
          texture: Texture;
          anchor: { x: number; y: number };
          scale: { x: number; y: number };
          width: number;
          height: number;
          visible: boolean;
        };
      }[];
      terrainDecorSprites: {
        expId: number;
        sprite: {
          texture: Texture;
          anchor: { x: number; y: number };
          scale: { x: number; y: number };
          visible: boolean;
        };
      }[];
      onRenderFrame: () => void;
    };

    const makeTerrainAtlas = (id: string, w: number, h: number, packScale = 1): LoadedSpriteAtlas => {
      const source = new ImageSource({ width: Math.max(1, w), height: Math.max(1, h) });
      const texture = new Texture({ source, frame: new Rectangle(0, 0, w, h) });
      const rect = { x: 0, y: 0, w, h, anchorX: 0, anchorY: 0 };
      return {
        id,
        meta: {
          id,
          fps: 24,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: w,
          atlasHeight: h,
          rootFrames: 1,
          packScale,
          frames: { k0: rect },
          animations: { f1: { frames: ["k0"], loop: true } }
        },
        source,
        textures: new Map([["k0", { texture, rect }]]),
        lastUsedAt: 0
      };
    };

    const bossAtlas = makeTerrainAtlas("islandbigboss3", 433, 304, 1.0);
    const mineralAtlas = makeTerrainAtlas("terrenomineral", 2160, 1080, 1.0);
    const seaAtlas = makeTerrainAtlas("terrenomar2", 2160, 1080, 1.0);
    const grassAtlas = makeTerrainAtlas("terreno", 2160, 1080, 1.0);

    const atlasMap = new Map<string, LoadedSpriteAtlas>([
      ["islandbigboss3", bossAtlas],
      ["terrenomineral", mineralAtlas],
      ["terrenomar2", seaAtlas],
      ["terreno", grassAtlas]
    ]);

    const loadSpy = vi
      .spyOn(renderer.atlasLoader, "load")
      .mockImplementation(async (id) => atlasMap.get(id) ?? null);

    internal.buildTerrainSlots();
    await renderer.setBiome("islandbigboss3");

    const mineralTex = mineralAtlas.textures.get("k0")!.texture;
    const seaTex = seaAtlas.textures.get("k0")!.texture;
    const bossTex = bossAtlas.textures.get("k0")!.texture;
    const grassTex = grassAtlas.textures.get("k0")!.texture;

    expect(internal.terrainSprites).toHaveLength(25);
    for (const slot of internal.terrainSprites) {
      if (isPlayableExpansion(slot.expId)) {
        expect(slot.sprite.texture).toBe(mineralTex);
      } else {
        expect(slot.sprite.texture).toBe(seaTex);
      }
      expect(slot.sprite.width).toBe(2160);
      expect(slot.sprite.height).toBe(1080);
      expect(slot.sprite.anchor.x).toBe(0.5);
      expect(slot.sprite.anchor.y).toBe(1.0);
    }

    expect(internal.terrainDecorSprites.map((d) => d.expId)).toEqual([3, 11, 15, 23]);
    for (const decor of internal.terrainDecorSprites) {
      expect(decor.sprite.texture).toBe(bossTex);
      expect(decor.sprite.anchor.x).toBe(0.5);
      expect(decor.sprite.anchor.y).toBe(0.5);
      expect(decor.sprite.scale.x).toBe(1);
      expect(decor.sprite.scale.y).toBe(1);
    }

    // Switching back to a full 2:1 terrain clears decorative landmarks and restores all 25 slots
    await renderer.setBiome("terreno");
    expect(internal.terrainDecorSprites).toHaveLength(0);
    for (const slot of internal.terrainSprites) {
      expect(slot.sprite.texture).toBe(grassTex);
      expect(slot.sprite.width).toBe(2160);
      expect(slot.sprite.height).toBe(1080);
    }

    // Isolated fallback without any 2:1 ground atlas renders centered at native aspect (never stretched 2160x1080)
    loadSpy.mockImplementation(async (id) => (id === "islandbigboss3" ? bossAtlas : null));
    await renderer.setBiome("islandbigboss3");
    expect(internal.terrainDecorSprites).toHaveLength(0);
    for (const slot of internal.terrainSprites) {
      expect(slot.sprite.texture).toBe(bossTex);
      expect(slot.sprite.anchor.x).toBe(0.5);
      expect(slot.sprite.anchor.y).toBe(0.5);
      expect(slot.sprite.scale.x).toBe(1);
      expect(slot.sprite.scale.y).toBe(1);
    }
    renderer.camera.centerOnTile(50, 50);
    internal.onRenderFrame();
    expect(internal.terrainSprites.some((s) => s.sprite.visible)).toBe(true);

    // Async race guard: slow earlier biome load must not overwrite newer biome selection
    let resolveSlowBoss!: (atlas: LoadedSpriteAtlas | null) => void;
    const slowBossPromise = new Promise<LoadedSpriteAtlas | null>((res) => {
      resolveSlowBoss = res;
    });
    loadSpy.mockImplementation((id) => {
      if (id === "islandbigboss3") return slowBossPromise;
      return Promise.resolve(atlasMap.get(id) ?? null);
    });
    const slowCall = renderer.setBiome("islandbigboss3");
    await renderer.setBiome("terreno");
    resolveSlowBoss(bossAtlas);
    await slowCall;

    for (const slot of internal.terrainSprites) {
      expect(slot.sprite.texture).toBe(grassTex);
      expect(slot.sprite.anchor.y).toBe(1.0);
    }

    renderer.destroy();
  });

  it("calibrates building anchors for narrow/rotated/packScale<1/animated sprites without jitter", () => {
    // 1. Narrow buildings relative to footprint stay centered (no legacy 0.70 overshoot)
    expect(
      computeBuildingAnchor({ w: 207, h: 190, anchorX: -9, anchorY: 0 }, undefined, 3, 1.0)
    ).toEqual({ anchorX: 0.5, anchorY: 1.0 });
    expect(
      computeBuildingAnchor({ w: 315, h: 280, anchorX: -4, anchorY: 0 }, undefined, 4, 1.0)
    ).toEqual({ anchorX: 0.5, anchorY: 1.0 });

    // 2. Full-width rotated facades with asymmetric SWF padding stay centered across f1 and f2
    const mechaF1 = computeBuildingAnchor({ w: 324, h: 318, anchorX: -14, anchorY: 0 }, undefined, 3, 1.0);
    const mechaF2 = computeBuildingAnchor({ w: 324, h: 318, anchorX: -26, anchorY: 0 }, undefined, 3, 1.0);
    expect(mechaF1.anchorX).toBe(0.5);
    expect(mechaF2.anchorX).toBe(0.5);

    // 3. Asymmetric packScale < 1 building in [0.78..0.96) preserves calibrated trim offset
    const gradas = computeBuildingAnchor(
      { w: 617, h: 502, anchorX: -4.11, anchorY: -4.8 },
      undefined,
      20,
      0.3425
    );
    expect(gradas.anchorX).toBeCloseTo(0.593, 2);
    expect(gradas.anchorY).toBe(1.0);

    // 4. Non-continuous modes and synthetic raw_/thumb_ fallbacks do NOT lock to ref frame
    const rawLocked = computeBuildingAnchor(
      { w: 288, h: 212, anchorX: 144, anchorY: 180.2 },
      { w: 246, h: 315, anchorX: 123, anchorY: 267.75 },
      3,
      1.0,
      { lockToRef: true, frameKey: "raw_14", refFrameKey: "raw_13" }
    );
    expect(rawLocked).toEqual({ anchorX: 0.5, anchorY: 1.0 });

    const treeNoLock = computeBuildingAnchor(
      { w: 108, h: 143, anchorX: 3, anchorY: 35 },
      { w: 66, h: 91, anchorX: -22, anchorY: 0 },
      1,
      1.0,
      { lockToRef: false, frameKey: "k1", refFrameKey: "k0" }
    );
    expect(treeNoLock).toEqual({ anchorX: 0.5, anchorY: 1.0 });

    // 5. Integration with IsoRenderer.updateSpriteAnimation for animated packScale < 1 & loop buildings
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      visuals: Map<
        number,
        {
          data: RenderEntityData;
          atlas: LoadedSpriteAtlas | null;
          animElapsed: number;
          spriteTopOffset: number;
          sprite: { anchor: { x: number; y: number }; scale: { x: number; y: number } };
        }
      >;
      updateSpriteAnimation: (vis: unknown, dtSec: number) => void;
    };

    const makeAnimBuildingAtlas = (
      id: string,
      packScale: number,
      fps: number,
      frameEntries: Record<string, { w: number; h: number; anchorX: number; anchorY: number }>
    ): LoadedSpriteAtlas => {
      const keys = Object.keys(frameEntries);
      const frames: LoadedSpriteAtlas["meta"]["frames"] = {};
      const textures = new Map<string, { texture: Texture; rect: LoadedSpriteAtlas["meta"]["frames"][string] }>();
      for (const k of keys) {
        const rect = { x: 0, y: 0, ...frameEntries[k]! };
        frames[k] = rect;
        textures.set(k, { texture: Texture.EMPTY, rect });
      }
      return {
        id,
        meta: {
          id,
          fps,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: 1024,
          atlasHeight: 1024,
          rootFrames: 1,
          packScale,
          animMode: "loop",
          frames,
          animations: { f1: { frames: keys, loop: true } }
        },
        source: Texture.EMPTY.source,
        textures,
        lastUsedAt: 0
      };
    };

    const makeEntity = (uid: number, imgName: string, width: number): RenderEntityData => ({
      uid,
      itemId: uid,
      imgName,
      name: imgName,
      type: "b",
      tx: 50,
      ty: 50,
      width,
      height: width,
      orientation: 0,
      animState: 0,
      animMode: "loop",
      hp: 100,
      maxHp: 100,
      flying: false
    });

    renderer.setEntities([
      makeEntity(801, "1527_dragonCity_cross", 7),
      makeEntity(802, "1344_social_wars", 7),
      makeEntity(803, "1529_soulMixer", 3),
      makeEntity(804, "1217_soldierbarrack2", 3)
    ]);

    // 1527_dragonCity_cross (ps=0.5122): lower clouds move -> bottom world offset must stay constant
    const visDragon = internal.visuals.get(801)!;
    visDragon.atlas = makeAnimBuildingAtlas("1527_dragonCity_cross", 0.5122, 10, {
      c0: { w: 541, h: 461, anchorX: 0, anchorY: -33.3 },
      c1: { w: 541, h: 462, anchorX: 0, anchorY: -42.52 }
    });
    visDragon.animElapsed = 0;
    internal.updateSpriteAnimation(visDragon, 0);
    const dragonBaseY0 = (-visDragon.sprite.anchor.y * 461 + visDragon.sprite.anchor.y * 461) / 0.5122;
    expect(visDragon.sprite.anchor.y).toBe(1.0);
    expect(dragonBaseY0).toBe(0);
    internal.updateSpriteAnimation(visDragon, 0.12);
    // In Flash coords: world bottom relative to ref bottom = (anchorY_ref - h_ref) - (anchorY_cur - h_cur) + anchorOffset
    const flashOriginY0 = (461 - -33.3) / 0.5122;
    const flashOriginY1 = (visDragon.sprite.anchor.y * 462 - -42.52) / 0.5122;
    expect(flashOriginY1).toBeCloseTo(flashOriginY0, 1);

    // 1344_social_wars (ps=0.6758): right-side explosion widens w=446->473, base X remains fixed
    const visSW = internal.visuals.get(802)!;
    visSW.atlas = makeAnimBuildingAtlas("1344_social_wars", 0.6758, 10, {
      s0: { w: 446, h: 313, anchorX: -35.81, anchorY: 41.22 },
      s1: { w: 473, h: 314, anchorX: -35.81, anchorY: 41.22 }
    });
    visSW.animElapsed = 0;
    internal.updateSpriteAnimation(visSW, 0);
    const swRefCenterX = (visSW.sprite.anchor.x * 446 - -35.81) / 0.6758;
    internal.updateSpriteAnimation(visSW, 0.12);
    const swNextCenterX = (visSW.sprite.anchor.x * 473 - -35.81) / 0.6758;
    expect(swNextCenterX).toBeCloseTo(swRefCenterX, 1);

    // 1529_soulMixer (ps=1.0): left spark shifts anchorX=0->5, center stays locked
    const visMixer = internal.visuals.get(803)!;
    visMixer.atlas = makeAnimBuildingAtlas("1529_soulMixer", 1.0, 10, {
      m0: { w: 320, h: 337, anchorX: 0, anchorY: 0 },
      m1: { w: 323, h: 337, anchorX: 5, anchorY: 0 }
    });
    visMixer.animElapsed = 0;
    internal.updateSpriteAnimation(visMixer, 0);
    const mixRefX = visMixer.sprite.anchor.x * 320 - 0;
    internal.updateSpriteAnimation(visMixer, 0.12);
    const mixNextX = visMixer.sprite.anchor.x * 323 - 5;
    expect(mixNextX).toBeCloseTo(mixRefX, 3);

    // 1217_soldierbarrack2 (ps=1.0): floating bobbing shifts anchorY=0->10, sprite elevates & spriteTopOffset updates
    const visBarrack = internal.visuals.get(804)!;
    visBarrack.atlas = makeAnimBuildingAtlas("1217_soldierbarrack2", 1.0, 10, {
      b0: { w: 324, h: 332, anchorX: 0, anchorY: 0 },
      b1: { w: 324, h: 332, anchorX: 0, anchorY: 10 }
    });
    visBarrack.animElapsed = 0;
    internal.updateSpriteAnimation(visBarrack, 0);
    expect(visBarrack.sprite.anchor.y).toBe(1.0);
    expect(visBarrack.spriteTopOffset).toBe(332);
    internal.updateSpriteAnimation(visBarrack, 0.12);
    expect(visBarrack.sprite.anchor.y).toBeCloseTo((332 + 10) / 332, 5);
    expect(visBarrack.spriteTopOffset).toBeCloseTo(342, 3);

    renderer.destroy();
  });

  it("applies calibrated anchor and 1/packScale on ghostSprite in setPlacementPreview (cached and async) and resets on clear", async () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      ghostSprite: {
        visible: boolean;
        texture: Texture;
        anchor: { x: number; y: number };
        scale: { x: number; y: number };
      };
    };
    const cache = (renderer.atlasLoader as unknown as { cache: Map<string, LoadedSpriteAtlas> }).cache;

    const makePreviewAtlas = (
      id: string,
      packScale: number,
      rect: { w: number; h: number; anchorX: number; anchorY: number }
    ): LoadedSpriteAtlas => {
      const fullRect = { x: 0, y: 0, ...rect };
      return {
        id,
        meta: {
          id,
          fps: 24,
          atlasImage: `sprites/${id}.webp`,
          atlasWidth: 1024,
          atlasHeight: 1024,
          rootFrames: 1,
          packScale,
          frames: { f0: fullRect },
          animations: { f1: { frames: ["f0"], loop: true } }
        },
        source: Texture.EMPTY.source,
        textures: new Map([["f0", { texture: Texture.EMPTY, rect: fullRect }]]),
        lastUsedAt: 0
      };
    };

    // Case A: cached asymmetric packScale<1 building (1304_gradas)
    cache.set(
      "1304_gradas",
      makePreviewAtlas("1304_gradas", 0.3425, { w: 617, h: 502, anchorX: -4.11, anchorY: -4.8 })
    );
    renderer.setPlacementPreview({ imgName: "1304_gradas", width: 20, height: 20, valid: true });
    expect(internal.ghostSprite.anchor.x).toBeCloseTo(0.593, 2);
    expect(internal.ghostSprite.anchor.y).toBe(1.0);
    expect(internal.ghostSprite.scale.x).toBeCloseTo(1 / 0.3425, 4);
    expect(internal.ghostSprite.scale.y).toBeCloseTo(1 / 0.3425, 4);

    // Case B: async atlas load for narrow building (1221_angelcasa)
    const angelAtlas = makePreviewAtlas("1221_angelcasa", 1.0, { w: 207, h: 190, anchorX: -9, anchorY: 0 });
    vi.spyOn(renderer.atlasLoader, "load").mockResolvedValueOnce(angelAtlas);
    renderer.setPlacementPreview({ imgName: "1221_angelcasa", width: 3, height: 3, valid: true });
    await Promise.resolve();
    expect(internal.ghostSprite.anchor.x).toBe(0.5);
    expect(internal.ghostSprite.anchor.y).toBe(1.0);
    expect(internal.ghostSprite.scale.x).toBe(1);

    // Case C: clear resets ghostSprite cleanly
    renderer.setPlacementPreview(null);
    expect(internal.ghostSprite.visible).toBe(false);
    expect(internal.ghostSprite.texture).toBe(Texture.EMPTY);
    expect(internal.ghostSprite.anchor.x).toBe(0.5);
    expect(internal.ghostSprite.anchor.y).toBe(1.0);
    expect(internal.ghostSprite.scale.x).toBe(1);
    expect(internal.ghostSprite.scale.y).toBe(1);

    renderer.destroy();
  });

  it("clamps renderAlpha, guards NaN, and resets renderAlpha to 1 on clearEntities()", () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);

    expect(renderer.getRenderAlpha()).toBe(1);

    renderer.setRenderAlpha(-0.5);
    expect(renderer.getRenderAlpha()).toBe(0);

    renderer.setRenderAlpha(2.5);
    expect(renderer.getRenderAlpha()).toBe(1);

    renderer.setRenderAlpha(0.35);
    expect(renderer.getRenderAlpha()).toBeCloseTo(0.35, 6);

    renderer.setRenderAlpha(Number.NaN);
    expect(renderer.getRenderAlpha()).toBe(1);

    renderer.setRenderAlpha(0.4);
    expect(renderer.getRenderAlpha()).toBeCloseTo(0.4, 6);

    renderer.clearEntities();
    expect(renderer.getRenderAlpha()).toBe(1);

    renderer.destroy();
  });

  it("keeps renderAlpha interpolation coherent across createEntityVisual, setEntities, and onRenderFrame", async () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      visuals: Map<
        number,
        {
          data: RenderEntityData;
          container: { x: number; y: number; zIndex: number };
        }
      >;
      onRenderFrame: () => void;
    };

    const farmRect = { x: 0, y: 0, w: 108, h: 80, anchorX: 54, anchorY: 60 };
    const farmAtlas: LoadedSpriteAtlas = {
      id: "granja_async",
      meta: {
        id: "granja_async",
        fps: 24,
        atlasImage: "sprites/granja_async.webp",
        atlasWidth: 256,
        atlasHeight: 256,
        rootFrames: 1,
        animMode: "farm",
        frames: { f0: farmRect },
        animations: { f1: { frames: ["f0"], loop: true } }
      },
      source: Texture.EMPTY.source,
      textures: new Map([["f0", { texture: Texture.EMPTY, rect: farmRect }]]),
      lastUsedAt: 0
    };

    vi.spyOn(renderer.atlasLoader, "load").mockImplementation(async (id) =>
      id === "granja_async" ? farmAtlas : null
    );

    const movingUnit: RenderEntityData = {
      uid: 901,
      itemId: 508,
      imgName: "arquero_test",
      name: "Archer",
      type: "u",
      tx: 51,
      ty: 50,
      prevTx: 50,
      prevTy: 50,
      width: 1,
      height: 1,
      orientation: 1,
      animState: 1,
      hp: 100,
      maxHp: 100,
      flying: false
    };

    const building: RenderEntityData = {
      uid: 902,
      itemId: 26,
      imgName: "ayuntamiento_test",
      name: "Town Hall",
      type: "b",
      tx: 50,
      ty: 50,
      prevTx: 49,
      prevTy: 50,
      width: 3,
      height: 3,
      orientation: 0,
      animState: 0,
      hp: 500,
      maxHp: 500,
      flying: false
    };

    // 1. Initial creation via setEntities honors current renderAlpha=0.25 for units, keeps buildings fixed
    renderer.setRenderAlpha(0.25);
    renderer.setEntities([movingUnit, building]);

    const unitVis = internal.visuals.get(901)!;
    const bldgVis = internal.visuals.get(902)!;
    const expectedUnit25 = tileToScreen(50.25, 50);
    const expectedBldgPos = tileToScreen(50, 50);

    expect(unitVis.container.x).toBeCloseTo(expectedUnit25.x, 5);
    expect(unitVis.container.y).toBeCloseTo(expectedUnit25.y, 5);
    expect(unitVis.container.zIndex).toBeCloseTo(100390.0025, 4);

    expect(bldgVis.container.x).toBe(expectedBldgPos.x);
    expect(bldgVis.container.y).toBe(expectedBldgPos.y + ISO_TILE_HEIGHT * 0.5);
    expect(bldgVis.container.zIndex).toBe(98000);

    // 2. Sub-tick onRenderFrame without new setEntities smoothly advances unit to alpha=0.75
    renderer.camera.centerOnTile(50, 50);
    renderer.setRenderAlpha(0.75);
    internal.onRenderFrame();

    const expectedUnit75 = tileToScreen(50.75, 50);
    expect(unitVis.container.x).toBeCloseTo(expectedUnit75.x, 5);
    expect(unitVis.container.y).toBeCloseTo(expectedUnit75.y, 5);
    expect(unitVis.container.zIndex).toBeCloseTo(100890.0075, 4);
    expect(bldgVis.container.x).toBe(expectedBldgPos.x);
    expect(bldgVis.container.y).toBe(expectedBldgPos.y + ISO_TILE_HEIGHT * 0.5);

    // 3. Recreating unit (e.g., flying false -> true) preserves renderAlpha=0.4 instead of snapping to 1
    renderer.setRenderAlpha(0.4);
    renderer.setEntities([{ ...movingUnit, flying: true }, building]);

    const recreatedUnitVis = internal.visuals.get(901)!;
    const expectedUnit40 = tileToScreen(50.4, 50);
    expect(recreatedUnitVis.container.x).toBeCloseTo(expectedUnit40.x, 5);
    expect(recreatedUnitVis.container.y).toBeCloseTo(expectedUnit40.y, 5);
    expect(recreatedUnitVis.container.zIndex).toBeCloseTo(100540.004, 4);

    // 4. Async farm atlas load during onRenderFrame applies -20000 ground zIndex while staying at discrete (tx, ty)
    const asyncFarm: RenderEntityData = {
      uid: 903,
      itemId: 10,
      imgName: "granja_async",
      name: "Async Farm",
      type: "b",
      tx: 50,
      ty: 50,
      prevTx: 49,
      prevTy: 50,
      width: 3,
      height: 3,
      orientation: 0,
      animState: 0,
      hp: 200,
      maxHp: 200,
      flying: false
    };
    renderer.setRenderAlpha(0.3);
    renderer.setEntities([{ ...movingUnit, flying: true }, asyncFarm]);
    const farmVis = internal.visuals.get(903)!;
    expect(farmVis.container.zIndex).toBe(98000);

    internal.onRenderFrame();
    await Promise.resolve();
    await Promise.resolve();

    expect(farmVis.container.zIndex).toBe(78000);
    expect(farmVis.container.x).toBe(expectedBldgPos.x);
    expect(farmVis.container.y).toBe(expectedBldgPos.y + ISO_TILE_HEIGHT * 0.5);

    // 5. NaN alpha never corrupts entity coordinates
    renderer.setRenderAlpha(Number.NaN);
    renderer.setEntities([{ ...movingUnit, flying: true }]);
    const finiteUnitVis = internal.visuals.get(901)!;
    expect(Number.isFinite(finiteUnitVis.container.x)).toBe(true);
    expect(Number.isFinite(finiteUnitVis.container.y)).toBe(true);
    expect(Number.isFinite(finiteUnitVis.container.zIndex)).toBe(true);

    renderer.destroy();
  });

  it("accounts for horizontal mirroring (scale.x < 0) when picking asymmetric buildings in pickEntityAtWorld", () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      visuals: Map<
        number,
        {
          data: RenderEntityData;
          atlas: LoadedSpriteAtlas | null;
          animElapsed: number;
          container: { x: number; y: number; visible: boolean };
          sprite: { anchor: { x: number; y: number }; scale: { x: number; y: number }; width: number; height: number };
        }
      >;
      updateSpriteAnimation: (vis: unknown, dtSec: number) => void;
      pickEntityAtWorld: (wx: number, wy: number) => RenderEntityData | null;
    };

    const source = new ImageSource({ width: 100, height: 150 });
    const tex = new Texture({ source, frame: new Rectangle(0, 0, 100, 150) });
    const rect0 = { x: 0, y: 0, w: 100, h: 150, anchorX: 0, anchorY: 0 };
    const rect1 = { x: 0, y: 0, w: 100, h: 150, anchorX: 25, anchorY: 0 };
    const asymmetricAtlas: LoadedSpriteAtlas = {
      id: "asymmetric_tower",
      meta: {
        id: "asymmetric_tower",
        fps: 10,
        atlasImage: "sprites/asymmetric_tower.webp",
        atlasWidth: 256,
        atlasHeight: 256,
        rootFrames: 1,
        packScale: 0.5,
        animMode: "loop",
        frames: { k0: rect0, k1: rect1 },
        animations: { f1: { frames: ["k0", "k1"], loop: true } }
      },
      source,
      textures: new Map([
        ["k0", { texture: tex, rect: rect0 }],
        ["k1", { texture: tex, rect: rect1 }]
      ]),
      lastUsedAt: 0
    };

    const baseBuilding: RenderEntityData = {
      uid: 951,
      itemId: 30,
      imgName: "asymmetric_tower",
      name: "Asymmetric Tower",
      type: "b",
      tx: 50,
      ty: 50,
      width: 1,
      height: 1,
      orientation: 1,
      animState: 0,
      animMode: "loop",
      hp: 300,
      maxHp: 300,
      flying: false
    };

    // 1. Mirrored building (orientation=1 without f2 -> scale.x = -2, anchor.x = 0.75)
    renderer.setEntities([baseBuilding]);
    const visMirrored = internal.visuals.get(951)!;
    visMirrored.atlas = asymmetricAtlas;
    visMirrored.animElapsed = 0;
    internal.updateSpriteAnimation(visMirrored, 0.12);

    expect(visMirrored.sprite.scale.x).toBeCloseTo(-2, 5);
    expect(visMirrored.sprite.anchor.x).toBeCloseTo(0.75, 5);
    expect(Math.abs(visMirrored.sprite.width)).toBeCloseTo(200, 5);

    const cx = visMirrored.container.x;
    const cy = visMirrored.container.y;
    // Visual overhang is mirrored to the right ([cx + 10, cx + 90]) above the footprint diamond
    expect(internal.pickEntityAtWorld(cx + 50, cy - 150)?.uid).toBe(951);
    expect(internal.pickEntityAtWorld(cx - 50, cy - 150)).toBeNull();

    // 2. Unflipped building (orientation=0 -> scale.x = +2, anchor.x = 0.75) shifts bounds to the left ([cx - 90, cx - 10])
    renderer.setEntities([{ ...baseBuilding, orientation: 0 }]);
    const visUnflipped = internal.visuals.get(951)!;
    visUnflipped.animElapsed = 0;
    internal.updateSpriteAnimation(visUnflipped, 0.12);

    expect(visUnflipped.sprite.scale.x).toBeCloseTo(2, 5);
    expect(visUnflipped.sprite.anchor.x).toBeCloseTo(0.75, 5);
    expect(internal.pickEntityAtWorld(cx - 50, cy - 150)?.uid).toBe(951);
    expect(internal.pickEntityAtWorld(cx + 50, cy - 150)).toBeNull();

    renderer.destroy();
  });

  it("localizes expansion signposts via setLocale() without duplicating markers", () => {
    expect(getExpansionSignLabels("es")).toEqual({ title: "EN VENTA", subtitle: "Clic para comprar" });
    expect(getExpansionSignLabels("en")).toEqual({ title: "FOR SALE", subtitle: "Click to Buy" });

    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      buildTerrainSlots: () => void;
      expansionMarkersLayer: { children: unknown[] };
      expansionSignTargets: { expId: number; sign: { children: unknown[] } }[];
    };

    const readSignTexts = () =>
      internal.expansionSignTargets.map((target) =>
        target.sign.children.filter((c): c is Text => c instanceof Text).map((c) => c.text)
      );

    // Setting locale before buildTerrainSlots() renders signs in English from the first build
    renderer.setLocale("en");
    expect(renderer.getLocale()).toBe("en");
    internal.buildTerrainSlots();
    renderer.setOwnedExpansions([13]);

    expect(internal.expansionSignTargets).toHaveLength(8);
    expect(internal.expansionMarkersLayer.children).toHaveLength(16);
    for (const texts of readSignTexts()) {
      expect(texts).toEqual(["FOR SALE", "Click to Buy"]);
    }

    // Switching to Spanish and back to English updates all sign labels without duplicating layer children
    renderer.setLocale("es");
    expect(renderer.getLocale()).toBe("es");
    expect(internal.expansionSignTargets).toHaveLength(8);
    expect(internal.expansionMarkersLayer.children).toHaveLength(16);
    for (const texts of readSignTexts()) {
      expect(texts).toEqual(["EN VENTA", "Clic para comprar"]);
    }

    renderer.setLocale("en");
    expect(internal.expansionSignTargets).toHaveLength(8);
    expect(internal.expansionMarkersLayer.children).toHaveLength(16);
    for (const texts of readSignTexts()) {
      expect(texts).toEqual(["FOR SALE", "Click to Buy"]);
    }

    renderer.destroy();
  });

  it("respects MAP_SIZE_TILES bounds in drawHoverOverlay()", () => {
    const hostEl = { clientWidth: 1280, clientHeight: 720 } as HTMLElement;
    const renderer = new IsoRenderer(hostEl);
    const internal = renderer as unknown as {
      ghostSprite: { visible: boolean };
      drawHoverOverlay: (tx: number, ty: number) => void;
    };

    renderer.setPlacementPreview({ imgName: "casa1", width: 2, height: 2, valid: true });

    internal.drawHoverOverlay(MAP_SIZE_TILES - 1, MAP_SIZE_TILES - 1);
    expect(internal.ghostSprite.visible).toBe(true);

    internal.drawHoverOverlay(MAP_SIZE_TILES, 0);
    expect(internal.ghostSprite.visible).toBe(false);

    internal.drawHoverOverlay(0, MAP_SIZE_TILES);
    expect(internal.ghostSprite.visible).toBe(false);

    internal.drawHoverOverlay(-1, 0);
    expect(internal.ghostSprite.visible).toBe(false);

    renderer.destroy();
  });
});

