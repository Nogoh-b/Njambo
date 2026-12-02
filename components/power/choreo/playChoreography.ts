/* ═══════════════ Lecteur de chorégraphies ═══════════════
   Joue une `Choreography` (engine/power/choreography.ts) sur la table réelle
   ou sur la table de démonstration de l'admin : mêmes repères (zones du
   registre + écran), mêmes pistes. Uniquement transform / opacity / filter
   (composité GPU) via la Web Animations API ; aucune dépendance au moteur.
   Animations désactivées → les pistes sont sautées (les effets réels du jeu
   ne dépendent jamais de la mise en scène). */

import type { TableFxCanvasHandle } from "@/components/table/fx/TableFxCanvas";
import type { ZoneRegistry } from "@/components/table/zones/ZoneRegistry";
import { zonePoseOf, type ZoneRef } from "@/components/table/zones/zonePose";
import type { GameSoundId } from "@/domain/audioCatalog";
import { DEFAULT_ANIMS_V2 } from "@/engine/anim/v2/defaults";
import type { ZonePose } from "@/engine/anim/v2/pose";
import { getAnimV2 } from "@/engine/anim/v2/registry";
import { DEFAULT_V2_MODEL, V2_PRESENT_RISE_MS, audienceSees, motifOfTrack, type Anchor, type ChoreoViewer, type ChoreoTrack, type Choreography, type ElementTarget, type Easing, type MotifTrack, type V2Track, type V2ZoneAnchor, type Waypoint } from "@/engine/power/choreography";
import type { PlayerRef, PowerFxIntensity, PowerFxPreset, PowerFxTone } from "@/engine/power/types";
import { withPowerFlightFloor } from "@/engine/power/animBudget";
import { sysAsset } from "@/lib/assetPack";
import type { Card } from "@/types/game";
import type { ChoreoLayerHandle } from "./ChoreoLayer";
import { motifPlayersUi, playMotif } from "./playMotif";
import { playAnimV2, type AnimV2Move } from "./playAnimV2";
import { backOut, drawChain, drawPadlock, drawRing, drawRune, easeOut, jolt, sealCorners, seg, sineInOut, spring } from "./sealArt";

/** Pistes qui font voler des cartes (trajectoire libre, modèle de l'atelier ou modèle V2). */
export type MovingTrack = ChoreoTrack & { kind: "cardPath" | "motif" | "v2" };

export interface ChoreoCards {
  ids: string[];
  snapshots: Card[];
  fromIndexes: number[];
  toIndexes: number[];
}

export interface ChoreoContext {
  registry: ZoneRegistry;
  layer: ChoreoLayerHandle;
  /** Joueur abstrait → index(es) UI. */
  resolveRefUi(ref: PlayerRef): number[];
  /** Cartes calculées par le moteur pour une piste. */
  cardsOf(ref: "resolved:outgoing" | "resolved:incoming" | "resolved:highlight"): ChoreoCards;
  /** Carte à montrer face visible (null = dos). */
  visibleCard(cardId: string, index: number, cards: ChoreoCards): Card | null;
  /** Rect d'une carte précise dans une main, si connue. */
  handCardRect?(ui: number, cardIndex: number): DOMRect | null;
  burst(preset: PowerFxPreset, rect: DOMRect | null, tone: PowerFxTone, intensity: PowerFxIntensity, durationMs: number): void;
  impactShake(intensity?: number): void;
  playSound?(sound: string, volume: number): void;
  /** Joue un effet sonore du catalogue global « Sons & Audio » (tonnerre, Œil du Sorcier, sceau…). */
  playEffectSound?(id: GameSoundId, volume?: number): void;
  /** Identifiant de la carte pouvoir en cours (permet d'associer les pistes génériques à leur effet). */
  cardId?: string;
  defaultTone: PowerFxTone;
  /** Zone de référence des repères d'écran (défaut : la fenêtre). La table de démonstration de l'admin passe son cadre. */
  viewport?(): DOMRect;
  motionEnabled: boolean;
  lite: boolean;
  /** Gagnant du pli / de la manche (rôle « winner » des modèles) ; défaut : le lanceur. */
  winnerUi?(): number | null;
  /** Appelé quand une piste « move » démarre / se termine (masquage de la source, voir `moveSourceUi`). */
  onMoveStart?(track: MovingTrack, cards: ChoreoCards): void;
  onMoveEnd?(track: MovingTrack): void;
  /** Qui regarde : le lanceur, la cible ou un autre joueur (textes réservés). Défaut : le lanceur. */
  viewer?: ChoreoViewer;
  /** Écart de valeur de l'échange (carte reçue − carte donnée), pour les textes « verdict ». */
  verdict?: number | null;
  /** Modèle V2 de la carte (onglet Animation) : celui des pistes V2 qui n'en choisissent pas. */
  animV2?: string;
  /** Canvas 2D unique de la table : route les particules/étincelles sans créer de nœuds DOM. */
  fxCanvas?: TableFxCanvasHandle | null;
}

/** Main (index UI) d'où partent les cartes d'une piste, ou null si elles ne partent pas d'une main. */
export function moveSourceUi(ctx: ChoreoContext, track: MovingTrack): number | null {
  if (track.kind === "v2") return "player" in track.from && track.from.zone === "hand" ? ctx.resolveRefUi(track.from.player)[0] ?? null : null;
  if (track.kind === "cardPath") {
    const first = track.waypoints[0]?.at;
    return first?.kind === "zone" && first.zone === "hand" ? ctx.resolveRefUi(first.player)[0] ?? null : null;
  }
  const from = motifOfTrack(track)?.from;
  return from?.zone === "hand" ? motifPlayersUi(ctx, from.player)[0] ?? null : null;
}

const cardsOfTrack = (ctx: ChoreoContext, track: MovingTrack): ChoreoCards =>
  track.kind !== "v2" && track.cards === "ghost" ? { ids: [], snapshots: [], fromIndexes: [], toIndexes: [] } : ctx.cardsOf(track.cards as "resolved:outgoing");

const TONE_COLORS: Record<PowerFxTone, string> = { gold: "#f2bb45", teal: "#1de4be", pink: "#ff5b82", cobalt: "#6fa8ff" };
const EASING_CSS: Record<Easing, string> = {
  linear: "linear",
  smooth: "cubic-bezier(.45,0,.25,1)",
  accelerate: "cubic-bezier(.55,0,1,.45)",
  decelerate: "cubic-bezier(0,.55,.45,1)",
  back: "cubic-bezier(.34,1.56,.64,1)",
  elastic: "cubic-bezier(.5,1.8,.5,.8)",
  bounce: "cubic-bezier(.22,1.6,.36,1)",
};
const INTENSITY: Record<1 | 2 | 3, PowerFxIntensity> = { 1: "subtle", 2: "standard", 3: "spectacular" };
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const finished = (animation: Animation) => animation.finished.then(() => undefined, () => undefined);

/* ─────────────── Repères ─────────────── */

function viewportOf(ctx: ChoreoContext): DOMRect {
  return ctx.viewport?.() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
}

function screenRect(at: string, view: DOMRect): DOMRect {
  const w = view.width;
  const h = view.height;
  const point = (x: number, y: number) => new DOMRect(view.left + x - 1, view.top + y - 1, 2, 2);
  switch (at) {
    case "center": return point(w / 2, h / 2);
    case "tableCenter": return point(w / 2, h * 0.46);
    case "top": return point(w / 2, h * 0.12);
    case "bottom": return point(w / 2, h * 0.88);
    case "left": return point(w * 0.1, h / 2);
    case "right": return point(w * 0.9, h / 2);
    case "offTop": return point(w / 2, -h * 0.25);
    case "offBottom": return point(w / 2, h * 1.25);
    case "offLeft": return point(-w * 0.25, h / 2);
    case "offRight": return point(w * 1.25, h / 2);
    default: return point(w / 2, h / 2);
  }
}

function zoneRect(ctx: ChoreoContext, zone: string, player?: PlayerRef): DOMRect | null {
  const ui = player ? ctx.resolveRefUi(player)[0] : undefined;
  switch (zone) {
    case "hand": return ui === undefined ? null : ctx.registry.hand(ui)?.getRect() ?? null;
    case "deposit": return ui === undefined ? null : ctx.registry.deposit(ui)?.getRect() ?? null;
    case "timer": return ui === undefined ? null : ctx.registry.timer(ui)?.getRect() ?? null;
    case "deck": return ctx.registry.deck()?.getRect() ?? null;
    case "pot": return ctx.registry.pot()?.getRect() ?? null;
    case "reveal": return ctx.registry.reveal()?.getRect() ?? screenRect("center", viewportOf(ctx));
    default: return null;
  }
}

/** Centre (x, y) d'un repère ; `current` = position actuelle de la carte (repère « card »). */
export function anchorPoint(ctx: ChoreoContext, anchor: Anchor, current?: { x: number; y: number }, cardRect?: DOMRect | null): { x: number; y: number } {
  const view = viewportOf(ctx);
  let x = view.left + view.width / 2;
  let y = view.top + view.height / 2;
  if (anchor.kind === "card" && current) ({ x, y } = current);
  else {
    const rect = anchor.kind === "screen" ? screenRect(anchor.at, view)
      : anchor.kind === "zone" ? (cardRect ?? zoneRect(ctx, anchor.zone, "player" in anchor ? anchor.player : undefined)) : null;
    if (rect) { x = rect.left + rect.width / 2; y = rect.top + rect.height / 2; }
  }
  return { x: x + ((anchor.dx ?? 0) / 100) * view.width, y: y + ((anchor.dy ?? 0) / 100) * view.height };
}

/* ─────────────── Pistes ─────────────── */

async function playCardPath(ctx: ChoreoContext, track: ChoreoTrack & { kind: "cardPath" }, spriteEls: Map<string, HTMLElement[]>) {
  const cards: ChoreoCards = track.cards === "ghost" ? { ids: ["ghost"], snapshots: [], fromIndexes: [], toIndexes: [] } : ctx.cardsOf(track.cards);
  if (cards.ids.length === 0) return;
  if (track.mode === "move") ctx.onMoveStart?.(track, cards);
  const els: HTMLElement[] = [];
  spriteEls.set(track.id, els);
  try {
    await Promise.all(cards.ids.map(async (cardId, index) => {
      if (track.staggerMs && index > 0) await sleep(track.staggerMs * index);
      // Point de départ précis : la carte dans la main si on la connaît.
      const first = track.waypoints[0];
      const firstHandUi = first.at.kind === "zone" && first.at.zone === "hand" ? ctx.resolveRefUi(first.at.player)[0] : undefined;
      const startCardRect = firstHandUi !== undefined && cards.fromIndexes[index] !== undefined ? ctx.handCardRect?.(firstHandUi, cards.fromIndexes[index]) ?? null : null;
      const lastPoint = track.waypoints[track.waypoints.length - 1];
      const lastHandUi = lastPoint.at.kind === "zone" && lastPoint.at.zone === "hand" ? ctx.resolveRefUi(lastPoint.at.player)[0] : undefined;
      const endCardRect = lastHandUi !== undefined && cards.toIndexes[index] !== undefined ? ctx.handCardRect?.(lastHandUi, cards.toIndexes[index]) ?? null : null;
      // Place exacte dans l'éventail (centre, largeur sans rotation, inclinaison) : la carte part de sa place
      // et s'y range à l'identique, même si elle a volé en grand entre-temps.
      // La pose V2 (celle de l'éventail, soulèvement compris) est la plus juste ; sinon la place mesurée.
      const slotOf = (ui: number | undefined, cardIdx: number | undefined) => {
        if (ui === undefined || cardIdx === undefined) return null;
        const hand = ctx.registry.hand(ui);
        return hand?.poseOf?.(cardIdx) ?? hand?.getCardSlot?.(cardIdx) ?? null;
      };
      const startSlot = slotOf(firstHandUi, cards.fromIndexes[index]);
      const endSlot = slotOf(lastHandUi, cards.toIndexes[index]);
      const width = Math.max(40, Math.min(96, startSlot?.width ?? startCardRect?.width ?? 62));
      const spriteId = `${track.id}_${index}_${Math.random().toString(36).slice(2, 7)}`;
      const card = track.cards === "ghost" ? null : ctx.visibleCard(cardId, index, cards);
      const nodes = await ctx.layer.spawnCard({ id: spriteId, card, width });
      if (!nodes) return;
      els.push(nodes.root);
      const height = width * 1.45;

      // Points absolus (centres), en tenant compte de la position courante.
      let current: { x: number; y: number } | undefined;
      const lastIndex = track.waypoints.length - 1;
      const slotRect = (slot: typeof startSlot) => (slot ? new DOMRect(slot.x - slot.width / 2, slot.y - slot.width * 0.725, slot.width, slot.width * 1.45) : null);
      const points = track.waypoints.map((point: Waypoint, pointIndex) => {
        const rect = pointIndex === 0 ? slotRect(startSlot) ?? startCardRect : pointIndex === lastIndex ? slotRect(endSlot) ?? endCardRect : null;
        current = anchorPoint(ctx, point.at, current, rect);
        return { ...current, point };
      });
      // Échelle et inclinaison d'un point : sur une place de l'éventail, relatives à cette place.
      const slotAt = (pointIndex: number) => (pointIndex === 0 ? startSlot : pointIndex === lastIndex ? endSlot : null);
      const scaleAt = (pointIndex: number, inherited: number) => {
        const slot = slotAt(pointIndex);
        const own = points[pointIndex].point.scale;
        return slot ? (own ?? 1) * (slot.width / width) : own ?? inherited;
      };
      const rotateAt = (pointIndex: number, inherited: number) => {
        const slot = slotAt(pointIndex);
        const own = points[pointIndex].point.rotate;
        return slot ? (own ?? 0) + slot.rotate : own ?? inherited;
      };
      // Temps : durée répartie au prorata des distances, + pauses.
      const distances = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y) || 1);
      const totalDistance = distances.reduce((sum, d) => sum + d, 0);
      const holds = points.map((p) => p.point.holdMs ?? 0);
      const totalMs = track.durationMs + holds.reduce((sum, h) => sum + h, 0);
      const frames: Keyframe[] = [];
      let t = 0;
      // Carte inconnue de ce joueur : elle reste de dos, même si le trajet la retourne (sinon une face vide trahit le tirage).
      const hiddenFace = !card && track.cards !== "ghost";
      let face = hiddenFace ? "down" : points[0].point.face ?? (card ? "up" : "down");
      let scale = scaleAt(0, 1);
      let rotate = rotateAt(0, 0);
      const frame = (x: number, y: number, offset: number, extra: Partial<Keyframe> = {}) => frames.push({
        offset: Math.min(1, Math.max(0, offset)),
        transform: `translate3d(${x - width / 2}px, ${y - height / 2}px, 0) rotate(${rotate}deg) scale(${scale})`,
        easing: EASING_CSS[track.easing] ?? EASING_CSS.smooth,
        opacity: 1,
        ...extra,
      });
      const flipFrames: Keyframe[] = [];
      const flipFrame = (offset: number) => flipFrames.push({ offset: Math.min(1, Math.max(0, offset)), transform: `rotateY(${face === "up" ? 0 : 180}deg)` });
      frame(points[0].x, points[0].y, 0, { opacity: 0 });
      frame(points[0].x, points[0].y, 0.04 * (track.durationMs / totalMs));
      flipFrame(0);
      t += holds[0];
      if (holds[0]) { frame(points[0].x, points[0].y, t / totalMs); flipFrame(t / totalMs); }
      points.slice(1).forEach((p, i) => {
        const segMs = (distances[i] / totalDistance) * track.durationMs;
        const prev = points[i];
        // Bombé : point de contrôle perpendiculaire au milieu du segment.
        if (track.arc) {
          const mx = (prev.x + p.x) / 2;
          const my = (prev.y + p.y) / 2;
          const nx = -(p.y - prev.y) / distances[i];
          const ny = (p.x - prev.x) / distances[i];
          const bulge = (track.arc / 100) * distances[i] * 0.5;
          frame(mx + nx * bulge, my + ny * bulge, (t + segMs / 2) / totalMs);
        }
        t += segMs;
        scale = scaleAt(i + 1, scale);
        rotate = rotateAt(i + 1, rotate);
        const nextFace = hiddenFace ? "down" : p.point.face ?? face;
        if (nextFace !== face) { flipFrame((t - segMs) / totalMs); face = nextFace; flipFrame(t / totalMs); }
        frame(p.x, p.y, t / totalMs);
        if (holds[i + 1]) { t += holds[i + 1]; frame(p.x, p.y, t / totalMs); }
      });
      frames[frames.length - 1].opacity = track.mode === "move" ? 1 : 0.95;
      flipFrame(1);
      frames.sort((a, b) => Number(a.offset) - Number(b.offset));
      flipFrames.sort((a, b) => Number(a.offset) - Number(b.offset));
      const fromRect = new DOMRect(points[0].x - width / 2, points[0].y - height / 2, width, height);
      if (track.trail) ctx.burst(track.trail, fromRect, ctx.defaultTone, "standard", Math.min(900, totalMs));
      const move = nodes.root.animate(frames, { duration: totalMs, fill: "forwards" });
      const flip = nodes.flipper.animate(flipFrames, { duration: totalMs, fill: "forwards" });
      await Promise.all([finished(move), finished(flip)]);
      const end = points[points.length - 1];
      if (track.trail) ctx.burst(track.trail, new DOMRect(end.x - width / 2, end.y - height / 2, width, height), ctx.defaultTone, "spectacular", 900);
      // Carte fantôme (décor), ou arrivée dans la pioche / le pot : la carte s'efface à l'arrivée,
      // au lieu de rester posée, immobile, jusqu'à la fin de toute la chorégraphie.
      const endAnchor = lastPoint.at;
      const intoPile = track.mode === "move" && endAnchor.kind === "zone" && (endAnchor.zone === "deck" || endAnchor.zone === "pot");
      if (track.cards === "ghost" || intoPile) {
        const settled = getComputedStyle(nodes.root).transform;
        await finished(nodes.root.animate([
          { transform: settled, opacity: 1 },
          { transform: `${settled === "none" ? "" : settled} scale(0.6)`, opacity: 0 },
        ], { duration: 220, easing: "ease-in", fill: "forwards" }));
        ctx.layer.removeCard(spriteId);
      }
    }));
  } finally {
    if (track.mode === "move") ctx.onMoveEnd?.(track);
  }
}

