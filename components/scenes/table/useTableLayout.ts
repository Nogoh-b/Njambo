"use client";

/* ═══════════════ Géométrie responsive de la table de jeu ═══════════════
   Centralise les dimensions de cartes, ancres des sièges, dépôts, avatars,
   arches et panoramique stéréo par siège (0 = bas, gauche = -0.65, droite = +0.65). */

import { useCallback, useMemo, type CSSProperties } from "react";
import { PLAYER_HAND_ARC_ASPECT } from "@/components/table/PlayerHandArc";
import type { TableSeatEdge } from "@/components/ui/TableLayout";
import type { Viewport } from "@/hooks/useViewport";
import type { GameConfig } from "@/types/game";

const OPPONENT_EDGES: Record<number, TableSeatEdge[]> = {
  1: ["top"],
  2: ["left", "right"],
  3: ["left", "top", "right"],
};

export const SEAT_ANGLE: Record<TableSeatEdge, number> = {
  bottom: 0,
  left: 90,
  top: 180,
  right: 270,
};

export const SEAT_PAN: Record<TableSeatEdge, number> = {
  bottom: 0,
  top: 0,
  left: -0.65,
  right: 0.65,
};

export function seatEdgeFor(seatIdx: number, playerCount: number): TableSeatEdge {
  if (seatIdx === 0) return "bottom";
  return OPPONENT_EDGES[playerCount - 1]?.[seatIdx - 1] ?? "top";
}

export function seatPanFor(seatIdx: number, playerCount: number): number {
  return SEAT_PAN[seatEdgeFor(seatIdx, playerCount)];
}

