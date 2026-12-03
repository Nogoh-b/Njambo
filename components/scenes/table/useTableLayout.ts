"use client";

/* ═══════════════ Géométrie responsive de la table de jeu ═══════════════
   Centralise les dimensions de cartes, ancres des sièges, dépôts, avatars,
   arches, docks sociaux/pouvoirs et panoramique stéréo par siège.
   - Variante `classic` : 100 % identique à la géométrie historique.
   - 5 variantes temps réel (`squircle_rail`, `diamond_sabot`, `thumb_console`,
     `octo_pro`, `perspective_25d`) : exploitent tout l'espace disponible et
     gardent les mains en éventail des adversaires toujours visibles. */

import { useCallback, useMemo, type CSSProperties } from "react";
import { PLAYER_HAND_ARC_ASPECT, type PlayerHandArcAnchor } from "@/components/table/PlayerHandArc";
import type { TableSeatEdge } from "@/components/ui/TableLayout";
import {
  DEFAULT_TABLE_LAYOUT_CONFIG,
  type TableLayoutConfig,
  type TableLayoutVariant,
} from "@/domain/tableExperience";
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

export interface FanAnchorPose {
  left: string;
  top: string;
  angle: number;
}

export interface PointPercent {
  left: string;
  top: string;
}

export interface TableLayoutGeometry {
  variant: TableLayoutVariant;
  opponentHandScalePct: number;
  portrait: boolean;
  shortLandscape: boolean;
  youW: number;
  botW: number;
  depW: number;
  deckW: number;
  fanHy: number;
  fanHb: number;
  cockpitBottom: number;
  tableInset: string;
  tableCenterTop: string;
  handArcWidth: number;
  handArcHeight: number;
  oppArcWidth: number;
  oppArcHeight: number;
  playerHandTuckY: number;
  sideEdgeTop: string;
  /** Garde les mains adverses entièrement visibles au repos (sans recul hors bord). */
  alwaysVisibleOppHands: boolean;
  /** Échelle au repos / actif de la main du joueur local. */
  playerRestScale: number;
  /** Échelle au repos / actif des mains adverses. */
  oppRestScale: number;
  oppExpandedScale: number;
  /** Décalage vertical (repère pivoté) des mains adverses au repos / actif. */
  oppRestDy: number;
  oppExpandedDy: number;
  /** Utilise des capsules horizontales compactes pour les adversaires. */
  compactOpponentAvatar: boolean;
  /** Affiche la pioche en sabot latéral après la distribution (`diamond_sabot`). */
  sabotMode: boolean;
  sabotPos: PointPercent;
  /** Affiche le pupitre acajou en bas (`thumb_console`). */
  showThumbConsole: boolean;
  consoleHeightPx: number;
  /** Affiche le rail tactique droit permanent (`octo_pro` desktop / paysage large). */
  showProSideRail: boolean;
  proRailWidthPx: number;
  /** Affiche les arches cosmétiques sur tous les joueurs (bords fixes en `classic`, ancrées à chaque main sur les 5 nouvelles). */
  showOpponentEdgeArcs: boolean;
  /** Ancrage libre de l'arche cosmétique par siège (`undefined` = bord classique). */
  arcAnchor: (edge: TableSeatEdge, seatIdx?: number) => PlayerHandArcAnchor | undefined;
  /** Active l'inclinaison 2.5D de la variante `perspective_25d`. */
  builtIn25D: boolean;
  /** Placement précis des commandes HUD (zéro chevauchement). */
  powerTrayBottom: number | undefined;
  powerTrayCurved: boolean;
  turnStatusBottomOffset: (hasPowersOnTable: boolean, isTestPowerMode: boolean) => number;
  socialBottomOffset: number;
  socialLeftOffsetPx: number;
  rafaleBottomOffset: number;
  seatEdge: (i: number) => TableSeatEdge;
  fanAnchor: (edge: TableSeatEdge, seatIdx?: number) => FanAnchorPose;
  depositPos: (edge: TableSeatEdge, seatIdx?: number) => PointPercent;
  avatarPos: (edge: TableSeatEdge, seatIdx?: number) => CSSProperties;
  avatarStylesBySeat: CSSProperties[];
  seatDepositPos: (uiIdx: number) => PointPercent;
}