/* Effets génériques appliqués à l'élément lui-même (Web Animations). */
function elementKeyframes(effect: string, intensity: number, color: string): Keyframe[] | null {
  const k = intensity;
  switch (effect) {
    case "shake": return [0, -1, 1, -1, 1, 0].map((s, i, all) => ({ transform: `translateX(${s * 5 * k}px) rotate(${s * k}deg)`, offset: i / (all.length - 1) }));
    case "pulse": return [{ transform: "scale(1)" }, { transform: `scale(${1 + 0.06 * k})` }, { transform: "scale(1)" }];
    case "glow": case "halo": case "ripple": return [{ filter: "drop-shadow(0 0 0 transparent)" }, { filter: `drop-shadow(0 0 ${8 * k}px ${color}) brightness(${1 + 0.12 * k})` }, { filter: "drop-shadow(0 0 0 transparent)" }];
    case "bounce": return [{ transform: "translateY(0)" }, { transform: `translateY(${-10 * k}px)` }, { transform: "translateY(0)" }, { transform: `translateY(${-4 * k}px)` }, { transform: "translateY(0)" }];
    case "grow": return [{ transform: "scale(1)" }, { transform: `scale(${1 + 0.15 * k})` }, { transform: "scale(1)" }];
    case "shrink": return [{ transform: "scale(1)" }, { transform: `scale(${1 - 0.15 * k})` }, { transform: "scale(1)" }];
    case "lift": return [{ transform: "translateY(0)" }, { transform: `translateY(${-14 * k}px) scale(1.05)` }, { transform: "translateY(0)" }];
    case "blink": return [1, 0.2, 1, 0.2, 1].map((opacity) => ({ opacity }));
    case "tint": return [{ filter: "none" }, { filter: `sepia(1) saturate(4) hue-rotate(${color === TONE_COLORS.cobalt ? 180 : color === TONE_COLORS.teal ? 120 : 0}deg)` }, { filter: "none" }];
    case "veil": return [{ opacity: 1, filter: "blur(0)" }, { opacity: 0.25, filter: `blur(${2 * k}px)` }, { opacity: 0.25, filter: `blur(${2 * k}px)` }, { opacity: 1, filter: "blur(0)" }];
    case "fanOpen": return [{ transform: "scaleX(1)" }, { transform: `scaleX(${1 + 0.08 * k})` }, { transform: "scaleX(1)" }];
    case "tighten": return [{ transform: "scaleX(1)" }, { transform: `scaleX(${1 - 0.1 * k})` }, { transform: "scaleX(1)" }];
    case "suck": return [{ transform: "scale(1)" }, { transform: `scale(${1 - 0.12 * k}) rotate(-4deg)` }, { transform: "scale(1)" }];
    case "eject": return [{ transform: "scale(1)" }, { transform: `scale(${1 + 0.12 * k}) translateY(${-8 * k}px)` }, { transform: "scale(1)" }];
    case "shuffle": return [0, 1, -1, 1, -1, 0].map((s, i, all) => ({ transform: `translateX(${s * 6 * k}px) rotate(${s * 6}deg)`, offset: i / (all.length - 1) }));
    case "spit": return [{ transform: "translateY(0)" }, { transform: `translateY(${-6 * k}px) scale(1.06)` }, { transform: "translateY(0)" }];
    case "flash": return [{ filter: "brightness(1)" }, { filter: `brightness(${1 + 0.6 * k})` }, { filter: "brightness(1)" }];
    case "flip": return [{ transform: "rotateY(0)" }, { transform: "rotateY(180deg)" }, { transform: "rotateY(360deg)" }];
    case "speedUp": return [{ filter: "none", transform: "rotate(0)" }, { filter: `drop-shadow(0 0 ${6 * k}px ${color})`, transform: `rotate(${12 * k}deg)` }, { filter: "none", transform: "rotate(0)" }];
    case "rewind": return [{ transform: "rotate(0)" }, { transform: `rotate(${-14 * k}deg)` }, { transform: "rotate(0)" }];
    default: return null;
  }
}

/** Calque superposé à un rect (fissure, givre, flammes, sceau, dissolution…). */
function overlayAt(ctx: ChoreoContext, rect: DOMRect, effect: string, color: string, durationMs: number, intensity: number): Animation | null {
  const host = ctx.layer.container();
  if (!host) return null;
  const node = document.createElement("div");
  node.setAttribute("data-choreo-fx", effect);
  const pad = Math.max(rect.width, rect.height) * 0.1;
  Object.assign(node.style, {
    position: "absolute", left: `${rect.left - pad}px`, top: `${rect.top - pad}px`, width: `${rect.width + pad * 2}px`, height: `${rect.height + pad * 2}px`,
    borderRadius: "12px", pointerEvents: "none", display: "grid", placeItems: "center", fontWeight: "900", color: "#fff",
  } satisfies Partial<CSSStyleDeclaration>);
  switch (effect) {
    case "crack":
      node.innerHTML = `<svg viewBox="0 0 100 100" width="100%" height="100%" preserveAspectRatio="none"><path d="M50 0 L44 28 L58 44 L40 62 L54 80 L48 100" stroke="#fff" stroke-width="${2 + intensity}" fill="none" stroke-linejoin="bevel" style="filter:drop-shadow(0 0 4px ${color})"/><path d="M58 44 L80 52 M40 62 L18 70" stroke="#fff" stroke-width="${1 + intensity / 2}" fill="none"/></svg>`;
      break;
    case "freeze":
      node.style.background = "radial-gradient(circle, rgba(185,235,255,.55), rgba(120,190,255,.15) 60%, transparent 72%)";
      node.style.boxShadow = "inset 0 0 18px rgba(220,245,255,.9)";
      node.textContent = "❄";
      node.style.fontSize = `${Math.min(rect.width, rect.height) * 0.5}px`;
      break;
    case "burn":
      node.style.background = "radial-gradient(circle at 50% 80%, rgba(255,160,40,.85), rgba(255,60,20,.4) 45%, transparent 70%)";
      node.style.mixBlendMode = "screen";
      break;
    case "dissolve":
      node.style.background = `radial-gradient(circle, ${color}, transparent 70%)`;
      node.style.filter = "blur(6px)";
      break;
    case "seal":
      node.textContent = "🔒";
      node.style.fontSize = `${Math.min(rect.width, rect.height) * 0.45}px`;
      node.style.boxShadow = `0 0 0 3px ${color}, 0 0 18px ${color}`;
      break;
    case "label":
    case "delta":
      return null;
    default:
      node.style.boxShadow = `0 0 0 3px ${color}, 0 0 ${10 * intensity}px ${color}`;
  }
  host.appendChild(node);
  const animation = node.animate(
    effect === "crack" ? [{ opacity: 0, transform: "scale(.9)" }, { opacity: 1, transform: "scale(1)", offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
      : [{ opacity: 0, transform: "scale(.85)" }, { opacity: 1, transform: "scale(1)", offset: 0.25 }, { opacity: 1, offset: 0.75 }, { opacity: 0, transform: "scale(1.05)" }],
    { duration: durationMs, fill: "forwards" },
  );
  void finished(animation).then(() => node.remove());
  return animation;
}

/** Carte telle qu'affichée dans une main (soulevée, inclinée) : centre, taille et inclinaison à l'écran. */
function handCardBox(ctx: ChoreoContext, ui: number, index: number): { x: number; y: number; width: number; height: number; rotate: number } | null {
  const hand = ctx.registry.hand(ui);
  const face = hand?.getElement?.()?.children[index]?.firstElementChild as HTMLElement | null | undefined;
  if (face && face.offsetWidth > 0) {
    const box = face.getBoundingClientRect();
    const transform = getComputedStyle(face).transform;
    const matrix = new DOMMatrix(transform === "none" ? undefined : transform);
    return { x: box.left + box.width / 2, y: box.top + box.height / 2, width: face.offsetWidth, height: face.offsetHeight, rotate: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI };
  }
  const rect = hand?.getCardRect(index);
  return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, width: rect.width, height: rect.height, rotate: 0 } : null;
}

/** Lecture de la main : une lumière la parcourt de gauche à droite ; chez le lanceur, les cartes que le conseil
 *  écarte s'éteignent une à une au passage (elles se rallument peu après la fin). */
async function playHandRead(ctx: ChoreoContext, ui: number, durationMs: number, color: string) {
  const hand = ctx.registry.hand(ui);
  const rect = hand?.getRect();
  const host = ctx.layer.container();
  if (!hand || !rect || !host) return;
  const clip = document.createElement("div");
  clip.setAttribute("data-choreo-fx", "read");
  Object.assign(clip.style, { position: "absolute", left: `${rect.left - 12}px`, top: `${rect.top - 12}px`, width: `${rect.width + 24}px`, height: `${rect.height + 24}px`, overflow: "hidden", borderRadius: "18px", pointerEvents: "none", mixBlendMode: "screen" });
  const band = document.createElement("div");
  Object.assign(band.style, { position: "absolute", top: "-20%", bottom: "-20%", left: "0", width: "38%", background: `linear-gradient(90deg, transparent, ${color}66 35%, #fff8 50%, ${color}66 65%, transparent)`, filter: "blur(6px)", transform: "skewX(-14deg)" });
  clip.appendChild(band);
  host.appendChild(clip);
  ctx.playEffectSound?.("power_fx_griot_read");
  const sweepMs = durationMs * 0.85;
  // De sa largeur à gauche du cadre jusqu'au-delà du bord droit (bande = 38 % du cadre).
  const sweep = band.animate([{ transform: "translateX(-120%) skewX(-14deg)" }, { transform: "translateX(300%) skewX(-14deg)" }], { duration: sweepMs, easing: "cubic-bezier(.45,0,.35,1)", fill: "forwards" });

  // Lanceur seulement : la position de la carte conseillée ne doit pas se lire chez les autres.
  const keepIdx = ctx.cardsOf("resolved:highlight").fromIndexes[0];
  if ((ctx.viewer ?? "activator") === "activator" && keepIdx !== undefined && hand.dimCards) {
    const count = hand.cardCount?.() ?? 0;
    const end = performance.now() + durationMs + 500;
    const dimmed = new Set<number>();
    for (let index = 0; index < count; index += 1) {
      if (index === keepIdx) continue;
      setTimeout(() => {
        dimmed.add(index);
        const keep = Array.from({ length: count }, (_, k) => k).filter((k) => !dimmed.has(k));
        hand.dimCards?.(keep, Math.max(60, end - performance.now()));
      }, sweepMs * ((index + 0.5) / Math.max(1, count)));
    }
  }
  await finished(sweep);
  await finished(clip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" }));
  clip.remove();
}

/** Carte conseillée (resolved:highlight), chez le lanceur : aura, badge « ✦ Conseil » et contour qui se vide
 *  pendant la durée du conseil. Suit la carte à chaque image ; s'efface si elle est jouée. */
async function playHandAdvice(ctx: ChoreoContext, ui: number, durationMs: number, color: string) {
  if ((ctx.viewer ?? "activator") !== "activator") return;
  const index = ctx.cardsOf("resolved:highlight").fromIndexes[0];
  const host = ctx.layer.container();
  const hand = ctx.registry.hand(ui);
  if (index === undefined || !host || !hand) return;
  const count = hand.cardCount?.();
  const first = handCardBox(ctx, ui, index);
  if (!first) return;
  ctx.burst("mystic", new DOMRect(first.x - first.width / 2, first.y - first.height / 2, first.width, first.height), ctx.defaultTone, "standard", 900);

  const node = document.createElement("div");
  node.setAttribute("data-choreo-fx", "advise");
  Object.assign(node.style, { position: "absolute", left: "0", top: "0", pointerEvents: "none", borderRadius: "9px", boxShadow: `0 0 0 2px ${color}, 0 0 22px ${color}` });
  // Contour du temps restant : rectangle arrondi autour de la carte, redimensionné à chaque image.
  node.innerHTML = `<svg style="position:absolute;left:-5px;top:-5px;overflow:visible"><rect x="1.5" y="1.5" rx="11" pathLength="100" fill="none" stroke="#fff7dc" stroke-width="3" stroke-dasharray="100" style="filter:drop-shadow(0 0 4px ${color})"/></svg>`
    + `<span style="position:absolute;left:50%;top:-14px;transform:translate(-50%,-100%);white-space:nowrap;padding:3px 9px;border-radius:999px;background:${color};color:#08120f;font:900 11px/1 var(--font-display,sans-serif);letter-spacing:.04em;box-shadow:0 3px 10px rgba(0,0,0,.45)">✦ Conseil</span>`;
  host.appendChild(node);
  const svg = node.querySelector("svg");
  const ring = node.querySelector("rect");
  const countdown = ring?.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: 100 }], { duration: durationMs, easing: "linear", fill: "forwards" });
  node.animate([{ opacity: 0, scale: "1.25" }, { opacity: 1, scale: "1" }], { duration: 320, easing: "cubic-bezier(.2,1.5,.4,1)" });
  const pulse = node.animate([{ boxShadow: `0 0 0 2px ${color}, 0 0 14px ${color}` }, { boxShadow: `0 0 0 2px ${color}, 0 0 30px ${color}` }, { boxShadow: `0 0 0 2px ${color}, 0 0 14px ${color}` }], { duration: 1200, iterations: Infinity });

  const start = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      // Carte jouée (la main change) ou conseil écoulé : fin.
      const box = handCardBox(ctx, ui, index);
      if (!box || hand.cardCount?.() !== count || performance.now() - start >= durationMs) { resolve(); return; }
      Object.assign(node.style, { width: `${box.width}px`, height: `${box.height}px`, transform: `translate(${box.x - box.width / 2}px, ${box.y - box.height / 2}px) rotate(${box.rotate}deg)` });
      svg?.setAttribute("width", String(box.width + 10));
      svg?.setAttribute("height", String(box.height + 10));
      ring?.setAttribute("width", String(box.width + 7));
      ring?.setAttribute("height", String(box.height + 7));
      requestAnimationFrame(tick);
    };
    tick();
  });
  pulse.cancel();
  countdown?.cancel();
  await finished(node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: "forwards" }));
  node.remove();
}

/** Foudre sur une main : un éclair zigzague du haut de l'écran jusqu'au centre de la main (flash, secousse),
 *  puis des arcs électriques courent d'une carte à l'autre. */
