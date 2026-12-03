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

  /* ═══════════════ LES 5 NOUVELLES DISPOSITIONS (PACK RESPIRATION · MAINS VISIBLES · ARCHES TOUS) ═══════════════ */
  const playerScale = (cfg.playerCardScale ?? 100) / 100;
  const oppConfigScale = (cfg.opponentCardScale ?? 92) / 100;
  const heroBoost =
    variant === "perspective_25d"
      ? 1.05
      : variant === "thumb_console"
        ? 1.05
        : variant === "octo_pro" && showProSideRail
          ? 1.08
          : 1.02;
  const showThumbConsole = variant === "thumb_console";
  // En portrait 4 joueurs, on calibre légèrement la largeur de main pour laisser les coins bas libres (avatar + pouvoirs sur 1 seul étage).
  const portrait4Tighten = portrait && playerCount >= 4 && !showThumbConsole ? 0.94 : 1;
  const baseYouW = Math.max(50, Math.min(80, vmin * 0.168 * heroBoost * portrait4Tighten));
  const youW = Math.round(Math.max(46, Math.min(112, baseYouW * playerScale)));

  // Mains adverses compactes & 100 % visibles, modulées en temps réel par `opponentHandScalePct` (55–100 %).
  const isPortraitHorizon = portrait;
  const oppCountTightener = isPortraitHorizon && playerCount >= 4 ? 0.8 : 0.94;
  const oppBaseRatio = portrait ? 0.52 : shortLandscape ? 0.52 : 0.58;
  const botW = Math.round(
    Math.max(
      24,
      Math.min(68, youW * oppBaseRatio * Math.min(1.05, oppConfigScale) * oppUserFactor * oppCountTightener),
    ),
  );

  const depBoost = variant === "diamond_sabot" ? 0.86 : variant === "perspective_25d" ? 0.8 : 0.79;
  const depW = Math.round(Math.max(40, Math.min(90, youW * depBoost)));
  const deckW = Math.round(youW * 0.56);
  const fanHy = youW * 1.45;
  const fanHb = botW * 1.45;

  const consoleHeightPx = showThumbConsole ? (portrait ? 176 : shortLandscape ? 100 : 134) : 0;
  // Bas en 1 seul étage sur mobile portrait (libère +55 à +70 px de feutre vert)
  const cockpitBottom = showThumbConsole
    ? portrait
      ? 10
      : 14
    : portrait
      ? 10
      : Math.round(fanHy * 0.88) + 8;

  // Dimensions des plateaux par variante — rebords proches des bords pour maximiser le feutre libre
  let tableInset: string;
  let tableCenterTop: string;
  if (variant === "squircle_rail") {
    tableInset = portrait
      ? "104px 6px 96px 6px"
      : shortLandscape
        ? "42px 10px 66px 10px"
        : "50px 16px 96px 16px";
    tableCenterTop = portrait ? "49%" : "47%";
  } else if (variant === "diamond_sabot") {
    tableInset = portrait
      ? "108px 8px 98px 8px"
      : shortLandscape
        ? "44px 12px 68px 12px"
        : "52px 20px 98px 20px";
    tableCenterTop = portrait ? "49%" : "48%";
  } else if (variant === "thumb_console") {
    tableInset = portrait
      ? "110px 6px 182px 6px"
      : shortLandscape
        ? "44px 12px 104px 12px"
        : "52px 18px 138px 18px";
    tableCenterTop = portrait ? "46%" : "45%";
  } else if (variant === "octo_pro") {
    tableInset = showProSideRail
      ? shortLandscape
        ? "12px 12px 66px 12px"
        : "16px 16px 92px 16px"
      : portrait
        ? "104px 6px 96px 6px"
        : "44px 10px 70px 10px";
    tableCenterTop = showProSideRail ? "46%" : portrait ? "49%" : "47%";
  } else {
    // perspective_25d
    tableInset = portrait
      ? "106px 4% 98px 4%"
      : shortLandscape
        ? "10% 5% 13% 5%"
        : "8.5% 4.5% 12.5% 4.5%";
    tableCenterTop = portrait ? "49%" : "47%";
  }

  // Arches présentes sur TOUS les joueurs, affinées pour les adversaires (zéro surcharge)
  const arcWidthBoost = variant === "perspective_25d" ? 0.94 : 0.88;
  const targetArcHeight = Math.round(fanHy * (portrait ? (variant === "perspective_25d" ? 1.26 : 1.14) : shortLandscape ? 1.06 : 1.24));
  const handArcWidth = Math.min(Math.round(stageW * arcWidthBoost), Math.round(targetArcHeight * PLAYER_HAND_ARC_ASPECT));
  const handArcHeight = Math.round(handArcWidth / PLAYER_HAND_ARC_ASPECT);
  const oppArcMaxW = isPortraitHorizon && playerCount >= 4 ? Math.round(stageW * 0.26) : Math.round(vmin * 0.34);
  const oppArcWidth = Math.min(oppArcMaxW, Math.max(80, Math.round(botW * 3.15)));
  const oppArcHeight = Math.round(oppArcWidth / PLAYER_HAND_ARC_ASPECT);

  // Main du joueur local bien lisible
  const playerHandTuckY = showThumbConsole ? 0 : Math.round(fanHy * 0.2);
  const playerRestScale = showThumbConsole ? 0.94 : variant === "perspective_25d" ? 0.9 : 0.86;
  const sideEdgeTop = portrait ? "42%" : "45%";

  // Sabot latéral actif après la donne sur les 5 dispositions modernes → libère tout le cœur du tapis !
  const sabotMode = true;
  const sabotPos: PointPercent = portrait
    ? { left: "34px", top: variant === "thumb_console" ? "26%" : "25%" }
    : shortLandscape
      ? { left: "46px", top: "62%" }
      : { left: "62px", top: "60%" };

  // Diagonale 10h / 2h à 3 joueurs en paysage (en portrait, l'horizon haut gère 2J / 3J / 4J)
  const isDiagonal3P = playerCount === 3 && !isPortraitHorizon;

  const topAvatarPx = showProSideRail
    ? shortLandscape
      ? 12
      : 16
    : portrait
      ? 46
      : shortLandscape
        ? 42
        : 48;

  // Pods adverses soudés (avatar + main serrée juste dessous, plus de vide inutile)
  const topFanOffsetPx = topAvatarPx + (portrait ? 40 : shortLandscape ? 42 : 48);

  const fanAnchor = (edge: TableSeatEdge, seatIdx?: number): FanAnchorPose => {
    const idx = seatIdx ?? (edge === "bottom" ? 0 : 1);
    if (edge === "bottom" || idx === 0) {
      if (showThumbConsole) {
        const yFromBottom = portrait ? 92 : shortLandscape ? 44 : 60;
        return {
          left: "50%",
          top: `calc(100% - ${yFromBottom}px - env(safe-area-inset-bottom))`,
          angle: 0,
        };
      }
      const bleedY = Math.round(fanHy * (portrait ? 0.42 : shortLandscape ? 0.42 : 0.46));
      return {
        left: "50%",
        top: `calc(100% - ${bleedY}px - env(safe-area-inset-bottom))`,
        angle: 0,
      };
    }

    // Horizon courbe en haut (portrait 2J / 3J / 4J) : libère 100 % des bords gauche et droit du tapis !
    if (isPortraitHorizon) {
      const oppIdx = idx - 1;
      const oppCount = Math.max(1, playerCount - 1);
      const xs = oppCount === 1 ? ["50%"] : oppCount === 2 ? ["25%", "75%"] : ["17%", "50%", "83%"];
      const angles = oppCount === 1 ? [180] : oppCount === 2 ? [168, 192] : [166, 180, 194];
      // En 2.5D à 4 joueurs, les pods latéraux descendent de 10 px pour épouser l'arc de profondeur
      const arcDropPx =
        variant === "perspective_25d" && oppCount === 3 && (oppIdx === 0 || oppIdx === 2) ? 10 : 0;
      return {
        left: xs[oppIdx] ?? "50%",
        top: `calc(${topFanOffsetPx + arcDropPx}px + env(safe-area-inset-top))`,
        angle: angles[oppIdx] ?? 180,
      };
    }

    // Paysage 3 joueurs : diagonale 10h / 2h
    if (isDiagonal3P && (edge === "left" || edge === "right")) {
      const isLeft = edge === "left";
      return {
        left: isLeft ? "20%" : "80%",
        top: `calc(${topFanOffsetPx + 2}px + env(safe-area-inset-top))`,
        angle: isLeft ? 164 : 196,
      };
    }

    if (edge === "top") {
      return {
        left: "50%",
        top: `calc(${topFanOffsetPx}px + env(safe-area-inset-top))`,
        angle: 180,
      };
    }

    // Paysage 4 joueurs gauche / droite : collés proprement aux flancs
    const sideInsetPx = Math.round(Math.max(32, botW * 1.32));
    const sideTopPct = shortLandscape ? "48%" : "47%";
    if (edge === "left") {
      return { left: `${sideInsetPx}px`, top: sideTopPct, angle: 108 };
    }
    return { left: `calc(100% - ${sideInsetPx}px)`, top: sideTopPct, angle: 252 };
  };

  const depositPos = (edge: TableSeatEdge, seatIdx?: number): PointPercent => {
    const idx = seatIdx ?? (edge === "bottom" ? 0 : 1);
    if (edge === "bottom" || idx === 0) {
      if (variant === "thumb_console") return { left: "50%", top: portrait ? "58%" : "60%" };
      return { left: "50%", top: portrait ? "62%" : showProSideRail ? "63%" : "61%" };
    }

    if (playerCount === 2) {
      return {
        left: "50%",
        top: portrait ? "36%" : "32%",
      };
    }

    if (playerCount === 3) {
      const isLeft = edge === "left";
      return {
        left: portrait ? (isLeft ? "32%" : "68%") : isLeft ? "36%" : "64%",
        top: portrait ? "40%" : "39%",
      };
    }

    // 4 joueurs — losange central aéré (zéro collision avec la pioche garée en sabot ni avec les flancs)
    if (edge === "top") {
      return {
        left: "50%",
        top: portrait ? "35%" : "31%",
      };
    }
    const isLeft = edge === "left";
    return {
      left: portrait ? (isLeft ? "27%" : "73%") : isLeft ? "33%" : "67%",
      top: portrait ? "49%" : "47%",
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
            // Angle bas-gauche sur le même étage que ta main → supprime le double étage !
            left: "max(8px, env(safe-area-inset-left))",
            bottom: `calc(10px + env(safe-area-inset-bottom))`,
          }
        : {
            left: `max(${variant === "perspective_25d" ? 20 : 14}px, env(safe-area-inset-left))`,
            bottom: `max(${variant === "perspective_25d" ? 16 : 14}px, env(safe-area-inset-bottom))`,
          };
    }

    if (isPortraitHorizon) {
      const oppIdx = idx - 1;
      const oppCount = Math.max(1, playerCount - 1);
      const arcDropPx =
        variant === "perspective_25d" && oppCount === 3 && (oppIdx === 0 || oppIdx === 2) ? 10 : 0;
      const topCss = `calc(${topAvatarPx + arcDropPx}px + env(safe-area-inset-top))`;
      if (oppCount === 1) {
        return { left: "50%", top: topCss, transform: "translateX(-50%)" };
      }
      if (oppCount === 2) {
        return oppIdx === 0
          ? { left: "max(10px, env(safe-area-inset-left))", top: topCss }
          : { right: "max(10px, env(safe-area-inset-right))", top: topCss };
      }
      if (oppIdx === 0) return { left: "max(6px, env(safe-area-inset-left))", top: topCss };
      if (oppIdx === 1) return { left: "50%", top: topCss, transform: "translateX(-50%)" };
      return { right: "max(6px, env(safe-area-inset-right))", top: topCss };
    }

    if (isDiagonal3P && (edge === "left" || edge === "right")) {
      const horizMargin = variant === "perspective_25d" ? 24 : 18;
      return edge === "left"
        ? { left: `max(${horizMargin}px, env(safe-area-inset-left))`, top: `calc(${topAvatarPx + 2}px + env(safe-area-inset-top))` }
        : { right: `max(${horizMargin}px, env(safe-area-inset-right))`, top: `calc(${topAvatarPx + 2}px + env(safe-area-inset-top))` };
    }

    if (edge === "top") {
      return {
        left: "50%",
        top: `calc(${topAvatarPx}px + env(safe-area-inset-top))`,
        transform: "translateX(-50%)",
      };
    }

    // Paysage 4 joueurs gauche / droite
    const sideAvatarTop = shortLandscape ? "24%" : "29%";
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

  // Placement bas sur 1 seul étage en portrait : Avatar coin bas-gauche, Social juste au-dessus, Pouvoirs coin bas-droit
  const powerTrayBottom = showThumbConsole
    ? portrait
      ? 10
      : 14
    : portrait
      ? 12
      : variant === "perspective_25d"
        ? 16
        : 14;

  const socialBottomOffset = showThumbConsole
    ? portrait
      ? 60
      : 16
    : portrait
      ? 62
      : variant === "perspective_25d"
        ? 18
        : 16;

  // En portrait : Social ancré juste au-dessus de l'avatar bas-gauche (léger décalage de 2 px) ; en paysage : à droite de la capsule avatar
  const socialLeftOffsetPx = portrait ? 2 : variant === "perspective_25d" ? 182 : 172;

  const turnStatusBottomOffset = () => {
    if (showThumbConsole) {
      return portrait ? 168 : shortLandscape ? 90 : 122;
    }
    if (portrait) {
      // Juste au-dessus de ta main (libère +55 à +68 px de tapis par rapport à avant !)
      return Math.round(fanHy * 1.12) + 8;
    }
    if (variant === "perspective_25d") {
      return Math.round(fanHy * (shortLandscape ? 1.14 : 1.32));
    }
    return Math.round(fanHy * (shortLandscape ? 1.1 : 1.26));
  };

  const rafaleBottomOffset = portrait ? Math.round(fanHy * 1.18) + 48 : 74;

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
      baseOffsetPx: Math.round(fanHb * 0.52),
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