/** Calcul pur de toute la géométrie de table pour une variante donnée (utilisable hors React & dans les tests). */
export function computeTableLayoutGeometry(
  vp: Viewport,
  cfg: GameConfig,
  playerCount: number,
  layoutConfig: TableLayoutConfig = DEFAULT_TABLE_LAYOUT_CONFIG,
): TableLayoutGeometry {
  const variant: TableLayoutVariant = layoutConfig?.variant ?? "classic";
  const opponentHandScalePct = Math.max(55, Math.min(100, layoutConfig?.opponentHandScalePct ?? 75));
  const oppUserFactor = opponentHandScalePct / 100;

  const portrait = vp.portrait;
  const shortLandscape = !portrait && vp.h <= 620;
  const showProSideRail = variant === "octo_pro" && !portrait && vp.w >= 900;
  const proRailWidthPx = showProSideRail ? (vp.w >= 1120 ? 284 : 238) : 0;
  const stageW = Math.max(320, vp.w - proRailWidthPx);
  const vmin = Math.min(stageW, vp.h);

  const seatEdge = (i: number): TableSeatEdge => seatEdgeFor(i, playerCount);

  /* ═══════════════ VARIANTE HISTORIQUE : `classic` (100 % inchangée) ═══════════════ */
  if (variant === "classic") {
    const baseYouW = Math.max(50, Math.min(78, Math.min(vp.w, vp.h) * 0.168));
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

    const fanAnchor = (edge: TableSeatEdge): FanAnchorPose => {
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
    };

    const depositPos = (edge: TableSeatEdge): PointPercent => {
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
    };

    const avatarPos = (edge: TableSeatEdge): CSSProperties => {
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
    };

    const avatarStylesBySeat = Array.from({ length: playerCount }, (_, i) => ({
      position: "absolute" as const,
      zIndex: 40,
      "--seat-delay": `${i * 110}ms`,
      ...avatarPos(seatEdge(i)),
    }) as CSSProperties);

    return {
      variant,
      opponentHandScalePct,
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
      alwaysVisibleOppHands: false,
      playerRestScale: 0.74,
      oppRestScale: 0.72,
      oppExpandedScale: 1.04,
      oppRestDy: Math.round(fanHb * 0.24),
      oppExpandedDy: -Math.round(fanHb * 0.3),
      compactOpponentAvatar: false,
      sabotMode: false,
      sabotPos: { left: "50%", top: tableCenterTop },
      showThumbConsole: false,
      consoleHeightPx: 0,
      showProSideRail: false,
      proRailWidthPx: 0,
      showOpponentEdgeArcs: true,
      arcAnchor: () => undefined,
      builtIn25D: false,
      powerTrayBottom: portrait ? cockpitBottom : undefined,
      powerTrayCurved: false,
      turnStatusBottomOffset: (hasPowersOnTable, isTestPowerMode) =>
        portrait
          ? cockpitBottom + (hasPowersOnTable && !isTestPowerMode ? 64 : 54)
          : Math.round(fanHy * (vp.h <= 520 ? 1.24 : 1.44)),
      socialBottomOffset: portrait ? cockpitBottom + 44 : 18,
      socialLeftOffsetPx: 0,
      rafaleBottomOffset: portrait ? cockpitBottom + 96 : 74,
      seatEdge,
      fanAnchor,
      depositPos,
      avatarPos,
      avatarStylesBySeat,
      seatDepositPos: (uiIdx: number) => depositPos(seatEdge(uiIdx)),
    };
  }

  /* ═══════════════ LES 5 NOUVELLES DISPOSITIONS (MAINS ADVERSES TOUJOURS VISIBLES) ═══════════════ */
  const playerScale = (cfg.playerCardScale ?? 100) / 100;
  const oppConfigScale = (cfg.opponentCardScale ?? 92) / 100;
  const heroBoost =
    variant === "perspective_25d"
      ? 1.08
      : variant === "thumb_console"
        ? 1.07
        : variant === "octo_pro" && showProSideRail
          ? 1.09
          : 1.04;
  const baseYouW = Math.max(52, Math.min(82, vmin * 0.172 * heroBoost));
  const youW = Math.round(Math.max(46, Math.min(114, baseYouW * playerScale)));

  // Mains adverses compactes & 100 % visibles, modulées en temps réel par `opponentHandScalePct` (55–100 %).
  const oppCountTightener = portrait && playerCount >= 4 && (variant === "diamond_sabot" || variant === "thumb_console") ? 0.84 : 1;
  const oppBaseRatio = portrait ? 0.56 : shortLandscape ? 0.54 : 0.62;
  const botW = Math.round(
    Math.max(
      24,
      Math.min(72, youW * oppBaseRatio * Math.min(1.05, oppConfigScale) * oppUserFactor * oppCountTightener),
    ),
  );

  const depBoost = variant === "diamond_sabot" ? 0.88 : variant === "perspective_25d" ? 0.78 : 0.77;
  const depW = Math.round(Math.max(40, Math.min(92, youW * depBoost)));
  const deckW = Math.round(youW * (variant === "diamond_sabot" ? 0.56 : 0.62));
  const fanHy = youW * 1.45;
  const fanHb = botW * 1.45;

  const showThumbConsole = variant === "thumb_console";
  const consoleHeightPx = showThumbConsole ? (portrait ? 202 : shortLandscape ? 106 : 142) : 0;
  const cockpitBottom = showThumbConsole
    ? portrait
      ? 12
      : 14
    : Math.round(fanHy * (portrait ? 0.96 : 0.92)) + 8;

  // Dimensions des plateaux par variante
  let tableInset: string;
  let tableCenterTop: string;
  if (variant === "squircle_rail") {
    tableInset = portrait
      ? "54px 10px 158px 10px"
      : shortLandscape
        ? "46px 14px 74px 14px"
        : "56px 22px 110px 22px";
    tableCenterTop = portrait ? "44%" : "46%";
  } else if (variant === "diamond_sabot") {
    tableInset = portrait
      ? "134px 12px 150px 12px"
      : shortLandscape
        ? "48px 16px 76px 16px"
        : "58px 26px 114px 26px";
    tableCenterTop = portrait ? "48%" : "48%";
  } else if (variant === "thumb_console") {
    tableInset = portrait
      ? "142px 10px 210px 10px"
      : shortLandscape
        ? "48px 16px 112px 16px"
        : "58px 22px 148px 22px";
    tableCenterTop = portrait ? "46%" : "44%";
  } else if (variant === "octo_pro") {
    tableInset = showProSideRail
      ? shortLandscape
        ? "14px 14px 72px 14px"
        : "18px 20px 100px 20px"
      : portrait
        ? "54px 8px 154px 8px"
        : "48px 14px 78px 14px";
    tableCenterTop = showProSideRail ? "46%" : portrait ? "45%" : "46%";
  } else {
    // perspective_25d
    tableInset = portrait
      ? "11% 5% 15.5% 5%"
      : shortLandscape
        ? "12% 7% 14.5% 7%"
        : "10% 6% 14.5% 6%";
    tableCenterTop = portrait ? "47%" : "47%";
  }

  // Aide : tribune haute en portrait pour `diamond_sabot` et `thumb_console`
  const isTopTribunePortrait = portrait && (variant === "diamond_sabot" || variant === "thumb_console");

  // Arche héroïque joueur (élargie en 2.5D pour l'effet Orbite) + arches adverses proportionnelles à leurs mains
  const arcWidthBoost = variant === "perspective_25d" ? 0.98 : 0.92;
  const targetArcHeight = Math.round(fanHy * (portrait ? (variant === "perspective_25d" ? 1.42 : 1.24) : shortLandscape ? 1.12 : 1.32));
  const handArcWidth = Math.min(Math.round(stageW * arcWidthBoost), Math.round(targetArcHeight * PLAYER_HAND_ARC_ASPECT));
  const handArcHeight = Math.round(handArcWidth / PLAYER_HAND_ARC_ASPECT);
  const oppArcMaxW = isTopTribunePortrait && playerCount >= 4 ? Math.round(stageW * 0.31) : Math.round(vmin * 0.44);
  const oppArcWidth = Math.min(oppArcMaxW, Math.max(96, Math.round(botW * 4.35)));
  const oppArcHeight = Math.round(oppArcWidth / PLAYER_HAND_ARC_ASPECT);

  // Main du joueur local beaucoup plus lisible (et 100 % entière sur Pupitre Pouce)
  const playerHandTuckY = showThumbConsole ? 0 : Math.round(fanHy * 0.24);
  const playerRestScale = showThumbConsole ? 0.94 : variant === "perspective_25d" ? 0.9 : 0.86;
  const sideEdgeTop = portrait ? "42%" : "44%";

  // Placement du sabot latéral pour `diamond_sabot`
  const sabotMode = variant === "diamond_sabot";
  const sabotPos: PointPercent = portrait
    ? { left: "34px", top: "24%" }
    : shortLandscape
      ? { left: "48px", top: "62%" }
      : { left: "66px", top: "59%" };

  // Aide : diagonale haute à 3 joueurs (supprime le vide haut de l'ovale actuel !)
  const isDiagonal3P =
    playerCount === 3 &&
    !isTopTribunePortrait &&
    (variant === "squircle_rail" || variant === "octo_pro" || variant === "perspective_25d" || variant === "diamond_sabot" || variant === "thumb_console");

  const topAvatarPx = showProSideRail
    ? shortLandscape
      ? 14
      : 20
    : portrait
      ? isTopTribunePortrait
        ? 48
        : 54
      : shortLandscape
        ? 44
        : 54;

  const topFanOffsetPx = topAvatarPx + (portrait ? 54 : shortLandscape ? 46 : 58);

  const fanAnchor = (edge: TableSeatEdge, seatIdx?: number): FanAnchorPose => {
    const idx = seatIdx ?? (edge === "bottom" ? 0 : 1);
    if (edge === "bottom" || idx === 0) {
      if (showThumbConsole) {
        const yFromBottom = portrait ? 104 : shortLandscape ? 46 : 64;
        return {
          left: "50%",
          top: `calc(100% - ${yFromBottom}px - env(safe-area-inset-bottom))`,
          angle: 0,
        };
      }
      const bleedY = Math.round(fanHy * (portrait ? 0.44 : shortLandscape ? 0.44 : 0.48));
      return {
        left: "50%",
        top: `calc(100% - ${bleedY}px - env(safe-area-inset-bottom))`,
        angle: 0,
      };
    }

    // Tribune haute portrait (2J / 3J / 4J) : tous les éventails visibles en haut du tapis
    if (isTopTribunePortrait) {
      const oppIdx = idx - 1;
      const oppCount = Math.max(1, playerCount - 1);
      const xs = oppCount === 1 ? ["50%"] : oppCount === 2 ? ["25%", "75%"] : ["18%", "50%", "82%"];
      const angles = oppCount === 1 ? [180] : oppCount === 2 ? [170, 190] : [174, 180, 186];
      return {
        left: xs[oppIdx] ?? "50%",
        top: `calc(${topFanOffsetPx}px + env(safe-area-inset-top))`,
        angle: angles[oppIdx] ?? 180,
      };
    }

    // Diagonale 10h / 2h à 3 joueurs : exploite tout le haut de la table !
    if (isDiagonal3P && (edge === "left" || edge === "right")) {
      const isLeft = edge === "left";
      return {
        left: portrait ? (isLeft ? "22%" : "78%") : isLeft ? "20%" : "80%",
        top: `calc(${topFanOffsetPx + (portrait ? 6 : 2)}px + env(safe-area-inset-top))`,
        angle: isLeft ? 162 : 198,
      };
    }

    if (edge === "top") {
      return {
        left: "50%",
        top: `calc(${topFanOffsetPx}px + env(safe-area-inset-top))`,
        angle: 180,
      };
    }

    // 4 joueurs gauche / droite : éventails 100 % DANS l'écran (zéro rognage)
    const sideInsetPx = Math.round(Math.max(36, botW * 1.45));
    const sideTopPct = portrait
      ? variant === "perspective_25d"
        ? "37%"
        : "40%"
      : shortLandscape
        ? "48%"
        : "47%";
    if (edge === "left") {
      return { left: `${sideInsetPx}px`, top: sideTopPct, angle: 112 };
    }
    return { left: `calc(100% - ${sideInsetPx}px)`, top: sideTopPct, angle: 248 };
  };

  const depositPos = (edge: TableSeatEdge, seatIdx?: number): PointPercent => {
    const idx = seatIdx ?? (edge === "bottom" ? 0 : 1);
    if (edge === "bottom" || idx === 0) {
      if (variant === "diamond_sabot") return { left: "50%", top: portrait ? "60%" : "62%" };
      if (variant === "thumb_console") return { left: "50%", top: portrait ? "59%" : "60%" };
      if (variant === "perspective_25d") return { left: "50%", top: portrait ? "62%" : "62%" };
      return { left: "50%", top: portrait ? "60%" : showProSideRail ? "64%" : "62%" };
    }

    if (playerCount === 2) {
      return {
        left: "50%",
        top: variant === "diamond_sabot" ? (portrait ? "36%" : "35%") : portrait ? "31%" : "30%",
      };
    }

    if (playerCount === 3) {
      const isLeft = edge === "left";
      if (variant === "diamond_sabot") {
        return {
          left: portrait ? (isLeft ? "34%" : "66%") : isLeft ? "39%" : "61%",
          top: portrait ? "39%" : "39%",
        };
      }
      return {
        left: portrait ? (isLeft ? "31%" : "69%") : isLeft ? "34%" : "66%",
        top: portrait ? "36%" : "38%",
      };
    }

    // 4 joueurs
    if (edge === "top") {
      return {
        left: "50%",
        top: variant === "diamond_sabot" ? (portrait ? "34%" : "33%") : portrait ? "29%" : "29%",
      };
    }
    const isLeft = edge === "left";
    if (variant === "diamond_sabot") {
      return {
        left: portrait ? (isLeft ? "28%" : "72%") : isLeft ? "36%" : "64%",
        top: portrait ? "48%" : "48%",
      };
    }
    return {
      left: portrait ? (isLeft ? "28%" : "72%") : isLeft ? "32%" : "68%",
      top: portrait ? "48%" : "48%",
    };
  };

  const avatarPos = (edge: TableSeatEdge, seatIdx?: number): CSSProperties => {
    const idx = seatIdx ?? (edge === "bottom" ? 0 : 1);
    if (edge === "bottom" || idx === 0) {
      if (showThumbConsole) {
        return {
          left: "max(10px, env(safe-area-inset-left))",
          bottom: `calc(${portrait ? 10 : 14}px + env(safe-area-inset-bottom))`,
        };
      }
      return portrait
        ? {
            left: "max(10px, env(safe-area-inset-left))",
            bottom: `calc(${cockpitBottom}px + env(safe-area-inset-bottom))`,
          }
        : {
            left: `max(${variant === "perspective_25d" ? 22 : 16}px, env(safe-area-inset-left))`,
            bottom: `max(${variant === "perspective_25d" ? 18 : 14}px, env(safe-area-inset-bottom))`,
          };
    }

    if (isTopTribunePortrait) {
      const oppIdx = idx - 1;
      const oppCount = Math.max(1, playerCount - 1);
      if (oppCount === 1) {
        return { left: "50%", top: `calc(${topAvatarPx}px + env(safe-area-inset-top))`, transform: "translateX(-50%)" };
      }
      if (oppCount === 2) {
        return oppIdx === 0
          ? { left: "max(10px, env(safe-area-inset-left))", top: `calc(${topAvatarPx}px + env(safe-area-inset-top))` }
          : { right: "max(10px, env(safe-area-inset-right))", top: `calc(${topAvatarPx}px + env(safe-area-inset-top))` };
      }
      if (oppIdx === 0) return { left: "max(6px, env(safe-area-inset-left))", top: `calc(${topAvatarPx}px + env(safe-area-inset-top))` };
      if (oppIdx === 1) return { left: "50%", top: `calc(${topAvatarPx}px + env(safe-area-inset-top))`, transform: "translateX(-50%)" };
      return { right: "max(6px, env(safe-area-inset-right))", top: `calc(${topAvatarPx}px + env(safe-area-inset-top))` };
    }

    if (isDiagonal3P && (edge === "left" || edge === "right")) {
      const horizMargin = portrait ? 12 : variant === "perspective_25d" ? 28 : 22;
      return edge === "left"
        ? { left: `max(${horizMargin}px, env(safe-area-inset-left))`, top: `calc(${topAvatarPx + 4}px + env(safe-area-inset-top))` }
        : { right: `max(${horizMargin}px, env(safe-area-inset-right))`, top: `calc(${topAvatarPx + 4}px + env(safe-area-inset-top))` };
    }

    if (edge === "top") {
      return {
        left: "50%",
        top: `calc(${topAvatarPx}px + env(safe-area-inset-top))`,
        transform: "translateX(-50%)",
      };
    }

    // 4 joueurs gauche / droite
    const sideAvatarTop = portrait
      ? variant === "perspective_25d"
        ? "26%"
        : "27%"
      : shortLandscape
        ? "26%"
        : "31%";
    return edge === "left"
      ? { left: "max(8px, env(safe-area-inset-left))", top: sideAvatarTop }
      : { right: "max(8px, env(safe-area-inset-right))", top: sideAvatarTop };
  };

  const avatarStylesBySeat = Array.from({ length: playerCount }, (_, i) => ({
    position: "absolute" as const,
    zIndex: 40,
    "--seat-delay": `${i * 110}ms`,
    ...avatarPos(seatEdge(i), i),
  }) as CSSProperties);

  // Placement des contrôles bas : ZERO collision Avatar / Social en Portrait ET en Paysage/Bureau !
  const powerTrayBottom = showThumbConsole
    ? portrait
      ? 10
      : 14
    : portrait
      ? cockpitBottom
      : variant === "perspective_25d"
        ? 18
        : 14;

  const socialBottomOffset = showThumbConsole
    ? portrait
      ? 12
      : 16
    : portrait
      ? cockpitBottom + 4
      : variant === "perspective_25d"
        ? 20
        : 16;

  // À droite de la capsule Avatar compacte (~154 px en portrait, ~180 px en paysage) → 0 chevauchement !
  const socialLeftOffsetPx = portrait ? 156 : variant === "perspective_25d" ? 196 : 186;

  const turnStatusBottomOffset = (hasPowersOnTable: boolean, isTestPowerMode: boolean) => {
    if (showThumbConsole) {
      return portrait ? 186 : shortLandscape ? 94 : 130;
    }
    if (portrait) {
      return cockpitBottom + (hasPowersOnTable && !isTestPowerMode ? 54 : 48);
    }
    if (variant === "perspective_25d") {
      return Math.round(fanHy * (shortLandscape ? 1.18 : 1.38));
    }
    return Math.round(fanHy * (shortLandscape ? 1.14 : 1.32));
  };

  const rafaleBottomOffset = portrait ? cockpitBottom + 88 : 74;

  const arcAnchor = (edge: TableSeatEdge, seatIdx?: number): PlayerHandArcAnchor | undefined => {
    const idx = seatIdx ?? (edge === "bottom" ? 0 : 1);
    if (edge === "bottom" || idx === 0) {
      if (!showThumbConsole) return undefined;
      const pose = fanAnchor("bottom", 0);
      return {
        ...pose,
        baseOffsetPx: Math.round(fanHy * 0.56),
      };
    }
    const pose = fanAnchor(edge, idx);
    return {
      ...pose,
      baseOffsetPx: Math.round(fanHb * 0.56),
    };
  };

  return {
    variant,
    opponentHandScalePct,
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
    alwaysVisibleOppHands: true,
    playerRestScale,
    oppRestScale: 0.94,
    oppExpandedScale: 1.08,
    oppRestDy: 0,
    oppExpandedDy: -Math.round(fanHb * 0.14),
    compactOpponentAvatar: true,
    sabotMode,
    sabotPos,
    showThumbConsole,
    consoleHeightPx,
    showProSideRail,
    proRailWidthPx,
    showOpponentEdgeArcs: true,
    arcAnchor,
    builtIn25D: variant === "perspective_25d",
    powerTrayBottom,
    powerTrayCurved: variant === "perspective_25d",
    turnStatusBottomOffset,
    socialBottomOffset,
    socialLeftOffsetPx,
    rafaleBottomOffset,
    seatEdge,
    fanAnchor,
    depositPos,
    avatarPos,
    avatarStylesBySeat,
    seatDepositPos: (uiIdx: number) => depositPos(seatEdge(uiIdx), uiIdx),
  };
}