async function playHandStrike(ctx: ChoreoContext, ui: number, durationMs: number, color: string, intensity: number) {
  const hand = ctx.registry.hand(ui);
  const rect = hand?.getRect();
  const host = ctx.layer.container();
  if (!hand || !rect || !host) return;
  const view = viewportOf(ctx);
  const tx = rect.left + rect.width / 2;
  const ty = rect.top + rect.height * 0.35;
  const sx = tx + (Math.random() - 0.5) * view.width * 0.25;
  const sy = view.top - 20;
  // Tracé en zigzag : segments de plus en plus courts vers l'impact.
  const points: string[] = [];
  const steps = 9;
  for (let k = 0; k <= steps; k += 1) {
    const t = k / steps;
    const jitter = k === 0 || k === steps ? 0 : (k % 2 ? 1 : -1) * (18 + Math.random() * 22) * (1 - t * 0.6);
    points.push(`${(sx + (tx - sx) * t + jitter).toFixed(1)},${(sy + (ty - sy) * t).toFixed(1)}`);
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("data-choreo-fx", "strike");
  Object.assign(svg.style, { position: "absolute", left: "0", top: "0", width: "100vw", height: "100vh", overflow: "visible", pointerEvents: "none" });
  svg.innerHTML = `<polyline points="${points.join(" ")}" fill="none" stroke="${color}" stroke-width="${6 + intensity * 2}" stroke-linejoin="bevel" opacity=".55" style="filter:blur(4px)"/>`
    + `<polyline points="${points.join(" ")}" fill="none" stroke="#fff" stroke-width="${2 + intensity}" stroke-linejoin="bevel" style="filter:drop-shadow(0 0 6px ${color})"/>`;
  host.appendChild(svg);
  const flash = document.createElement("div");
  flash.setAttribute("data-choreo-fx", "strike-flash");
  Object.assign(flash.style, { position: "absolute", left: `${view.left}px`, top: `${view.top}px`, width: `${view.width}px`, height: `${view.height}px`, background: "#fff", pointerEvents: "none", mixBlendMode: "screen" });
  host.appendChild(flash);

  const boltMs = Math.min(520, durationMs * 0.45);
  const bolt = svg.animate([{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 0.35, offset: 0.3 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { duration: boltMs, fill: "forwards" });
  const flashAnim = flash.animate([{ opacity: 0 }, { opacity: 0.18 + intensity * 0.08, offset: 0.12 }, { opacity: 0 }], { duration: boltMs * 0.9, fill: "forwards" });
  setTimeout(() => {
    ctx.playEffectSound?.("power_fx_lightning_strike");
    ctx.impactShake(intensity * 2);
    ctx.burst("boost", new DOMRect(tx - 40, ty - 40, 80, 80), ctx.defaultTone, intensity >= 3 ? "spectacular" : "standard", 900);
  }, boltMs * 0.12);

  // Arcs électriques sur la main, après l'impact.
  const el = hand.getElement?.();
  const arcs = el && !ctx.lite
    ? el.animate([{ filter: "brightness(1)" }, { filter: `brightness(1.6) drop-shadow(0 0 10px ${color})`, offset: 0.15 }, { filter: "brightness(1.1)", offset: 0.3 }, { filter: `brightness(1.45) drop-shadow(0 0 8px ${color})`, offset: 0.45 }, { filter: "brightness(1)" }], { duration: Math.max(300, durationMs - boltMs * 0.3), delay: boltMs * 0.3 })
    : null;
  await Promise.all([finished(bolt), finished(flashAnim), arcs ? finished(arcs) : Promise.resolve()]);
  svg.remove();
  flash.remove();
}

/** Pagne : un tissu aux motifs colorés glisse sur la main de gauche à droite, la teinte un instant, puis se retire. */
async function playHandDye(ctx: ChoreoContext, ui: number, durationMs: number, color: string) {
  const hand = ctx.registry.hand(ui);
  const rect = hand?.getRect();
  const host = ctx.layer.container();
  if (!hand || !rect || !host) return;
  const clip = document.createElement("div");
  clip.setAttribute("data-choreo-fx", "dye");
  // Voile translucide : les cartes restent lisibles à travers le tissu.
  Object.assign(clip.style, { position: "absolute", left: `${rect.left - 14}px`, top: `${rect.top - 14}px`, width: `${rect.width + 28}px`, height: `${rect.height + 28}px`, overflow: "hidden", borderRadius: "20px", pointerEvents: "none" });
  const cloth = document.createElement("div");
  Object.assign(cloth.style, {
    position: "absolute", inset: "0", width: "220%",
    background: `repeating-linear-gradient(115deg, ${color} 0 14px, #f2bb45 14px 22px, #ff5b82 22px 34px, #1de4be 34px 42px, ${color} 42px 52px, #fff7dc 52px 55px)`,
    opacity: "0.38",
  });
  clip.appendChild(cloth);
  host.appendChild(clip);
  ctx.playEffectSound?.("power_fx_pagne_dye");
  const glide = cloth.animate([{ transform: "translateX(-100%)" }, { transform: "translateX(-25%)", offset: 0.55 }, { transform: "translateX(0%)" }], { duration: durationMs, easing: "cubic-bezier(.3,0,.25,1)", fill: "forwards" });
  const fade = clip.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: durationMs, fill: "forwards" });
  const el = hand.getElement?.();
  const tint = el && !ctx.lite ? el.animate([{ filter: "none" }, { filter: `drop-shadow(0 0 10px ${color}) saturate(1.4)`, offset: 0.5 }, { filter: "none" }], { duration: durationMs }) : null;
  ctx.burst("mystic", rect, ctx.defaultTone, "standard", Math.min(1100, durationMs));
  await Promise.all([finished(glide), finished(fade), tint ? finished(tint) : Promise.resolve()]);
  clip.remove();
}

/** Zigzag d'un point à un autre (arc électrique), redessiné à chaque appel. */
function zigzag(sx: number, sy: number, tx: number, ty: number, steps: number, amplitude: number): string {
  const len = Math.hypot(tx - sx, ty - sy) || 1;
  const nx = -(ty - sy) / len, ny = (tx - sx) / len;
  return Array.from({ length: steps + 1 }, (_, k) => {
    const t = k / steps;
    const off = k === 0 || k === steps ? 0 : (Math.random() * 2 - 1) * amplitude;
    return `${(sx + (tx - sx) * t + nx * off).toFixed(1)},${(sy + (ty - sy) * t + ny * off).toFixed(1)}`;
  }).join(" ");
}

/** Coupure : un arc électrique relie l'avatar du lanceur à la main visée, crépite, puis la main grésille. */
async function playHandCut(ctx: ChoreoContext, ui: number, durationMs: number, color: string, intensity: number) {
  const hand = ctx.registry.hand(ui);
  const rect = hand?.getRect();
  const source = ctx.registry.timer(ctx.resolveRefUi("self")[0])?.getRect();
  const host = ctx.layer.container();
  if (!hand || !rect || !source || !host) return;
  const sx = source.left + source.width / 2, sy = source.top + source.height / 2;
  const tx = rect.left + rect.width / 2, ty = rect.top + rect.height / 2;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("data-choreo-fx", "cut");
  Object.assign(svg.style, { position: "absolute", left: "0", top: "0", width: "100vw", height: "100vh", overflow: "visible", pointerEvents: "none" });
  svg.innerHTML = `<polyline fill="none" stroke="${color}" stroke-width="${5 + intensity * 2}" stroke-linejoin="bevel" opacity=".55" style="filter:blur(3px)"/>`
    + `<polyline fill="none" stroke="#fff" stroke-width="${1.5 + intensity * 0.6}" stroke-linejoin="bevel" style="filter:drop-shadow(0 0 5px ${color})"/>`;
  host.appendChild(svg);
  const lines = Array.from(svg.querySelectorAll("polyline"));
  // L'arc crépite : nouveau tracé toutes les 70 ms pendant ~60 % de la durée.
  const arcMs = durationMs * 0.6;
  const steps = Math.max(8, Math.round(Math.hypot(tx - sx, ty - sy) / 34));
  const redraw = () => { const points = zigzag(sx, sy, tx, ty, steps, 10 + intensity * 4); lines.forEach((line) => line.setAttribute("points", points)); };
  redraw();
  ctx.playEffectSound?.("power_fx_circuit_cut");
  const timer = setInterval(redraw, 70);
  const fadeIn = svg.animate([{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 0.6, offset: 0.5 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: arcMs, fill: "forwards" });
  setTimeout(() => {
    ctx.impactShake(intensity);
    ctx.burst("lock", new DOMRect(tx - 40, ty - 40, 80, 80), ctx.defaultTone, intensity >= 3 ? "spectacular" : "standard", 900);
  }, arcMs * 0.25);
  // La main visée grésille (lumière qui saute), après l'impact.
  const el = hand.getElement?.();
  const flicker = el && !ctx.lite
    ? el.animate([1, 0.45, 1, 0.6, 1, 0.5, 1].map((b, i, all) => ({ filter: `brightness(${b}) ${b < 1 ? `drop-shadow(0 0 8px ${color})` : ""}`, offset: i / (all.length - 1) })), { duration: Math.max(400, durationMs * 0.7), delay: arcMs * 0.25 })
    : null;
  await Promise.all([finished(fadeIn), flicker ? finished(flicker) : Promise.resolve()]);
  clearInterval(timer);
  svg.remove();
}

/** Filet : lancé roulé depuis l'avatar du lanceur, il s'ouvre en vol, tombe sur la main visée, se resserre
 *  (la main tremble, prise), puis s'efface. */
async function playHandNet(ctx: ChoreoContext, ui: number, durationMs: number, color: string, intensity: number) {
  const hand = ctx.registry.hand(ui);
  const rect = hand?.getRect();
  const source = ctx.registry.timer(ctx.resolveRefUi("self")[0])?.getRect();
  const host = ctx.layer.container();
  if (!hand || !rect || !source || !host) return;
  const pad = Math.max(16, rect.width * 0.08);
  const w = rect.width + pad * 2, h = rect.height + pad * 2;
  const net = document.createElement("div");
  net.setAttribute("data-choreo-fx", "net");
  // Mailles en losange (deux trames de cordes), bord en corde épaisse, petits flotteurs aux coins.
  const rope = "rgba(236, 214, 170, .9)";
  Object.assign(net.style, {
    position: "absolute", left: `${rect.left - pad}px`, top: `${rect.top - pad}px`, width: `${w}px`, height: `${h}px`,
    borderRadius: "18px", pointerEvents: "none", transformOrigin: "50% 50%",
    background: `repeating-linear-gradient(45deg, transparent 0 13px, ${rope} 13px 15px), repeating-linear-gradient(-45deg, transparent 0 13px, ${rope} 13px 15px)`,
    border: `3px solid ${rope}`,
    boxShadow: `0 0 0 1px rgba(0,0,0,.35), 0 0 18px ${color}`,
    filter: "drop-shadow(0 4px 6px rgba(0,0,0,.45))",
  });
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const float = document.createElement("i");
    Object.assign(float.style, { position: "absolute", left: `calc(${x * 100}% - 7px)`, top: `calc(${y * 100}% - 7px)`, width: "14px", height: "14px", borderRadius: "50%", background: color, boxShadow: `0 0 8px ${color}` });
    net.appendChild(float);
  }
  host.appendChild(net);
  // Vol : du centre de l'avatar (filet roulé, petit) jusqu'à la main (ouvert), puis il se resserre.
  const dx = source.left + source.width / 2 - (rect.left + rect.width / 2);
  const dy = source.top + source.height / 2 - (rect.top + rect.height / 2);
  const flyMs = durationMs * 0.45;
  const throwNet = net.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(.08) rotate(-40deg)`, opacity: 0.6 },
    { transform: `translate(${dx * 0.4}px, ${dy * 0.4 - 40}px) scale(.55) rotate(-12deg)`, opacity: 1, offset: 0.5 },
    { transform: "translate(0, 0) scale(1.08) rotate(0deg)", opacity: 1 },
  ], { duration: flyMs, easing: "cubic-bezier(.3,.6,.4,1)", fill: "forwards" });
  await finished(throwNet);
  ctx.playEffectSound?.("power_fx_net_cast");
  ctx.impactShake(intensity);
  ctx.burst("lock", rect, ctx.defaultTone, intensity >= 3 ? "spectacular" : "standard", 900);
  const el = hand.getElement?.();
  const caught = el && !ctx.lite ? el.animate([0, -4, 4, -3, 3, 0].map((s, i, all) => ({ transform: `translateX(${s * intensity}px)`, offset: i / (all.length - 1) })), { duration: 420 }) : null;
  const tighten = net.animate([
    { transform: "scale(1.08)", opacity: 1 },
    { transform: "scale(.94)", opacity: 1, offset: 0.35 },
    { transform: "scale(.97)", opacity: 1, offset: 0.7 },
    { transform: "scale(.97)", opacity: 0 },
  ], { duration: Math.max(400, durationMs - flyMs), easing: "ease-out", fill: "forwards" });
  await Promise.all([finished(tighten), caught ? finished(caught) : Promise.resolve()]);
  net.remove();
}

/** Sceau (version C2 validée sur l'atelier) : le sceau runique part de l'avatar du lanceur en tournoyant sur un arc,
 *  se pose sur la carte désignée (resolved:highlight) avec un rebond amorti ; quatre chaînes poussent maillon par
 *  maillon vers les coins de la carte et se tendent ; le sceau se fond en cadenas qui se ferme d'un clac élastique ;
 *  la carte s'éteint. Dessiné sur un canvas qui suit la carte à chaque image. Durée de référence : 1,9 s. */
async function playHandStamp(ctx: ChoreoContext, ui: number, durationMs: number, color: string, intensity: number) {
  const index = ctx.cardsOf("resolved:highlight").fromIndexes[0];
  const hand = ctx.registry.hand(ui);
  const sourceRect = ctx.registry.timer(ctx.resolveRefUi("self")[0])?.getRect();
  const host = ctx.layer.container();
  if (index === undefined || !hand || !sourceRect || !host) return;
  if (!handCardBox(ctx, ui, index)) return;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("data-choreo-fx", "stamp");
  Object.assign(canvas.style, { position: "absolute", left: "0", top: "0", width: "100vw", height: "100vh", pointerEvents: "none" });
  host.appendChild(canvas);
  const g = canvas.getContext("2d");
  if (!g) { canvas.remove(); return; }
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  const source = { x: sourceRect.left + sourceRect.width / 2, y: sourceRect.top + sourceRect.height / 2 };
  // Repères de l'atelier (1,9 s) mis à la durée de la piste.
  const k = durationMs / 1900;
  const at = (ms: number) => ms * k;
  let landed = false, closedHit = false, dimmed = false;
  const start = performance.now();
  await new Promise<void>((resolve) => {
    const frame = () => {
      const t = performance.now() - start;
      const box = handCardBox(ctx, ui, index);
      if (!box || t >= durationMs) { resolve(); return; }
      const s = box.width / 58;
      const fly = sineInOut(seg(t, 0, at(520)));
      const land = spring(seg(t, at(470), at(1000)));
      const grow = [0, 1, 2, 3].map((i) => sineInOut(seg(t, at(560 + i * 45), at(1060 + i * 45))));
      const settle = spring(seg(t, at(1000), at(1500)), 6, 13);
      const morph = sineInOut(seg(t, at(1080), at(1360)));
      const close = backOut(seg(t, at(1380), at(1520)));
      const flash = easeOut(seg(t, at(1500), at(1880)));
      const fade = 1 - seg(t, durationMs - 140, durationMs);
      const shake = jolt(t, at(500), 2.4 * s) + jolt(t, at(1510), 1.8 * s);
      if (!landed && t >= at(500)) {
        landed = true;
        ctx.playEffectSound?.("power_fx_seal_stamp");
        ctx.impactShake(intensity);
      }
      if (!closedHit && t >= at(1510)) {
        closedHit = true;
        ctx.burst("lock", new DOMRect(box.x - box.width / 2, box.y - box.height / 2, box.width, box.height), ctx.defaultTone, intensity >= 3 ? "spectacular" : "standard", 900);
      }
      // La carte scellée s'éteint (les autres restent jouables).
      if (!dimmed && t >= at(1420)) {
        dimmed = true;
        const count = hand.cardCount?.() ?? 0;
        hand.dimCards?.(Array.from({ length: count }, (_, i) => i).filter((i) => i !== index), Math.max(300, durationMs - t + 400));
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalAlpha = fade;
      // Vol du sceau : de l'avatar au centre de la carte, sur un arc, en tournoyant.
      if (fly < 1) {
        const x = source.x + (box.x - source.x) * fly, y = source.y + (box.y - source.y) * fly - Math.sin(Math.PI * fly) * 34 * s;
        drawRune(g, x, y, (0.5 + 1.2 * fly) * s, seg(t, 0, at(120)), (1 - fly) * -Math.PI * 3);
      }
      g.save();
      g.translate(box.x + shake, box.y);
      g.rotate((box.rotate * Math.PI) / 180);
      const link = 8.5 * s;
      sealCorners(box.width, box.height).forEach(([cx, cy], i) => {
        const stretch = grow[i] < 1 ? grow[i] : 1 + (1 - settle) * 0.06;
        drawChain(g, 0, 0, cx * stretch, cy * stretch, Math.min(1, grow[i]), link);
      });
      if (fly >= 1) drawRune(g, 0, 0, (1.7 + (1 - 1.7) * land) * (1 - morph * 0.4) * s, 1 - morph);
      if (morph > 0) drawPadlock(g, 0, 2 * s, (0.9 + 0.7 * morph) * s, close, flash > 0 ? 1 - flash : 0);
      drawRing(g, 0, 0, (10 + 30 * easeOut(seg(t, at(480), at(820)))) * s, 1 - seg(t, at(480), at(820)), color, 2.5);
      drawRing(g, 0, 0, (12 + 32 * flash) * s, 1 - flash, color);
      g.restore();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  canvas.remove();
}

/** Sablier : un sablier de verre apparaît au-dessus de l'avatar, se retourne, et son sable coule en filet dans l'anneau du
 *  minuteur, qui pâlit par à-coups ; à la fin, `label` (« −6 s ») s'envole de l'avatar. */
async function playTimerDrain(ctx: ChoreoContext, ui: number, durationMs: number, color: string, label?: string) {
  const timer = ctx.registry.timer(ui);
  const rect = timer?.getRect();
  const host = ctx.layer.container();
  if (!timer || !rect || !host) return;
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const size = Math.max(26, Math.min(44, rect.width * 0.7));
  // Le sablier se place au-dessus de l'avatar, ou en dessous s'il n'y a pas la place.
  const above = rect.top > size * 1.6;
  const gy = above ? rect.top - size * 0.95 : rect.bottom + size * 0.95;
  const glass = document.createElement("div");
  glass.setAttribute("data-choreo-fx", "drain");
  Object.assign(glass.style, { position: "absolute", left: `${cx - size / 2}px`, top: `${gy - size * 0.7}px`, width: `${size}px`, height: `${size * 1.4}px`, pointerEvents: "none" });
  // Verre, sable du haut (qui baisse) et du bas (qui monte), cadre en bois.
  glass.innerHTML = `<svg viewBox="0 0 40 56" width="100%" height="100%" style="overflow:visible;filter:drop-shadow(0 0 8px ${color})">
    <rect x="4" y="1" width="32" height="5" rx="2" fill="#8a5a2b"/><rect x="4" y="50" width="32" height="5" rx="2" fill="#8a5a2b"/>
    <path d="M9 6 C9 20 18 24 19 28 C18 32 9 36 9 50 L31 50 C31 36 22 32 21 28 C22 24 31 20 31 6 Z" fill="rgba(220,245,255,.18)" stroke="#e9f6ff" stroke-width="1.6"/>
    <clipPath id="sand-top"><path d="M10 7 C10 20 18 24 19.5 28 L20.5 28 C22 24 30 20 30 7 Z"/></clipPath>
    <clipPath id="sand-bottom"><path d="M19.5 28 C18 32 10 36 10 49 L30 49 C30 36 22 32 20.5 28 Z"/></clipPath>
    <rect class="top" clip-path="url(#sand-top)" x="8" y="10" width="24" height="18" fill="#f2c46b"/>
    <rect class="bottom" clip-path="url(#sand-bottom)" x="8" y="49" width="24" height="0" fill="#f2c46b"/>
    <rect class="stream" x="19.4" y="27" width="1.2" height="22" fill="#f2c46b" opacity="0"/>
  </svg>`;
  host.appendChild(glass);
  const top = glass.querySelector<SVGRectElement>(".top");
  const bottom = glass.querySelector<SVGRectElement>(".bottom");
  const stream = glass.querySelector<SVGRectElement>(".stream");
  // Apparition, puis le sablier se retourne (rotation 180°) avant que le sable coule.
  const flipMs = Math.min(520, durationMs * 0.28);
  await finished(glass.animate([
    { transform: "scale(.4) rotate(180deg)", opacity: 0 },
    { transform: "scale(1.1) rotate(180deg)", opacity: 1, offset: 0.35 },
    { transform: "scale(1) rotate(0deg)", opacity: 1 },
  ], { duration: flipMs, easing: "cubic-bezier(.3,.7,.3,1)", fill: "forwards" }));
  // Le sable coule : haut qui baisse, bas qui monte, filet de sable et grains vers l'anneau du minuteur.
  const flowMs = durationMs - flipMs - 260;
  stream?.setAttribute("opacity", "1");
  ctx.playEffectSound?.("power_fx_sand_drain");
  const grains = document.createElement("div");
  Object.assign(grains.style, { position: "absolute", left: "0", top: "0", width: "100vw", height: "100vh", pointerEvents: "none" });
  host.appendChild(grains);
  const dropFrom = { x: cx, y: above ? gy + size * 0.7 : gy - size * 0.7 };
  const ringEl = timer.getElement?.();
  const fade = ringEl && !ctx.lite
    ? ringEl.animate([{ filter: "none" }, { filter: `saturate(.4) brightness(.7) drop-shadow(0 0 10px ${color})`, offset: 0.6 }, { filter: "none" }], { duration: flowMs + 260 })
    : null;
  const start = performance.now();
  await new Promise<void>((resolve) => {
    let lastGrain = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / flowMs);
      top?.setAttribute("y", String(10 + 18 * p));
      top?.setAttribute("height", String(18 * (1 - p)));
      bottom?.setAttribute("y", String(49 - 18 * p));
      bottom?.setAttribute("height", String(18 * p));
      // Un grain toutes les ~45 ms, du bas du sablier jusqu'au centre de l'avatar.
      if (!ctx.lite && now - lastGrain > 45 && p < 0.95) {
        lastGrain = now;
        const grain = document.createElement("i");
        Object.assign(grain.style, { position: "absolute", left: `${dropFrom.x - 1.5 + (Math.random() - 0.5) * 4}px`, top: `${dropFrom.y}px`, width: "3px", height: "3px", borderRadius: "50%", background: "#f2c46b", boxShadow: `0 0 4px ${color}` });
        grains.appendChild(grain);
        void grain.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: `translateY(${cy - dropFrom.y}px) scale(.6)`, opacity: 0.2 }], { duration: 380, easing: "cubic-bezier(.5,0,.9,.6)" }).finished.then(() => grain.remove(), () => grain.remove());
      }
      if (p < 1) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
  stream?.setAttribute("opacity", "0");
  // Le temps perdu s'envole de l'avatar.
  const seconds = Number.parseInt(String(label ?? "").replace("−", "-"), 10);
  if (Number.isFinite(seconds)) timer.showDelta(seconds);
  ctx.burst("time", rect, ctx.defaultTone, "standard", 800);
  await Promise.all([finished(glass.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.7)" }], { duration: 260, fill: "forwards" })), fade ? finished(fade) : Promise.resolve()]);
  glass.remove();
  grains.remove();
}

/** Cri : l'avatar du lanceur enfle et trois ondes sonores (arcs épais) partent vers la table ; quand une onde atteint le
 *  minuteur d'un adversaire, celui-ci tremble, flashe et `label` (« −3 s ») s'en envole. */
async function playTimerShout(ctx: ChoreoContext, ui: number, durationMs: number, color: string, intensity: number, label?: string) {
  const source = ctx.registry.timer(ui);
  const rect = source?.getRect();
  const host = ctx.layer.container();
  if (!source || !rect || !host) return;
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  // Adversaires : tous les autres sièges qui ont un minuteur à l'écran.
  const victims = ctx.resolveRefUi("all_opponents")
    .filter((other) => other !== ui)
    .map((other) => ({ ui: other, rect: ctx.registry.timer(other)?.getRect() ?? null }))
    .filter((victim): victim is { ui: number; rect: DOMRect } => !!victim.rect);
  const reach = Math.max(120, ...victims.map((victim) => Math.hypot(victim.rect.left + victim.rect.width / 2 - cx, victim.rect.top + victim.rect.height / 2 - cy) + 30));
  const waveMs = Math.min(900, durationMs * 0.55);
  // L'avatar du lanceur enfle (il crie).
  const el = source.getElement?.();
  // Propriétés `scale` / `translate` séparées : le placement de l'avatar (souvent un `transform`) reste intact.
  if (el && !ctx.lite) void el.animate([{ scale: "1" }, { scale: "1.18", offset: 0.25 }, { scale: "1" }], { duration: 520, easing: "ease-out" });
  ctx.playEffectSound?.("power_fx_chief_shout");
  ctx.impactShake(intensity);
  const waves: Promise<void>[] = [];
  for (let i = 0; i < 3; i++) {
    const ring = document.createElement("div");
    ring.setAttribute("data-choreo-fx", "shout");
    Object.assign(ring.style, {
      position: "absolute", left: `${cx - reach}px`, top: `${cy - reach}px`, width: `${reach * 2}px`, height: `${reach * 2}px`,
      borderRadius: "50%", border: `${6 - i * 1.5}px solid ${color}`, boxShadow: `0 0 18px ${color}, inset 0 0 18px ${color}`, pointerEvents: "none",
    });
    host.appendChild(ring);
    waves.push(finished(ring.animate([{ transform: "scale(.06)", opacity: 0.95 }, { transform: "scale(1)", opacity: 0 }], { duration: waveMs, delay: i * 150, easing: "cubic-bezier(.2,.6,.3,1)", fill: "forwards" })).then(() => ring.remove()));
  }
  // La première onde atteint chaque adversaire selon sa distance : secousse, éclat, « −3 s ».
  const seconds = Number.parseInt(String(label ?? "").replace("−", "-"), 10);
  const hits = victims.map((victim) => {
    const distance = Math.hypot(victim.rect.left + victim.rect.width / 2 - cx, victim.rect.top + victim.rect.height / 2 - cy);
    const at = waveMs * Math.min(1, Math.sqrt(distance / reach));
    return sleep(at).then(() => {
      const timer = ctx.registry.timer(victim.ui);
      const node = timer?.getElement?.();
      if (node && !ctx.lite) void node.animate([0, -1, 1, -1, 1, 0].map((s, k, all) => ({ translate: `${s * 4}px 0`, offset: k / (all.length - 1) })), { duration: 360 });
      ctx.burst("time", victim.rect, ctx.defaultTone, "standard", 700);
      if (Number.isFinite(seconds)) timer?.showDelta(seconds);
    });
  });
  await Promise.all([...waves, ...hits, sleep(durationMs)]);
}

/** Tambour : un djembé apparaît à côté de l'avatar et bat trois coups ; à chaque coup la peau se creuse, un anneau doré
 *  part de l'avatar et le minuteur s'illumine un peu plus ; à la fin, `label` (« +8 s ») s'envole. */
async function playTimerDrum(ctx: ChoreoContext, ui: number, durationMs: number, color: string, label?: string) {
  const timer = ctx.registry.timer(ui);
  const rect = timer?.getRect();
  const host = ctx.layer.container();
  if (!timer || !rect || !host) return;
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const size = Math.max(30, Math.min(48, rect.width * 0.8));
  // Le djembé se place à droite de l'avatar, ou à gauche s'il n'y a pas la place.
  const right = rect.right + size * 1.1 < window.innerWidth;
  const dx = right ? rect.width / 2 + size * 0.7 : -(rect.width / 2 + size * 0.7);
  const drum = document.createElement("div");
  drum.setAttribute("data-choreo-fx", "drum");
  Object.assign(drum.style, { position: "absolute", left: `${cx + dx - size / 2}px`, top: `${cy - size * 0.65}px`, width: `${size}px`, height: `${size * 1.3}px`, pointerEvents: "none", transformOrigin: "50% 100%" });
  drum.innerHTML = `<svg viewBox="0 0 40 52" width="100%" height="100%" style="overflow:visible;filter:drop-shadow(0 3px 5px rgba(0,0,0,.5))">
    <path d="M6 8 L34 8 L27 30 L31 50 L9 50 L13 30 Z" fill="#8a4b22" stroke="#3a1d0b" stroke-width="1.4"/>
    <path d="M8 14 L32 14 M11 22 L29 22" stroke="#e0b25a" stroke-width="1.6" opacity=".8"/>
    <path d="M9 8 L20 30 L31 8 M13 30 L20 46 L27 30" stroke="#f2d79b" stroke-width="1" fill="none" opacity=".75"/>
    <ellipse class="skin" cx="20" cy="8" rx="15" ry="4.2" fill="#f1dcae" stroke="#3a1d0b" stroke-width="1.2"/>
  </svg>`;
  host.appendChild(drum);
  const skin = drum.querySelector<SVGEllipseElement>(".skin");
  await finished(drum.animate([{ transform: "scale(.3) translateY(10px)", opacity: 0 }, { transform: "scale(1) translateY(0)", opacity: 1 }], { duration: 260, easing: "cubic-bezier(.2,1.4,.4,1)", fill: "forwards" }));
  const beats = 3;
  const gap = Math.max(220, (durationMs - 260 - 420) / beats);
  const ringEl = timer.getElement?.();
  for (let i = 0; i < beats; i++) {
    if (i === 0) ctx.playEffectSound?.("power_fx_drum");
    // Coup : le tambour s'écrase, la peau se creuse, anneau doré depuis l'avatar, le minuteur gagne en éclat.
    void drum.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(.86) scaleX(1.06)", offset: 0.25 }, { transform: "scaleY(1)" }], { duration: 220, easing: "ease-out" });
    if (skin) void skin.animate([{ transform: "translateY(0)" }, { transform: "translateY(2px)", offset: 0.25 }, { transform: "translateY(0)" }], { duration: 220 });
    const ring = document.createElement("div");
    Object.assign(ring.style, { position: "absolute", left: `${cx - rect.width}px`, top: `${cy - rect.width}px`, width: `${rect.width * 2}px`, height: `${rect.width * 2}px`, borderRadius: "50%", border: `3px solid ${color}`, boxShadow: `0 0 14px ${color}`, pointerEvents: "none" });
    host.appendChild(ring);
    void ring.animate([{ transform: "scale(.45)", opacity: 1 }, { transform: "scale(1.15)", opacity: 0 }], { duration: 520, easing: "ease-out", fill: "forwards" }).finished.then(() => ring.remove(), () => ring.remove());
    if (ringEl && !ctx.lite) void ringEl.animate([{ filter: "none" }, { filter: `brightness(${1.2 + i * 0.15}) drop-shadow(0 0 ${8 + i * 5}px ${color})`, offset: 0.3 }, { filter: "none" }], { duration: 480 });
    if (i === beats - 1) ctx.impactShake(2);
    await sleep(gap);
  }
  // Le temps gagné s'envole de l'avatar.
  const seconds = Number.parseInt(String(label ?? "").replace("+", ""), 10);
  if (Number.isFinite(seconds)) timer.showDelta(seconds);
  ctx.burst("goldRain", rect, ctx.defaultTone, "standard", 900);
  await finished(drum.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.6) translateY(8px)" }], { duration: 420, fill: "forwards" }));
  drum.remove();
}

/** Cauris porte-bonheur : un cauris tombe en tournoyant sur l'avatar, rebondit et se pose devant lui ; une bulle dorée
 *  enveloppe l'avatar (assurance), l'aura « chance » s'allume et `label` (« Assuré ») s'affiche sous le cauris. */
async function playAvatarCowrie(ctx: ChoreoContext, ui: number, durationMs: number, color: string, label?: string) {
  const timer = ctx.registry.timer(ui);
  const rect = timer?.getRect();
  const host = ctx.layer.container();
  if (!timer || !rect || !host) return;
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const size = Math.max(28, Math.min(46, rect.width * 0.62));
  const restY = rect.bottom - size * 0.35;
  const shell = document.createElement("img");
  shell.setAttribute("data-choreo-fx", "cowrie");
  shell.src = sysAsset("/assets/njambo/economy/cauri-128.webp");
  shell.alt = "";
  Object.assign(shell.style, {
    position: "absolute", left: `${cx - size / 2}px`, top: `${restY - size / 2}px`, width: `${size}px`, height: `${size}px`,
    pointerEvents: "none", objectFit: "contain", filter: `drop-shadow(0 3px 4px rgba(0,0,0,.55)) drop-shadow(0 0 8px ${color})`,
  });
  host.appendChild(shell);
  const fallMs = Math.min(700, durationMs * 0.4);
  const drop = Math.min(rect.top + size, 160);
  // Chute en tournoyant, rebond, puis le cauris se pose devant l'avatar.
  await finished(shell.animate([
    { transform: `translateY(${-drop}px) rotate(-200deg) scale(.7)`, opacity: 0 },
    { transform: `translateY(${-drop * 0.7}px) rotate(-140deg) scale(.8)`, opacity: 1, offset: 0.15 },
    { transform: "translateY(0) rotate(0deg) scale(1.05)", offset: 0.62 },
    { transform: `translateY(${-size * 0.45}px) rotate(18deg) scale(1)`, offset: 0.8 },
    { transform: "translateY(0) rotate(0deg) scale(1)" },
  ], { duration: fallMs, easing: "cubic-bezier(.45,0,.6,1)", fill: "forwards" }));
  ctx.playEffectSound?.("power_fx_cowrie");
  ctx.impactShake(1);
  timer.showAura("lucky");
  // Bulle d'assurance : elle enveloppe l'avatar, puis se fond dans son aura.
  const bubble = document.createElement("div");
  const r = rect.width * 0.85;
  Object.assign(bubble.style, {
    position: "absolute", left: `${cx - r}px`, top: `${cy - r}px`, width: `${r * 2}px`, height: `${r * 2}px`, borderRadius: "50%",
    border: `2px solid ${color}`, boxShadow: `0 0 18px ${color}, inset 0 0 22px ${color}`, pointerEvents: "none",
    background: "radial-gradient(circle at 35% 30%, rgba(255,245,210,.35), rgba(255,215,120,.08) 55%, transparent 70%)",
  });
  host.appendChild(bubble);
  const tag = label ? document.createElement("span") : null;
  if (tag) {
    tag.textContent = label ?? "";
    Object.assign(tag.style, {
      position: "absolute", left: `${cx}px`, top: `${restY + size * 0.55}px`, transform: "translateX(-50%)", padding: "2px 8px", borderRadius: "999px",
      background: "rgba(24,16,6,.86)", border: `1px solid ${color}`, color: "#ffe6a6", font: "800 11px/1.3 system-ui, sans-serif", whiteSpace: "nowrap", pointerEvents: "none",
    });
    host.appendChild(tag);
    void tag.animate([{ opacity: 0, translate: "0 6px" }, { opacity: 1, translate: "0 0" }], { duration: 260, fill: "forwards" });
  }
  ctx.burst("goldRain", rect, ctx.defaultTone, "standard", 800);
  const holdMs = Math.max(500, durationMs - fallMs);
  void shell.animate([{ filter: `drop-shadow(0 3px 4px rgba(0,0,0,.55)) drop-shadow(0 0 6px ${color})` }, { filter: `drop-shadow(0 3px 4px rgba(0,0,0,.55)) drop-shadow(0 0 16px ${color}) brightness(1.25)` }, { filter: `drop-shadow(0 3px 4px rgba(0,0,0,.55)) drop-shadow(0 0 6px ${color})` }], { duration: holdMs * 0.5, iterations: 2 });
  await finished(bubble.animate([
    { transform: "scale(.4)", opacity: 0 },
    { transform: "scale(1.06)", opacity: 1, offset: 0.3 },
    { transform: "scale(1)", opacity: 0.9, offset: 0.7 },
    { transform: "scale(1.12)", opacity: 0 },
  ], { duration: holdMs, easing: "ease-out", fill: "forwards" }));
  bubble.remove();
  // Le cauris et l'étiquette laissent la place au badge d'assurance (PowerChargeLayer).
  await Promise.all([shell, tag].filter((el): el is HTMLImageElement | HTMLSpanElement => !!el).map((el) => finished(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" }))));
  shell.remove();
  tag?.remove();
}

/** Totem des ancêtres : un totem sculpté sort de terre à côté de l'avatar, ses yeux s'allument ; des pierres levées
 *  se dressent en cercle autour de l'avatar, puis l'aura « totem » prend le relais et `label` (« Protégé ») s'affiche. */
async function playAvatarTotem(ctx: ChoreoContext, ui: number, durationMs: number, color: string, label?: string) {
  const timer = ctx.registry.timer(ui);
  const rect = timer?.getRect();
  const host = ctx.layer.container();
  if (!timer || !rect || !host) return;
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const h = Math.max(64, Math.min(100, rect.height * 1.9));
  const w = h * 0.42;
  // Le totem se dresse à côté de l'avatar (le calque passe au-dessus de la table : derrière, il le cacherait),
  // à droite, ou à gauche s'il n'y a pas la place ; sa base au niveau du bas de l'avatar.
  const right = rect.right + w * 1.4 < window.innerWidth;
  const tx = right ? rect.right + w * 0.15 : rect.left - w * 1.15;
  const totem = document.createElement("div");
  totem.setAttribute("data-choreo-fx", "totem");
  Object.assign(totem.style, { position: "absolute", left: `${tx}px`, top: `${rect.bottom - h}px`, width: `${w}px`, height: `${h}px`, pointerEvents: "none", transformOrigin: "50% 100%", clipPath: "inset(0 -40% 0 -40%)" });
  totem.innerHTML = `<svg viewBox="0 0 40 96" width="100%" height="100%" style="overflow:visible;filter:drop-shadow(0 4px 6px rgba(0,0,0,.55))">
    <path d="M8 6 Q20 -4 32 6 L33 30 L36 34 L33 38 L34 62 L37 66 L34 70 L33 94 L7 94 L6 70 L3 66 L6 62 L7 38 L4 34 L7 30 Z" fill="#7a4520" stroke="#2e1608" stroke-width="1.4"/>
    <path d="M7 34 H33 M6 66 H34" stroke="#2e1608" stroke-width="2"/>
    <path d="M12 12 L18 15 M28 12 L22 15 M14 24 Q20 28 26 24 M12 44 L18 48 L12 50 M28 44 L22 48 L28 50 M15 56 H25 M13 78 Q20 72 27 78 M14 86 H26" stroke="#e4b25e" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    <circle class="eye" cx="15" cy="17" r="2.6" fill="#2e1608"/><circle class="eye" cx="25" cy="17" r="2.6" fill="#2e1608"/>
    <circle class="eye" cx="15" cy="48" r="2.2" fill="#2e1608"/><circle class="eye" cx="25" cy="48" r="2.2" fill="#2e1608"/>
  </svg>`;
  const ring = timer.getElement?.();
  host.insertBefore(totem, host.firstChild);
  const riseMs = Math.min(650, durationMs * 0.33);
  ctx.playEffectSound?.("power_fx_totem");
  ctx.impactShake(1);
  // Sortie de terre, avec un léger tremblement.
  await finished(totem.animate([
    { transform: "translateY(100%) scaleY(.9)", opacity: 0 },
    { transform: "translateY(30%) scaleY(1)", opacity: 1, offset: 0.4 },
    { transform: "translateY(-4%) rotate(-1.5deg)", offset: 0.8 },
    { transform: "translateY(0) rotate(0deg)" },
  ], { duration: riseMs, easing: "cubic-bezier(.3,.9,.4,1)", fill: "forwards" }));
  // Les yeux s'allument.
  totem.querySelectorAll<SVGCircleElement>(".eye").forEach((eye, index) => {
    void eye.animate([{ fill: "#2e1608" }, { fill: color, filter: `drop-shadow(0 0 3px ${color})` }], { duration: 260, delay: index * 90, fill: "forwards" });
  });
  // Pierres levées : six pierres sortent de terre en cercle autour de l'avatar, l'une après l'autre.
  const stones: HTMLElement[] = [];
  const radius = rect.width * 0.78;
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI * 2 * i) / 6 + Math.PI / 6;
    const stone = document.createElement("span");
    const sw = Math.max(7, rect.width * 0.18), sh = sw * 1.5;
    Object.assign(stone.style, {
      position: "absolute", left: `${cx + Math.cos(angle) * radius - sw / 2}px`, top: `${cy + Math.sin(angle) * radius - sh / 2}px`, width: `${sw}px`, height: `${sh}px`,
      borderRadius: "45% 45% 20% 20%", background: "linear-gradient(#9a8f80, #5d554b)", border: "1px solid #2f2a24", boxShadow: `0 0 8px ${color}`, pointerEvents: "none",
    });
    host.appendChild(stone);
    stones.push(stone);
    void stone.animate([{ transform: "scaleY(0)", opacity: 0 }, { transform: "scaleY(1.15)", opacity: 1, offset: 0.7 }, { transform: "scaleY(1)", opacity: 1 }], { duration: 260, delay: i * 70, easing: "ease-out", fill: "both" });
  }
  await sleep(6 * 70 + 260);
  timer.showAura("totem");
  if (ring && !ctx.lite) void ring.animate([{ filter: "none" }, { filter: `brightness(1.3) drop-shadow(0 0 14px ${color})`, offset: 0.4 }, { filter: "none" }], { duration: 700 });
  ctx.burst("mystic", rect, ctx.defaultTone, "standard", 900);
  const tag = label ? document.createElement("span") : null;
  if (tag) {
    tag.textContent = label ?? "";
    Object.assign(tag.style, {
      position: "absolute", left: `${cx}px`, top: `${rect.bottom + 4}px`, transform: "translateX(-50%)", padding: "2px 8px", borderRadius: "999px",
      background: "rgba(24,16,6,.86)", border: `1px solid ${color}`, color: "#ffe6a6", font: "800 11px/1.3 system-ui, sans-serif", whiteSpace: "nowrap", pointerEvents: "none",
    });
    host.appendChild(tag);
    void tag.animate([{ opacity: 0, translate: "0 6px" }, { opacity: 1, translate: "0 0" }], { duration: 260, fill: "forwards" });
  }
  await sleep(Math.max(300, durationMs - riseMs - 6 * 70 - 260 - 350));
  // Le totem redescend, les pierres s'effacent : l'aura totem et le badge de protection restent.
  await Promise.all([
    finished(totem.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(60%)", opacity: 0 }], { duration: 350, easing: "ease-in", fill: "forwards" })),
    ...[...stones, ...(tag ? [tag] : [])].map((el) => finished(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: "forwards" }))),
  ]);
  totem.remove();
  stones.forEach((stone) => stone.remove());
  tag?.remove();
}

/** Bouclier de village (bois, cuir, motifs peints), dessiné en SVG. */
const VILLAGE_SHIELD_SVG = `<svg viewBox="0 0 60 60" width="100%" height="100%" style="overflow:visible;filter:drop-shadow(0 4px 6px rgba(0,0,0,.55))">
  <circle cx="30" cy="30" r="28" fill="#6b3a1c" stroke="#2b1408" stroke-width="2"/>
  <circle cx="30" cy="30" r="24.5" fill="#9a5a2a" stroke="#e8c48a" stroke-width="1.4" stroke-dasharray="3 2.2"/>
  <path d="M30 7 L35 17 L25 17 Z M30 53 L25 43 L35 43 Z M7 30 L17 25 L17 35 Z M53 30 L43 35 L43 25 Z" fill="#f2d79b"/>
  <path d="M14 14 L20 20 M46 14 L40 20 M14 46 L20 40 M46 46 L40 40" stroke="#2b1408" stroke-width="2.2" stroke-linecap="round"/>
  <circle cx="30" cy="30" r="8" fill="#c99a52" stroke="#2b1408" stroke-width="1.6"/>
  <circle cx="30" cy="30" r="3" fill="#f7e7bd"/>
</svg>`;

/** Bouclier du village : un bouclier se dresse devant l'avatar en pivotant, puis s'ouvre en dôme translucide qui recouvre
 *  l'avatar ; l'aura « bouclier » prend le relais et `label` (« Protégé ») s'affiche. */
async function playAvatarShield(ctx: ChoreoContext, ui: number, durationMs: number, color: string, label?: string) {
  const timer = ctx.registry.timer(ui);
  const rect = timer?.getRect();
  const host = ctx.layer.container();
  if (!timer || !rect || !host) return;
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const size = Math.max(40, Math.min(70, rect.width * 1.15));
  const shield = document.createElement("div");
  shield.setAttribute("data-choreo-fx", "shield");
  Object.assign(shield.style, { position: "absolute", left: `${cx - size / 2}px`, top: `${cy - size / 2}px`, width: `${size}px`, height: `${size}px`, pointerEvents: "none" });
  shield.innerHTML = VILLAGE_SHIELD_SVG;
  host.appendChild(shield);
  const raiseMs = Math.min(650, durationMs * 0.35);
  // Le bouclier monte de sous l'avatar en pivotant pour présenter sa face.
  await finished(shield.animate([
    { transform: `translateY(${rect.height * 0.6}px) perspective(300px) rotateY(85deg) scale(.5)`, opacity: 0 },
    { transform: `translateY(${rect.height * 0.15}px) perspective(300px) rotateY(30deg) scale(.9)`, opacity: 1, offset: 0.55 },
    { transform: "translateY(0) perspective(300px) rotateY(0deg) scale(1.08)", offset: 0.85 },
    { transform: "translateY(0) perspective(300px) rotateY(0deg) scale(1)" },
  ], { duration: raiseMs, easing: "cubic-bezier(.3,.9,.4,1)", fill: "forwards" }));
  ctx.playEffectSound?.("power_fx_shield_raise");
  ctx.impactShake(1);
  // Le dôme s'ouvre depuis le bouclier et recouvre l'avatar.
  const r = rect.width * 0.95;
  const dome = document.createElement("div");
  Object.assign(dome.style, {
    position: "absolute", left: `${cx - r}px`, top: `${cy - r}px`, width: `${r * 2}px`, height: `${r * 2}px`, borderRadius: "50%", pointerEvents: "none",
    border: `2px solid ${color}`, boxShadow: `0 0 20px ${color}, inset 0 0 26px ${color}`,
    background: `radial-gradient(circle at 35% 28%, rgba(255,255,255,.35), ${color}22 45%, ${color}11 65%, transparent 72%)`,
  });
  host.appendChild(dome);
  void shield.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.6)" }], { duration: 380, fill: "forwards" });
  await finished(dome.animate([{ transform: "scale(.3)", opacity: 0 }, { transform: "scale(1.08)", opacity: 1, offset: 0.6 }, { transform: "scale(1)", opacity: 1 }], { duration: 480, easing: "ease-out", fill: "forwards" }));
  timer.showAura("shield");
  ctx.burst("mystic", rect, ctx.defaultTone, "standard", 800);
  const tag = label ? document.createElement("span") : null;
  if (tag) {
    tag.textContent = label ?? "";
    Object.assign(tag.style, {
      position: "absolute", left: `${cx}px`, top: `${cy + r + 2}px`, transform: "translateX(-50%)", padding: "2px 8px", borderRadius: "999px",
      background: "rgba(6,20,22,.86)", border: `1px solid ${color}`, color: "#c9fff3", font: "800 11px/1.3 system-ui, sans-serif", whiteSpace: "nowrap", pointerEvents: "none",
    });
    host.appendChild(tag);
    void tag.animate([{ opacity: 0, translate: "0 6px" }, { opacity: 1, translate: "0 0" }], { duration: 260, fill: "forwards" });
  }
  await sleep(Math.max(300, durationMs - raiseMs - 480 - 350));
  // Le dôme se fond dans l'aura ; le badge « Bouclier » prend le relais (PowerChargeLayer).
  await Promise.all([dome, ...(tag ? [tag] : [])].map((el) => finished(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: "forwards" }))));
  shield.remove();
  dome.remove();
  tag?.remove();
}

/** Masque de bluffeur (bois sculpté, motifs roses), dessiné en SVG. */
const BLUFF_MASK_SVG = `<svg viewBox="0 0 50 64" width="100%" height="100%" style="overflow:visible;filter:drop-shadow(0 4px 6px rgba(0,0,0,.55))">
  <path d="M25 2 C40 2 47 14 46 30 C45 46 36 60 25 62 C14 60 5 46 4 30 C3 14 10 2 25 2 Z" fill="#5a2e17" stroke="#24110a" stroke-width="1.6"/>
  <path d="M25 6 C37 7 42 17 41 30 C40 44 33 55 25 57 C17 55 10 44 9 30 C8 17 13 7 25 6 Z" fill="#8b4a24"/>
  <path d="M12 16 Q25 10 38 16" stroke="#ff8fb0" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path class="eye" d="M13 27 Q18 22 23 27 Q18 30 13 27 Z" fill="#1a0b05"/><path class="eye" d="M27 27 Q32 22 37 27 Q32 30 27 27 Z" fill="#1a0b05"/>
  <path d="M25 30 L22 40 L28 40 Z" fill="#6d3518" stroke="#24110a" stroke-width="1"/>
  <path class="mouth" d="M17 46 Q25 52 33 46" stroke="#24110a" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <path d="M8 34 L13 36 M42 34 L37 36 M10 42 L14 43 M40 42 L36 43" stroke="#ff8fb0" stroke-width="1.6" stroke-linecap="round"/>
</svg>`;

/** Masque du bluffeur : un masque sculpté descend sur l'avatar et s'y pose, ses yeux s'allument ; l'aura « masque »
 *  prend le relais et `label` (« Masqué ») s'affiche. Vu par le lanceur seul (activation secrète). */
async function playAvatarMask(ctx: ChoreoContext, ui: number, durationMs: number, color: string, label?: string) {
  const timer = ctx.registry.timer(ui);
  const rect = timer?.getRect();
  const host = ctx.layer.container();
  if (!timer || !rect || !host) return;
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const w = Math.max(34, Math.min(56, rect.width * 0.95)), h = w * 1.28;
  const mask = document.createElement("div");
  mask.setAttribute("data-choreo-fx", "mask");
  Object.assign(mask.style, { position: "absolute", left: `${cx - w / 2}px`, top: `${cy - h / 2}px`, width: `${w}px`, height: `${h}px`, pointerEvents: "none" });
  mask.innerHTML = BLUFF_MASK_SVG;
  host.appendChild(mask);
  const dropMs = Math.min(700, durationMs * 0.38);
  // Le masque descend en se balançant et se plaque sur l'avatar.
  await finished(mask.animate([
    { transform: `translateY(${-h * 1.2}px) rotate(-14deg) scale(.7)`, opacity: 0 },
    { transform: `translateY(${-h * 0.5}px) rotate(10deg) scale(.9)`, opacity: 1, offset: 0.45 },
    { transform: "translateY(4px) rotate(-3deg) scale(1.06)", offset: 0.8 },
    { transform: "translateY(0) rotate(0deg) scale(1)" },
  ], { duration: dropMs, easing: "cubic-bezier(.3,.9,.4,1)", fill: "forwards" }));
  ctx.playEffectSound?.("power_fx_mask_equip");
  mask.querySelectorAll<SVGPathElement>(".eye").forEach((eye) => {
    void eye.animate([{ fill: "#1a0b05" }, { fill: color }], { duration: 300, fill: "forwards" });
  });
  ctx.burst("mystic", rect, ctx.defaultTone, "standard", 800);
  timer.showAura("mask");
  const tag = label ? document.createElement("span") : null;
  if (tag) {
    tag.textContent = label ?? "";
    Object.assign(tag.style, {
      position: "absolute", left: `${cx}px`, top: `${cy + h / 2 + 2}px`, transform: "translateX(-50%)", padding: "2px 8px", borderRadius: "999px",
      background: "rgba(26,8,16,.86)", border: `1px solid ${color}`, color: "#ffd6e4", font: "800 11px/1.3 system-ui, sans-serif", whiteSpace: "nowrap", pointerEvents: "none",
    });
    host.appendChild(tag);
    void tag.animate([{ opacity: 0, translate: "0 6px" }, { opacity: 1, translate: "0 0" }], { duration: 260, fill: "forwards" });
  }
  await sleep(Math.max(400, durationMs - dropMs - 350));
  // Le masque se fond dans l'avatar : l'aura et le badge « Masque » restent (pour le lanceur seul).
  await Promise.all([mask, ...(tag ? [tag] : [])].map((el) => finished(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: "forwards" }))));
  mask.remove();
  tag?.remove();
}

/** Bluff réussi : le masque réapparaît sur l'avatar de la cible et rit (il se balance, la bouche s'ouvre), des « Ha ! »
 *  s'envolent. Joué chez la cible et les autres, jamais chez l'attaquant (il croit avoir vu la vraie main). */
export async function playMaskBluff(
  host: HTMLElement,
  to: DOMRect,
  color: string,
  onEffectSound?: (id: GameSoundId) => void,
): Promise<void> {
  const cx = to.left + to.width / 2, cy = to.top + to.height / 2;
  const w = Math.max(34, Math.min(56, to.width * 0.95)), h = w * 1.28;
  const mask = document.createElement("div");
  mask.setAttribute("data-choreo-fx", "mask-bluff");
  Object.assign(mask.style, { position: "absolute", left: `${cx - w / 2}px`, top: `${cy - h / 2}px`, width: `${w}px`, height: `${h}px`, pointerEvents: "none", transformOrigin: "50% 80%" });
  mask.innerHTML = BLUFF_MASK_SVG;
  host.appendChild(mask);
  mask.querySelectorAll<SVGPathElement>(".eye").forEach((eye) => { eye.style.fill = color; });
  // La bouche s'ouvre en rire.
  mask.querySelector<SVGPathElement>(".mouth")?.setAttribute("d", "M16 45 Q25 58 34 45 Q25 50 16 45 Z");
  onEffectSound?.("power_fx_mask_bluff");
  await finished(mask.animate([{ transform: "scale(.4)", opacity: 0 }, { transform: "scale(1.12)", opacity: 1, offset: 0.7 }, { transform: "scale(1)", opacity: 1 }], { duration: 300, easing: "ease-out", fill: "forwards" }));
  const laughs = ["Ha !", "Ha !", "Ha !"].map((text, index) => {
    const puff = document.createElement("span");
    puff.textContent = text;
    const side = index % 2 === 0 ? 1 : -1;
    Object.assign(puff.style, {
      position: "absolute", left: `${cx + side * (w * 0.55)}px`, top: `${cy - h * 0.35}px`, transform: "translate(-50%, -50%)", pointerEvents: "none",
      color: "#ffd6e4", font: "900 13px/1 system-ui, sans-serif", textShadow: `0 0 6px ${color}, 0 2px 3px rgba(0,0,0,.6)`, opacity: "0",
    });
    host.appendChild(puff);
    return finished(puff.animate([
      { opacity: 0, translate: "0 6px", scale: ".7" },
      { opacity: 1, translate: `${side * 6}px -10px`, scale: "1.1", offset: 0.35 },
      { opacity: 0, translate: `${side * 14}px -30px`, scale: "1" },
    ], { duration: 900, delay: 180 + index * 260, easing: "ease-out", fill: "both" })).then(() => puff.remove());
  });
  // Le masque se balance en riant.
  await finished(mask.animate([
    { transform: "rotate(0deg)" }, { transform: "rotate(-12deg) translateY(-2px)" }, { transform: "rotate(10deg)" },
    { transform: "rotate(-9deg) translateY(-2px)" }, { transform: "rotate(7deg)" }, { transform: "rotate(0deg)" },
  ], { duration: 1100, easing: "ease-in-out" }));
  await Promise.all(laughs);
  await finished(mask.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.7)" }], { duration: 320, fill: "forwards" }));
  mask.remove();
}

/** Œil du sorcier : un grand œil s'ouvre au-dessus de la main visée et la balaie d'un rayon (`opened`), puis reste
 *  ouvert pendant la révélation et se referme sur `close()`. Joué chez tous les joueurs. */
export function openSorcererEye(
  host: HTMLElement,
  hand: DOMRect,
  color: string,
  onEffectSound?: (id: GameSoundId) => void,
): { opened: Promise<void>; close(): Promise<void> } {
  const w = Math.max(64, Math.min(110, hand.width * 0.55)), h = w * 0.5;
  // Main au bord de l'écran (sièges latéraux) : l'œil reste entier à l'écran.
  const cx = Math.max(w / 2 + 8, Math.min(window.innerWidth - w / 2 - 8, hand.left + hand.width / 2));
  // Au-dessus de la main, ou en dessous si elle touche le haut de l'écran.
  const above = hand.top - h - 18 > 8;
  const ey = above ? hand.top - h / 2 - 14 : hand.bottom + h / 2 + 14;
  const eye = document.createElement("div");
  eye.setAttribute("data-choreo-fx", "sorcerer-eye");
  Object.assign(eye.style, { position: "absolute", left: `${cx - w / 2}px`, top: `${ey - h / 2}px`, width: `${w}px`, height: `${h}px`, pointerEvents: "none", filter: `drop-shadow(0 0 10px ${color}) drop-shadow(0 3px 5px rgba(0,0,0,.6))` });
  eye.innerHTML = `<svg viewBox="0 0 100 50" width="100%" height="100%" style="overflow:visible">
    <path d="M2 25 Q50 -12 98 25 Q50 62 2 25 Z" fill="#1b0d18" stroke="${color}" stroke-width="2.4"/>
    <g class="iris"><circle cx="50" cy="25" r="15" fill="${color}"/><circle cx="50" cy="25" r="9" fill="#3a0a22"/><ellipse cx="50" cy="25" rx="3" ry="8" fill="#0a0206"/><circle cx="45" cy="20" r="3" fill="#fff" opacity=".85"/></g>
    <path d="M10 14 L4 6 M30 5 L28 -3 M50 1 L50 -8 M70 5 L72 -3 M90 14 L96 6" stroke="${color}" stroke-width="2" stroke-linecap="round"/>
  </svg>`;
  host.appendChild(eye);
  // Rayon : un cône de lumière qui part de l'œil et balaie la main de gauche à droite.
  const beam = document.createElement("div");
  const reach = Math.abs(ey - (hand.top + hand.height / 2)) + hand.height / 2;
  Object.assign(beam.style, {
    position: "absolute", left: `${cx - w * 0.35}px`, top: above ? `${ey}px` : `${ey - reach}px`, width: `${w * 0.7}px`, height: `${reach}px`, pointerEvents: "none",
    transformOrigin: above ? "50% 0" : "50% 100%", opacity: "0", mixBlendMode: "screen",
    background: `linear-gradient(${above ? "180deg" : "0deg"}, ${color}cc, ${color}33 70%, transparent)`, clipPath: above ? "polygon(42% 0, 58% 0, 100% 100%, 0 100%)" : "polygon(0 0, 100% 0, 58% 100%, 42% 100%)",
  });
  host.appendChild(beam);
  const iris = eye.querySelector<SVGGElement>(".iris");
  const opened = (async () => {
    onEffectSound?.("power_fx_sorcerer_eye");
    await finished(eye.animate([{ transform: "scaleY(0)", opacity: 0 }, { transform: "scaleY(1.15)", opacity: 1, offset: 0.7 }, { transform: "scaleY(1)", opacity: 1 }], { duration: 380, easing: "ease-out", fill: "forwards" }));
    const sweepMs = 900;
    if (iris) void iris.animate([{ transform: "translateX(-10px)" }, { transform: "translateX(10px)" }, { transform: "translateX(0)" }], { duration: sweepMs, easing: "ease-in-out", fill: "forwards" });
    await finished(beam.animate([
      { opacity: 0, transform: `rotate(${above ? 22 : -22}deg)` },
      { opacity: 1, transform: `rotate(${above ? 22 : -22}deg)`, offset: 0.12 },
      { opacity: 1, transform: `rotate(${above ? -22 : 22}deg)`, offset: 0.8 },
      { opacity: 0, transform: "rotate(0deg)" },
    ], { duration: sweepMs, easing: "ease-in-out", fill: "forwards" }));
    beam.remove();
  })();
  const close = async () => {
    await opened;
    await finished(eye.animate([{ transform: "scaleY(1)", opacity: 1 }, { transform: "scaleY(0)", opacity: 0 }], { duration: 260, easing: "ease-in", fill: "forwards" }));
    eye.remove();
  };
  return { opened, close };
}

/** Blocage par un bouclier : un trait d'énergie part de l'attaquant et s'écrase sur un dôme autour de la cible ; le dôme
 *  flashe, se fissure puis éclate en morceaux. Jouée hors chorégraphie (l'activation bloquée n'en a pas). */
export async function playShieldBlock(
  host: HTMLElement,
  from: DOMRect,
  to: DOMRect,
  color: string,
  onEffectSound?: (id: GameSoundId) => void,
): Promise<void> {
  const sx = from.left + from.width / 2, sy = from.top + from.height / 2;
  const cx = to.left + to.width / 2, cy = to.top + to.height / 2;
  const r = to.width * 0.95;
  const angle = Math.atan2(cy - sy, cx - sx);
  // Point d'impact : le bord du dôme, côté attaquant.
  const ix = cx - Math.cos(angle) * r, iy = cy - Math.sin(angle) * r;
  const orb = document.createElement("div");
  orb.setAttribute("data-choreo-fx", "shield-hit");
  Object.assign(orb.style, {
    position: "absolute", left: `${sx - 9}px`, top: `${sy - 9}px`, width: "18px", height: "18px", borderRadius: "50%", pointerEvents: "none",
    background: "radial-gradient(circle, #fff 0 30%, #ff9a6a 55%, transparent 72%)", boxShadow: "0 0 16px #ff6a3d, 0 0 32px #ff6a3d",
  });
  host.appendChild(orb);
  await finished(orb.animate([
    { transform: "translate(0, 0) scale(.6)", opacity: 0 },
    { transform: `translate(${(ix - sx) * 0.15}px, ${(iy - sy) * 0.15}px) scale(1)`, opacity: 1, offset: 0.15 },
    { transform: `translate(${ix - sx}px, ${iy - sy}px) scale(1.3)`, opacity: 1 },
  ], { duration: 520, easing: "cubic-bezier(.5,0,.9,.6)", fill: "forwards" }));
  orb.remove();
  onEffectSound?.("power_fx_shield_block");
  // Le dôme apparaît sous le choc, flashe et se fissure depuis le point d'impact.
  const dome = document.createElement("div");
  Object.assign(dome.style, {
    position: "absolute", left: `${cx - r}px`, top: `${cy - r}px`, width: `${r * 2}px`, height: `${r * 2}px`, borderRadius: "50%", pointerEvents: "none",
    border: `2px solid ${color}`, boxShadow: `0 0 22px ${color}, inset 0 0 28px ${color}`,
    background: `radial-gradient(circle at 35% 28%, rgba(255,255,255,.4), ${color}33 50%, transparent 72%)`,
  });
  const lx = ix - (cx - r), ly = iy - (cy - r);
  const cracks = Array.from({ length: 6 }, (_, index) => {
    const a = angle + Math.PI + (index - 2.5) * 0.42;
    const len = r * (0.7 + (index % 3) * 0.25);
    const mx = lx + Math.cos(a) * len * 0.5 + Math.sin(a) * 6, my = ly + Math.sin(a) * len * 0.5 - Math.cos(a) * 6;
    return `<path d="M${lx} ${ly} L${mx} ${my} L${lx + Math.cos(a) * len} ${ly + Math.sin(a) * len}" />`;
  }).join("");
  dome.innerHTML = `<svg viewBox="0 0 ${r * 2} ${r * 2}" width="100%" height="100%" style="overflow:visible"><g stroke="#ffffff" stroke-width="1.8" fill="none" stroke-linecap="round" style="filter:drop-shadow(0 0 3px ${color})">${cracks}</g></svg>`;
  host.appendChild(dome);
  const cracksEl = dome.querySelector("g");
  if (cracksEl) cracksEl.style.opacity = "0";
  await finished(dome.animate([{ opacity: 0, filter: "brightness(1)" }, { opacity: 1, filter: "brightness(2.2)", offset: 0.3 }, { opacity: 1, filter: "brightness(1)" }], { duration: 260, fill: "forwards" }));
  if (cracksEl) await finished(cracksEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: "forwards" }));
  await sleep(220);
  // Éclatement : des morceaux du dôme partent dans tous les sens.
  const shards = Array.from({ length: 12 }, (_, index) => {
    const a = (Math.PI * 2 * index) / 12 + (index % 2) * 0.2;
    const shard = document.createElement("span");
    const s = 8 + (index % 3) * 4;
    Object.assign(shard.style, {
      position: "absolute", left: `${cx + Math.cos(a) * r * 0.85 - s / 2}px`, top: `${cy + Math.sin(a) * r * 0.85 - s / 2}px`, width: `${s}px`, height: `${s}px`, pointerEvents: "none",
      clipPath: "polygon(50% 0, 100% 80%, 0 100%)", background: `linear-gradient(135deg, #ffffff, ${color})`, boxShadow: `0 0 6px ${color}`,
    });
    host.appendChild(shard);
    return finished(shard.animate([
      { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
      { transform: `translate(${Math.cos(a) * r * 0.9}px, ${Math.sin(a) * r * 0.9 + 18}px) rotate(${200 + index * 30}deg)`, opacity: 0 },
    ], { duration: 650, easing: "cubic-bezier(.2,.7,.4,1)", fill: "forwards" })).then(() => shard.remove());
  });
  void dome.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(1.15)" }], { duration: 260, fill: "forwards" });
  await Promise.all(shards);
  dome.remove();
}

