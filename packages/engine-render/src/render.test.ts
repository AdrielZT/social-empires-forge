import { describe, expect, it, vi } from "vitest";
import { Texture } from "pixi.js";
import {
  EXPANSION_SIZE_TILES,
  ISO_TILE_HEIGHT,
  ISO_TILE_WIDTH,
  tileToScreen
} from "@sef/shared-types";
import {
  CameraController,
  IsoRenderer,
  computeAnimationFrameIndex,
  directionFrame,
  directionScaleX,
  getExpansionDiamond,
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
});
