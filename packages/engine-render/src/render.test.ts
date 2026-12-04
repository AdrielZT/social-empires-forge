import { describe, expect, it, vi } from "vitest";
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
});
