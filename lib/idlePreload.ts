import { prefetchAssets } from "@/lib/assets/AssetLoader";
import { menuManifest } from "@/lib/assets/manifests";
import { loadGsap } from "@/lib/motion";
import { IDLE_PREFETCH_SCENES, loadPowerParticles, preloadScene } from "@/lib/scenePreload";

type IdleTask = () => void | Promise<unknown>;

let started = false;

/** Fenêtre de calme après l'ouverture de l'accueil (0 → ~600 ms d'animations d'entrée + marge) :
 *  aucun décodage audio MP3 ni parsing de chunk ne vient voler le thread principal pendant l'ouverture. */
const POST_OPENING_QUIET_MS = 1150;
/** Écart minimal entre deux tâches de préchargement pour éviter les rafales de Long Tasks. */
const INTER_TASK_GAP_MS = 220;

const tasks: IdleTask[] = [
  // 1. Images secondaires du salon d'abord (légères), sans saturer le CPU.
  () => prefetchAssets(menuManifest().background.filter((ref) => ref.kind === "image")),
  // 2. Sons du salon (dont la boucle musicale MP3, décodage WebAudio plus lourd) un cran après.
  () => prefetchAssets(menuManifest().background.filter((ref) => ref.kind === "audio")),
  // 3. Librairies d'animation différées.
  () => loadGsap(),
  loadPowerParticles,
  // 4. Chunks + assets critiques des scènes les plus visitées depuis le home (une par tâche idle).
  ...IDLE_PREFETCH_SCENES.map((scene) => () => preloadScene(scene)),
];

function scheduleIdle(task: () => void, minDelayMs = INTER_TASK_GAP_MS): void {
  const trigger = () => {
    const requestIdle = (window as unknown as {
      requestIdleCallback?: Window["requestIdleCallback"];
    }).requestIdleCallback;
    if (requestIdle) {
      requestIdle.call(window, task, { timeout: 2500 });
      return;
    }
    window.setTimeout(task, 200);
  };
  if (minDelayMs > 0) {
    window.setTimeout(trigger, minDelayMs);
  } else {
    trigger();
  }
}

/** Précharge, une ressource à la fois, après la stabilisation complète de l'ouverture du Salon. */
export function schedulePostSplashPreload(): void {
  if (started || typeof window === "undefined") return;
  started = true;

  let index = 0;
  const runNext = () => {
    const task = tasks[index++];
    if (!task) return;
    Promise.resolve(task()).finally(() => scheduleIdle(runNext, INTER_TASK_GAP_MS));
  };

  scheduleIdle(runNext, POST_OPENING_QUIET_MS);
}