/** Renvoi par un miroir (Miroir du Marabout) : un éclat argenté repart du porteur du miroir vers le lanceur de l'attaque
 *  et l'éclabousse d'un anneau de lumière. Jouée juste après le choc sur le dôme (playShieldBlock). */
export async function playReflectBounce(host: HTMLElement, from: DOMRect, to: DOMRect, color: string): Promise<void> {
  const sx = from.left + from.width / 2, sy = from.top + from.height / 2;
  const cx = to.left + to.width / 2, cy = to.top + to.height / 2;
  const orb = document.createElement("div");
  orb.setAttribute("data-choreo-fx", "mirror-bounce");
  Object.assign(orb.style, {
    position: "absolute", left: `${sx - 10}px`, top: `${sy - 10}px`, width: "20px", height: "20px", borderRadius: "50%", pointerEvents: "none",
    background: `radial-gradient(circle, #fff 0 32%, ${color} 58%, transparent 74%)`, boxShadow: `0 0 16px ${color}, 0 0 30px #ffffff88`,
  });
  host.appendChild(orb);
  await finished(orb.animate([
    { transform: "translate(0, 0) scale(.7)", opacity: 0 },
    { transform: `translate(${(cx - sx) * 0.12}px, ${(cy - sy) * 0.12 - 18}px) scale(1.1)`, opacity: 1, offset: 0.18 },
    { transform: `translate(${cx - sx}px, ${cy - sy}px) scale(1.35)`, opacity: 1 },
  ], { duration: 560, easing: "cubic-bezier(.45,0,.85,.6)", fill: "forwards" }));
  orb.remove();
  const r = Math.max(28, to.width * 0.9);
  const ring = document.createElement("div");
  Object.assign(ring.style, {
    position: "absolute", left: `${cx - r}px`, top: `${cy - r}px`, width: `${r * 2}px`, height: `${r * 2}px`, borderRadius: "50%", pointerEvents: "none",
    border: `3px solid ${color}`, boxShadow: `0 0 18px ${color}, inset 0 0 16px #ffffff66`,
  });
  host.appendChild(ring);
  await finished(ring.animate([
    { transform: "scale(.3)", opacity: 1 },
    { transform: "scale(1.5)", opacity: 0 },
  ], { duration: 520, easing: "cubic-bezier(.2,.7,.4,1)", fill: "forwards" }));
  ring.remove();
}

