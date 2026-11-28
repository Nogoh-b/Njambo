/* ═══════════════ Académie : directeur du coach ═══════════════
   Transforme les événements d'une scène (sync/AcademyGameSync.ts) en ce que
   le calque affiche, dans l'ordre « animation terminée → parole → action » :
   - une réplique met la scène en pause (hold) le temps d'être lue, ou jusqu'à
     « Suivant » ;
   - le coup du joueur n'est ouvert qu'après la dernière réplique, projecteur
     sur la carte, la carte Pouvoir ou la main attendue ; pour un pouvoir, le
     projecteur suit les écrans du jeu (fenêtre de la carte, cible, cartes) ;
   - un refus fait trembler la carte touchée et affiche la raison ;
   - en fin de scène : « Réessayer ce pli » (défi raté) ou « Continuer ».
   Store externe (useSyncExternalStore) ; aucun DOM. */

import type { CardCode, CoachKey, SceneOutcome, YourExpectation } from "@/engine/academy/types";
import type { AcademySceneEvent } from "@/sync/AcademyGameSync";
import type { GameConfig } from "@/types/game";
import { coachText } from "./texts";

/** Repère d'une zone à l'écran : `hand`, `card:9♥`, `deposit:1`, `seat:2`, `power:eclair_mfoundi`,
 *  `target:2` (cadre de visée d'un joueur), `power-effect` (texte de l'effet dans la fenêtre de la carte),
 *  `power-activate`, `power-choice`, `power-confirm`. */
export type AcademyAnchor = string;

/** Écran du jeu ouvert pendant le geste d'un pouvoir : fenêtre de la carte, choix de la cible, choix des cartes. */
export type PowerStage =
  | { kind: "preview" }
  | { kind: "target" }
  | { kind: "choice"; selected: CardCode[] };

export interface CoachControls {
  cfg: GameConfig;
  /** Met la scène en pause pendant qu'une réplique est lue. */
  hold(on: boolean): void;
  /** Rejoue la scène depuis son état figé. */
  retry(): void;
  /** « Passer ». */
  skip(): void;
  /** Fin de scène, « Continuer ». */
  finish(outcome: SceneOutcome): void;
  /** Fin réussie du chapitre 4 : « Viens l'équiper » (parcours A13). Absent : pas d'offre. */
  equip?(): void;
  /** Parcours guidé hors table : bouton de la bulle (« Suivant », « Compris »). */
  proceed?(): void;
}

export interface CoachTitle {
  kicker: string;
  title: string;
}

export interface CoachView {
  active: boolean;
  /** Vraie partie (coach en direct) : ni « Passer », ni voile. */
  live: boolean;
  /** Titre de chapitre affiché au centre, avant la première réplique. */
  title: CoachTitle | null;
  /** Réplique affichée ; `blocking` = la scène attend sa lecture (bouton « Suivant »). */
  line: { id: number; text: string; blocking: boolean } | null;
  /** Zones éclairées par le projecteur (le reste est assombri). */
  focus: AcademyAnchor[];
  veil: boolean;
  /** Fin de scène : boutons de sortie ; `offer` = « Viens l'équiper » à la place de « Rejouer ». */
  end: { outcome: SceneOutcome; offer?: boolean } | null;
  /** Carte touchée par erreur : elle tremble (nonce : un tremblement par refus). */
  shake: { cardId: string; nonce: number } | null;
  /** Parcours guidé hors table : seule la zone éclairée répond aux touchers. */
  block: boolean;
  /** Bouton de la bulle du parcours guidé (« Suivant », « Compris »). */
  action: string | null;
}

/** Étape d'un parcours guidé hors table : une consigne, sa zone, et son bouton éventuel. */
export interface CoachGuide {
  key: CoachKey;
  vars?: Record<string, string | number>;
  focus: AcademyAnchor[];
  action?: string;
}

type Beat =
  | { kind: "title"; title: CoachTitle }
  | { kind: "line"; key: CoachKey; focus: AcademyAnchor[] }
  | { kind: "act"; expect: YourExpectation; prompt: string | null }
  | { kind: "end"; outcome: SceneOutcome; key?: CoachKey };

const IDLE: CoachView = { active: false, live: false, title: null, line: null, focus: [], veil: false, end: null, shake: null, block: false, action: null };

/** Temps de lecture d'une réplique : environ 20 caractères par seconde, entre 2,6 et 6,5 s. */
export const readingMs = (text: string) => Math.max(2600, Math.min(6500, 1400 + text.length * 45));

/** Durée d'affichage d'un titre de chapitre. */
export const TITLE_MS = 2200;

/** Délai avant l'indice quand le joueur hésite (plan : 5 s). */
export const HINT_DELAY_MS = 5000;

/** Zones éclairées pendant le coup attendu. */
export function actionFocus(expect: YourExpectation): AcademyAnchor[] {
  if (expect.kind === "card") return [`card:${expect.card}`];
  if (expect.kind === "power") return [`power:${expect.power}`];
  return ["hand"];
}

