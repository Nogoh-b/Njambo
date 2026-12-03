"use client";

import { memo, useEffect, useId, useRef, useState } from "react";
import type { CardFaceId } from "@/domain/cardFaces";
import {
  cardFaceBitmapKey,
  getCardFaceBitmap,
  scheduleCardFaceBitmapCache,
} from "@/lib/cardFaceBitmapCache";

/* ═══════════════ Rendu SVG des 10 faces de cartes Njambo ═══════════════
   100 % vectoriel (viewBox 100×145 = ratio exact 1 : 1,45 de PlayCard).
   Chaque carte génère des identifiants <defs> isolés via useId() afin d'éviter
   toute collision même lorsque la galerie admin affiche 55+ cartes à la fois. */

type CustomCardFaceId = Exclude<CardFaceId, "classique">;
type PipFamily = "classic" | "ndop" | "bold" | "jewel" | "carved";
type PipCoord = readonly [x: number, y: number, flip: 0 | 1];

const PIP_LAYOUTS: Record<string, readonly PipCoord[]> = {
  "2": [[50, 36, 0], [50, 109, 1]],
  "3": [[50, 35, 0], [50, 72.5, 0], [50, 110, 1]],
  "4": [[36.5, 36, 0], [63.5, 36, 0], [36.5, 109, 1], [63.5, 109, 1]],
  "5": [[36.5, 36, 0], [63.5, 36, 0], [50, 72.5, 0], [36.5, 109, 1], [63.5, 109, 1]],
  "6": [[36.5, 35, 0], [63.5, 35, 0], [36.5, 72.5, 0], [63.5, 72.5, 0], [36.5, 110, 1], [63.5, 110, 1]],
  "7": [[36.5, 35, 0], [63.5, 35, 0], [50, 53.5, 0], [36.5, 72.5, 0], [63.5, 72.5, 0], [36.5, 110, 1], [63.5, 110, 1]],
  "8": [[36.5, 35, 0], [63.5, 35, 0], [50, 53.5, 0], [36.5, 72.5, 0], [63.5, 72.5, 0], [50, 91.5, 1], [36.5, 110, 1], [63.5, 110, 1]],
  "9": [[36, 33, 0], [64, 33, 0], [36, 58, 0], [64, 58, 0], [50, 72.5, 0], [36, 87, 1], [64, 87, 1], [36, 112, 1], [64, 112, 1]],
  "10": [[36, 32, 0], [64, 32, 0], [50, 46, 0], [36, 59, 0], [64, 59, 0], [36, 86, 1], [64, 86, 1], [50, 99, 1], [36, 113, 1], [64, 113, 1]],
};

const PIP_COMPACT: Record<string, readonly PipCoord[]> = {
  "2": [[50, 40, 0], [50, 105, 1]],
  "3": [[50, 39, 0], [50, 72.5, 0], [50, 106, 1]],
  "4": [[37.5, 40, 0], [62.5, 40, 0], [37.5, 105, 1], [62.5, 105, 1]],
  "5": [[37.5, 40, 0], [62.5, 40, 0], [50, 72.5, 0], [37.5, 105, 1], [62.5, 105, 1]],
  "6": [[37.5, 39, 0], [62.5, 39, 0], [37.5, 72.5, 0], [62.5, 72.5, 0], [37.5, 106, 1], [62.5, 106, 1]],
  "7": [[37.5, 39, 0], [62.5, 39, 0], [50, 55.5, 0], [37.5, 72.5, 0], [62.5, 72.5, 0], [37.5, 106, 1], [62.5, 106, 1]],
  "8": [[37.5, 39, 0], [62.5, 39, 0], [50, 55.5, 0], [37.5, 72.5, 0], [62.5, 72.5, 0], [50, 89.5, 1], [37.5, 106, 1], [62.5, 106, 1]],
  "9": [[37, 37, 0], [63, 37, 0], [37, 60, 0], [63, 60, 0], [50, 72.5, 0], [37, 85, 1], [63, 85, 1], [37, 108, 1], [63, 108, 1]],
  "10": [[37, 36, 0], [63, 36, 0], [50, 48.5, 0], [37, 60.5, 0], [63, 60.5, 0], [37, 84.5, 1], [63, 84.5, 1], [50, 96.5, 1], [37, 109, 1], [63, 109, 1]],
};

const FALLBACK_PIP: readonly PipCoord[] = [[50, 72.5, 0]];

const CLASSIC_SPADE = "M 0,-9.5 C 1.7,-6.2 8.2,-1.6 8.2,2.8 C 8.2,5.8 5.8,7.3 3.4,7.3 C 1.8,7.3 0.9,6.4 0.5,5.4 C 0.7,7.2 1.4,8.6 3.2,9.5 L -3.2,9.5 C -1.4,8.6 -0.7,7.2 -0.5,5.4 C -0.9,6.4 -1.8,7.3 -3.4,7.3 C -5.8,7.3 -8.2,5.8 -8.2,2.8 C -8.2,-1.6 -1.7,-6.2 0,-9.5 Z";
const CLASSIC_HEART = "M 0,9.2 C -1.4,6.4 -8.6,1.6 -8.6,-3.2 C -8.6,-6.5 -6.0,-8.6 -3.3,-8.6 C -1.5,-8.6 -0.4,-7.5 0,-6.2 C 0.4,-7.5 1.5,-8.6 3.3,-8.6 C 6.0,-8.6 8.6,-6.5 8.6,-3.2 C 8.6,1.6 1.4,6.4 0,9.2 Z";
const CLASSIC_DIAMOND = "M 0,-9.6 Q 2.4,-2.4 7.8,0 Q 2.4,2.4 0,9.6 Q -2.4,2.4 -7.8,0 Q -2.4,-2.4 0,-9.6 Z";
const CLASSIC_CLUB = "M 0,-9.2 C 2.6,-9.2 4.3,-7.4 4.3,-5.1 C 4.3,-3.6 3.5,-2.5 2.4,-1.8 C 3.3,-2.3 4.3,-2.5 5.4,-2.4 C 7.5,-2.1 9.0,-0.2 8.7,2.0 C 8.4,4.2 6.5,5.6 4.4,5.4 C 2.7,5.2 1.5,4.2 0.8,3.1 C 0.9,5.8 1.7,8.0 3.4,9.3 L -3.4,9.3 C -1.7,8.0 -0.9,5.8 -0.8,3.1 C -1.5,4.2 -2.7,5.2 -4.4,5.4 C -6.5,5.6 -8.4,4.2 -8.7,2.0 C -9.0,-0.2 -7.5,-2.1 -5.4,-2.4 C -4.3,-2.5 -3.3,-2.3 -2.4,-1.8 C -3.5,-2.5 -4.3,-3.6 -4.3,-5.1 C -4.3,-7.4 -2.6,-9.2 0,-9.2 Z";