/** Feu de camp devant le pot : des bûches se posent, les flammes montent et dansent, des étincelles s'envolent ; le pot
 *  rougeoie et `label` (« +100 ») s'affiche sur lui ; le feu retombe en braises et s'éteint. */
async function playPotCampfire(ctx: ChoreoContext, durationMs: number, label?: string) {
  const pot = ctx.registry.pot();
  const potRect = pot?.getRect();
  const host = ctx.layer.container();
  if (!pot || !potRect || !host) return;
  const size = Math.max(46, Math.min(80, potRect.height * 1.5));
  const cx = potRect.left + potRect.width / 2;
  // Le feu se pose sous le pot (ou au-dessus s'il n'y a pas la place en bas).
  const below = potRect.bottom + size < window.innerHeight - 8;
  const baseY = below ? potRect.bottom + size * 0.92 : potRect.top - 4;
  const fire = document.createElement("div");
  fire.setAttribute("data-choreo-fx", "campfire");
  Object.assign(fire.style, { position: "absolute", left: `${cx - size / 2}px`, top: `${baseY - size}px`, width: `${size}px`, height: `${size}px`, pointerEvents: "none" });
  fire.innerHTML = `<svg viewBox="0 0 60 60" width="100%" height="100%" style="overflow:visible;filter:drop-shadow(0 0 10px rgba(255,140,40,.75))">
    <ellipse cx="30" cy="55" rx="24" ry="4" fill="rgba(0,0,0,.45)"/>
    <g class="logs"><rect x="10" y="47" width="40" height="7" rx="3.5" fill="#6b3a1c" stroke="#2b1408" stroke-width="1.2" transform="rotate(-14 30 50)"/>
    <rect x="10" y="47" width="40" height="7" rx="3.5" fill="#7d4522" stroke="#2b1408" stroke-width="1.2" transform="rotate(14 30 50)"/></g>
    <g class="flames" style="transform-origin:30px 50px">
      <path class="f1" d="M30 50 C16 46 18 30 26 20 C26 30 32 30 30 14 C40 24 46 36 38 48 Z" fill="#ff6a1f"/>
      <path class="f2" d="M30 50 C22 47 22 36 28 29 C28 36 33 36 32 26 C38 33 40 42 35 49 Z" fill="#ffb02e"/>
      <path class="f3" d="M30 50 C26 48 26 42 29 38 C30 42 32 42 32 37 C35 41 35 47 32 50 Z" fill="#fff2b0"/>
    </g>
  </svg>`;
  host.appendChild(fire);
  const flames = fire.querySelector<SVGGElement>(".flames");
  const logs = fire.querySelector<SVGGElement>(".logs");
  // Les bûches tombent en place, puis le feu prend.
  if (logs) await finished(logs.animate([{ transform: "translateY(-14px)", opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], { duration: 260, easing: "cubic-bezier(.3,1.4,.5,1)", fill: "both" }));
  if (flames) {
    ctx.playEffectSound?.("power_fx_campfire");
    await finished(flames.animate([{ transform: "scale(0.1, 0)", opacity: 0 }, { transform: "scale(1.1, 1.2)", opacity: 1, offset: 0.7 }, { transform: "scale(1, 1)", opacity: 1 }], { duration: 420, easing: "ease-out", fill: "both" }));
    // Les flammes dansent pendant tout le feu.
    void flames.animate([{ transform: "scale(1, 1) skewX(0deg)" }, { transform: "scale(.95, 1.08) skewX(-4deg)" }, { transform: "scale(1.04, .96) skewX(3deg)" }, { transform: "scale(1, 1) skewX(0deg)" }], { duration: 520, iterations: Infinity });
  }
  // Étincelles qui s'envolent du feu.
  const sparkRect = new DOMRect(cx - size * 0.3, baseY - size * 0.9, size * 0.6, size * 0.6);
  ctx.burst("goldRain", sparkRect, "gold", "standard", 1200);
  const potEl = pot.getElement?.();
  if (potEl && !ctx.lite) void potEl.animate([{ filter: "none" }, { filter: "brightness(1.35) drop-shadow(0 0 14px #ff8a2a)", offset: 0.35 }, { filter: "none" }], { duration: 1100 });
  if (label) pot.flash(label);
  await sleep(Math.max(500, durationMs - 260 - 420 - 450));
  // Le feu retombe en braises et s'éteint.
  await finished(fire.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.8) translateY(6px)" }], { duration: 450, easing: "ease-in", fill: "forwards" }));
  fire.remove();
}

/** Halo sur le pot : un anneau doré se forme au-dessus de l'avatar du lanceur, vole jusqu'au pot en tournant et s'y pose ;
 *  le pot enfle et rayonne, `label` (« ×2 ») s'affiche sur lui. */
async function playPotBless(ctx: ChoreoContext, durationMs: number, color: string, label?: string) {
  const pot = ctx.registry.pot();
  const potRect = pot?.getRect();
  const sourceRect = ctx.registry.timer(ctx.resolveRefUi("self")[0])?.getRect();
  const host = ctx.layer.container();
  if (!pot || !potRect || !sourceRect || !host) return;
  const size = Math.max(44, Math.min(90, potRect.width * 1.15));
  const sx = sourceRect.left + sourceRect.width / 2, sy = sourceRect.top - size * 0.2;
  const px = potRect.left + potRect.width / 2, py = potRect.top + potRect.height / 2;
  const halo = document.createElement("div");
  halo.setAttribute("data-choreo-fx", "bless");
  Object.assign(halo.style, {
    position: "absolute", left: `${px - size / 2}px`, top: `${py - size / 2}px`, width: `${size}px`, height: `${size}px`, borderRadius: "50%",
    border: `4px solid ${color}`, boxShadow: `0 0 18px ${color}, inset 0 0 14px ${color}`, pointerEvents: "none",
    background: "radial-gradient(circle, rgba(255,240,190,.25), transparent 62%)",
  });
  host.appendChild(halo);
  const flyMs = durationMs * 0.5;
  // L'anneau apparaît au-dessus du lanceur (petit, en perspective), puis rejoint le pot en tournant.
  await finished(halo.animate([
    { transform: `translate(${sx - px}px, ${sy - py}px) scale(.3) rotateX(70deg)`, opacity: 0 },
    { transform: `translate(${sx - px}px, ${sy - py}px) scale(.55) rotateX(70deg)`, opacity: 1, offset: 0.2 },
    { transform: `translate(${(sx - px) * 0.4}px, ${(sy - py) * 0.4 - 30}px) scale(.85) rotateX(55deg) rotateZ(180deg)`, opacity: 1, offset: 0.65 },
    { transform: "translate(0, 0) scale(1.15) rotateX(60deg) rotateZ(360deg)", opacity: 1 },
  ], { duration: flyMs, easing: "cubic-bezier(.4,0,.3,1)", fill: "forwards" }));
  // Le halo se pose : le pot enfle et rayonne, éclat doré, montant du bonus.
  ctx.playEffectSound?.("power_fx_pot_bless");
  const potEl = pot.getElement?.();
  if (potEl && !ctx.lite) void potEl.animate([{ scale: "1", filter: "none" }, { scale: "1.16", filter: `brightness(1.35) drop-shadow(0 0 16px ${color})`, offset: 0.3 }, { scale: "1", filter: "none" }], { duration: 700, easing: "ease-out" });
  ctx.burst("goldRain", potRect, ctx.defaultTone, "spectacular", 1100);
  if (label) pot.flash(label);
  await finished(halo.animate([
    { transform: "scale(1.15) rotateX(60deg)", opacity: 1 },
    { transform: "scale(.9) rotateX(60deg)", opacity: 1, offset: 0.4 },
    { transform: "scale(1.4) rotateX(60deg)", opacity: 0 },
  ], { duration: Math.max(400, durationMs - flyMs), easing: "ease-out", fill: "forwards" }));
  halo.remove();
}

async function playElement(ctx: ChoreoContext, track: ChoreoTrack & { kind: "element" }, spriteEls: Map<string, HTMLElement[]>) {
  const intensity = track.intensity ?? 2;
  const tone = track.tone ?? ctx.defaultTone;
  const color = TONE_COLORS[tone];
  const target: ElementTarget = track.target;
  type Hit = { el: HTMLElement | null; rect: DOMRect | null; ui?: number };
  const hits: Hit[] = [];
  if (target.element === "card") {
    for (const el of spriteEls.get(target.trackId) ?? []) hits.push({ el: (el.firstElementChild as HTMLElement) ?? el, rect: el.getBoundingClientRect() });
  } else if (target.element === "deck") {
    const handle = ctx.registry.deck();
    hits.push({ el: handle?.getElement?.() ?? null, rect: handle?.getRect() ?? null });
  } else if (target.element === "pot") {
    const handle = ctx.registry.pot();
    hits.push({ el: handle?.getElement?.() ?? null, rect: handle?.getRect() ?? null });
  } else if ("player" in target) {
    for (const ui of ctx.resolveRefUi(target.player)) {
      const handle = target.element === "hand" ? ctx.registry.hand(ui) : target.element === "deposit" ? ctx.registry.deposit(ui) : ctx.registry.timer(ui);
      hits.push({ el: handle?.getElement?.() ?? null, rect: handle?.getRect() ?? null, ui });
    }
  }
  const effect = String(track.effect);
  const jobs: Promise<void>[] = [];
  for (const hit of hits) {
    // Lecture de la main / carte conseillée (Main du Griot) : rendus propres, voir plus bas.
    if (target.element === "hand" && hit.ui !== undefined && ["read", "advise", "strike", "dye", "cut", "net", "stamp"].includes(effect)) {
      jobs.push(effect === "read" ? playHandRead(ctx, hit.ui, track.durationMs, color)
        : effect === "advise" ? playHandAdvice(ctx, hit.ui, track.durationMs, color)
          : effect === "strike" ? playHandStrike(ctx, hit.ui, track.durationMs, color, intensity)
            : effect === "dye" ? playHandDye(ctx, hit.ui, track.durationMs, color)
              : effect === "cut" ? playHandCut(ctx, hit.ui, track.durationMs, color, intensity)
                : effect === "net" ? playHandNet(ctx, hit.ui, track.durationMs, color, intensity)
                  : playHandStamp(ctx, hit.ui, track.durationMs, color, intensity));
      continue;
    }
    // Effets « métier » délégués aux zones (rendu propre déjà existant).
    // Sablier qui se vide dans le minuteur (Sable du Temps) : rendu propre, voir playTimerDrain.
    if (target.element === "timer" && effect === "drain" && hit.ui !== undefined) {
      jobs.push(playTimerDrain(ctx, hit.ui, track.durationMs, color, track.label));
      continue;
    }
    // Cri (Cri du Chef) : ondes depuis cet avatar jusqu'au minuteur de chaque adversaire, voir playTimerShout.
    if (target.element === "timer" && effect === "shout" && hit.ui !== undefined) {
      jobs.push(playTimerShout(ctx, hit.ui, track.durationMs, color, intensity, track.label));
      continue;
    }
    // Feu de camp devant le pot (Feu de Camp), voir playPotCampfire.
    if (target.element === "pot" && effect === "campfire") {
      jobs.push(playPotCampfire(ctx, track.durationMs, track.label));
      continue;
    }
    // Halo sur le pot (Bénédiction du Chef), voir playPotBless.
    if (target.element === "pot" && effect === "bless") {
      jobs.push(playPotBless(ctx, track.durationMs, color, track.label));
      continue;
    }
    // Cauris porte-bonheur (Cauris Chanceux) : il tombe sur l'avatar, bulle d'assurance, voir playAvatarCowrie.
    if (target.element === "avatar" && effect === "cowrie" && hit.ui !== undefined) {
      jobs.push(playAvatarCowrie(ctx, hit.ui, track.durationMs, color, track.label));
      continue;
    }
    // Masque du bluffeur : il descend sur l'avatar et s'y pose, voir playAvatarMask.
    if (target.element === "avatar" && effect === "bluffMask" && hit.ui !== undefined) {
      jobs.push(playAvatarMask(ctx, hit.ui, track.durationMs, color, track.label));
      continue;
    }
    // Bouclier du village : il se dresse devant l'avatar puis s'ouvre en dôme, voir playAvatarShield.
    if (target.element === "avatar" && effect === "villageShield" && hit.ui !== undefined) {
      jobs.push(playAvatarShield(ctx, hit.ui, track.durationMs, color, track.label));
      continue;
    }
    // Totem des ancêtres : il sort de terre à côté de l'avatar, cercle de pierres levées, voir playAvatarTotem.
    if (target.element === "avatar" && effect === "totem" && hit.ui !== undefined) {
      jobs.push(playAvatarTotem(ctx, hit.ui, track.durationMs, color, track.label));
      continue;
    }
    // Tambour (Tambour d'Appel) : trois coups de djembé qui rechargent le minuteur, voir playTimerDrum.
    if (target.element === "timer" && effect === "drum" && hit.ui !== undefined) {
      jobs.push(playTimerDrum(ctx, hit.ui, track.durationMs, color, track.label));
      continue;
    }
    if (target.element === "timer" || target.element === "avatar") {
      const timer = hit.ui !== undefined ? ctx.registry.timer(hit.ui) : null;
      if (effect === "freeze") timer?.showFreeze(track.durationMs);
      if (effect === "delta") {
        const seconds = Number.parseInt(String(track.label ?? "").replace("−", "-"), 10);
        if (Number.isFinite(seconds)) timer?.showDelta(seconds);
      }
      if (effect.startsWith("aura")) timer?.showAura(effect.slice(4).toLowerCase() as "shield" | "mask" | "totem" | "lucky");
    }
    if (target.element === "pot" && (effect === "flash" || effect === "label")) ctx.registry.pot()?.flash(track.label);
    if (target.element === "pot" && effect === "coinRain") {
      ctx.playEffectSound?.("power_fx_star_rain");
      ctx.burst("goldRain", hit.rect, "gold", INTENSITY[intensity], track.durationMs);
    }
    if (ctx.cardId === "filet_pecheur" && target.element === "hand" && effect === "glow") {
      ctx.playEffectSound?.("power_fx_net_cast");
    }
    if (target.element === "deck" && effect === "spit" && hit.rect) {
      // Une carte fantôme jaillit de la pioche.
      jobs.push(playCardPath(ctx, {
        id: `${track.id}_spit`, kind: "cardPath", startMs: 0, durationMs: Math.min(700, track.durationMs), cards: "ghost", mode: "display", easing: "back",
        waypoints: [{ at: { kind: "zone", zone: "deck" } }, { at: { kind: "zone", zone: "deck", dy: -8 }, scale: 1.2 }],
      }, spriteEls));
    }
    const frames = elementKeyframes(effect, intensity, color);
    if (frames && hit.el && !ctx.lite) jobs.push(finished(hit.el.animate(frames, { duration: track.durationMs, easing: "ease-in-out" })));
    if (hit.rect && ["crack", "freeze", "burn", "dissolve", "seal", "halo", "glow"].includes(effect) && !(target.element === "timer" && effect === "freeze")) {
      const overlay = overlayAt(ctx, hit.rect, effect, color, track.durationMs, intensity);
      if (overlay) jobs.push(finished(overlay));
    }
    if (effect === "dissolve" && hit.el) jobs.push(finished(hit.el.animate([{ opacity: 1, filter: "blur(0)" }, { opacity: 0, filter: "blur(6px)" }], { duration: track.durationMs, fill: "forwards" })));
    if (intensity === 3 && hit.rect && !ctx.lite) ctx.burst(effect === "freeze" ? "frost" : effect === "burn" ? "boost" : "mystic", hit.rect, tone, "standard", Math.min(1200, track.durationMs));
  }
  await Promise.all(jobs);
}

async function playScreen(ctx: ChoreoContext, track: ChoreoTrack & { kind: "screen" }, hasCroisementTrack = false) {
  const intensity = track.intensity ?? 2;
  const color = TONE_COLORS[track.tone ?? ctx.defaultTone];
  if (track.effect === "shake") { ctx.impactShake(intensity); await sleep(track.durationMs); return; }
  if (track.effect === "particles") {
    if (track.preset === "wind") {
      ctx.playEffectSound?.("power_fx_wind_swap");
    } else if (ctx.cardId === "pluie_etoiles" || (track.preset === "goldRain" && track.at?.kind === "zone" && track.at.zone === "pot")) {
      ctx.playEffectSound?.("power_fx_star_rain");
    } else if (ctx.cardId === "marche_nuit") {
      ctx.playEffectSound?.("power_fx_night_market");
    } else if (ctx.cardId === "pacte_mains" && (track.id === "croisement" || !hasCroisementTrack)) {
      ctx.playEffectSound?.("power_fx_pact_swap");
    }
    const rect = track.at ? (() => { const p = anchorPoint(ctx, track.at!); return new DOMRect(p.x - 40, p.y - 40, 80, 80); })() : viewportOf(ctx);
    ctx.burst(track.preset ?? "mystic", rect, track.tone ?? ctx.defaultTone, INTENSITY[intensity], track.durationMs);
    await sleep(track.durationMs);
    return;
  }
  const host = ctx.layer.container();
  if (!host) return;
  const node = document.createElement("div");
  node.setAttribute("data-choreo-fx", track.effect);
  const view = viewportOf(ctx);
  Object.assign(node.style, { position: "absolute", left: `${view.left}px`, top: `${view.top}px`, width: `${view.width}px`, height: `${view.height}px`, pointerEvents: "none", background: track.effect === "flash" ? color : "#000" });
  host.appendChild(node);
  const peak = track.effect === "flash" ? 0.25 + 0.15 * intensity : 0.25 + 0.12 * intensity;
  await finished(node.animate([{ opacity: 0 }, { opacity: peak, offset: track.effect === "flash" ? 0.15 : 0.3 }, { opacity: peak * (track.effect === "flash" ? 0.3 : 1), offset: 0.7 }, { opacity: 0 }], { duration: track.durationMs, fill: "forwards" }));
  node.remove();
}

async function playText(ctx: ChoreoContext, track: ChoreoTrack & { kind: "text" }, fill: (text: string) => string) {
  const host = ctx.layer.container();
  if (!host) return;
  if (!audienceSees(track.audience ?? "all", ctx.viewer ?? "activator")) return;
  const text = fill(track.text);
  if (!text) return;
  const point = anchorPoint(ctx, track.at);
  const node = document.createElement("div");
  node.setAttribute("data-choreo-fx", "text");
  node.textContent = text;
  const size = track.size === "l" ? 34 : track.size === "s" ? 15 : 22;
  const verdict = track.verdictTone ? ctx.verdict ?? null : null;
  const tone = verdict == null ? track.tone ?? ctx.defaultTone : verdict > 0 ? "teal" : verdict < 0 ? "pink" : "gold";
  Object.assign(node.style, {
    position: "absolute", left: `${point.x}px`, top: `${point.y}px`, transform: "translate(-50%, -50%)", whiteSpace: "nowrap",
    font: `900 ${size}px var(--font-display, sans-serif)`, color: "#fff", letterSpacing: "0.02em",
    textShadow: `0 0 12px ${TONE_COLORS[tone]}, 0 3px 0 rgba(0,0,0,.45)`, pointerEvents: "none",
  });
  if (verdict != null) Object.assign(node.style, { padding: "4px 12px", borderRadius: "999px", background: "rgba(10,8,6,.72)", border: `2px solid ${TONE_COLORS[tone]}` });
  host.appendChild(node);
  await finished(node.animate([
    { opacity: 0, transform: "translate(-50%, -30%) scale(.7)" },
    { opacity: 1, transform: "translate(-50%, -50%) scale(1.08)", offset: 0.18 },
    { opacity: 1, transform: "translate(-50%, -50%) scale(1)", offset: 0.75 },
    { opacity: 0, transform: "translate(-50%, -70%) scale(1)" },
  ], { duration: track.durationMs, easing: "ease-out", fill: "forwards" }));
  node.remove();
}

async function playMotifTrack(ctx: ChoreoContext, track: MotifTrack, spriteEls: Map<string, HTMLElement[]>) {
  // Un modèle inconnu (catalogue plus récent ailleurs) est ignoré, comme un effet inconnu.
  const motif = motifOfTrack(track);
  if (!motif) return;
  const cards = track.cards === "ghost" ? null : ctx.cardsOf(track.cards);
  if (cards && cards.ids.length === 0) return;
  if (track.mode === "move" && cards) ctx.onMoveStart?.(track, cards);
  try {
    await playMotif(ctx, { id: track.id, motif, cards, mode: track.mode }, spriteEls);
  } finally {
    if (track.mode === "move" && cards) ctx.onMoveEnd?.(track);
  }
}

/** Vrai déplacement par un modèle V2 : les zones donnent les poses, le modèle le mouvement.
 *  `pendingHand` : nombre de cartes de chaque main après les pistes déjà parties (l'état réel n'arrive qu'à la fin). */
async function playV2Track(ctx: ChoreoContext, track: V2Track, pendingHand: Map<number, number>) {
  const cards = ctx.cardsOf(track.cards);
  if (cards.ids.length === 0) return;
  ctx.onMoveStart?.(track, cards);
  try {
    // Vol d'un pouvoir : jamais plus rapide que POWER_FLIGHT_MIN_MS, même avec un modèle « Rapide ».
    const model = withPowerFlightFloor(getAnimV2(track.model ?? ctx.animV2 ?? DEFAULT_V2_MODEL) ?? getAnimV2(DEFAULT_V2_MODEL) ?? DEFAULT_ANIMS_V2[0]);
    const refOf = (anchor: V2ZoneAnchor): ZoneRef => ("player" in anchor ? { zone: anchor.zone, ui: ctx.resolveRefUi(anchor.player)[0] } : { zone: anchor.zone });
    const from = refOf(track.from);
    const to = refOf(track.to);
    const countOf = (ui: number) => pendingHand.get(ui) ?? ctx.registry.hand(ui)?.cardCount?.() ?? 0;
    // Échange en place : les mains gardent leur nombre de cartes.
    if (!track.inPlace) {
      if (from.zone === "hand" && from.ui != null) pendingHand.set(from.ui, countOf(from.ui) - cards.ids.length);
      if (to.zone === "hand" && to.ui != null) pendingHand.set(to.ui, countOf(to.ui) + cards.ids.length);
    }
    const finalCount = to.zone === "hand" && to.ui != null ? countOf(to.ui) : undefined;
    const moves: AnimV2Move[] = cards.ids.map((cardId, index) => ({
      card: ctx.visibleCard(cardId, index, cards),
      from: { ...from, index: from.zone === "hand" ? cards.fromIndexes[index] ?? 0 : 0 },
      to: { ...to, index: to.zone === "hand" ? cards.toIndexes[index] ?? Math.max(0, (finalCount ?? 1) - cards.ids.length + index) : 0, count: finalCount },
    }));
    const reflow = track.reflow !== false;
    const id = `v2_${track.id}_${Math.random().toString(36).slice(2, 7)}`;

    if (!track.present) {
      await playAnimV2(ctx, { id, model, moves, reflow });
      return;
    }
    // Présentation : la carte monte au-dessus de sa zone de départ ou au centre de la table (et se retourne si on a
    // le droit de la voir), attend, puis repart de ce point vers sa destination. Même modèle, vitesse de montée fixe.
    // Plusieurs cartes se rangent côte à côte.
    const view = viewportOf(ctx);
    const present = track.present;
    const center = present.at === "tableCenter" ? anchorPoint(ctx, { kind: "screen", at: "tableCenter" }) : null;
    const lifted = moves.map((move, index): ZonePose | null => {
      const base = zonePoseOf(ctx.registry, move.from, move.from.index);
      if (!base) return null;
      const dest = zonePoseOf(ctx.registry, move.to, move.to.index, move.to.count);
      const width = Math.max(base.width, dest?.width ?? 0) * (present.scale ?? 1);
      return {
        ...base,
        x: (center?.x ?? base.x) + ((present.dx ?? 0) / 100) * view.width + (index - (moves.length - 1) / 2) * width * 1.08,
        y: (center?.y ?? base.y) + ((present.dy ?? 0) / 100) * view.height,
        width,
        rotate: 0,
        face: move.card ? 0 : 180,
        z: 999,
      };
    });
    let risen: string[] = [];
    const rise = { ...model, motion: { ...model.motion, durationMs: V2_PRESENT_RISE_MS, curve: 0 } };
    await playAnimV2(ctx, {
      id: `${id}_up`, model: rise, reflow,
      moves: moves.flatMap((move, index) => (lifted[index] ? [{ ...move, to: move.from, toPose: lifted[index]! }] : [])),
      onSpawned: (ids) => { risen = ids; },
    });
    const first = lifted.find(Boolean);
    if (first) ctx.burst("mystic", new DOMRect(first.x - first.width / 2, first.y - first.width * 0.725, first.width, first.width * 1.45), ctx.defaultTone, "standard", present.holdMs);
    await sleep(present.holdMs);
    await playAnimV2(ctx, {
      id, model, reflow,
      moves: moves.flatMap((move, index) => (lifted[index] ? [{ ...move, fromPose: lifted[index]! }] : [])),
      onFirstFrame: () => risen.forEach((spriteId) => ctx.layer.removeCard(spriteId)),
    });
  } finally {
    ctx.onMoveEnd?.(track);
  }
}

/** Joue toute la chorégraphie ; se résout quand la dernière piste est finie. */
/** Vue du calque propre à UNE chorégraphie : ses cartes volantes et ses effets DOM (dans un
 *  sous-conteneur) sont retirés à sa fin sans toucher à ceux d'une autre animation en cours. */
function scopedLayer(layer: ChoreoLayerHandle): ChoreoLayerHandle {
  const spriteIds = new Set<string>();
  let host: HTMLElement | null = null;
  return {
    spawnCard: (sprite) => {
      spriteIds.add(sprite.id);
      return layer.spawnCard(sprite);
    },
    ...(layer.spawnCards
      ? {
          spawnCards: (sprites: Parameters<NonNullable<ChoreoLayerHandle["spawnCards"]>>[0]) => {
            sprites.forEach((sprite) => spriteIds.add(sprite.id));
            return layer.spawnCards!(sprites);
          },
        }
      : {}),
    removeCard: (id) => {
      spriteIds.delete(id);
      layer.removeCard(id);
    },
    removeCards: (ids) => {
      ids.forEach((id) => spriteIds.delete(id));
      if (layer.removeCards) layer.removeCards(ids);
      else ids.forEach((id) => layer.removeCard(id));
    },
    container: () => {
      if (host?.isConnected) return host;
      const root = layer.container();
      if (!root) return null;
      host = document.createElement("div");
      host.setAttribute("data-choreo-run", "");
      // Même repère que le calque (plein écran, perspective) : les effets se placent à l'identique.
      host.style.cssText = "position:absolute;inset:0;pointer-events:none;perspective:900px";
      root.appendChild(host);
      return host;
    },
    clear: () => {
      const ids = [...spriteIds];
      spriteIds.clear();
      if (ids.length > 0) {
        if (layer.removeCards) layer.removeCards(ids);
        else ids.forEach((id) => layer.removeCard(id));
      }
      host?.remove();
      host = null;
    },
  };
}

export async function playChoreography(baseCtx: ChoreoContext, choreo: Choreography, fill: (text: string) => string = (t) => t): Promise<void> {
  const playedEffects = new Set<GameSoundId>();
  const playEffectOnce = baseCtx.playEffectSound
    ? (id: GameSoundId, volume?: number) => {
        if (playedEffects.has(id)) return;
        playedEffects.add(id);
        baseCtx.playEffectSound?.(id, volume);
      }
    : undefined;
  const ctx: ChoreoContext = baseCtx.motionEnabled
    ? { ...baseCtx, layer: scopedLayer(baseCtx.layer), playEffectSound: playEffectOnce }
    : { ...baseCtx, playEffectSound: playEffectOnce };
  if (!ctx.motionEnabled) {
    // Animations coupées : on ne garde que les pistes qui accompagnent un vrai déplacement (pour libérer l'état).
    choreo.tracks.filter((track): track is MovingTrack => track.kind === "v2" || ((track.kind === "cardPath" || track.kind === "motif") && track.mode === "move")).forEach((track) => {
      ctx.onMoveStart?.(track, cardsOfTrack(ctx, track));
      ctx.onMoveEnd?.(track);
    });
    return;
  }
  const hasCroisementTrack = choreo.tracks.some((track) => track.kind === "screen" && track.id === "croisement");
  const spriteEls = new Map<string, HTMLElement[]>();
  const pendingHand = new Map<number, number>();
  const ordered = [...choreo.tracks].sort((a, b) => a.startMs - b.startMs);
  // Les effets sur « la carte d'une trajectoire » doivent attendre que ses sprites existent.
  const pathStarted = new Map<string, Promise<void>>();
  const runs = ordered.map(async (track) => {
    await sleep(track.startMs);
    switch (track.kind) {
      case "cardPath": {
        let markStarted: () => void = () => undefined;
        pathStarted.set(track.id, new Promise((resolve) => { markStarted = resolve; }));
        const done = playCardPath(ctx, track, spriteEls);
        setTimeout(markStarted, 60);
        await done;
        return;
      }
      case "motif": {
        let markStarted: () => void = () => undefined;
        pathStarted.set(track.id, new Promise((resolve) => { markStarted = resolve; }));
        const done = playMotifTrack(ctx, track, spriteEls);
        setTimeout(markStarted, 60);
        await done;
        return;
      }
      case "v2": return playV2Track(ctx, track, pendingHand);
      case "element":
        if (track.target.element === "card") await pathStarted.get(track.target.trackId);
        return playElement(ctx, track, spriteEls);
      case "screen": return playScreen(ctx, track, hasCroisementTrack);
      case "text": return playText(ctx, track, fill);
      case "sound":
        ctx.playSound?.(track.sound, track.volume ?? 1);
        return;
    }
  });
  try {
    await Promise.all(runs);
  } finally {
    ctx.layer.clear();
  }
}