/** Geste d'un pouvoir, écran par écran : où mettre le projecteur et quoi dire
 *  (`key` null : la consigne de la scène, dite sur la carte Pouvoir). */
export function powerStep(
  expect: Extract<YourExpectation, { kind: "power" }>,
  stage: PowerStage | null,
): { focus: AcademyAnchor[]; key: CoachKey | null } {
  if (!stage) return { focus: [`power:${expect.power}`], key: null };
  // La fenêtre couvre presque l'écran : on éclaire l'effet à lire et le bouton, la bulle se pose sur l'image.
  if (stage.kind === "preview") return { focus: ["power-activate", "power-effect"], key: "geste.activer" };
  if (stage.kind === "target") return { focus: expect.target === undefined ? [] : [`target:${expect.target}`], key: "geste.cible" };
  const missing = Object.values(expect.choose ?? {}).flat().filter((card) => !stage.selected.includes(card));
  return missing.length > 0
    ? { focus: [...missing.map((card) => `card:${card}`), "power-choice"], key: "geste.choix" }
    : { focus: ["power-confirm"], key: "geste.valider" };
}

export class CoachDirector {
  private view: CoachView = IDLE;
  private listeners = new Set<() => void>();
  private controls: CoachControls | null = null;
  private queue: Beat[] = [];
  private current: Beat | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lineId = 0;
  private shakeNonce = 0;
  /** Écran du geste de pouvoir ouvert à la table (TableScreen le signale). */
  private stage: PowerStage | null = null;
  /** Réplique de refus affichée : l'écran qui se ferme derrière elle ne l'efface pas. */
  private refusalLineId = -1;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.view;

  getServerSnapshot = () => IDLE;

  /** Une scène commence : le calque s'affiche, avec le titre du chapitre s'il y en a un.
   *  `live` : vraie partie, le coach ne fait que des conseils en direct. */
  start(controls: CoachControls, options: { title?: CoachTitle; live?: boolean } = {}) {
    this.reset();
    this.controls = controls;
    this.set({ ...IDLE, active: true, live: Boolean(options.live) });
    if (options.title) {
      this.queue.push({ kind: "title", title: options.title });
      this.pump();
    }
  }

  /** La scène quitte l'écran. */
  stop() {
    this.reset();
    this.controls = null;
    this.stage = null;
    this.set(IDLE);
  }

  dispatch(event: AcademySceneEvent) {
    if (!this.controls) return;
    switch (event.type) {
      case "coach": {
        const focus = event.seat === undefined ? [] : [event.source === "power" ? `seat:${event.seat}` : `deposit:${event.seat}`];
        this.queue.push({ kind: "line", key: event.key, focus });
        break;
      }
      case "awaitYou": {
        const before = event.expect.coach?.before ?? [];
        const focus = event.trick.map((seat) => `deposit:${seat}`);
        for (const key of before) this.queue.push({ kind: "line", key, focus });
        const prompt = before.length > 0 ? this.text(before[before.length - 1]) : null;
        this.queue.push({ kind: "act", expect: event.expect, prompt });
        break;
      }
      case "accepted":
        if (this.current?.kind === "act") this.finishBeat();
        return;
      case "refused":
        if (this.current?.kind !== "act") return;
        this.clearTimer();
        this.refusalLineId = ++this.lineId;
        this.set({
          ...this.view,
          line: { id: this.refusalLineId, text: this.text(event.coach), blocking: false },
          shake: event.cardId ? { cardId: event.cardId, nonce: ++this.shakeNonce } : this.view.shake,
        });
        return;
      case "trickEnd":
        return;
      case "end":
        this.queue.push({ kind: "end", outcome: event.outcome, key: event.coach });
        break;
    }
    this.pump();
  }

  /** « Suivant » : passe la réplique (ou le titre) en cours. */
  next = () => {
    if (this.current?.kind === "line" || this.current?.kind === "title") this.finishBeat();
  };

  /** « Réessayer ce pli ». */
  retry = () => {
    const controls = this.controls;
    if (!controls) return;
    this.reset();
    this.set({ ...IDLE, active: true, live: this.view.live });
    controls.retry();
  };

  /** « Continuer » en fin de scène. */
  finish = () => {
    if (this.current?.kind === "end") this.controls?.finish(this.current.outcome);
  };

  skip = () => {
    this.controls?.skip();
  };

  /** « Viens l'équiper » en fin de chapitre 4. */
  equip = () => {
    if (this.current?.kind === "end") this.controls?.equip?.();
  };

  /* ═══════════════ Parcours guidé hors table (A13) ═══════════════ */

  /** Affiche une étape du parcours : consigne, zone éclairée, seule à répondre aux touchers. */
  guide = (step: CoachGuide) => {
    if (!this.controls) return;
    this.reset();
    const text = this.text(step.key, step.vars);
    const line = this.view.line?.text === text ? this.view.line : { id: ++this.lineId, text, blocking: false };
    this.set({ ...IDLE, active: true, line, focus: step.focus, veil: true, block: true, action: step.action ?? null });
  };