const BOLD_SPADE = "M 0,-9.6 C 2.2,-6.0 9.0,-1.2 9.0,2.9 C 9.0,6.2 6.2,7.8 3.6,7.8 C 2.0,7.8 1.0,6.8 0.7,5.7 C 0.9,7.5 1.8,8.7 3.8,9.6 L -3.8,9.6 C -1.8,8.7 -0.9,7.5 -0.7,5.7 C -1.0,6.8 -2.0,7.8 -3.6,7.8 C -6.2,7.8 -9.0,6.2 -9.0,2.9 C -9.0,-1.2 -2.2,-6.0 0,-9.6 Z";
const BOLD_HEART = "M 0,9.4 C -1.8,6.6 -9.2,1.8 -9.2,-3.0 C -9.2,-6.8 -6.4,-9.0 -3.4,-9.0 C -1.5,-9.0 -0.4,-7.7 0,-6.2 C 0.4,-7.7 1.5,-9.0 3.4,-9.0 C 6.4,-9.0 9.2,-6.8 9.2,-3.0 C 9.2,1.8 1.8,6.6 0,9.4 Z";
const BOLD_DIAMOND = "M 0,-9.8 L 8.2,0 L 0,9.8 L -8.2,0 Z";
const BOLD_CLUB = "M 0,-9.5 C 2.9,-9.5 4.8,-7.5 4.8,-4.9 C 4.8,-3.5 4.0,-2.4 2.9,-1.7 C 3.8,-2.2 4.8,-2.4 5.9,-2.2 C 8.2,-1.8 9.6,0.2 9.2,2.5 C 8.8,4.8 6.8,6.2 4.5,5.9 C 2.8,5.7 1.6,4.7 0.9,3.5 C 1.1,6.1 1.9,8.2 3.8,9.5 L -3.8,9.5 C -1.9,8.2 -1.1,6.1 -0.9,3.5 C -1.6,4.7 -2.8,5.7 -4.5,5.9 C -6.8,6.2 -8.8,4.8 -9.2,2.5 C -9.6,0.2 -8.2,-1.8 -5.9,-2.2 C -4.8,-2.4 -3.8,-2.2 -2.9,-1.7 C -4.0,-2.4 -4.8,-3.5 -4.8,-4.9 C -4.8,-7.5 -2.9,-9.5 0,-9.5 Z";

const STEPPED_PLAQUE =
  "M 5.5,11 Q 5.5,5.5 11,5.5 L 72,5.5 L 72,12.5 L 79,12.5 L 79,19.5 L 87.5,19.5 L 87.5,93 L 91.5,93 L 91.5,101 L 94.5,101 L 94.5,134 Q 94.5,139.5 89,139.5 L 28,139.5 L 28,132.5 L 21,132.5 L 21,125.5 L 12.5,125.5 L 12.5,52 L 8.5,52 L 8.5,44 L 5.5,44 Z";

const ASTROLABE_RAYS = Array.from({ length: 12 }, (_, k) => {
  const angle = (k / 12) * Math.PI * 2;
  return {
    x2: Number((50 + Math.cos(angle) * 44).toFixed(1)),
    y2: Number((72.5 + Math.sin(angle) * 58).toFixed(1)),
    major: k % 3 === 0,
  };
});

function classicPathOf(suit: string): string {
  switch (suit) {
    case "♠": return CLASSIC_SPADE;
    case "♥": return CLASSIC_HEART;
    case "♦": return CLASSIC_DIAMOND;
    default: return CLASSIC_CLUB;
  }
}

function SuitGlyph({ suit, family }: { suit: string; family: PipFamily }) {
  if (family === "ndop") {
    switch (suit) {
      case "♠":
        return (
          <>
            <path d="M 0,-9.6 L 8.2,0.5 L 5.0,6.2 L 1.2,4.4 L 3.4,9.4 L -3.4,9.4 L -1.2,4.4 L -5.0,6.2 L -8.2,0.5 Z" />
            <path d="M 0,-5.4 L 2.2,0.2 L 0,2.5 L -2.2,0.2 Z" fill="rgba(255,250,235,0.42)" />
          </>
        );
      case "♥":
        return (
          <>
            <path d="M 0,9.4 L -8.5,-1.2 L -5.2,-8.2 L 0,-4.4 L 5.2,-8.2 L 8.5,-1.2 Z" />
            <path d="M 0,-1.8 L 3.4,-4.2 L 0,4.6 L -3.4,-4.2 Z" fill="rgba(255,250,235,0.34)" />
          </>
        );
      case "♦":
        return (
          <>
            <path d="M 0,-9.8 L 8.0,0 L 0,9.8 L -8.0,0 Z" />
            <path d="M 0,-4.6 L 2.8,0 L 0,4.6 L -2.8,0 Z" fill="rgba(255,250,235,0.46)" />
          </>
        );
      default:
        return (
          <>
            <path d="M 0,-9.6 L 4.0,-5.2 L 1.8,-1.8 L 6.2,-3.6 L 9.0,1.2 L 4.8,5.4 L 1.2,3.4 L 3.3,9.4 L -3.3,9.4 L -1.2,3.4 L -4.8,5.4 L -9.0,1.2 L -6.2,-3.6 L -1.8,-1.8 L -4.0,-5.2 Z" />
            <circle cx="0" cy="-0.4" r="1.9" fill="rgba(255,250,235,0.42)" />
          </>
        );
    }
  }

  if (family === "bold") {
    const d = suit === "♠" ? BOLD_SPADE : suit === "♥" ? BOLD_HEART : suit === "♦" ? BOLD_DIAMOND : BOLD_CLUB;
    return <path d={d} />;
  }

  if (family === "jewel") {
    return (
      <>
        <path d={classicPathOf(suit)} stroke="#d49b28" strokeWidth="0.9" strokeLinejoin="round" />
        {suit === "♥" && <ellipse cx="-3.4" cy="-4.0" rx="2.1" ry="1.2" transform="rotate(-28 -3.4 -4)" fill="rgba(255,255,255,0.52)" />}
        {suit === "♦" && <path d="M 0,-7.2 L 3.8,0 L 0,-1.2 L -3.8,0 Z" fill="rgba(255,255,255,0.34)" />}
        {suit === "♠" && <path d="M -0.4,-6.8 C -1.4,-4.0 -5.0,-0.8 -4.8,1.6 C -4.6,2.8 -3.2,2.8 -2.6,1.8 C -2.4,0 -0.6,-3.2 -0.4,-6.8 Z" fill="rgba(255,255,255,0.34)" />}
        {suit === "♣" && (
          <>
            <circle cx="-0.6" cy="-5.8" r="1.6" fill="rgba(255,255,255,0.42)" />
            <circle cx="-4.6" cy="0.4" r="1.3" fill="rgba(255,255,255,0.34)" />
          </>
        )}
      </>
    );
  }

  if (family === "carved") {
    return (
      <>
        <path d={classicPathOf(suit)} />
        {suit === "♦" && <path d="M 0,-8.2 L 0,8.2" stroke="rgba(255,248,225,0.38)" strokeWidth="1" />}
        {suit === "♥" && <path d="M 0,-4.5 L 0,7.2" stroke="rgba(255,248,225,0.3)" strokeWidth="0.95" />}
        {(suit === "♠" || suit === "♣") && <path d="M 0,-7.5 L 0,4.5" stroke="rgba(255,248,225,0.32)" strokeWidth="0.95" />}
      </>
    );
  }

  return <path d={classicPathOf(suit)} />;
}