export function useTableLayout(vp: Viewport, cfg: GameConfig, playerCount: number) {
  const portrait = vp.portrait;
  const vmin = Math.min(vp.w, vp.h);
  const baseYouW = Math.max(50, Math.min(78, vmin * 0.168));
  const playerScale = (cfg.playerCardScale ?? 100) / 100;
  const oppScale = (cfg.opponentCardScale ?? 92) / 100;
  const youW = Math.round(Math.max(44, Math.min(110, baseYouW * playerScale)));
  const oppViewportFactor = portrait ? 0.9 : vp.h <= 520 ? 0.86 : 1;
  const botW = Math.round(Math.max(36, Math.min(104, youW * oppScale * oppViewportFactor)));
  const depW = Math.round(Math.max(38, youW * 0.76));
  const deckW = Math.round(youW * 0.66);
  const fanHy = youW * 1.45;
  const fanHb = botW * 1.45;
  const cockpitBottom = Math.round(fanHy * 1.06) + 8;
  const shortLandscape = !portrait && vp.h <= 620;
  const tableInset = portrait
    ? "7.5% 4% 13.5% 4%"
    : shortLandscape
      ? "11% 8% 13% 8%"
      : "9% 5.5% 13% 5.5%";
  const tableCenterTop = portrait ? "47%" : shortLandscape ? "47.5%" : "48%";

  const targetArcHeight = Math.round(fanHy * (portrait ? 1.32 : vp.h <= 520 ? 1.16 : 1.32));
  const handArcWidth = Math.min(Math.round(vp.w * 0.92), Math.round(targetArcHeight * PLAYER_HAND_ARC_ASPECT));
  const handArcHeight = Math.round(handArcWidth / PLAYER_HAND_ARC_ASPECT);
  const targetOppArcHeight = Math.round(fanHb * (portrait ? 1.18 : vp.h <= 520 ? 1.1 : 1.2));
  const oppArcSpanCap = Math.round(Math.min(vp.w, vp.h) * 0.66);
  const oppArcWidth = Math.min(oppArcSpanCap, Math.round(targetOppArcHeight * PLAYER_HAND_ARC_ASPECT));
  const oppArcHeight = Math.round(oppArcWidth / PLAYER_HAND_ARC_ASPECT);
  const playerHandTuckY = Math.round(fanHy * 0.56);
  const sideEdgeTop = portrait ? "50%" : "46%";

  const seatEdge = useCallback(
    (i: number): TableSeatEdge => seatEdgeFor(i, playerCount),
    [playerCount],
  );

  const fanAnchor = useCallback(
    (edge: TableSeatEdge) => {
      const bleedY = fanHy * 0.56;
      const bleedB = fanHb * 0.24;
      switch (edge) {
        case "bottom":
          return {
            left: "50%",
            top: `calc(100% - ${Math.round(bleedY)}px - env(safe-area-inset-bottom))`,
            angle: 0,
          };
        case "top":
          return {
            left: "50%",
            top: `calc(${portrait ? 54 : 50}px + env(safe-area-inset-top))`,
            angle: 180,
          };
        case "left":
          return { left: `${Math.round(bleedB)}px`, top: portrait ? "50%" : "46%", angle: 90 };
        case "right":
          return { left: `calc(100% - ${Math.round(bleedB)}px)`, top: portrait ? "50%" : "46%", angle: 270 };
        default:
          return { left: "50%", top: "50%", angle: 0 };
      }
    },
    [fanHb, fanHy, portrait],
  );

  const depositPos = useCallback(
    (edge: TableSeatEdge) => {
      switch (edge) {
        case "bottom":
          return { left: "50%", top: portrait ? "58.5%" : "62%" };
        case "top":
          return { left: "50%", top: portrait ? "32%" : "27%" };
        case "left":
          return { left: portrait ? "29%" : "33%", top: portrait ? "47%" : shortLandscape ? "46%" : "48%" };
        case "right":
          return { left: portrait ? "71%" : "67%", top: portrait ? "47%" : shortLandscape ? "46%" : "48%" };
        default:
          return { left: "50%", top: "50%" };
      }
    },
    [portrait, shortLandscape],
  );

  const avatarPos = useCallback(
    (edge: TableSeatEdge): CSSProperties => {
      switch (edge) {
        case "bottom":
          return portrait
            ? {
                left: "max(10px, env(safe-area-inset-left))",
                bottom: `calc(${cockpitBottom}px + env(safe-area-inset-bottom))`,
              }
            : {
                left: "max(18px, env(safe-area-inset-left))",
                bottom: "max(16px, env(safe-area-inset-bottom))",
              };
        case "top":
          return {
            left: "50%",
            top: `calc(${portrait ? 60 : 54}px + env(safe-area-inset-top))`,
            transform: "translateX(-50%)",
          };
        case "left":
          return {
            left: "max(6px, env(safe-area-inset-left))",
            top: portrait ? "33%" : "19%",
          };
        case "right":
          return {
            right: "max(6px, env(safe-area-inset-right))",
            top: portrait ? "33%" : "19%",
          };
        default:
          return {};
      }
    },
    [cockpitBottom, portrait],
  );

  const avatarStylesBySeat = useMemo(
    () =>
      Array.from({ length: playerCount }, (_, i) => ({
        position: "absolute" as const,
        zIndex: 40,
        "--seat-delay": `${i * 110}ms`,
        ...avatarPos(seatEdge(i)),
      } as CSSProperties)),
    [avatarPos, playerCount, seatEdge],
  );

  const seatDepositPos = useCallback(
    (uiIdx: number) => depositPos(seatEdge(uiIdx)),
    [depositPos, seatEdge],
  );

  return {
    portrait,
    shortLandscape,
    youW,
    botW,
    depW,
    deckW,
    fanHy,
    fanHb,
    cockpitBottom,
    tableInset,
    tableCenterTop,
    handArcWidth,
    handArcHeight,
    oppArcWidth,
    oppArcHeight,
    playerHandTuckY,
    sideEdgeTop,
    seatEdge,
    fanAnchor,
    depositPos,
    avatarPos,
    avatarStylesBySeat,
    seatDepositPos,
  };
}
