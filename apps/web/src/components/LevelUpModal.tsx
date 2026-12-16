import { useEffect, useMemo, useState } from "react";
import type { GameItem, LevelDef, Locale, MagicSpellDef } from "@sef/shared-types";
import { assetsBaseUrl } from "../api/paths.js";
import { getActiveMap, useGameStore } from "../store/gameStore.js";
import { CornerRivets } from "./ClassicFrame.js";
import { ItemThumb } from "./ItemThumb.js";
import { ResourceIcon, SpellSvgIcon } from "./GameIcons.js";

export const LEVEL_UP_PAGE_SIZE = 8;

export type LevelUpUnlockEntry =
  | { kind: "item"; item: GameItem }
  | { kind: "spell"; spell: MagicSpellDef };

export interface XpBarProgress {
  curLvlXp: number;
  nextLvlXp: number | null;
  xpPct: number;
  isMaxLevel: boolean;
}

export function getLevelUpUnlockedItems(
  items: readonly GameItem[],
  level: number,
  race: string
): GameItem[] {
  const matched = items.filter(
    (it) =>
      it.minLevel === level &&
      it.inStore &&
      !it.onlyMobile &&
      Boolean(it.imgName) &&
      (it.race === race || it.race === "a" || it.race === "n")
  );
  // Prioritize buildings first (matching PopupLevelUp.as), then units
  matched.sort((a, b) => {
    if (a.type !== b.type) return a.type === "b" ? -1 : 1;
    return a.displayOrder - b.displayOrder || a.id - b.id;
  });
  return matched;
}

export function getLevelUpUnlockedSpells(
  magics: readonly MagicSpellDef[],
  level: number
): MagicSpellDef[] {
  return magics
    .filter((m) => m.minLevel === level)
    .sort((a, b) => a.id - b.id);
}

export function buildLevelUpUnlockEntries(
  items: readonly GameItem[],
  magics: readonly MagicSpellDef[],
  level: number,
  race: string
): LevelUpUnlockEntry[] {
  const unlockedItems = getLevelUpUnlockedItems(items, level, race);
  const unlockedSpells = getLevelUpUnlockedSpells(magics, level);
  return [
    ...unlockedItems.map((item): LevelUpUnlockEntry => ({ kind: "item", item })),
    ...unlockedSpells.map((spell): LevelUpUnlockEntry => ({ kind: "spell", spell }))
  ];
}

export function paginateLevelUpEntries(
  entries: readonly LevelUpUnlockEntry[],
  requestedPage: number,
  pageSize = LEVEL_UP_PAGE_SIZE
): { page: number; totalPages: number; items: LevelUpUnlockEntry[] } {
  const safeSize = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : LEVEL_UP_PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(entries.length / safeSize));
  const safeRequested = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 0;
  const page = Math.max(0, Math.min(totalPages - 1, safeRequested));
  return {
    page,
    totalPages,
    items: entries.slice(page * safeSize, page * safeSize + safeSize)
  };
}

export function computeXpBarProgress(
  level: number,
  xp: number,
  levels: readonly LevelDef[]
): XpBarProgress {
  const safeXp = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  if (levels.length === 0) {
    return {
      curLvlXp: 0,
      nextLvlXp: 100,
      xpPct: Math.max(0, Math.min(100, Math.round((safeXp / 100) * 100))),
      isMaxLevel: false
    };
  }

  const safeLevel = Number.isFinite(level) ? Math.floor(level) : 1;
  if (safeLevel >= levels.length) {
    const curLvlXp = Number(levels[levels.length - 1]?.exp_required ?? 0);
    return {
      curLvlXp,
      nextLvlXp: null,
      xpPct: 100,
      isMaxLevel: true
    };
  }

  const curIdx = Math.max(0, Math.min(levels.length - 1, safeLevel - 1));
  const curLvlXp = Number(levels[curIdx]?.exp_required ?? 0);
  const nextLvlXp = Number(levels[curIdx + 1]?.exp_required ?? curLvlXp);
  const xpPct =
    nextLvlXp > curLvlXp
      ? Math.max(0, Math.min(100, Math.round(((safeXp - curLvlXp) / (nextLvlXp - curLvlXp)) * 100)))
      : 100;

  return {
    curLvlXp,
    nextLvlXp,
    xpPct,
    isMaxLevel: false
  };
}