function Pip({
  suit,
  x,
  y,
  scale,
  flip = 0,
  fill,
  family = "classic",
  opacity,
}: {
  suit: string;
  x: number;
  y: number;
  scale: number;
  flip?: 0 | 1;
  fill: string;
  family?: PipFamily;
  opacity?: number;
}) {
  const transform = `translate(${x} ${y})${flip ? " rotate(180)" : ""} scale(${scale})`;
  return (
    <g transform={transform} fill={fill} opacity={opacity}>
      <SuitGlyph suit={suit} family={family} />
    </g>
  );
}

export function suitColorForFace(face: CardFaceId, suit: string, fourColor: boolean): string {
  const isRed = suit === "♥" || suit === "♦";
  switch (face) {
    case "braise_astrolabe":
      if (fourColor) return ({ "♠": "#ffd968", "♥": "#ff5a43", "♦": "#2ef2d0", "♣": "#52e592" } as Record<string, string>)[suit] ?? "#ffd968";
      return isRed ? "#ff5a43" : "#ffd968";
    case "obsidienne_or":
      if (fourColor) return ({ "♠": "#f6cf6d", "♥": "#ff566c", "♦": "#5fb6ff", "♣": "#4ae0a6" } as Record<string, string>)[suit] ?? "#f6cf6d";
      return isRed ? "#ff576c" : "#f6cf6d";
    case "acajou_ivoire":
      if (fourColor) return ({ "♠": "#23120b", "♥": "#c4242b", "♦": "#1b58b3", "♣": "#0e754d" } as Record<string, string>)[suit] ?? "#23120b";
      return isRed ? "#c4242b" : "#23120b";
    case "solaire_mboa":
      if (fourColor) return ({ "♠": "#1b342a", "♥": "#c9302a", "♦": "#1d58b8", "♣": "#117a50" } as Record<string, string>)[suit] ?? "#1b342a";
      return isRed ? "#c9302a" : "#1b342a";
    case "cloisonne_cauri":
      if (fourColor) return ({ "♠": "#0d3b2c", "♥": "#cc223c", "♦": "#1860ba", "♣": "#117c54" } as Record<string, string>)[suit] ?? "#0d3b2c";
      return isRed ? "#cc223c" : "#0d3b2c";
    case "double_vue_s":
      if (fourColor) return ({ "♠": "#141d33", "♥": "#dc3724", "♦": "#1d49a8", "♣": "#0f7a53" } as Record<string, string>)[suit] ?? "#141d33";
      return isRed ? "#dc3724" : "#141d33";
    case "ndop_cauri":
      if (fourColor) return ({ "♠": "#152242", "♥": "#c92a2a", "♦": "#1d63b8", "♣": "#117853" } as Record<string, string>)[suit] ?? "#152242";
      return isRed ? "#c92a2a" : "#152242";
    case "arcade_xl":
      if (fourColor) return ({ "♠": "#18202c", "♥": "#d92638", "♦": "#185cd6", "♣": "#0f7c4c" } as Record<string, string>)[suit] ?? "#18202c";
      return isRed ? "#d92638" : "#18202c";
    case "gravure_wouri":
      if (fourColor) return ({ "♠": "#172747", "♥": "#d83728", "♦": "#2466b5", "♣": "#1c7852" } as Record<string, string>)[suit] ?? "#172747";
      return isRed ? "#d83728" : "#172747";
    case "salon_royal":
      if (fourColor) return ({ "♠": "#171312", "♥": "#c82233", "♦": "#1a56b8", "♣": "#12724b" } as Record<string, string>)[suit] ?? "#171312";
      return isRed ? "#c82233" : "#171312";
    default:
      if (fourColor) return ({ "♠": "#1b1010", "♥": "#d83c68", "♦": "#2457c5", "♣": "#167a4e" } as Record<string, string>)[suit] ?? "#1b1010";
      return isRed ? "#d83c68" : "#1b1010";
  }
}

export interface CardFaceArtProps {
  face: CustomCardFaceId;
  rank: string;
  suit: string;
  fourColor?: boolean;
}