export function useTableLayout(
  vp: Viewport,
  cfg: GameConfig,
  playerCount: number,
  layoutConfig: TableLayoutConfig = DEFAULT_TABLE_LAYOUT_CONFIG,
): TableLayoutGeometry {
  const variant = layoutConfig.variant;
  const oppPct = layoutConfig.opponentHandScalePct;
  const geom = useMemo(
    () => computeTableLayoutGeometry(vp, cfg, playerCount, { variant, opponentHandScalePct: oppPct }),
    [vp, cfg, playerCount, variant, oppPct],
  );

  // Stabilise les callbacks retournés pour les sous-composants mémoïsés
  const seatEdge = useCallback((i: number) => geom.seatEdge(i), [geom]);
  const fanAnchor = useCallback((edge: TableSeatEdge, seatIdx?: number) => geom.fanAnchor(edge, seatIdx), [geom]);
  const depositPos = useCallback((edge: TableSeatEdge, seatIdx?: number) => geom.depositPos(edge, seatIdx), [geom]);
  const avatarPos = useCallback((edge: TableSeatEdge, seatIdx?: number) => geom.avatarPos(edge, seatIdx), [geom]);
  const arcAnchor = useCallback((edge: TableSeatEdge, seatIdx?: number) => geom.arcAnchor(edge, seatIdx), [geom]);
  const seatDepositPos = useCallback((uiIdx: number) => geom.seatDepositPos(uiIdx), [geom]);

  return {
    ...geom,
    seatEdge,
    fanAnchor,
    depositPos,
    avatarPos,
    arcAnchor,
    seatDepositPos,
  };
}