export function formatXpTooltip(xp: number, progress: XpBarProgress, locale: Locale): string {
  const safeXp = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  if (progress.isMaxLevel || progress.nextLvlXp === null) {
    return locale === "es"
      ? `Nivel Máx. · ${safeXp.toLocaleString()} XP`
      : `Max Level · ${safeXp.toLocaleString()} XP`;
  }
  return `${safeXp.toLocaleString()} / ${progress.nextLvlXp.toLocaleString()} XP`;
}

/**
 * Classic Social Empires 1.4.07 `PopupLevelUp` (`popups/PopupLevelUp.as:55-237`):
 * - Uses official externalized `PopupLevelUp/unit_left_1..6.png`, `unit_right_1..6.png`, `background.png`
 * - Displays achieved level, rank title, exact `levels.json` reward (+Mana from L36+),
 *   and newly unlocked store buildings, units & magic spells for that level.
 */
export function LevelUpModal(props: { onOpenShop: () => void }) {
  const locale = useGameStore((s) => s.locale);
  const levelUpQueue = useGameStore((s) => s.levelUpQueue);
  const dismissLevelUp = useGameStore((s) => s.dismissLevelUp);
  const items = useGameStore((s) => s.items);
  const magics = useGameStore((s) => s.magics);
  const localizationEs = useGameStore((s) => s.localizationEs);
  const activeSave = useGameStore((s) => s.activeSave);
  const activeMapIndex = useGameStore((s) => s.activeMapIndex);
  const [page, setPage] = useState(0);

  const current = levelUpQueue[0] ?? null;
  const race = getActiveMap(activeSave, activeMapIndex)?.race ?? "h";

  useEffect(() => {
    setPage(0);
  }, [current?.level, levelUpQueue.length]);

  const unlockedItems = useMemo(
    () => (current ? getLevelUpUnlockedItems(items, current.level, race) : []),
    [current, items, race]
  );

  const unlockedSpells = useMemo(
    () => (current ? getLevelUpUnlockedSpells(magics, current.level) : []),
    [current, magics]
  );

  const unlockEntries = useMemo(
    () => (current ? buildLevelUpUnlockEntries(items, magics, current.level, race) : []),
    [current, items, magics, race]
  );

  const { page: safePage, totalPages, items: visibleEntries } = paginateLevelUpEntries(unlockEntries, page);

  if (!current) return null;

  const base = assetsBaseUrl();
  const artTier = Math.max(1, Math.min(6, Math.ceil(current.level / 10)));
  const bgUrl = `${base}/ui/externalized/PopupLevelUp/background.png`;
  const leftUnitUrl = `${base}/ui/externalized/PopupLevelUp/unit_left_${artTier}.png`;
  const rightUnitUrl = `${base}/ui/externalized/PopupLevelUp/unit_right_${artTier}.png`;

  const rewardLabel =
    current.rewardType === "c"
      ? "Cash"
      : current.rewardType === "g"
        ? locale === "es"
          ? "Oro"
          : "Gold"
        : current.rewardType === "w"
          ? locale === "es"
            ? "Madera"
            : "Wood"
          : current.rewardType === "s"
            ? locale === "es"
              ? "Piedra"
              : "Stone"
            : locale === "es"
              ? "Comida"
              : "Food";

  return (
    <div
      data-testid="level-up-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
    >
      <div className="sp-panel relative w-full max-w-2xl overflow-hidden rounded-2xl border-2 border-amber-400/80 shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
        <CornerRivets />

        {/* Classic celebratory banner with official PopupLevelUp art */}
        <div
          className="relative flex flex-col items-center justify-center px-6 pt-5 pb-4 text-center"
          style={{
            backgroundImage: `linear-gradient(to bottom, rgba(46,24,7,0.72), rgba(24,13,5,0.92)), url("${bgUrl}")`,
            backgroundSize: "cover",
            backgroundPosition: "center"
          }}
        >
          <img
            src={leftUnitUrl}
            alt=""
            className="pointer-events-none hidden sm:block absolute left-2 bottom-0 h-36 object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.75)]"
          />
          <img
            src={rightUnitUrl}
            alt=""
            className="pointer-events-none hidden sm:block absolute right-2 bottom-0 h-36 object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.75)]"
          />

          <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full border-4 border-amber-300 bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 text-3xl font-black text-white shadow-[0_0_24px_rgba(250,204,21,0.65)]">
            {current.level}
          </div>

          <h2 className="relative z-10 mt-2 text-2xl font-black tracking-wide text-amber-300 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
            {locale === "es" ? `¡SUBISTE AL NIVEL ${current.level}!` : `LEVEL ${current.level} REACHED!`}
          </h2>
          <p className="relative z-10 mt-0.5 text-sm font-extrabold text-amber-100">
            {locale === "es" ? `Nuevo Rango: ${current.rankName}` : `New Rank: ${current.rankName}`}
          </p>

          {/* Classic Level Reward Badges */}
          <div className="relative z-10 mt-3 flex flex-wrap items-center justify-center gap-2.5">
            {current.rewardAmount > 0 && (
              <div
                data-testid="level-up-reward"
                className="flex items-center gap-2 rounded-xl border-2 border-amber-400/80 bg-gradient-to-b from-amber-900/90 to-stone-950/95 px-4 py-1.5 shadow-lg"
              >
                <ResourceIcon type={current.rewardType || "c"} className="h-5 w-5" />
                <span className="text-sm font-black text-amber-200">
                  +{current.rewardAmount} {rewardLabel}
                </span>
              </div>
            )}
            {current.manaBonus > 0 && (
              <div className="flex items-center gap-2 rounded-xl border-2 border-sky-400/80 bg-gradient-to-b from-sky-900/90 to-slate-950/95 px-4 py-1.5 shadow-lg">
                <ResourceIcon type="mana" className="h-5 w-5" />
                <span className="text-sm font-black text-sky-200">
                  +{current.manaBonus} {locale === "es" ? "Maná" : "Mana"}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Newly Unlocked Buildings, Units & Magic Spells Section */}
        <div className="bg-[#241307] px-5 py-4">
          <div className="text-center text-xs font-black uppercase tracking-wider text-amber-300/95">
            {unlockedItems.length > 0 && unlockedSpells.length > 0
              ? locale === "es"
                ? `Nuevos edificios, unidades y hechizos desbloqueados (${unlockEntries.length})`
                : `New Buildings, Units & Spells Unlocked (${unlockEntries.length})`
              : unlockedSpells.length > 0
                ? locale === "es"
                  ? `Nuevos hechizos desbloqueados (${unlockedSpells.length})`
                  : `New Spells Unlocked (${unlockedSpells.length})`
                : locale === "es"
                  ? `Nuevos edificios y unidades desbloqueados (${unlockedItems.length})`
                  : `New Buildings & Units Unlocked (${unlockedItems.length})`}
          </div>

          {unlockEntries.length > 0 ? (
            <>
              <div
                data-testid="level-up-unlocked-grid"
                className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-h-64 overflow-y-auto pr-1"
              >
                {visibleEntries.map((entry) => {
                  if (entry.kind === "spell") {
                    const spell = entry.spell;
                    const spellName =
                      locale === "es"
                        ? localizationEs[`MAGIC_${spell.id}_NAME`] ?? spell.name
                        : spell.name;
                    const spellDesc =
                      locale === "es"
                        ? localizationEs[`MAGIC_${spell.id}_DESC`] ?? spell.description
                        : spell.description;
                    return (
                      <div
                        key={`spell-${spell.id}`}
                        data-testid={`level-up-spell-${spell.id}`}
                        title={spellDesc}
                        className="sp-card flex flex-col items-center rounded-xl border border-sky-400/70 p-2 text-center"
                      >
                        <div className="sp-inset flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg">
                          <SpellSvgIcon magicId={spell.id} className="h-12 w-12" />
                        </div>
                        <div className="mt-1 line-clamp-1 text-[11px] font-black text-sky-200">{spellName}</div>
                        <div className="mt-0.5 flex items-center justify-center gap-1 text-[10px] font-bold text-sky-300/90">
                          <span>{locale === "es" ? "Hechizo" : "Spell"}</span>
                          <span>·</span>
                          <ResourceIcon type="mana" size={11} />
                          <span>{spell.mana}</span>
                        </div>
                      </div>
                    );
                  }
                  const it = entry.item;
                  return (
                    <div
                      key={`item-${it.id}`}
                      className="sp-card flex flex-col items-center rounded-xl p-2 text-center"
                    >
                      <div className="sp-inset flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg">
                        <ItemThumb
                          imgName={it.imgName}
                          alt={it.name}
                          itemType={it.type}
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <div className="mt-1 line-clamp-1 text-[11px] font-black text-amber-200">{it.name}</div>
                      <div className="text-[10px] font-bold text-amber-100/70">
                        {it.type === "u"
                          ? locale === "es"
                            ? "Unidad"
                            : "Unit"
                          : locale === "es"
                            ? "Edificio"
                            : "Building"}
                      </div>
                    </div>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div
                  data-testid="level-up-pagination"
                  className="mt-3 flex items-center justify-center gap-2 text-xs text-amber-200"
                >
                  <button
                    type="button"
                    data-testid="level-up-prev-page"
                    disabled={safePage <= 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    aria-label={locale === "es" ? "Página anterior" : "Previous page"}
                    className="sp-btn-gold rounded-lg px-3 py-1 font-black disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    ◀
                  </button>
                  <span className="font-black">
                    {locale === "es"
                      ? `Página ${safePage + 1} / ${totalPages}`
                      : `Page ${safePage + 1} / ${totalPages}`}
                  </span>
                  <button
                    type="button"
                    data-testid="level-up-next-page"
                    disabled={safePage >= totalPages - 1}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    aria-label={locale === "es" ? "Página siguiente" : "Next page"}
                    className="sp-btn-gold rounded-lg px-3 py-1 font-black disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    ▶
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="mt-3 text-center text-xs text-amber-100/75">
              {locale === "es"
                ? "¡Tu imperio se hace más fuerte! Sigue subiendo de nivel para desbloquear nuevos edificios y dragones."
                : "Your empire grows stronger! Keep leveling up to unlock more buildings and dragons."}
            </p>
          )}

          {/* Footer Actions */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            {unlockedItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  dismissLevelUp();
                  props.onOpenShop();
                }}
                className="sp-btn-green rounded-xl px-5 py-2 text-xs font-black cursor-pointer"
              >
                {locale === "es" ? "Ver en la Tienda" : "View in Shop"}
              </button>
            )}
            <button
              type="button"
              data-testid="level-up-close"
              onClick={() => dismissLevelUp()}
              className="sp-btn-gold rounded-xl px-6 py-2 text-xs font-black cursor-pointer"
            >
              {levelUpQueue.length > 1
                ? locale === "es"
                  ? `Siguiente nivel (${levelUpQueue.length - 1} más)`
                  : `Next Level (${levelUpQueue.length - 1} more)`
                : locale === "es"
                  ? "¡Continuar!"
                  : "Continue!"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
