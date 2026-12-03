"use client";

/* ═══════════════ PowerFxOrchestrator — séquenceur d'animations ═══════════════
   Interprète le volet ANIMATION (AnimCue[]) du script d'une carte pouvoir,
   étape par étape, en pilotant les zones de la table via leurs handles
   (registre de zones). C'est le pendant UI de engine/power/interpret.ts :
   ajouter une carte = écrire son script, AUCUNE modification ici.

   L'intro est commune et automatique : SFX + flash/particules (teinte de la
   carte) + overlay d'activation (BLOQUÉ / SANS EFFET gérés). Puis les cues
   du script sont rejoués depuis `activation.resolved` (source de vérité
   calculée par le moteur — identique pour tous les clients). */

import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { launchStyle, screenLaunchTarget } from "@/components/power/powerLaunch";
import { PowerChargeLayer, type PowerCharge } from "@/components/power/PowerChargeLayer";
import type { TableFxCanvasHandle } from "@/components/table/fx/TableFxCanvas";
import { GAME_CONFIG } from "@/config/gameConfig";
import { PowerCardView } from "@/components/power/PowerCardView";
import {
  PowerParticleLayer,
  type PowerParticleBurst,
} from "@/components/power/PowerParticleLayer";
import { getPowerModule } from "@/config/powers";
import { FUNCTIONAL_CUES, fillCardPlaceholders, swapDelta, type ChoreoViewer } from "@/engine/power/choreography";
import { withPowerFlightFloor } from "@/engine/power/animBudget";
import { deriveScriptTags } from "@/engine/power/blocking";
import { reflectScript } from "@/engine/power/activate";
import { POWER_CARD_START_EFFECT_SOUND_IDS } from "@/domain/audioCatalog";
import { playGameSound } from "@/lib/audio/audioCatalogStore";
import { playPowerSound } from "@/lib/powerSounds";
import { ChoreoLayer, type ChoreoLayerHandle } from "@/components/power/choreo/ChoreoLayer";
import { moveSourceUi, openSorcererEye, playChoreography, playMaskBluff, playReflectBounce, playShieldBlock, type ChoreoCards, type ChoreoContext } from "@/components/power/choreo/playChoreography";
import { playAnimV2, type AnimV2Move } from "@/components/power/choreo/playAnimV2";
import type { PoseZone } from "@/components/table/zones/zonePose";
import { getAnimV2 } from "@/engine/anim/v2/registry";
import type { PowerModule } from "@/engine/power/types";
import { POWER_CARDS_BY_ID } from "@/config/powerCards";
import { T } from "@/config/theme";
import type { ZoneRegistry } from "@/components/table/zones/ZoneRegistry";
import type {
  AnimCue,
  PlayerRef,
  PowerFxIntensity,
  PowerFxPreset,
  PowerFxTone,
  ResolvedCardsRef,
} from "@/engine/power/types";
import type { Card, GameState, PowerCardActivation, PowerCardId } from "@/types/game";

type PowerTone = PowerFxTone;
/** Couleur du dôme qui éclate au blocage, selon le ton de la carte protectrice. */
const BLOCK_COLORS: Record<string, string> = { gold: "#f2bb45", teal: "#1de4be", pink: "#ff5b82", cobalt: "#6fa8ff" };
type ReactionTone = "gold" | "teal" | "pink";

const POWER_BURST_PALETTES: Record<PowerTone, readonly string[]> = {
  gold: ["#f2bb45", "#fff3cc", "#ff9e2c"],
  pink: ["#ff5b82", "#ffd2de", "#ff8da8"],
  teal: ["#1de4be", "#c9fff4", "#38bdf8"],
  cobalt: ["#6fa8ff", "#d9e8ff", "#38bdf8"],
};

/** Salve Canvas 2D légère (0 dépendance tsparticles) : éclate au lancement d'un pouvoir puis s'arrête d'elle-même. */
const PowerBurstCanvas = memo(function PowerBurstCanvas({
  tone,
  balanced,
  zIndex = 261,
}: {
  tone: PowerTone;
  balanced: boolean;
  zIndex?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, balanced ? 1.25 : 1.5);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const palette = POWER_BURST_PALETTES[tone] ?? POWER_BURST_PALETTES.gold;
    const count = balanced ? 24 : 38;
    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.min(w, h) * 0.42;
    const particles = Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const speed = maxR * (0.55 + Math.random() * 0.95);
      return {
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 2 + Math.random() * 3.2,
        color: palette[i % palette.length]!,
        life: 0.72 + Math.random() * 0.42,
        age: 0,
      };
    });

    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      ctx.clearRect(0, 0, w, h);
      let alive = 0;
      for (const p of particles) {
        p.age += dt;
        if (p.age >= p.life) continue;
        alive += 1;
        const progress = p.age / p.life;
        const drag = Math.pow(0.24, dt);
        p.vx *= drag;
        p.vy *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt + 28 * dt;
        const alpha = progress < 0.14 ? progress / 0.14 : Math.max(0, 1 - (progress - 0.14) / 0.86);
        const radius = p.r * (1 - progress * 0.45);
        ctx.globalAlpha = alpha * 0.92;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (alive > 0) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [balanced, tone]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex, pointerEvents: "none" }}
    />
  );
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const afterNextPaint = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

export interface OrchestratorDeps {
  registry: ZoneRegistry;
  motionEnabled: boolean;
  liteMotion: boolean;
  balancedMotion: boolean;
  /** Durée d'affichage de l'overlay d'activation. */
  /** Durée d'affichage du bandeau d'annonce pouvoir (ms, piloté en temps réel par l'admin). */
  overlayMs: number;
  /** Durée d'affichage des cartes révélées au centre (Œil du Sorcier, Oracle…, ms, piloté par l'admin). */
  revealDurationMs?: number;
  /** Durée d'un vol de carte (cfg.anim.dropFlight). */
  flightMs: number;
  /** uid d'activation ("local", "bot-N", uid Firebase) → index UI (0 = moi). */
  uiIndexFromUid(uid?: string): number | null;
  /** seat moteur (resolved.targetSeats) → index UI. */
  uiIndexFromSeat(seat: number): number;
  getPlayers(): GameState["players"];
  /** Couleur demandée du pli en cours (Pagne Changeant : la prochaine carte la prend). */
  getLedSuit?(): string | null;
  /** Montant actuel du pot (bonus « si tu gagnes la manche » : montant visé, issue de la manche). */
  getPot?(): number;
  /** Son d'activation. */
  playSfx(): void;
  /** Secousse d'impact table. */
  impactShake(intensity?: number): void;
  showTableReaction(label: string, tone?: ReactionTone, detail?: string): void;
  /** Vol de carte générique (pipeline FlyingCard de TableScreen). */
  launchFlight(req: {
    card: Card | null;
    from: DOMRect;
    to: DOMRect;
    faceUp: boolean;
    angle?: number;
    fxPreset?: PowerFxPreset;
    fxTone?: PowerFxTone;
    onArrive?: () => void;
  }): Promise<void>;
  /** Gèle l'état React pendant toute une séquence de déplacements réels. */
  beginStateTransition(): void;
  /** D'où part la carte lancée : sa place dans MON éventail de pouvoirs (ui 0), sinon l'avatar du lanceur. */
  powerSlotRect?(cardId: PowerCardId, ui: number): DOMRect | null;
  /** Applique atomiquement le dernier état sync retenu. */
  commitStateTransition(): void;
  /** Libère le verrou, avec commit de sécurité si nécessaire. */
  endStateTransition(): void;
  /** Canvas 2D unique de la table : unifie salves de lancement et particules de pouvoir (0 second canvas / 0 DOM). */
  fxCanvasRef?: RefObject<TableFxCanvasHandle | null>;
}

interface PowerOverlayState {
  key: string;
  cardId: PowerCardId;
  tone: PowerTone;
  durationMs: number;
  blocked?: boolean;
  /** Titre à la place de « BLOQUÉ » (« RENVOYÉ », « ANNULÉ »). */
  blockedTitle?: string;
  noEffect?: boolean;
  /** Texte d'activation pour ce joueur (version « adversaires » quand ce n'est pas lui qui lance). */
  text?: string;
  /** Départ de la carte (emplacement dans l'éventail, ou avatar du lanceur) : variables CSS de lancement. */
  launch?: CSSProperties | null;
}

