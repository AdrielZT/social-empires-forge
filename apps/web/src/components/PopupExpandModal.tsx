import { isPurchasableExpansion, PLAYABLE_EXPANSION_IDS } from "@sef/shared-types";
import { ClassicModalFrame } from "./ClassicFrame.js";
import { ResourceIcon } from "./GameIcons.js";
import { useGameStore } from "../store/gameStore.js";

/**
 * Canonical `PopupExpand.as`: triggered when clicking any "EN VENTA" locked expansion
 * quadrant on the map. Uses `expansion_prices` scaling and persists via `expand` command.
 */
export function PopupExpandModal(props: {
  expId: number;
  onExpand: (expId: number, withCash: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const locale = useGameStore((s) => s.locale);
  const adminMode = useGameStore((s) => s.adminMode);
  const resources = useGameStore((s) => s.resources);
  const expansions = useGameStore((s) => s.expansions);
  const expansionPrices = useGameStore((s) => s.expansionPrices);
  const es = locale === "es";

  const ownedPlayableCount = PLAYABLE_EXPANSION_IDS.filter((id) => expansions.includes(id)).length;
  const tierIdx = Math.max(0, ownedPlayableCount - 1);
  const priceEntry = expansionPrices[Math.min(tierIdx, Math.max(0, expansionPrices.length - 1))];
  const goldCost = Number(priceEntry?.coins ?? 5000);
  const cashCost = Number(priceEntry?.cash ?? 10);
  const purchasable = isPurchasableExpansion(props.expId, expansions);
  const canAffordGold = purchasable && (adminMode || resources.coins >= goldCost);
  const canAffordCash = purchasable && (adminMode || resources.cash >= cashCost);

  return (
    <ClassicModalFrame
      theme="parchment"
      title={es ? `Expandir Territorio (#${props.expId})` : `Expand Territory (#${props.expId})`}
      subtitle={
        es
          ? "Desbloquea 20×20 casillas nuevas para construir y expandir tu imperio."
          : "Unlock a new 20×20 tile quadrant to build and grow your empire."
      }
      maxWidthClass="max-w-md"
      onClose={props.onClose}
    >
      <div className="p-5 flex flex-col gap-4">
        <div className="se-parchment-card rounded-xl p-4 text-center">
          <div className="text-xs uppercase tracking-wider text-[#8c5212] font-black mb-1">
            {es ? "Cuadrante de Terreno" : "Terrain Quadrant"} #{props.expId}
          </div>
          <p className="text-sm font-semibold text-[#4a2204]">
            {es
              ? `Actualmente posees ${ownedPlayableCount} / ${PLAYABLE_EXPANSION_IDS.length} territorios. Compra este terreno para reclamar sus recursos y derrotar a los enemigos.`
              : `You currently own ${ownedPlayableCount} / ${PLAYABLE_EXPANSION_IDS.length} territories. Buy this land to claim its resources and clear enemy camps.`}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={!canAffordGold}
            onClick={() => {
              void props.onExpand(props.expId, false).then(() => props.onClose());
            }}
            className={`sp-btn-gold flex flex-col items-center justify-center gap-1 rounded-xl py-3 px-3 font-black cursor-pointer ${
              !canAffordGold ? "opacity-50 cursor-not-allowed" : ""
            }`}
          >
            <span className="text-xs uppercase tracking-wide">
              {es ? "Comprar con Oro" : "Buy with Gold"}
            </span>
            <span className="flex items-center gap-1.5 text-base">
              <ResourceIcon type="gold" size={16} />
              {goldCost.toLocaleString()}
            </span>
          </button>

          <button
            type="button"
            disabled={!canAffordCash}
            onClick={() => {
              void props.onExpand(props.expId, true).then(() => props.onClose());
            }}
            className={`sp-btn-green flex flex-col items-center justify-center gap-1 rounded-xl py-3 px-3 font-black cursor-pointer ${
              !canAffordCash ? "opacity-50 cursor-not-allowed" : ""
            }`}
          >
            <span className="text-xs uppercase tracking-wide">
              {es ? "Comprar con Cash" : "Buy with Cash"}
            </span>
            <span className="flex items-center gap-1.5 text-base">
              <ResourceIcon type="cash" size={16} />
              {cashCost.toLocaleString()}
            </span>
          </button>
        </div>
      </div>
    </ClassicModalFrame>
  );
}
