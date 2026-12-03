import { prefetchAssets } from "@/lib/assets/AssetLoader";
import { menuManifest } from "@/lib/assets/manifests";
import { loadGsap } from "@/lib/motion";
import { IDLE_PREFETCH_SCENES, loadPowerParticles, preloadScene } from "@/lib/scenePreload";

type IdleTask = () => void | Promise<unknown>;

let started = false;
let taskIndex = 0;
let waitingToResume = false;
let runningTask = false;
let scheduled = false;
const pauseReasons = new Map<string, number>();

/** Fenêtre de calme après l'ouverture de l'accueil (0 → ~600 ms d'animations d'entrée + marge) :
 *  aucun décodage audio MP3 ni parsing de chunk ne vient voler le thread principal pendant l'ouverture. */
const POST_OPENING_QUIET_MS = 1150;
/** Écart minimal entre deux tâches de préchargement pour éviter les rafales de Long Tasks. */
const INTER_TASK_GAP_MS = 220;

const tasks: IdleTask[] = [
  // 1. Images secondaires du salon d'abord (légères), sans saturer le CPU.
  () => prefetchAssets(menuManifest().background.filter((ref) => ref.kind === "image")),
  // 2. Hub Jouer en priorité (action principale depuis l'accueil, léger) avant l'audio MP3 et les libs.
  () => preloadScene("play"),
  // 3. Sons du salon (dont la boucle musicale MP3, décodage WebAudio plus lourd) un cran après.
  () => prefetchAssets(menuManifest().background.filter((ref) => ref.kind === "audio")),
  // 4. Librairies d'animation différées.
  () => loadGsap(),
  loadPowerParticles,
  // 5. Autres chunks + assets critiques des scènes les plus visitées depuis le home (une par tâche idle).
  ...IDLE_PREFETCH_SCENES.filter((scene) => scene !== "play").map((scene) => () => preloadScene(scene)),
];

export function isIdlePreloadPaused(): boolean {
  return pauseReasons.size > 0;
}

function scheduleIdle(task: () => void, minDelayMs = INTER_TASK_GAP_MS): void {
  if (typeof window === "undefined") return;
  scheduled = true;
  const run = () => {
    scheduled = false;
    task();
  };
  const trigger = () => {
    const requestIdle = (window as unknown as {
      requestIdleCallback?: Window["requestIdleCallback"];
    }).requestIdleCallback;
    if (requestIdle) {
      requestIdle.call(window, run, { timeout: 2500 });
      return;
    }
    window.setTimeout(run, 200);
  };
  if (minDelayMs > 0) {
    window.setTimeout(trigger, minDelayMs);
  } else {
    trigger();
  }
}

function runNext(): void {
  if (isIdlePreloadPaused()) {
    waitingToResume = true;
    return;
  }
  if (runningTask) return;
  const task = tasks[taskIndex++];
  if (!task) {
    waitingToResume = false;
    return;
  }
  waitingToResume = false;
  runningTask = true;
  Promise.resolve(task()).finally(() => {
    runningTask = false;
    if (taskIndex >= tasks.length) return;
    if (isIdlePreloadPaused()) {
      waitingToResume = true;
      return;
    }
    scheduleIdle(runNext, INTER_TASK_GAP_MS);
  });
}

/** Met temporairement en pause la file post-splash (pendant une partie, un chargement de table
 *  ou une sonde FPS) afin qu'aucun parsing de chunk ni décodage audio ne perturbe l'écran actif. */
export function acquireIdlePreloadPause(reason: string): () => void {
  pauseReasons.set(reason, (pauseReasons.get(reason) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (pauseReasons.get(reason) ?? 0) - 1;
    if (count <= 0) pauseReasons.delete(reason);
    else pauseReasons.set(reason, count);
    if (pauseReasons.size === 0 && started && waitingToResume && !runningTask && !scheduled && taskIndex < tasks.length) {
      waitingToResume = false;
      scheduleIdle(runNext, INTER_TASK_GAP_MS);
    }
  };
}

/** Précharge, une ressource à la fois, après la stabilisation complète de l'ouverture du Salon. */
export function schedulePostSplashPreload(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  scheduleIdle(runNext, POST_OPENING_QUIET_MS);
}

/** Tests uniquement. */
export function __resetIdlePreloadForTests(): void {
  started = false;
  taskIndex = 0;
  waitingToResume = false;
  runningTask = false;
  scheduled = false;
  pauseReasons.clear();
}