interface PowerFxState {
  key: string;
  tone: PowerTone;
  useFallbackCanvas: boolean;
}

export function usePowerFxOrchestrator(deps: OrchestratorDeps): {
  run(activation: PowerCardActivation): void;
  clearAuras(): void;
  fxActive: boolean;
  /** Vrai tant que le bandeau d'annonce pouvoir est visible (coordonne le canal unique d'annonces). */
  overlayActive: boolean;
  /** Effet actif sur la main du joueur (affiché dans le slot bas exclusif à la place de la pilule de tour). */
  activeHandNotice: { text: string; tone: string } | null;
  /** Joueurs (index UI, hors moi) dont une carte est scellée ou imposée : leur main reste avancée, bien visible. */
  heldSeats: number[];
  element: ReactNode;
} {
  const [powerFx, setPowerFx] = useState<PowerFxState | null>(null);
  const [overlay, setOverlay] = useState<PowerOverlayState | null>(null);
  const [bursts, setBursts] = useState<PowerParticleBurst[]>([]);
  const fxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overlayWaitResolverRef = useRef<(() => void) | null>(null);
  const auraSeatsRef = useRef<Set<number>>(new Set());
  const burstTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const choreoLayerRef = useRef<ChoreoLayerHandle | null>(null);
  /** « Prochaine carte » chargée (Éclair du Mfoundi…) : visible jusqu'à ce que le joueur pose une carte. */
  const [charges, setCharges] = useState<PowerCharge[]>([]);
  const dropCharge = useCallback((key: string) => setCharges((current) => current.filter((charge) => charge.key !== key)), []);

  useEffect(() => () => {
    if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
    overlayWaitResolverRef.current?.();
    overlayWaitResolverRef.current = null;
    burstTimersRef.current.forEach((timer) => clearTimeout(timer));
    burstTimersRef.current = [];
  }, []);

  const emitBurst = useCallback((
    preset: PowerFxPreset,
    rect: DOMRect | null,
    tone: PowerFxTone,
    intensity: PowerFxIntensity = "spectacular",
    durationMs = 900,
  ) => {
    const d = depsRef.current;
    if (!d.motionEnabled || !rect) return;
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.max(42, Math.min(120, Math.max(rect.width, rect.height) * 0.85));
    const clampedDuration = d.liteMotion ? Math.min(durationMs, 650) : durationMs;
    const canvas = d.fxCanvasRef?.current;
    if (canvas) {
      canvas.spawnPowerBurst({
        x,
        y,
        preset,
        color: BLOCK_COLORS[tone] ?? T[tone] ?? T.gold,
        radius,
        intensity,
        durationMs: clampedDuration,
      });
      return;
    }
    const id = `power-burst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const burst: PowerParticleBurst = {
      id,
      preset,
      tone,
      intensity,
      x,
      y,
      radius,
      durationMs: clampedDuration,
    };
    setBursts((current) => [...current, burst]);
    const timer = setTimeout(() => {
      setBursts((current) => current.filter((item) => item.id !== id));
    }, burst.durationMs + 120);
    burstTimersRef.current.push(timer);
  }, []);

  const dismissOverlay = useCallback(() => {
    if (overlayTimerRef.current) {
      clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = null;
    }
    setOverlay(null);
    const resolve = overlayWaitResolverRef.current;
    overlayWaitResolverRef.current = null;
    resolve?.();
  }, []);

  const waitOverlay = useCallback((durationMs: number) => new Promise<void>((resolve) => {
    const prev = overlayWaitResolverRef.current;
    prev?.();
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (overlayWaitResolverRef.current === finish) overlayWaitResolverRef.current = null;
      resolve();
    };
    overlayWaitResolverRef.current = finish;
    const timer = setTimeout(finish, durationMs);
    burstTimersRef.current.push(timer);
  }), []);

  const showOverlay = useCallback((cardId: PowerCardId, blocked: boolean, noEffect: boolean, text?: string, from?: DOMRect | null, blockedTitle?: string) => {
    const d = depsRef.current;
    if (!d.motionEnabled) return;
    if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
    const def = POWER_CARDS_BY_ID[cardId];
    const durationMs = Math.max(600, d.overlayMs);
    setOverlay({
      key: `${cardId}-${Date.now()}`,
      cardId,
      tone: blocked ? "pink" : ((def?.tone as PowerTone) ?? "gold"),
      durationMs,
      blocked,
      blockedTitle,
      noEffect,
      text,
      launch: launchStyle(from, screenLaunchTarget()),
    });
    overlayTimerRef.current = setTimeout(() => {
      setOverlay(null);
      overlayTimerRef.current = null;
      const resolve = overlayWaitResolverRef.current;
      overlayWaitResolverRef.current = null;
      resolve?.();
    }, durationMs);
  }, []);

  const triggerFx = useCallback((tone: PowerTone) => {
    const d = depsRef.current;
    if (!d.motionEnabled) return;
    const canvas = !d.liteMotion ? d.fxCanvasRef?.current : null;
    if (canvas) {
      canvas.spawnPowerLaunch(tone, d.balancedMotion);
    }
    setPowerFx({ key: `pfx-${Date.now()}`, tone, useFallbackCanvas: !canvas });
    d.impactShake(6);
    if (fxTimerRef.current) clearTimeout(fxTimerRef.current);
    fxTimerRef.current = setTimeout(() => {
      setPowerFx(null);
      fxTimerRef.current = null;
    }, 1200);
  }, []);

  const clearAuras = useCallback(() => {
    const d = depsRef.current;
    auraSeatsRef.current.forEach((ui) => d.registry.timer(ui)?.showAura(null));
    auraSeatsRef.current.clear();
  }, []);

  /* Révélation sur la table (Œil du Sorcier), chez tous : l'œil s'ouvre au-dessus de la main visée et la balaie, puis ses
     cartes volent une par une au centre — face visible pour `faceUp` (le lanceur ; la cible connaît déjà sa main), de dos
     pour les autres — et y restent `durationMs` avant de repartir. Ne bloque pas le jeu. `onHold` : pendant la tenue. */
  const revealOnTable = async (title: string, ui: number, cards: Card[], faceUp: boolean, durationMs: number, onHold?: () => void) => {
    const d = depsRef.current;
    const reveal = d.registry.reveal();
    const name = d.getPlayers()[ui]?.name ?? "l'adversaire";
    if (!reveal?.showOnTable) {
      if (faceUp) void reveal?.open({ title, playerName: name, cards, durationMs });
      return;
    }
    const hand = d.registry.hand(ui)?.getRect() ?? null;
    const host = choreoLayerRef.current?.container();
    const onEffectSound = (soundId: Parameters<typeof playGameSound>[0]) => playGameSound(soundId, { maxLoadDelayMs: 3000 });
    const eye = host && hand ? openSorcererEye(host, hand, BLOCK_COLORS.pink, onEffectSound) : null;
    if (!eye) onEffectSound("power_fx_sorcerer_eye");
    await eye?.opened;
    const shown = reveal.showOnTable({ playerName: ui === 0 ? "toi" : name, cards, faceUp, from: hand, durationMs });
    if (onHold) burstTimersRef.current.push(setTimeout(onHold, cards.length * 130 + 900));
    await shown;
    await eye?.close();
  };

  const run = (activation: PowerCardActivation) => {
    const d = depsRef.current;
    const cardModule = getPowerModule(activation.cardId);
    // Carte inconnue de ce client (catalogue pas encore à jour) : pas d'animation.
    if (!cardModule) return;
    const def = cardModule.def;
    // Écho du Tam-tam : l'annonce montre l'écho, la mise en scène et les effets sont ceux de la carte rejouée.
    const echoed = activation.echoOfCardId ? getPowerModule(activation.echoOfCardId) : undefined;
    const powerModule = echoed ?? cardModule;

    const mine = d.uiIndexFromUid(activation.activatedByUid) === 0;
    const blocked = !!activation.blockedByCardId;
    const noEffect = mine && !activation.used && !blocked;

    /* ── Intro commune (toutes cartes) ── */
    // Si la carte possède son propre son d'activation (Admin → Cartes de pouvoir / Sons & Audio),
    // on le joue ; en cas d'échec réseau/décodage uniquement, on retombe sur le son commun (`power_play`).
    // Les effets multi-sons propres à la carte vivent dans les pistes son de sa chorégraphie.
    if (def.sound?.ref) {
      void playPowerSound(def.sound.ref, def.sound.volume ?? 1).then((played) => {
        if (!played) playGameSound("power_play", { maxLoadDelayMs: 3000 });
      });
    } else {
      playGameSound("power_play", { maxLoadDelayMs: 3000 });
    }
    triggerFx((def.tone as PowerTone) ?? "gold");
    const activatorUi = d.uiIndexFromUid(activation.activatedByUid);
    const targetUi = d.uiIndexFromUid(activation.targetUid);
    const nameOf = (ui: number | null | undefined, fallback: string) => (ui != null ? d.getPlayers()[ui]?.name : undefined) ?? fallback;
    const othersText = !mine && def.activationTextOthers
      ? def.activationTextOthers
        // Chez la cible : « X lit ta main » plutôt que « X lit la main de toi ».
        .replace("la main de {target}", targetUi === 0 ? "ta main" : "la main de {target}")
        .replace("{activator}", nameOf(activatorUi, "Un joueur"))
        .replace("{target}", targetUi === 0 ? "toi" : nameOf(targetUi, "un joueur"))
      : undefined;
    const echoText = echoed
      ? mine ? `Tu rejoues ${echoed.def.name}` : `${nameOf(activatorUi, "Un joueur")} rejoue ${echoed.def.name}`
      : undefined;
    const attackerName = nameOf(activatorUi, "l'attaquant");
    // Bloquée : qui a protégé qui (« Bloqué par ton Bouclier du Village », « … le Bouclier du Village de X »).
    // Silence du Sorcier : la protection appartient à son porteur, pas à la cible ; Miroir : l'attaque repart.
    const blocker = blocked && activation.blockedByCardId ? POWER_CARDS_BY_ID[activation.blockedByCardId] : undefined;
    const countered = Boolean(activation.counteredByCardId);
    const reflected = Boolean(activation.reflectedByCardId);
    const protectorUi = countered ? d.uiIndexFromUid(activation.blockedByUid) : targetUi;
    const protectorName = nameOf(protectorUi, countered ? "un joueur" : "la cible");
    const blockedText = !blocker ? undefined
      : countered
        ? protectorUi === 0 ? `🤫 Annulé (${blocker.name})` : `🤫 Annulé par ${protectorName}`
        : reflected
          ? protectorUi === 0 ? `🪞 Renvoyé à ${attackerName}`
            : mine ? `🪞 Renvoyé par ${protectorName}`
              : `🪞 ${protectorName} renvoie à ${attackerName}`
          : protectorUi === 0 ? `🛡️ Bloqué (${blocker.name})` : `🛡️ Bloqué par ${protectorName}`;
    const blockedTitle = countered ? "ANNULÉ" : reflected ? "RENVOYÉ" : undefined;
    // Bluff (Masque du Bluffeur) : la cible et les autres savent que l'attaquant a vu une fausse main.
    const bluffer = activation.bluffedByCardId ? POWER_CARDS_BY_ID[activation.bluffedByCardId] : undefined;
    const bluffText = bluffer
      ? targetUi === 0 ? `🎭 ${attackerName} voit une fausse main` : `🎭 ${nameOf(targetUi, "La cible")} bluffe ${attackerName}`
      : undefined;
    showOverlay(activation.cardId, blocked, noEffect, blocked ? blockedText : bluffText ?? othersText ?? echoText, activatorUi != null ? d.powerSlotRect?.(activation.cardId, activatorUi) : null, blockedTitle);

    /* Protection consommée : son badge tombe (celui de la carte qui a servi ; sinon, ancien format, le bouclier). */
    const scriptTags = deriveScriptTags(powerModule.script);
    const dropProtection = (ui: number | null | undefined, cardId?: PowerCardId) => {
      if (ui == null) return;
      setCharges((current) => {
        const index = current.findIndex((charge) => charge.ui === ui && (cardId
          ? charge.sourceCardId === cardId
          : Boolean(charge.sourceCardId && charge.blocks?.some((tag) => scriptTags.includes(tag as never)))));
        if (index >= 0) return current.filter((_, position) => position !== index);
        return cardId ? current.filter((charge) => !(charge.ui === ui && !charge.sourceCardId && charge.key.endsWith("-shield"))) : current;
      });
    };

    // Bloquée → l'attaque s'écrase sur le dôme de la cible, qui éclate ; aura et badge de protection consommés.
    // Renvoyée → l'attaque repart ensuite vers son lanceur, qui en subit l'effet (badges ci-dessous).
    if (blocked) {
      dropProtection(protectorUi, activation.blockedByCardId);
      const host = choreoLayerRef.current?.container();
      const from = activatorUi != null ? d.registry.timer(activatorUi)?.getRect() : null;
      const to = protectorUi != null ? d.registry.timer(protectorUi)?.getRect() : null;
      const dropAura = () => {
        if (protectorUi != null && auraSeatsRef.current.has(protectorUi)) {
          d.registry.timer(protectorUi)?.showAura(null);
          auraSeatsRef.current.delete(protectorUi);
        }
      };
      const color = BLOCK_COLORS[blocker?.tone ?? "teal"] ?? BLOCK_COLORS.teal;
      if (d.motionEnabled && host && from && to) {
        const timer = setTimeout(() => {
          void playShieldBlock(host, from, to, color, (soundId) => playGameSound(soundId, { maxLoadDelayMs: 3000 }))
            .then(() => (reflected ? playReflectBounce(host, to, from, color) : undefined))
            .finally(dropAura);
        }, Math.round(d.overlayMs * 0.6));
        burstTimersRef.current.push(timer);
      } else {
        playGameSound("power_fx_shield_block", { maxLoadDelayMs: 3000 });
        dropAura();
      }
      if (reflected && activatorUi != null) {
        // Ce que le lanceur subit : badges du temps perdu, de la carte imposée ou scellée, pour tous.
        const mirrored = reflectScript(powerModule.script);
        const ops = mirrored?.steps.flatMap((step) => step.ops ?? []) ?? [];
        const reflectCharges: PowerCharge[] = [];
        const sand = ops.find((op) => op.op === "timerDelta");
        if (sand && sand.op === "timerDelta") {
          const timer = setTimeout(() => d.registry.timer(activatorUi)?.showDelta(sand.seconds), d.overlayMs + 1400);
          burstTimersRef.current.push(timer);
        }
        const forced = ops.find((op) => op.op === "restrictNextPlay" && op.mode === "forceSelector");
        if (forced && forced.op === "restrictNextPlay" && (forced.select.kind === "weakest" || forced.select.kind === "strongest")) {
          const which = forced.select.kind === "weakest" ? "faible" : "forte";
          reflectCharges.push({
            key: `${activation.playId}-force`, ui: activatorUi, force: forced.select.kind,
            handTag: `🪞 Plus ${which} carte imposée`, avatarTag: which === "faible" ? "⛓ Min" : "⛓ Max",
            landing: "spark", tone: def.tone, depositLen: d.getPlayers()[activatorUi]?.deposit.length ?? 0,
          });
        }
        const highlight = activation.resolved?.highlight;
        if (ops.some((op) => op.op === "blockNextLegalCard") && highlight) {
          const sealedUi = d.uiIndexFromSeat(highlight.seat);
          reflectCharges.push({
            key: `${activation.playId}-seal`, ui: sealedUi,
            lockedCardId: sealedUi === 0 ? d.getPlayers()[0]?.hand[highlight.cardIdx]?.id : undefined,
            lockedIndex: sealedUi === 0 ? undefined : highlight.cardIdx,
            handTag: "🪞 1 carte scellée", avatarTag: "🔒 ×1",
            landing: "spark", tone: def.tone, depositLen: d.getPlayers()[sealedUi]?.deposit.length ?? 0,
          });
        }
        for (const charge of reflectCharges) {
          const timer = setTimeout(() => setCharges((current) => [...current.filter((item) => item.key !== charge.key), charge]), d.motionEnabled ? d.overlayMs + 1500 : 0);
          burstTimersRef.current.push(timer);
        }
      }
      return;
    }
    // Effet de groupe : les joueurs protégés (bouclier, kola, gris-gris…) perdent leur protection, avec un éclat.
    for (const seat of activation.resolved?.protectedSeats ?? []) {
      const ui = d.uiIndexFromSeat(seat);
      dropProtection(ui);
      const timer = setTimeout(() => emitBurst("shield", d.registry.timer(ui)?.getRect() ?? null, "teal", "standard", 1100), d.overlayMs);
      burstTimersRef.current.push(timer);
    }
    // Bluff : la révélation se joue comme d'habitude (l'attaquant voit, lui, la fausse main) ; pendant qu'elle est
    // au centre, le masque de la cible réapparaît et rit ; son aura et son badge (chez le porteur) tombent.
    if (bluffer) {
      setCharges((current) => current.filter((charge) => !(charge.ui === targetUi && charge.key.endsWith("-mask"))));
      const dropAura = () => {
        if (targetUi != null && auraSeatsRef.current.has(targetUi)) {
          d.registry.timer(targetUi)?.showAura(null);
          auraSeatsRef.current.delete(targetUi);
        }
      };
      const target = targetUi != null ? d.getPlayers()[targetUi] : undefined;
      if (d.motionEnabled && targetUi != null && target) {
        const laugh = () => {
          const host = choreoLayerRef.current?.container();
          const to = d.registry.timer(targetUi)?.getRect();
          if (host && to) {
            void playMaskBluff(host, to, BLOCK_COLORS[bluffer.tone] ?? BLOCK_COLORS.pink, (soundId) => playGameSound(soundId, { maxLoadDelayMs: 3000 })).finally(dropAura);
          } else {
            playGameSound("power_fx_mask_bluff", { maxLoadDelayMs: 3000 });
            dropAura();
          }
        };
        burstTimersRef.current.push(setTimeout(() => { void revealOnTable(def.name, targetUi, target.hand, targetUi === 0, d.revealDurationMs ?? 4000, laugh); }, d.overlayMs));
      } else {
        playGameSound("power_fx_mask_bluff", { maxLoadDelayMs: 3000 });
        dropAura();
      }
      return;
    }
    if (!activation.used) return; // sans effet → pas de cues

    // Effets « jusqu'à la prochaine carte » (renfort, couleur, carte imposée) : visibles après l'annonce et la
    // mise en scène d'activation, jusqu'à ce que le joueur concerné pose une carte.
    const ops = powerModule.script.steps.flatMap((step) => step.ops ?? []);
    const pendingCharges: PowerCharge[] = [];
    const boost = ops.find((op) => op.op === "boostNextCard" && op.player === "self" && (op.valueBonus || op.suitOverride));
    if (boost && boost.op === "boostNextCard" && activatorUi != null) {
      const suit = boost.suitOverride ? d.getLedSuit?.() ?? undefined : undefined;
      pendingCharges.push({
        key: activation.playId,
        ui: activatorUi,
        valueBonus: boost.valueBonus,
        suit,
        handTag: boost.valueBonus ? `⚡ Prochaine carte +${boost.valueBonus}` : `⇄ Prochaine en ${suit ?? "tendance"}`,
        avatarTag: boost.valueBonus ? `⚡+${boost.valueBonus}` : `⇄${suit ?? ""}`,
        landing: boost.valueBonus ? "bolt" : "dye",
        tone: def.tone,
        depositLen: d.getPlayers()[activatorUi]?.deposit.length ?? 0,
      });
    }
    const forcedPlay = ops.find((op) => op.op === "restrictNextPlay" && op.mode === "forceSelector" && op.player === "target");
    const forcedUi = d.uiIndexFromUid(activation.targetUid);
    if (forcedPlay && forcedPlay.op === "restrictNextPlay" && forcedUi != null && (forcedPlay.select.kind === "weakest" || forcedPlay.select.kind === "strongest")) {
      const force = forcedPlay.select.kind;
      const which = force === "weakest" ? "faible" : "forte";
      pendingCharges.push({
        key: `${activation.playId}-force`,
        ui: forcedUi,
        force,
        handTag: `⛓ Plus ${which} carte imposée`,
        avatarTag: which === "faible" ? "⛓ Min" : "⛓ Max",
        landing: "spark",
        tone: def.tone,
        depositLen: d.getPlayers()[forcedUi]?.deposit.length ?? 0,
      });
    }
    // Carte scellée (Sceau d'Entrave) : la cible retrouve la carte par sa place dans SA main (identité non diffusée).
    const seal = ops.find((op) => op.op === "blockNextLegalCard" && op.player === "target");
    const sealedUi = activation.resolved?.highlight ? d.uiIndexFromSeat(activation.resolved.highlight.seat) : null;
    if (seal && sealedUi != null) {
      const sealedIdx = activation.resolved!.highlight!.cardIdx;
      pendingCharges.push({
        key: `${activation.playId}-seal`,
        ui: sealedUi,
        lockedCardId: sealedUi === 0 ? d.getPlayers()[0]?.hand[sealedIdx]?.id : undefined,
        // Chez les autres : la place de la carte (de dos) porte chaînes et cadenas, tout le tour.
        lockedIndex: sealedUi === 0 ? undefined : sealedIdx,
        handTag: "🔒 1 carte scellée",
        avatarTag: "🔒 ×1",
        landing: "spark",
        tone: def.tone,
        depositLen: d.getPlayers()[sealedUi]?.deposit.length ?? 0,
      });
    }
    // Secondes retirées pour le prochain tour (Sable du Temps : la cible ; Cri du Chef : tous les adversaires) :
    // « ⏳ −6s » sous chaque avatar concerné jusqu'à sa carte, pour tous.
    const sand = ops.find((op) => op.op === "timerDelta" && (op.player === "target" || op.player === "all_opponents") && op.seconds < 0);
    if (sand && sand.op === "timerDelta" && activatorUi != null) {
      const lost = `−${Math.abs(sand.seconds)}s`;
      // Joueurs protégés (Noix de Kola…) : épargnés, pas de badge.
      const spared = new Set((activation.resolved?.protectedSeats ?? []).map((seat) => d.uiIndexFromSeat(seat)));
      const losers = (sand.player === "target"
        ? [d.uiIndexFromUid(activation.targetUid)].filter((ui): ui is number => ui != null)
        : d.getPlayers().map((_, ui) => ui).filter((ui) => ui !== activatorUi)).filter((ui) => !spared.has(ui));
      for (const ui of losers) {
        pendingCharges.push({
          key: `${activation.playId}-${ui}-sand`,
          ui,
          handTag: `⏳ ${lost} au prochain tour`,
          avatarTag: `⏳${lost}`,
          landing: "spark",
          tone: def.tone,
          depositLen: d.getPlayers()[ui]?.deposit.length ?? 0,
        });
      }
    }
    // Bonus de pot « si tu gagnes la manche » (Bénédiction du Chef, Pluie d'Étoiles) : badge près du pot jusqu'au dernier pli.
    const potOp = ops.find((op) => (op.op === "potMultiplier" || op.op === "potBonus") && op.when === "winRound");
    if (potOp && activatorUi != null) {
      pendingCharges.push({
        key: `${activation.playId}-pot`,
        ui: activatorUi,
        pot: {
          ...(potOp.op === "potMultiplier" ? { factor: potOp.factor } : {}),
          ...(potOp.op === "potBonus" ? { amount: potOp.amount } : {}),
          owner: activatorUi === 0 ? "toi" : d.getPlayers()[activatorUi]?.name ?? "le lanceur",
          // Feu de Camp : son badge porte une flamme.
          ...(powerModule.script.steps.some((step) => step.choreo?.tracks.some((track) => track.kind === "element" && track.effect === "campfire")) ? { icon: "🔥" } : {}),
        },
        handTag: "",
        avatarTag: "",
        landing: "spark",
        tone: def.tone,
        depositLen: d.getPlayers()[activatorUi]?.deposit.length ?? 0,
      });
    }
    // Assurance (Cauris Chanceux) : badge sous l'avatar du lanceur, pour tous, jusqu'au dernier pli.
    const refundOp = ops.find((op) => op.op === "refundOnLoss");
    if (refundOp && activatorUi != null) {
      pendingCharges.push({
        key: `${activation.playId}-insured`,
        ui: activatorUi,
        insured: true,
        handTag: "",
        avatarTag: `🐚${Math.round(refundOp.ratio * 100)}%`,
        landing: "spark",
        tone: def.tone,
        depositLen: d.getPlayers()[activatorUi]?.deposit.length ?? 0,
      });
    }
    // Protection (Totem des Ancêtres) : même badge, jusqu'au dernier pli.
    if (ops.some((op) => op.op === "preventDoublePenalty") && activatorUi != null) {
      pendingCharges.push({
        key: `${activation.playId}-totem`,
        ui: activatorUi,
        insured: true,
        handTag: "",
        avatarTag: "🗿 Anti×2",
        landing: "spark",
        tone: def.tone,
        depositLen: d.getPlayers()[activatorUi]?.deposit.length ?? 0,
      });
    }
    // Protections (bouclier, gris-gris, kola, miroir) : micro-badges icônes compacts jusqu'à consommation.
    const shieldOp = ops.find((op) => op.op === "grantShield");
    if (shieldOp && shieldOp.op === "grantShield" && activatorUi != null) {
      const blocks = shieldOp.blocks;
      const badge = shieldOp.reflect ? { suffix: "mirror", tag: "🪞" }
        : blocks.includes("targeted") ? { suffix: "shield", tag: "🛡️" }
          : blocks.includes("reveal") ? { suffix: "mask", tag: "🎭" }
            : blocks.includes("restrict") ? { suffix: "amulet", tag: "🧿" }
              : { suffix: "kola", tag: "🌰" };
      pendingCharges.push({
        key: `${activation.playId}-${badge.suffix}`,
        ui: activatorUi,
        insured: true,
        // L'effet porte l'id de la carte jouée (celle de l'écho pour un pouvoir rejoué).
        sourceCardId: activation.cardId,
        blocks,
        handTag: "",
        avatarTag: badge.tag,
        landing: "spark",
        tone: def.tone,
        depositLen: d.getPlayers()[activatorUi]?.deposit.length ?? 0,
      });
    }
    // Silence du Sorcier : micro-badge sous l'avatar de son porteur jusqu'à ce qu'il annule un pouvoir.
    if (ops.some((op) => op.op === "counterNextPower") && activatorUi != null) {
      pendingCharges.push({
        key: `${activation.playId}-silence`,
        ui: activatorUi,
        insured: true,
        // L'effet porte l'id de la carte jouée (celle de l'écho pour un pouvoir rejoué).
        sourceCardId: activation.cardId,
        handTag: "",
        avatarTag: "🤫",
        landing: "spark",
        tone: def.tone,
        depositLen: d.getPlayers()[activatorUi]?.deposit.length ?? 0,
      });
    }
    // Cauris, Totem, Bouclier et Masque sur le même joueur : badges distincts (un genre chacun).
    const protectionKinds = ["totem", "shield", "mask", "mirror", "amulet", "kola", "silence"] as const;
    const kindOf = (charge: PowerCharge) => (charge.force ? "force" : charge.pot ? "pot" : charge.insured ? (protectionKinds.find((kind) => charge.key.endsWith(`-${kind}`)) ?? "insured") : charge.key.endsWith("-seal") ? "seal" : charge.key.endsWith("-sand") ? "sand" : "boost");
    const sameKind = (a: PowerCharge, b: PowerCharge) => a.ui === b.ui && kindOf(a) === kindOf(b);
    // Chaque charge prend le relais au bon moment : carte imposée dès la fin de l'annonce (son projecteur fait partie
    // de la mise en scène), carte scellée à la fin de l'animation du sceau (1,9 s), renfort après la sienne.
    const delayOf = (charge: PowerCharge) => (!d.motionEnabled ? 0 : d.overlayMs + (kindOf(charge) === "force" ? 100 : kindOf(charge) === "boost" ? 1100 : 1800));
    for (const charge of pendingCharges) {
      const timer = setTimeout(() => setCharges((current) => [...current.filter((item) => !sameKind(item, charge)), charge]), delayOf(charge));
      burstTimersRef.current.push(timer);
    }

    const hasStatefulFlight = powerModule.script.steps.some((step) => step.choreo
      ? step.choreo.tracks.some((track) => track.kind === "v2" || ((track.kind === "cardPath" || track.kind === "motif") && track.mode === "move"))
      : (step.anim ?? []).some((cue) => cue.cue === "flyCards" && cue.mode === "move"));
    // Les vols `move` sont fonctionnels : même le profil lite doit les jouer,
    // avec FlyingCard sans traînée/effets coûteux. Seul le toggle global ou la
    // préférence reduced-motion peut les désactiver entièrement.
    const transactional = d.motionEnabled && hasStatefulFlight;
    if (transactional) d.beginStateTransition();
    let scriptStarted = false;
    void (async () => {
      // La présentation de la carte est une phase distincte (durée configurable dans l'admin,
      // raccourcissable d'un tap sur le bandeau) : aucun effet de zone ne démarre avant.
      if (d.motionEnabled) {
        await waitOverlay(Math.max(600, d.overlayMs));
        await afterNextPaint();
      }
      scriptStarted = true;
      await playScript(activation, powerModule, mine, transactional);
    })().catch(() => {
      if (transactional && !scriptStarted) {
        d.commitStateTransition();
        d.endStateTransition();
      }
    });
  };

  async function playScript(
    activation: PowerCardActivation,
    powerModule: PowerModule,
    mine: boolean,
    transactional: boolean,
  ) {
    const d = depsRef.current;
    const { script, def } = powerModule;
    const resolved = activation.resolved;
    const players = d.getPlayers();
    const playerCount = players.length;

    const activatorUi = d.uiIndexFromUid(activation.activatedByUid) ?? 0;
    const targetsUi: number[] = resolved
      ? resolved.targetSeats.map((seat) => d.uiIndexFromSeat(seat))
      : (() => {
          const t = d.uiIndexFromUid(activation.targetUid);
          return t != null ? [t] : [];
        })();

    const resolveRefUi = (ref: PlayerRef): number[] => {
      const all = Array.from({ length: playerCount }, (_, i) => i);
      switch (ref) {
        case "self":
          return [activatorUi];
        case "target":
          return targetsUi.slice(0, 1);
        case "each_target":
          return [...targetsUi];
        case "all_opponents":
          return all.filter((i) => i !== activatorUi);
        case "all":
          return all;
      }
    };

    const fillPlaceholders = (text: string): string =>
      text
        .replace("{target}", players[targetsUi[0]]?.name ?? "L'adversaire")
        .replace("{activator}", players[activatorUi]?.name ?? "Le joueur");
    // Cartes de l'échange (repères {outgoing}/{incoming}/{delta}) : connues du lanceur seulement.
    const swapOutgoing = resolved?.moves?.find((move) => move.key === "outgoing")?.cardSnapshots ?? null;
    const swapIncoming = resolved?.moves?.find((move) => move.key === "incoming")?.cardSnapshots ?? null;
    const swapCount = resolved?.moves?.find((move) => move.key === "outgoing")?.cardIds.length;
    // Qui regarde : le lanceur, la cible (elle connaît ses propres cartes) ou un autre joueur.
    const viewer: ChoreoViewer = mine ? "activator" : targetsUi.includes(0) ? "target" : "bystander";

    const fxOf = (cue: AnimCue): {
      preset: PowerFxPreset;
      tone: PowerFxTone;
      intensity: PowerFxIntensity;
    } => {
      let preset: PowerFxPreset = "mystic";
      let tone = (def.tone as PowerFxTone) ?? "gold";
      if (cue.cue === "flyCards") preset = "wind";
      else if (cue.cue === "timerFx") preset = cue.kind === "freeze" ? "frost" : "time";
      else if (cue.cue === "potFlash") {
        preset = "goldRain";
        tone = "gold";
      } else if (cue.cue === "avatarAura") {
        preset = cue.style === "shield"
          ? "shield"
          : cue.style === "lucky"
            ? "goldRain"
            : cue.style === "mask"
              ? "revealMist"
              : "mystic";
      }
      else if (cue.cue === "revealOverlay") preset = "revealMist";
      else if (cue.cue === "highlightHandCard") {
        preset = cue.style === "locked" ? "lock" : cue.style === "boosted" ? "boost" : "mystic";
      }
      return {
        preset: cue.fx?.preset ?? preset,
        tone: cue.fx?.tone ?? tone,
        intensity: cue.fx?.intensity ?? "spectacular",
      };
    };

    /** Cartes d'un pointeur résolu — identités connues seulement si visibles. */
    const cardsOf = (cardsRef: ResolvedCardsRef): {
      ids: string[];
      snapshots: Card[];
      fromIndexes: number[];
      toIndexes: number[];
    } => {
      if (typeof cardsRef === "string" && cardsRef.startsWith("resolved:")) {
        const key = cardsRef.slice("resolved:".length);
        if (key === "highlight") {
          return {
            ids: resolved?.highlight ? [resolved.highlight.cardId] : [],
            snapshots: [],
            fromIndexes: resolved?.highlight ? [resolved.highlight.cardIdx] : [],
            toIndexes: resolved?.highlight ? [resolved.highlight.cardIdx] : [],
          };
        }
        const move = resolved?.moves?.find((m) => m.key === key);
        return {
          ids: move?.cardIds ?? [],
          snapshots: move?.cardSnapshots ?? [],
          fromIndexes: move?.fromCardIndexes ?? [],
          toIndexes: move?.toCardIndexes ?? [],
        };
      }
      return { ids: [], snapshots: [], fromIndexes: [], toIndexes: [] };
    };

    const zoneRect = (
      zone: { zone: string; player?: PlayerRef },
      cardId?: string,
      cardIndex?: number,
    ): DOMRect | null => {
      switch (zone.zone) {
        case "hand": {
          const ui = zone.player ? resolveRefUi(zone.player)[0] : activatorUi;
          const hand = d.registry.hand(ui);
          if (!hand) return null;
          if (cardIndex != null && cardIndex >= 0) return hand.getCardRect(cardIndex);
          if (cardId != null && ui === 0) {
            const idx = players[0]?.hand.findIndex((c) => c.id === cardId) ?? -1;
            if (idx >= 0) return hand.getCardRect(idx);
          }
          return hand.getRect();
        }
        case "deposit": {
          const ui = zone.player ? resolveRefUi(zone.player)[0] : activatorUi;
          return d.registry.deposit(ui)?.getRect() ?? null;
        }
        case "deck":
          return d.registry.deck()?.getRect() ?? null;
        case "reveal":
          return null;
        default:
          return null;
      }
    };

    /* Animation V2 (fiche de la carte, `animV2`) : les vols de cartes passent par le lecteur V2,
       les zones donnent les poses. Modèle inconnu de ce client = vols habituels. */
    const v2Model = def.animV2 ? getAnimV2(def.animV2) : null;
    const animV2 = v2Model ? withPowerFlightFloor(v2Model) : null;
    /** Nombre de cartes de chaque main APRÈS les mouvements déjà joués (l'état réel n'arrive qu'au commit). */
    const pendingHandCount = new Map<number, number>();
    const handCountOf = (ui: number) => pendingHandCount.get(ui) ?? players[ui]?.hand.length ?? 0;
    const v2Context = (layer: ChoreoLayerHandle): ChoreoContext => ({
      registry: d.registry,
      layer,
      resolveRefUi,
      cardsOf: (ref) => cardsOf(ref),
      visibleCard: () => null,
      handCardRect: (ui, index) => d.registry.hand(ui)?.getCardRect(index) ?? null,
      burst: (preset, rect, tone, intensity, durationMs) => emitBurst(preset, rect, tone, intensity, durationMs),
      impactShake: (intensity) => d.impactShake(intensity),
      defaultTone: (def.tone as PowerFxTone) ?? "gold",
      motionEnabled: d.motionEnabled,
      lite: d.liteMotion,
      fxCanvas: d.fxCanvasRef?.current ?? null,
    });
    /** Vol d'un cue « flyCards » en V2 : une carte par mouvement, toutes ensemble. */
    const flyV2 = (layer: ChoreoLayerHandle, cue: Extract<AnimCue, { cue: "flyCards" }>, faceUp: boolean): Promise<void> => {
      const { ids, snapshots, fromIndexes, toIndexes } = cardsOf(cue.cards);
      const uiOf = (zone: { zone: string; player?: PlayerRef }) => (zone.player ? resolveRefUi(zone.player)[0] : activatorUi);
      const fromUi = uiOf(cue.from as { zone: string; player?: PlayerRef });
      const toUi = uiOf(cue.to as { zone: string; player?: PlayerRef });
      const arrivals = ids.length;
      // Disposition d'arrivée d'une main : celle d'après le mouvement (cartes qui partent, puis cartes qui arrivent).
      if (cue.mode === "move" && cue.from.zone === "hand") pendingHandCount.set(fromUi, handCountOf(fromUi) - arrivals);
      const arrivalBase = cue.to.zone === "hand" ? handCountOf(toUi) : cue.to.zone === "deposit" ? players[toUi]?.deposit.length ?? 0 : 0;
      if (cue.mode === "move" && cue.to.zone === "hand") pendingHandCount.set(toUi, handCountOf(toUi) + arrivals);
      const finalCount = cue.to.zone === "hand" ? handCountOf(toUi) : undefined;
      const moves: AnimV2Move[] = ids.map((cardId, index) => {
        const fromIndex = cue.from.zone === "hand"
          ? fromIndexes[index] ?? Math.max(0, players[fromUi]?.hand.findIndex((candidate) => candidate.id === cardId) ?? 0)
          : cue.from.zone === "deposit" ? fromIndexes[index] ?? Math.max(0, (players[fromUi]?.deposit.length ?? 1) - 1) : 0;
        const toIndex = cue.to.zone === "hand" || cue.to.zone === "deposit" ? toIndexes[index] ?? arrivalBase + index : 0;
        // Identité montrée seulement si elle l'est en V1 (ma main, pouvoir que j'ai lancé) ; sinon de dos.
        const card = faceUp ? snapshots[index] ?? players[0]?.hand.find((candidate) => candidate.id === cardId) ?? null : null;
        return {
          card,
          from: { zone: cue.from.zone as PoseZone, ui: fromUi, index: fromIndex },
          to: { zone: cue.to.zone as PoseZone, ui: toUi, index: toIndex, count: finalCount },
        };
      });
      return playAnimV2(v2Context(layer), { id: `power_v2_${Date.now().toString(36)}`, model: animV2!, moves, release: "landing" });
    };

    const beats = script.beats ?? {};
    const movingCueCount = script.steps.reduce(
      (count, step) => count + (step.choreo
        ? step.choreo.tracks.filter((track) => track.kind === "v2" || ((track.kind === "cardPath" || track.kind === "motif") && track.mode === "move")).length
        : (step.anim ?? []).filter((cue) => cue.cue === "flyCards" && cue.mode === "move").length),
      0,
    );
    let movingCuesDone = 0;
    let transitionCommitted = !transactional;
    const hiddenHands = new Map<number, Set<number>>();
    const commitTransition = async () => {
      if (transitionCommitted) return;
      transitionCommitted = true;
      d.commitStateTransition();
      hiddenHands.forEach((_indexes, ui) => d.registry.hand(ui)?.setHiddenCards([]));
      hiddenHands.clear();
      await afterNextPaint();
    };
    try {
      if (beats.introMs) await sleep(beats.introMs);
      const startEffectSound = POWER_CARD_START_EFFECT_SOUND_IDS[def.id];
      if (startEffectSound) playGameSound(startEffectSound, { maxLoadDelayMs: 3000 });

      for (const step of script.steps) {
        for (const cue of step.anim ?? []) {
          // Étape chorégraphiée : seuls les cues FONCTIONNELS restent joués ici.
          if (step.choreo && !(FUNCTIONAL_CUES as readonly string[]).includes(cue.cue)) continue;
          switch (cue.cue) {
          case "flyCards": {
            // Cosmétique — uniquement avec animations actives.
            if (!d.motionEnabled) break;
            const fx = fxOf(cue);
            const { ids, snapshots, fromIndexes, toIndexes } = cardsOf(cue.cards);
            // Identité visible uniquement pour MA main (les autres volent cachées).
            const selfInvolved =
              (cue.from.zone === "hand" && resolveRefUi((cue.from as { player: PlayerRef }).player)[0] === 0) ||
              (cue.to.zone === "hand" && resolveRefUi((cue.to as { player: PlayerRef }).player)[0] === 0);
            const faceUp = !cue.hidden && selfInvolved && mine;

            // Toutes les sources restent cachées jusqu'au commit global de la
            // séquence, pas seulement jusqu'à la fin de leur propre vol.
            if (cue.mode === "move" && cue.from.zone === "hand") {
              const sourceUi = resolveRefUi((cue.from as { player: PlayerRef }).player)[0];
              const hidden = hiddenHands.get(sourceUi) ?? new Set<number>();
              ids.forEach((cardId, index) => {
                const idx = fromIndexes[index]
                  ?? players[sourceUi]?.hand.findIndex((candidate) => candidate.id === cardId)
                  ?? -1;
                if (idx >= 0) hidden.add(idx);
              });
              if (hidden.size > 0) {
                hiddenHands.set(sourceUi, hidden);
                d.registry.hand(sourceUi)?.setHiddenCards([...hidden]);
              }
            }

            if (animV2 && choreoLayerRef.current) {
              await flyV2(choreoLayerRef.current, cue, faceUp);
              if (cue.mode === "move") {
                movingCuesDone += 1;
                if (movingCuesDone >= movingCueCount) await commitTransition();
              }
              break;
            }

            d.registry.deck()?.pulse(d.flightMs);
            const flights = ids.flatMap((cardId, index) => {
              const from = zoneRect(cue.from, cardId, fromIndexes[index]);
              const to = zoneRect(cue.to, cardId, toIndexes[index]);
              if (!from || !to) return [];
              const card = selfInvolved
                ? snapshots[index]
                  ?? players[0]?.hand.find((candidate) => candidate.id === cardId)
                  ?? null
                : null;
              emitBurst(fx.preset, from, fx.tone, "standard", 720);
              return [d.launchFlight({
                card,
                from,
                to,
                faceUp,
                fxPreset: fx.preset,
                fxTone: fx.tone,
                onArrive: () => emitBurst(fx.preset, to, fx.tone, fx.intensity, 920),
              })];
            });
            await Promise.all(flights);

            if (cue.mode === "move") {
              movingCuesDone += 1;
              if (movingCuesDone >= movingCueCount) await commitTransition();
            }
            break;
          }

          case "revealOverlay": {
            // FONCTIONNEL : seul l'activateur voit les cartes de face ; avec animations, tous voient l'œil et les cartes
            // voler au centre (de dos pour les autres, voir revealOnTable). Plusieurs mains (Ngam) : l'une après l'autre.
            const fx = fxOf(cue);
            const revealUis = resolveRefUi(cue.player).filter((ui) => players[ui]);
            if (revealUis.length === 0) break;
            // Siège moteur de chaque joueur visé (mains révélées indexées par siège).
            const seatOfUi = new Map(targetsUi.map((ui, index) => [ui, resolved?.targetSeats[index]]));
            // En ligne, la main de la cible est masquée dans `players` → main
            // révélée jointe à l'activation ; en local, main directement lisible.
            const handFor = (ui: number, index: number) => {
              const seat = seatOfUi.get(ui);
              const bySeat = seat !== undefined ? activation.revealedHandsBySeat?.[String(seat)] : undefined;
              const target = players[ui];
              return mine ? bySeat ?? (index === 0 ? activation.revealedHand : undefined) ?? target.hand : target.hand;
            };
            const durationMs = d.revealDurationMs ?? cue.durationMs ?? 4000;
            if (!d.motionEnabled) {
              playGameSound("power_fx_sorcerer_eye", { maxLoadDelayMs: 3000 });
              if (mine) void d.registry.reveal()?.open({ title: def.name, playerName: players[revealUis[0]].name, cards: handFor(revealUis[0], 0), durationMs });
              break;
            }
            if (mine) emitBurst(fx.preset, new DOMRect(0, 0, window.innerWidth, window.innerHeight), fx.tone, fx.intensity, 1300);
            void (async () => {
              for (const [index, ui] of revealUis.entries()) {
                await revealOnTable(def.name, ui, handFor(ui, index), mine || ui === 0, durationMs);
              }
            })();
            break;
          }

          case "deckPeek": {
            // FONCTIONNEL : les cartes du dessus de la pioche montent au centre, de face pour le lanceur, de dos pour les
            // autres (ils savent combien de cartes ont été lues, pas lesquelles).
            const count = resolved?.peekCount ?? resolved?.peek?.length ?? 0;
            if (count === 0) break;
            const durationMs = d.revealDurationMs ?? cue.durationMs ?? 4000;
            const peek = mine ? resolved?.peek ?? [] : [];
            const cards: Card[] = peek.length === count ? peek
              : Array.from({ length: count }, (_, index) => ({ id: `peek-${index}`, rank: "?", value: 0, suit: "", color: "" }));
            const reveal = d.registry.reveal();
            const deckRect = d.registry.deck()?.getRect() ?? null;
            const caption = mine ? "Les prochaines cartes de la pioche" : `${players[activatorUi]?.name ?? "Un joueur"} lit la pioche`;
            if (!d.motionEnabled || !reveal?.showOnTable) {
              if (mine && peek.length) void reveal?.open({ title: def.name, playerName: "la pioche", cards: peek, durationMs });
              break;
            }
            const fx = fxOf(cue);
            emitBurst(fx.preset, deckRect, fx.tone, fx.intensity, 1100);
            void reveal.showOnTable({ playerName: "la pioche", caption, cards, faceUp: mine && peek.length === count, from: deckRect, durationMs });
            break;
          }

          case "highlightHandCard": {
            const ui = resolveRefUi(cue.player)[0];
            if (ui !== 0) break; // seule MA main est visible
            const fx = fxOf(cue);
            const { ids, toIndexes, fromIndexes } = cardsOf(cue.cards);
            const highlightIdx =
              typeof cue.cards === "string" && cue.cards === "resolved:highlight"
                ? resolved?.highlight?.cardIdx
                : undefined;
            if (ids.length === 0 && highlightIdx === undefined) break;
            // Étape chorégraphiée : la surbrillance arrive quand la mise en scène l'amène (sans animations : tout de suite).
            const highlightDelay = step.choreo && d.motionEnabled ? cue.delayMs ?? 0 : 0;
            if (highlightDelay > 0) {
              setTimeout(() => d.registry.hand(0)?.highlightCards({
                cardIdx: highlightIdx,
                cardIds: ids.length ? ids : undefined,
                style: cue.style,
                durationMs: cue.durationMs ?? 2600,
              }), highlightDelay);
              break;
            }
            d.registry.hand(0)?.highlightCards({
              cardIdx: highlightIdx,
              cardIds: ids.length ? ids : undefined,
              style: cue.style,
              durationMs: cue.durationMs ?? 2600,
            });
            const indexes = toIndexes.length > 0 ? toIndexes : fromIndexes;
            if (indexes.length > 0) {
              indexes.forEach((index) => emitBurst(
                fx.preset,
                d.registry.hand(0)?.getCardRect(index) ?? null,
                fx.tone,
                fx.intensity,
                1050,
              ));
            } else {
              emitBurst(fx.preset, d.registry.hand(0)?.getRect() ?? null, fx.tone, fx.intensity, 1050);
            }
            break;
          }

          case "timerFx": {
            const fx = fxOf(cue);
            for (const ui of resolveRefUi(cue.player)) {
              const timer = d.registry.timer(ui);
              if (!timer) continue;
              if (cue.kind === "freeze") timer.showFreeze(cue.durationMs ?? 10000);
              else timer.showDelta(cue.kind === "gain" ? (cue.seconds ?? 0) : -(cue.seconds ?? 0));
              emitBurst(fx.preset, timer.getRect(), fx.tone, fx.intensity, cue.kind === "freeze" ? 1250 : 900);
            }
            break;
          }

          case "deckPulse": {
            if (d.motionEnabled) d.registry.deck()?.pulse();
            const fx = fxOf(cue);
            emitBurst(fx.preset, d.registry.deck()?.getRect() ?? null, fx.tone, fx.intensity, 950);
            break;
          }

          case "potFlash": {
            if (d.motionEnabled) d.registry.pot()?.flash(cue.amountLabel);
            const fx = fxOf(cue);
            emitBurst(fx.preset, d.registry.pot()?.getRect() ?? null, fx.tone, fx.intensity, 1300);
            break;
          }

          case "avatarAura": {
            const fx = fxOf(cue);
            for (const ui of resolveRefUi(cue.player)) {
              const timer = d.registry.timer(ui);
              timer?.showAura(cue.style);
              emitBurst(fx.preset, timer?.getRect() ?? null, fx.tone, fx.intensity, 1500);
              auraSeatsRef.current.add(ui);
            }
            break;
          }

          case "toast":
            // Évite le doublon texte : quand les animations sont actives, le bandeau pouvoir a déjà annoncé l'effet.
            if (!d.motionEnabled) {
              d.showTableReaction(fillPlaceholders(cue.text), cue.tone ?? "gold", undefined);
            }
            break;
          }
          const afterMs = cue.afterMs
            ?? (cue.cue === "flyCards" && cue.to.zone === "deck" ? 180 : 0);
          if (afterMs > 0) await sleep(afterMs);
        }
        if (step.choreo && choreoLayerRef.current) {
          const layer = choreoLayerRef.current;
          /* Cartes d'une piste. Hors lanceur, seules les cartes qui quittent MA main (la cible d'un échange)
             sont connues : lues dans ma main encore affichée (l'état réel n'arrive qu'à la fin). */
          const asCards = (ref: "resolved:outgoing" | "resolved:incoming" | "resolved:highlight"): ChoreoCards => {
            const cards = cardsOf(ref);
            const move = resolved?.moves?.find((candidate) => `resolved:${candidate.key}` === ref);
            // Cartes cachées à tous (main d'un adversaire vers la pioche, Vent d'Harmattan) : de dos même pour le lanceur
            // (en local, l'activation porte encore leurs identités).
            if (mine && move?.hiddenFor !== "all") return cards;
            const fromMyHand = move?.from.zone === "hand" && "player" in move.from && resolveRefUi(move.from.player as PlayerRef)[0] === 0;
            const myHand = players[0]?.hand ?? [];
            return { ...cards, snapshots: fromMyHand ? cards.fromIndexes.flatMap((index) => (myHand[index] ? [myHand[index]] : [])) : [] };
          };
          const choreoCtx: ChoreoContext = {
            registry: d.registry,
            layer,
            resolveRefUi,
            cardsOf: asCards,
            visibleCard: (cardId, index, cards) => {
              // Lanceur : cartes de l'échange. Autres : seulement les cartes qui quittent ma main (voir asCards).
              if (!mine) return cards.snapshots[index] ?? null;
              return cards.snapshots[index] ?? players[0]?.hand.find((candidate) => candidate.id === cardId) ?? null;
            },
            handCardRect: (ui, index) => d.registry.hand(ui)?.getCardRect(index) ?? null,
            burst: (preset, rect, tone, intensity, durationMs) => emitBurst(preset, rect, tone, intensity, durationMs),
            impactShake: (intensity) => d.impactShake(intensity),
            playSound: (sound, volume) => playPowerSound(sound, volume),
            playEffectSound: (soundId, volume) => playGameSound(soundId, { maxLoadDelayMs: 3000, ...(volume !== undefined ? { volume } : {}) }),
            cardId: def.id,
            defaultTone: (def.tone as PowerFxTone) ?? "gold",
            motionEnabled: d.motionEnabled,
            lite: d.liteMotion,
            onMoveStart: (track, cards) => {
              const sourceUi = moveSourceUi(choreoCtx, track);
              if (sourceUi == null) return;
              const hidden = hiddenHands.get(sourceUi) ?? new Set<number>();
              cards.ids.forEach((cardId, index) => {
                const idx = cards.fromIndexes[index]
                  ?? players[sourceUi]?.hand.findIndex((candidate) => candidate.id === cardId)
                  ?? -1;
                if (idx >= 0) hidden.add(idx);
              });
              if (hidden.size > 0) {
                hiddenHands.set(sourceUi, hidden);
                d.registry.hand(sourceUi)?.setHiddenCards([...hidden]);
              }
            },
            onMoveEnd: () => { movingCuesDone += 1; },
            viewer,
            animV2: def.animV2,
            verdict: mine ? swapDelta(swapOutgoing, swapIncoming) : null,
            fxCanvas: d.fxCanvasRef?.current ?? null,
          };
          // {reason} : pourquoi la carte conseillée (lanceur seulement).
          const reason = mine ? resolved?.highlight?.reason ?? "" : "";
          // {suit} : couleur demandée du pli (Pagne Changeant).
          const ledSuit = d.getLedSuit?.() ?? "";
          await playChoreography(choreoCtx, step.choreo, (text) => fillCardPlaceholders(fillPlaceholders(text).replace("{reason}", reason).replace("{suit}", ledSuit), mine ? swapOutgoing : null, mine ? swapIncoming : null, swapCount));
          if (movingCuesDone >= movingCueCount) await commitTransition();
        }
        if (beats.stepGapMs) await sleep(beats.stepGapMs);
      }
      await commitTransition();
    } finally {
      hiddenHands.forEach((_indexes, ui) => d.registry.hand(ui)?.setHiddenCards([]));
      if (transactional) {
        if (!transitionCommitted) d.commitStateTransition();
        d.endStateTransition();
      }
    }
  }

  const element: ReactNode = (
    <>
      <ChoreoLayer ref={choreoLayerRef} />
      <PowerChargeLayer charges={charges} registry={deps.registry} getPlayers={deps.getPlayers} getLedSuit={deps.getLedSuit} getPot={deps.getPot} maxValue={GAME_CONFIG.ranks.max} motion={deps.motionEnabled} onConsumed={dropCharge} />
      {deps.motionEnabled && bursts.length > 0 && (
        <PowerParticleLayer
          bursts={bursts}
          motionLevel={deps.liteMotion ? "lite" : deps.balancedMotion ? "balanced" : "full"}
        />
      )}
      {deps.motionEnabled && powerFx && (
        <div
          key={powerFx.key}
          aria-hidden="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 260,
            pointerEvents: "none",
            display: "grid",
            placeItems: "center",
            background: `radial-gradient(ellipse at 50% 50%, ${T[powerFx.tone]}22, transparent 60%)`,
            animation: "fadeIn .18s ease both",
          }}
        >
          {!deps.liteMotion && powerFx.useFallbackCanvas && (
            <PowerBurstCanvas
              tone={powerFx.tone}
              zIndex={261}
              balanced={deps.balancedMotion}
            />
          )}
        </div>
      )}

      {deps.motionEnabled && overlay && POWER_CARDS_BY_ID[overlay.cardId] && (
        <div
          key={overlay.key}
          className="nj-power-banner-overlay"
          data-power-banner="true"
        >
          <button
            type="button"
            data-nj-skin="none"
            className="nj-power-banner-card"
            onClick={dismissOverlay}
            aria-label="Passer l'annonce de carte pouvoir"
            style={{
              "--power-banner-tone": BLOCK_COLORS[overlay.tone] ?? T[overlay.tone] ?? T.gold,
              "--power-banner-ms": `${overlay.durationMs}ms`,
            } as CSSProperties}
          >
            <div className="nj-power-banner-thumb" aria-hidden="true">
              <PowerCardView card={POWER_CARDS_BY_ID[overlay.cardId]} compact disableParticles showMeta={false} />
            </div>
            <div className="nj-power-banner-copy">
              <strong>
                {overlay.blocked
                  ? overlay.blockedTitle ?? "BLOQUÉ"
                  : overlay.noEffect
                    ? "SANS EFFET"
                    : POWER_CARDS_BY_ID[overlay.cardId].activationTitle}
              </strong>
              <span>
                {overlay.blocked
                  ? overlay.text ?? "Protection activée"
                  : overlay.noEffect
                    ? "Aucun effet — carte conservée"
                    : overlay.text ?? POWER_CARDS_BY_ID[overlay.cardId].activationText}
              </span>
            </div>
            <span className="nj-power-banner-skip" aria-hidden="true">×</span>
            <span className="nj-power-banner-progress" aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );

  const heldSeats = charges.filter((charge) => charge.ui !== 0 && (charge.force || charge.lockedIndex !== undefined)).map((charge) => charge.ui);
  const selfCharge = charges.find((charge) => charge.ui === 0 && Boolean(charge.handTag));
  const activeHandNotice = selfCharge ? { text: selfCharge.handTag, tone: selfCharge.tone ?? "teal" } : null;
  return { run, clearAuras, fxActive: !!powerFx || !!overlay, overlayActive: !!overlay, activeHandNotice, heldSeats, element };
}