  /** Bouton de la bulle du parcours (« Suivant », « Compris »). */
  proceed = () => {
    if (this.view.action) this.controls?.proceed?.();
  };

  /** La table ouvre ou ferme un écran du geste de pouvoir : le projecteur et la consigne suivent. */
  powerStage = (stage: PowerStage | null) => {
    this.stage = stage;
    if (this.current?.kind === "act" && this.current.expect.kind === "power") this.set({ ...this.view, ...this.actView(this.current) });
  };

  /* ═══════════════ Vraie partie (coach en direct) ═══════════════ */

  /** Conseil en direct : une bulle qui ne fige rien et s'efface seule. Ignoré si le coach parle déjà. */
  tip = (key: CoachKey, vars: Record<string, string | number> = {}) => {
    if (!this.controls || this.current || this.queue.length > 0) return;
    const text = this.text(key, vars);
    const id = ++this.lineId;
    this.clearTimer();
    this.set({ ...this.view, line: { id, text, blocking: false }, focus: [], veil: false });
    this.timer = setTimeout(() => {
      if (!this.current && this.view.line?.id === id) this.set({ ...this.view, line: null });
    }, readingMs(text));
  };

  /** Fin d'une partie guidée : la réplique du résultat, puis l'explication avec « Rejouer » et « Continuer ». */
  finale(key: CoachKey, then: CoachKey) {
    if (!this.controls) return;
    this.queue.push({ kind: "line", key, focus: [] }, { kind: "end", outcome: "done", key: then });
    this.pump();
  }

  /* ═══════════════ Interne ═══════════════ */

  private text(key: CoachKey, vars: Record<string, string | number> = {}) {
    return this.controls ? coachText(key, this.controls.cfg, vars) : key;
  }

  private pump() {
    if (this.current || !this.controls) return;
    const beat = this.queue.shift();
    // Un conseil en direct encore affiché laisse la place.
    this.clearTimer();
    if (!beat) {
      // Plus rien à dire : la scène reprend, le voile se lève.
      this.set({ ...this.view, line: null, focus: [], veil: false });
      this.controls.hold(false);
      return;
    }
    this.current = beat;
    if (beat.kind === "title") {
      this.controls.hold(true);
      this.set({ ...this.view, title: beat.title, line: null, focus: [], veil: true, end: null });
      this.timer = setTimeout(() => this.finishBeat(), TITLE_MS);
      return;
    }
    if (beat.kind === "line") {
      this.controls.hold(true);
      const text = this.text(beat.key);
      this.set({ ...this.view, line: { id: ++this.lineId, text, blocking: true }, focus: beat.focus, veil: true, end: null });
      this.timer = setTimeout(() => this.finishBeat(), readingMs(text));
      return;
    }
    if (beat.kind === "act") {
      this.set({ ...this.view, ...this.actView(beat), veil: true });
      this.controls.hold(false);
      const hint = beat.expect.coach?.hint;
      if (hint) {
        this.timer = setTimeout(() => {
          if (this.current === beat) this.set({ ...this.view, line: { id: ++this.lineId, text: this.text(hint), blocking: false } });
        }, HINT_DELAY_MS);
      }
      return;
    }
    this.controls.hold(true);
    this.set({
      ...this.view,
      line: beat.key ? { id: ++this.lineId, text: this.text(beat.key), blocking: false } : null,
      focus: [],
      veil: true,
      end: { outcome: beat.outcome, offer: beat.outcome === "success" && Boolean(this.controls.equip) },
    });
  }

  /** Projecteur et consigne du coup attendu ; une consigne déjà affichée garde sa bulle. */
  private actView(beat: Extract<Beat, { kind: "act" }>): Pick<CoachView, "focus" | "line"> {
    const line = (text: string | null) => (
      text === null ? null : this.view.line?.text === text && !this.view.line.blocking ? this.view.line : { id: ++this.lineId, text, blocking: false }
    );
    if (beat.expect.kind !== "power") return { focus: actionFocus(beat.expect), line: line(beat.prompt) };
    const step = powerStep(beat.expect, this.stage);
    if (step.key) return { focus: step.focus, line: line(this.text(step.key)) };
    const refused = this.view.line !== null && this.view.line.id === this.refusalLineId;
    return { focus: step.focus, line: refused ? this.view.line : line(beat.prompt) };
  }

  private finishBeat() {
    const beat = this.current;
    if (!beat || beat.kind === "end") return;
    this.clearTimer();
    this.current = null;
    if (beat.kind === "act") this.set({ ...this.view, line: null, focus: [] });
    if (beat.kind === "title") this.set({ ...this.view, title: null });
    this.pump();
  }

  private reset() {
    this.clearTimer();
    this.queue = [];
    this.current = null;
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private set(view: CoachView) {
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }
}

/** Le coach de l'application : un seul calque, monté au niveau de l'application. */
export const coachDirector = new CoachDirector();