export const CardFaceArt = memo(function CardFaceArt({
  face,
  rank,
  suit,
  fourColor = false,
}: CardFaceArtProps) {
  const rawId = useId();
  const uid = `njcf-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const bitmapKey = cardFaceBitmapKey(face, rank, suit, fourColor);
  const svgRef = useRef<SVGSVGElement | null>(null);
  // Évite tout flash d'une ancienne carte si les props changent et permet un repli propre en cas d'erreur d'image.
  const [failedKey, setFailedKey] = useState<string | null>(null);
  // Lecture synchrone du cache bitmap côté client : les cartes montées en vol
  // (`FlyingCard`, `ChoreoLayer`) ou au dépôt réutilisent directement la texture
  // pré-rasterisée (1 <img> au lieu de 50+ nœuds SVG). En SSR, le cache est vide → <svg>.
  const cachedBitmap = failedKey === bitmapKey ? null : getCardFaceBitmap(bitmapKey);

  useEffect(() => {
    if (cachedBitmap) return;
    const svg = svgRef.current;
    if (!svg) return;
    return scheduleCardFaceBitmapCache(bitmapKey, svg);
  }, [bitmapKey, cachedBitmap]);

  if (cachedBitmap) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- bitmap offscreen pré-rasterisé de CardFaceArt (1 texture GPU)
      <img
        src={cachedBitmap}
        alt=""
        aria-hidden="true"
        draggable={false}
        decoding="sync"
        data-card-face-bitmap="true"
        onError={() => setFailedKey(bitmapKey)}
        style={{
          display: "block",
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
          userSelect: "none",
        }}
      />
    );
  }

  const col = suitColorForFace(face, suit, fourColor);
  const isThree = rank === "3";
  const isTen = rank === "10";
  const pips = PIP_LAYOUTS[rank] ?? FALLBACK_PIP;
  const pipsC = PIP_COMPACT[rank] ?? FALLBACK_PIP;
  const isSingleFallback = !PIP_LAYOUTS[rank];

  const serifFont = "var(--font-display), Georgia, 'Times New Roman', serif";
  const sansFont = "var(--font-sans), 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif";

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 100 145"
      width="100%"
      height="100%"
      aria-hidden="true"
      focusable="false"
      style={{ display: "block", position: "absolute", inset: 0, contain: "strict" }}
    >
      {face === "acajou_ivoire" && (
        <>
          <defs>
            <linearGradient id={`${uid}-wood`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7c3818" />
              <stop offset="50%" stopColor="#4e1e0c" />
              <stop offset="100%" stopColor="#290d05" />
            </linearGradient>
            <linearGradient id={`${uid}-ivory`} x1="0" y1="0" x2="0.8" y2="1">
              <stop offset="0%" stopColor="#fffef9" />
              <stop offset="65%" stopColor="#fbf1dc" />
              <stop offset="100%" stopColor="#eed7ac" />
            </linearGradient>
            <linearGradient id={`${uid}-gold`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fff3b5" />
              <stop offset="50%" stopColor="#e8ac32" />
              <stop offset="100%" stopColor="#9e620e" />
            </linearGradient>
            <pattern id={`${uid}-grain`} width="10" height="24" patternUnits="userSpaceOnUse">
              <line x1="3" y1="0" x2="3" y2="24" stroke="#f0b672" strokeOpacity="0.09" strokeWidth="0.9" />
              <line x1="8" y1="0" x2="8" y2="24" stroke="#140602" strokeOpacity="0.16" strokeWidth="0.8" />
            </pattern>
          </defs>
          <rect width="100" height="145" fill={`url(#${uid}-wood)`} />
          <rect width="100" height="145" fill={`url(#${uid}-grain)`} />
          <rect x="0.8" y="0.8" width="98.4" height="143.4" rx="12" fill="none" stroke={`url(#${uid}-gold)`} strokeWidth="1.35" opacity="0.82" />
          <path d="M 76,5 L 92,5 Q 95,5 95,8 L 95,16 L 91,16 L 91,9 L 76,9 Z" fill={`url(#${uid}-gold)`} />
          <polygon points="87,11.5 90.5,15 87,18.5 83.5,15" fill="#18b67f" stroke="#fff2b2" strokeWidth="0.6" />
          <path d="M 24,140 L 8,140 Q 5,140 5,137 L 5,129 L 9,129 L 9,136 L 24,136 Z" fill={`url(#${uid}-gold)`} />
          <polygon points="13,126.5 16.5,130 13,133.5 9.5,130" fill="#18b67f" stroke="#fff2b2" strokeWidth="0.6" />
          <polygon points="6.2,69 8.8,72.5 6.2,76 3.6,72.5" fill="#18b67f" stroke="#f5cb5c" strokeWidth="0.55" />
          <polygon points="93.8,69 96.4,72.5 93.8,76 91.2,72.5" fill="#18b67f" stroke="#f5cb5c" strokeWidth="0.55" />
          <path d={STEPPED_PLAQUE} fill={`url(#${uid}-ivory)`} stroke={`url(#${uid}-gold)`} strokeWidth="1.3" strokeLinejoin="miter" />
          <path d="M 50,49 L 55,54 L 59,54 L 59,58 L 65,64 L 65,81 L 59,87 L 59,91 L 55,91 L 50,96 L 45,91 L 41,91 L 41,87 L 35,81 L 35,64 L 41,58 L 41,54 L 45,54 Z" fill="none" stroke="#b57a29" strokeWidth="0.7" opacity="0.2" />
          {pipsC.map(([px, py, flip], idx) => (
            <g key={idx}>
              {isThree && idx === 1 && (
                <>
                  <polygon points={`${px},${py - 15} ${px + 13.5},${py} ${px},${py + 15} ${px - 13.5},${py}`} fill="#11875d" fillOpacity="0.16" stroke="#d99a26" strokeWidth="1.25" />
                  <polygon points={`${px},${py - 11.5} ${px + 10},${py} ${px},${py + 11.5} ${px - 10},${py}`} fill="none" stroke="#18b67f" strokeWidth="0.7" opacity="0.7" />
                </>
              )}
              <Pip suit={suit} x={px} y={py} scale={isSingleFallback ? 1.85 : rank === "9" || rank === "10" ? 0.67 : isThree ? 0.88 : 0.74} flip={flip} fill={col} family="carved" />
            </g>
          ))}
          <g>
            <text x="15.5" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16 : 18.5} letterSpacing={isTen ? "-1.4" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={15.5} y={34} scale={0.54} fill={col} family="carved" />
          </g>
          <g transform="rotate(180 50 72.5)">
            <text x="15.5" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16 : 18.5} letterSpacing={isTen ? "-1.4" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={15.5} y={34} scale={0.54} fill={col} family="carved" />
          </g>
        </>
      )}

      {face === "solaire_mboa" && (() => {
        const numericVal = Math.max(3, Math.min(10, Number(rank) || 6));
        const rayCount = numericVal * 2;
        return (
          <>
            <defs>
              <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0.6" y2="1">
                <stop offset="0%" stopColor="#fdf4df" />
                <stop offset="56%" stopColor="#f3e2be" />
                <stop offset="100%" stopColor="#e3c68f" />
              </linearGradient>
              <radialGradient id={`${uid}-sun`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#f5c344" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#f5c344" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="100" height="145" fill={`url(#${uid}-bg)`} />
            <rect x="1" y="1" width="98" height="143" rx="12" fill="none" stroke="#9e723d" strokeWidth="1.3" opacity="0.72" />
            {[5.2, 137.2].map((yPos) => (
              <g key={yPos}>
                <rect x="30" y={yPos} width="11" height="2.6" rx="1.3" fill="#199b68" />
                <rect x="42.5" y={yPos} width="6.5" height="2.6" rx="1.3" fill="#f5c344" />
                <rect x="50.5" y={yPos} width="7" height="2.6" rx="1.3" fill="#e45145" />
                <rect x="59" y={yPos} width="11" height="2.6" rx="1.3" fill="#f5c344" />
              </g>
            ))}
            <path d="M 24,30 A 30,22 0 0 1 76,30" fill="none" stroke="#c88d2c" strokeWidth="1.15" opacity="0.65" />
            <path d="M 28,32 A 26,18 0 0 1 72,32" fill="none" stroke="#199b68" strokeWidth="0.65" opacity="0.4" />
            <path d="M 24,115 A 30,22 0 0 0 76,115" fill="none" stroke="#c88d2c" strokeWidth="1.15" opacity="0.65" />
            <path d="M 28,113 A 26,18 0 0 0 72,113" fill="none" stroke="#199b68" strokeWidth="0.65" opacity="0.4" />
            <rect x="24" y="24" width="52" height="97" rx="22" fill="#fffaf0" fillOpacity="0.68" stroke="#c49547" strokeWidth="0.8" opacity="0.78" />
            {Array.from({ length: rayCount }, (_, k) => {
              const ang = (k / rayCount) * Math.PI * 2;
              return (
                <line
                  key={k}
                  x1="50"
                  y1="72.5"
                  x2={Number((50 + Math.cos(ang) * 24).toFixed(1))}
                  y2={Number((72.5 + Math.sin(ang) * 24).toFixed(1))}
                  stroke="#d9961e"
                  strokeWidth="0.7"
                  opacity="0.22"
                />
              );
            })}
            <circle cx="50" cy="72.5" r="18" fill="none" stroke="#d49928" strokeWidth="0.7" opacity="0.32" />
            {pipsC.map(([px, py, flip], idx) => (
              <g key={idx}>
                {isThree && idx === 1 && (
                  <>
                    <circle cx={px} cy={py} r="14.5" fill={`url(#${uid}-sun)`} />
                    <circle cx={px} cy={py} r="11.2" fill="none" stroke="#e5a31e" strokeWidth="1.2" />
                    <circle cx={px} cy={py} r="13.6" fill="none" stroke="#199b68" strokeWidth="0.6" strokeDasharray="2.4 2" opacity="0.75" />
                  </>
                )}
                <Pip suit={suit} x={px} y={py} scale={isSingleFallback ? 1.85 : rank === "9" || rank === "10" ? 0.69 : isThree ? 0.9 : 0.77} flip={flip} fill={col} family="classic" />
              </g>
            ))}
            <g>
              <text x="14" y="23.5" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize={isTen ? 16.5 : 19} letterSpacing={isTen ? "-1.5" : "0"} fill={col}>{rank}</text>
              <Pip suit={suit} x={14} y={34} scale={0.56} fill={col} family="classic" />
            </g>
            <g transform="rotate(180 50 72.5)">
              <text x="14" y="23.5" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize={isTen ? 16.5 : 19} letterSpacing={isTen ? "-1.5" : "0"} fill={col}>{rank}</text>
              <Pip suit={suit} x={14} y={34} scale={0.56} fill={col} family="classic" />
            </g>
          </>
        );
      })()}

      {face === "cloisonne_cauri" && (
        <>
          <defs>
            <radialGradient id={`${uid}-em`} cx="50%" cy="46%" r="68%">
              <stop offset="0%" stopColor="#1ca376" />
              <stop offset="58%" stopColor="#0b5b41" />
              <stop offset="100%" stopColor="#052d20" />
            </radialGradient>
            <linearGradient id={`${uid}-gold`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fff7c4" />
              <stop offset="46%" stopColor="#f2ba36" />
              <stop offset="100%" stopColor="#9e5e0b" />
            </linearGradient>
            <radialGradient id={`${uid}-nacre`} cx="46%" cy="38%" r="65%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="68%" stopColor="#fbf2de" />
              <stop offset="100%" stopColor="#ebd5a7" />
            </radialGradient>
            <radialGradient id={`${uid}-turq`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#22e3bf" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#22e3bf" stopOpacity="0.04" />
            </radialGradient>
          </defs>
          <rect width="100" height="145" fill={`url(#${uid}-gold)`} />
          <rect x="2.6" y="2.6" width="94.8" height="139.8" rx="10.8" fill={`url(#${uid}-em)`} />
          <path d="M 6,12 Q 50,3 94,12 L 94,26 Q 50,15 6,26 Z" fill="#ffffff" opacity="0.11" />
          <circle cx="87.5" cy="13.5" r="5.2" fill="#e63757" stroke={`url(#${uid}-gold)`} strokeWidth="1.35" />
          <ellipse cx="86.1" cy="11.8" rx="1.6" ry="0.9" transform="rotate(-25 86.1 11.8)" fill="#ffffff" opacity="0.72" />
          <circle cx="12.5" cy="131.5" r="5.2" fill="#18d8b6" stroke={`url(#${uid}-gold)`} strokeWidth="1.35" />
          <ellipse cx="11.1" cy="129.8" rx="1.6" ry="0.9" transform="rotate(-25 11.1 129.8)" fill="#ffffff" opacity="0.72" />
          <path d="M 50,12 C 77,25 89,48 89,72.5 C 89,97 77,120 50,133 C 23,120 11,97 11,72.5 C 11,48 23,25 50,12 Z" fill={`url(#${uid}-nacre)`} stroke={`url(#${uid}-gold)`} strokeWidth="2" />
          <path d="M 50,16.5 C 73.5,28.5 84.5,49.5 84.5,72.5 C 84.5,95.5 73.5,116.5 50,128.5 C 26.5,116.5 15.5,95.5 15.5,72.5 C 15.5,49.5 26.5,28.5 50,16.5 Z" fill="none" stroke="#d9a12d" strokeWidth="0.65" opacity="0.52" />
          <path d="M 4.5,12.5 Q 4.5,4.5 12.5,4.5 L 25.5,4.5 L 25.5,33.5 Q 25.5,43.5 15.5,43.5 L 4.5,43.5 Z" fill={`url(#${uid}-nacre)`} stroke={`url(#${uid}-gold)`} strokeWidth="1.5" />
          <g transform="rotate(180 50 72.5)">
            <path d="M 4.5,12.5 Q 4.5,4.5 12.5,4.5 L 25.5,4.5 L 25.5,33.5 Q 25.5,43.5 15.5,43.5 L 4.5,43.5 Z" fill={`url(#${uid}-nacre)`} stroke={`url(#${uid}-gold)`} strokeWidth="1.5" />
          </g>
          {pipsC.map(([px, py, flip], idx) => (
            <g key={idx}>
              {isThree && idx === 1 && (
                <>
                  <circle cx={px} cy={py} r="14" fill={`url(#${uid}-turq)`} stroke="#e5ae32" strokeWidth="1.15" />
                  <circle cx={px} cy={py - 14} r="1.6" fill="#fff4bd" stroke="#9e620d" strokeWidth="0.45" />
                  <circle cx={px} cy={py + 14} r="1.6" fill="#fff4bd" stroke="#9e620d" strokeWidth="0.45" />
                  <circle cx={px - 14} cy={py} r="1.6" fill="#fff4bd" stroke="#9e620d" strokeWidth="0.45" />
                  <circle cx={px + 14} cy={py} r="1.6" fill="#fff4bd" stroke="#9e620d" strokeWidth="0.45" />
                </>
              )}
              <Pip suit={suit} x={px} y={py} scale={isSingleFallback ? 1.85 : rank === "9" || rank === "10" ? 0.65 : isThree ? 0.88 : 0.73} flip={flip} fill={col} family="jewel" />
            </g>
          ))}
          <g>
            <text x="14.5" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16 : 18.5} letterSpacing={isTen ? "-1.4" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={14.5} y={34} scale={0.52} fill={col} family="jewel" />
          </g>
          <g transform="rotate(180 50 72.5)">
            <text x="14.5" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16 : 18.5} letterSpacing={isTen ? "-1.4" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={14.5} y={34} scale={0.52} fill={col} family="jewel" />
          </g>
        </>
      )}

      {face === "double_vue_s" && (
        <>
          <defs>
            <linearGradient id={`${uid}-paper`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fcf4e3" />
              <stop offset="100%" stopColor="#efe0c0" />
            </linearGradient>
          </defs>
          <rect width="100" height="145" fill={`url(#${uid}-paper)`} />
          <path d="M 76,-6 C 98,32 14,46 50,72.5 C 86,99 2,113 24,151" fill="none" stroke="#dc3724" strokeWidth="15" opacity="0.16" />
          <path d="M 88,-6 C 106,38 24,52 58,78 C 92,104 12,118 34,151" fill="none" stroke="#1d49a8" strokeWidth="13" opacity="0.14" />
          <circle cx="88" cy="14" r="24" fill="#f0a820" opacity="0.28" />
          <circle cx="12" cy="131" r="24" fill="#f0a820" opacity="0.28" />
          <path d="M 70,0 L 100,0 L 100,26 Q 85,18 70,0 Z" fill="#141d33" />
          <path d="M 75,5 L 80,10 L 85,5 L 90,10 L 95,5" fill="none" stroke="#f0a820" strokeWidth="1.35" />
          <path d="M 30,145 L 0,145 L 0,119 Q 15,127 30,145 Z" fill="#141d33" />
          <path d="M 5,140 L 10,135 L 15,140 L 20,135 L 25,140" fill="none" stroke="#f0a820" strokeWidth="1.35" />
          <rect x="1" y="1" width="98" height="143" rx="12" fill="none" stroke="#141d33" strokeWidth="1.4" opacity="0.78" />
          {pips.map(([px, py, flip], idx) => {
            const sc = isSingleFallback ? 1.9 : rank === "9" || rank === "10" ? 0.7 : isThree ? 0.9 : 0.78;
            return (
              <g key={idx}>
                {isThree && idx === 1 && (
                  <>
                    <polygon points="36,56 64,56 54,72.5 64,89 36,89 46,72.5" fill="#f0a820" fillOpacity="0.22" stroke="#141d33" strokeWidth="1.15" strokeLinejoin="round" />
                    <path d="M 38,60 L 44,56 L 50,60 L 56,56 L 62,60" fill="none" stroke="#dc3724" strokeWidth="1.1" />
                    <path d="M 38,85 L 44,89 L 50,85 L 56,89 L 62,85" fill="none" stroke="#dc3724" strokeWidth="1.1" />
                  </>
                )}
                <Pip suit={suit} x={px + 1.5} y={py + 1.2} scale={sc} flip={flip} fill="#f0a820" family="bold" opacity={0.32} />
                <Pip suit={suit} x={px} y={py} scale={sc} flip={flip} fill={col} family="bold" />
              </g>
            );
          })}
          <g>
            <path d="M 4.5,11 Q 4.5,4.5 11,4.5 L 24.5,4.5 L 24.5,36 L 17.5,43 L 4.5,43 Z" fill="#fdf6e6" stroke="#141d33" strokeWidth="1.35" />
            <text x="14.5" y="23" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize={isTen ? 16 : 19} letterSpacing={isTen ? "-1.6" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={14.5} y={33.5} scale={0.54} fill={col} family="bold" />
          </g>
          <g transform="rotate(180 50 72.5)">
            <path d="M 4.5,11 Q 4.5,4.5 11,4.5 L 24.5,4.5 L 24.5,36 L 17.5,43 L 4.5,43 Z" fill="#fdf6e6" stroke="#141d33" strokeWidth="1.35" />
            <text x="14.5" y="23" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize={isTen ? 16 : 19} letterSpacing={isTen ? "-1.6" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={14.5} y={33.5} scale={0.54} fill={col} family="bold" />
          </g>
        </>
      )}

      {face === "braise_astrolabe" && (
        <>
          <defs>
            <clipPath id={`${uid}-clip`}>
              <rect x="4" y="4" width="92" height="137" rx="9.5" />
            </clipPath>
            <radialGradient id={`${uid}-bg`} cx="50%" cy="48%" r="70%">
              <stop offset="0%" stopColor="#4e230e" />
              <stop offset="48%" stopColor="#1d0d07" />
              <stop offset="100%" stopColor="#090403" />
            </radialGradient>
            <linearGradient id={`${uid}-gold`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fff5c0" />
              <stop offset="48%" stopColor="#ffca3d" />
              <stop offset="100%" stopColor="#a85c0b" />
            </linearGradient>
            <radialGradient id={`${uid}-ember`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ff8c2e" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#ff4824" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="100" height="145" fill="#fff6df" />
          <rect x="2.6" y="2.6" width="94.8" height="139.8" rx="10.8" fill="#130804" />
          <rect x="4.5" y="4.5" width="91" height="136" rx="9" fill={`url(#${uid}-bg)`} />
          <g clipPath={`url(#${uid}-clip)`}>
            {ASTROLABE_RAYS.map((ray, k) => (
              <line key={k} x1="50" y1="72.5" x2={ray.x2} y2={ray.y2} stroke="#ffe694" strokeWidth={ray.major ? 0.7 : 0.4} opacity={ray.major ? 0.16 : 0.09} />
            ))}
            <circle cx="50" cy="72.5" r="29" fill="none" stroke="#ffd868" strokeOpacity="0.26" strokeWidth="0.9" />
            <circle cx="50" cy="72.5" r="24.5" fill="none" stroke="#ff7a3c" strokeOpacity="0.22" strokeWidth="0.6" strokeDasharray="2 2.2" />
            <path d="M 74,4.5 L 84,14 L 95.5,20" fill="none" stroke="#ff6c36" strokeWidth="1.2" opacity="0.55" />
            <path d="M 26,140.5 L 16,131 L 4.5,125" fill="none" stroke="#ff6c36" strokeWidth="1.2" opacity="0.55" />
          </g>
          <rect x="4.8" y="4.8" width="90.4" height="135.4" rx="8.8" fill="none" stroke={`url(#${uid}-gold)`} strokeWidth="1.45" />
          <circle cx="50" cy="8.5" r="1.5" fill="#fff4bd" />
          <circle cx="50" cy="136.5" r="1.5" fill="#fff4bd" />
          <circle cx="8.5" cy="72.5" r="1.5" fill="#fff4bd" />
          <circle cx="91.5" cy="72.5" r="1.5" fill="#fff4bd" />
          {pipsC.map(([px, py, flip], idx) => (
            <g key={idx}>
              {isThree && idx === 1 && (
                <>
                  <circle cx={px} cy={py} r="16" fill={`url(#${uid}-ember)`} />
                  <polygon
                    points={`${px},${py - 16} ${px + 3.2},${py - 4.5} ${px + 14.5},${py - 5.5} ${px + 5.5},${py + 1.5} ${px + 10.5},${py + 12.5} ${px},${py + 6.5} ${px - 10.5},${py + 12.5} ${px - 5.5},${py + 1.5} ${px - 14.5},${py - 5.5} ${px - 3.2},${py - 4.5}`}
                    fill="#ffae2b"
                    fillOpacity="0.28"
                    stroke="#ffe580"
                    strokeWidth="0.9"
                  />
                </>
              )}
              <Pip suit={suit} x={px} y={py} scale={isSingleFallback ? 1.85 : rank === "9" || rank === "10" ? 0.69 : isThree ? 0.92 : 0.77} flip={flip} fill={col} family="carved" />
            </g>
          ))}
          <g>
            <text x="14" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16 : 18.5} letterSpacing={isTen ? "-1.3" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={14} y={34} scale={0.54} fill={col} family="carved" />
          </g>
          <g transform="rotate(180 50 72.5)">
            <text x="14" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16 : 18.5} letterSpacing={isTen ? "-1.3" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={14} y={34} scale={0.54} fill={col} family="carved" />
          </g>
        </>
      )}

      {face === "salon_royal" && (
        <>
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fffdf6" />
              <stop offset="58%" stopColor="#fcf4e2" />
              <stop offset="100%" stopColor="#f2e1be" />
            </linearGradient>
            <linearGradient id={`${uid}-gold`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#e7be62" />
              <stop offset="50%" stopColor="#b9842c" />
              <stop offset="100%" stopColor="#e3b655" />
            </linearGradient>
            <radialGradient id={`${uid}-sun`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#f5c344" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#f5c344" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="100" height="145" fill={`url(#${uid}-bg)`} />
          <rect x="0.8" y="0.8" width="98.4" height="143.4" rx="12" fill="none" stroke="#c89e52" strokeWidth="1.2" opacity="0.55" />
          <path d="M 10,5.5 L 90,5.5 L 94.5,10 L 94.5,135 L 90,139.5 L 10,139.5 L 5.5,135 L 5.5,10 Z" fill="none" stroke={`url(#${uid}-gold)`} strokeWidth="0.95" opacity="0.62" />
          <rect x="24.5" y="21.5" width="51" height="102" rx="6" fill="rgba(255,252,244,0.45)" stroke="#c89b44" strokeWidth="0.65" opacity="0.52" />
          <g opacity="0.09" stroke="#9e6d1c" fill="none">
            <circle cx="50" cy="72.5" r="22" strokeWidth="0.9" />
            <circle cx="50" cy="72.5" r="16" strokeWidth="0.6" strokeDasharray="2 2" />
            <line x1="50" y1="45" x2="50" y2="100" strokeWidth="0.6" />
            <line x1="27" y1="72.5" x2="73" y2="72.5" strokeWidth="0.6" />
          </g>
          {pips.map(([px, py, flip], idx) => (
            <g key={idx}>
              {isThree && idx === 1 && (
                <>
                  <circle cx={px} cy={py} r="14.5" fill={`url(#${uid}-sun)`} />
                  <circle cx={px} cy={py} r="11.5" fill="none" stroke="#d49b35" strokeWidth="0.9" strokeDasharray="2.2 1.8" opacity="0.85" />
                </>
              )}
              <Pip suit={suit} x={px} y={py} scale={isSingleFallback ? 1.9 : rank === "9" || rank === "10" ? 0.72 : isThree ? 0.92 : 0.8} flip={flip} fill={col} family="classic" />
            </g>
          ))}
          <g>
            <text x="13" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16.5 : 18.5} letterSpacing={isTen ? "-1.3" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={13} y={33.5} scale={0.56} fill={col} family="classic" />
          </g>
          <g transform="rotate(180 50 72.5)">
            <text x="13" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16.5 : 18.5} letterSpacing={isTen ? "-1.3" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={13} y={33.5} scale={0.56} fill={col} family="classic" />
          </g>
        </>
      )}

      {face === "ndop_cauri" && (() => {
        const val = Math.max(1, Math.min(10, Number(rank) || 1));
        const topBeads = Math.ceil(val / 2);
        const botBeads = Math.floor(val / 2);
        const accent = isThree ? "#d49523" : col;
        const ndopXs = [28, 36.8, 45.6, 54.4, 63.2, 72];
        const beadsFor = (count: number, yPos: number) => {
          const span = (count - 1) * 7.2;
          return Array.from({ length: count }, (_, i) => {
            const bx = 50 - span / 2 + i * 7.2;
            return (
              <polygon
                key={`${yPos}-${i}`}
                points={`${bx},${yPos - 2.3} ${bx + 2.3},${yPos} ${bx},${yPos + 2.3} ${bx - 2.3},${yPos}`}
                fill={isThree ? "#d19324" : col}
                opacity="0.78"
              />
            );
          });
        };
        return (
          <>
            <defs>
              <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0.8" y2="1">
                <stop offset="0%" stopColor="#fffdf8" />
                <stop offset="100%" stopColor="#f6ebd6" />
              </linearGradient>
            </defs>
            <rect width="100" height="145" fill={`url(#${uid}-bg)`} />
            <rect x="2.2" y="2.2" width="95.6" height="140.6" rx="11" fill="none" stroke="#c79a4b" strokeWidth="1" opacity="0.6" />
            <line x1="25.5" y1="10" x2="25.5" y2="43" stroke={col} strokeWidth="0.7" opacity="0.22" />
            <line x1="74.5" y1="102" x2="74.5" y2="135" stroke={col} strokeWidth="0.7" opacity="0.22" />
            {[12.5, 132.5].map((yPos) =>
              ndopXs.map((x) => (
                <g key={`${yPos}-${x}`}>
                  <polygon points={`${x},${yPos - 3.2} ${x + 3.2},${yPos} ${x},${yPos + 3.2} ${x - 3.2},${yPos}`} fill="none" stroke={col} strokeWidth="0.75" opacity="0.34" />
                  <circle cx={x} cy={yPos} r="0.85" fill={col} opacity="0.4" />
                </g>
              )),
            )}
            <polygon points="50,30 78,72.5 50,115 22,72.5" fill={col} fillOpacity="0.065" stroke={accent} strokeWidth="1.2" strokeOpacity="0.45" />
            <polygon points="50,36 72.5,72.5 50,109 27.5,72.5" fill="none" stroke={accent} strokeWidth="0.7" strokeDasharray="2.5 1.8" strokeOpacity="0.45" />
            {isThree && <polygon points="50,26.5 81,72.5 50,118.5 19,72.5" fill="none" stroke="#e3a830" strokeWidth="1.2" opacity="0.75" />}
            <Pip suit={suit} x={50} y={72.5} scale={2.05} fill={col} family="ndop" />
            {beadsFor(topBeads, 24.5)}
            {beadsFor(botBeads, 120.5)}
            <g>
              <text x="14" y="24" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize={isTen ? 16.5 : 19} letterSpacing={isTen ? "-1.4" : "0"} fill={col}>{rank}</text>
              <Pip suit={suit} x={14} y={34.5} scale={0.56} fill={col} family="ndop" />
            </g>
            <g transform="rotate(180 50 72.5)">
              <text x="14" y="24" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize={isTen ? 16.5 : 19} letterSpacing={isTen ? "-1.4" : "0"} fill={col}>{rank}</text>
              <Pip suit={suit} x={14} y={34.5} scale={0.56} fill={col} family="ndop" />
            </g>
          </>
        );
      })()}

      {face === "arcade_xl" && (
        <>
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#f7f4ec" />
            </linearGradient>
          </defs>
          <rect width="100" height="145" fill={`url(#${uid}-bg)`} />
          <rect x="0" y="0" width="31" height="145" fill={col} fillOpacity="0.085" />
          <line x1="31" y1="8" x2="31" y2="137" stroke={col} strokeWidth="0.9" opacity="0.16" />
          <rect x="1.2" y="1.2" width="97.6" height="142.6" rx="12" fill="none" stroke={col} strokeWidth="1.3" opacity="0.28" />
          <text x="65" y="114" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize={isTen ? 48 : 60} letterSpacing="-2" fill={col} opacity="0.10">{rank}</text>
          <Pip suit={suit} x={63} y={74} scale={2.35} fill={col} family="bold" />
          <g transform="rotate(180 50 72.5)">
            <text x="14.5" y="21.5" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize={isTen ? 13 : 15} letterSpacing={isTen ? "-1.2" : "0"} fill={col} opacity="0.82">{rank}</text>
            <Pip suit={suit} x={14.5} y={31} scale={0.45} fill={col} family="bold" />
          </g>
          {isThree && (
            <g transform="translate(50 129)">
              <rect x="-15" y="-7.5" width="30" height="13.5" rx="6.75" fill="#f5c344" stroke="#99610b" strokeWidth="0.9" />
              <text x="0" y="2.2" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize="8.2" fill="#231405">×2</text>
            </g>
          )}
          <g>
            <text x="16" y="27" textAnchor="middle" fontFamily={sansFont} fontWeight="900" fontSize={isTen ? 19 : 23} letterSpacing={isTen ? "-1.8" : "0"} fill={col}>{rank}</text>
            {(rank === "6" || rank === "9") && <line x1="10.5" y1="30.5" x2="21.5" y2="30.5" stroke={col} strokeWidth="1.7" strokeLinecap="round" />}
            <Pip suit={suit} x={16} y={40.5} scale={0.7} fill={col} family="bold" />
          </g>
        </>
      )}

      {face === "obsidienne_or" && (
        <>
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1d222b" />
              <stop offset="52%" stopColor="#11141a" />
              <stop offset="100%" stopColor="#090b0f" />
            </linearGradient>
            <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fff0b3" />
              <stop offset="48%" stopColor="#e3ad42" />
              <stop offset="100%" stopColor="#9e6c19" />
            </linearGradient>
            <radialGradient id={`${uid}-glow`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffd966" stopOpacity="0.46" />
              <stop offset="100%" stopColor="#ffd966" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.11" />
              <stop offset="40%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="100%" stopColor="#f5c344" stopOpacity="0.06" />
            </linearGradient>
          </defs>
          <rect width="100" height="145" fill="#f5e3b8" />
          <rect x="2.2" y="2.2" width="95.6" height="140.6" rx="11.2" fill={`url(#${uid}-bg)`} />
          <rect x="2.2" y="2.2" width="95.6" height="140.6" rx="11.2" fill={`url(#${uid}-sheen)`} />
          <rect x="5.2" y="5.2" width="89.6" height="134.6" rx="8.8" fill="none" stroke={`url(#${uid}-rim)`} strokeWidth="1.15" />
          <rect x="24.5" y="21.5" width="51" height="102" rx="6" fill="rgba(255,220,120,0.03)" stroke="#e6ba5c" strokeWidth="0.6" opacity="0.35" />
          <g opacity="0.16" stroke="#f2c96b" fill="none">
            <circle cx="50" cy="72.5" r="24" strokeWidth="0.7" />
            <polygon points="50,46 69,72.5 50,99 31,72.5" strokeWidth="0.65" />
          </g>
          {pips.map(([px, py, flip], idx) => (
            <g key={idx}>
              {isThree && idx === 1 && (
                <>
                  <circle cx={px} cy={py} r="14" fill={`url(#${uid}-glow)`} />
                  <circle cx={px} cy={py} r="11" fill="none" stroke="#ffe184" strokeWidth="0.9" opacity="0.85" />
                </>
              )}
              <Pip suit={suit} x={px} y={py} scale={isSingleFallback ? 1.9 : rank === "9" || rank === "10" ? 0.72 : isThree ? 0.94 : 0.8} flip={flip} fill={col} family="classic" />
            </g>
          ))}
          <g>
            <text x="13" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16.5 : 18.5} letterSpacing={isTen ? "-1.3" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={13} y={33.5} scale={0.56} fill={col} family="classic" />
          </g>
          <g transform="rotate(180 50 72.5)">
            <text x="13" y="23.5" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16.5 : 18.5} letterSpacing={isTen ? "-1.3" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={13} y={33.5} scale={0.56} fill={col} family="classic" />
          </g>
        </>
      )}

      {face === "gravure_wouri" && (
        <>
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fbf5e8" />
              <stop offset="100%" stopColor="#f1e4cb" />
            </linearGradient>
          </defs>
          <rect width="100" height="145" fill={`url(#${uid}-bg)`} />
          <path d="M 27,9 Q 38,5 50,9 T 73,9" fill="none" stroke="#d4942a" strokeWidth="1.35" opacity="0.72" />
          <path d="M 27,136 Q 38,140 50,136 T 73,136" fill="none" stroke="#d4942a" strokeWidth="1.35" opacity="0.72" />
          <rect x="4" y="4" width="92" height="137" rx="10" fill="none" stroke="#172747" strokeWidth="0.9" opacity="0.24" />
          <rect x="24.5" y="19.5" width="51" height="106" rx="4" fill="#172747" fillOpacity="0.03" />
          {rank === "3" && <line x1="50" y1="35" x2="50" y2="110" stroke="#d4942a" strokeWidth="1.3" strokeDasharray="3 2" />}
          {(rank === "4" || rank === "5") && (
            <>
              <rect x="36.5" y="36" width="27" height="73" fill="none" stroke="#d4942a" strokeWidth="0.9" opacity="0.6" />
              {rank === "5" && (
                <>
                  <line x1="36.5" y1="36" x2="63.5" y2="109" stroke="#d4942a" strokeWidth="0.75" opacity="0.45" />
                  <line x1="63.5" y1="36" x2="36.5" y2="109" stroke="#d4942a" strokeWidth="0.75" opacity="0.45" />
                </>
              )}
            </>
          )}
          {(rank === "6" || rank === "7" || rank === "8") && (
            <>
              <rect x="36.5" y="35" width="27" height="75" fill="none" stroke="#d4942a" strokeWidth="0.85" opacity="0.52" />
              <line x1="36.5" y1="72.5" x2="63.5" y2="72.5" stroke="#d4942a" strokeWidth="0.8" opacity="0.52" />
              {(rank === "7" || rank === "8") && <polygon points="36.5,35 63.5,35 50,53.5" fill="#d4942a" fillOpacity="0.12" />}
              {rank === "8" && <polygon points="36.5,110 63.5,110 50,91.5" fill="#d4942a" fillOpacity="0.12" />}
            </>
          )}
          {(rank === "9" || rank === "10") && (
            <>
              <rect x="36" y="32.5" width="28" height="80" fill="none" stroke="#d4942a" strokeWidth="0.8" opacity="0.48" />
              <line x1="50" y1="32.5" x2="50" y2="112.5" stroke="#d4942a" strokeWidth="0.7" strokeDasharray="2 2.5" opacity="0.48" />
            </>
          )}
          {pips.map(([px, py, flip], idx) => {
            const sc = isSingleFallback ? 1.9 : rank === "9" || rank === "10" ? 0.72 : isThree ? 0.92 : 0.8;
            return (
              <g key={idx}>
                {isThree && idx === 1 && (
                  <polygon points={`${px},${py - 14.5} ${px + 13.5},${py} ${px},${py + 14.5} ${px - 13.5},${py}`} fill="#d4942a" fillOpacity="0.18" stroke="#d4942a" strokeWidth="1.1" />
                )}
                <Pip suit={suit} x={px + 1.3} y={py + 1.1} scale={sc} flip={flip} fill="#d4942a" family="classic" opacity={0.28} />
                <Pip suit={suit} x={px} y={py} scale={sc} flip={flip} fill={col} family="classic" />
              </g>
            );
          })}
          <g>
            <text x="13.5" y="24" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16.5 : 19} letterSpacing={isTen ? "-1.5" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={13.5} y={34} scale={0.54} fill={col} family="classic" />
          </g>
          <g transform="rotate(180 50 72.5)">
            <text x="13.5" y="24" textAnchor="middle" fontFamily={serifFont} fontWeight="900" fontSize={isTen ? 16.5 : 19} letterSpacing={isTen ? "-1.5" : "0"} fill={col}>{rank}</text>
            <Pip suit={suit} x={13.5} y={34} scale={0.54} fill={col} family="classic" />
          </g>
        </>
      )}
    </svg>
  );
});
