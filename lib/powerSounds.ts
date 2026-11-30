/* ═══════════════ Sons des cartes pouvoir ═══════════════
   Référence de son : « preset:<nom> » (fichiers audio studio dans
   `public/assets/njambo/audio/powers/<nom>.mp3`, harmonisés sur le pack
   NJAMBO 96 BPM Cmaj9/Am9) ou URL d'un fichier uploadé depuis l'admin
   (MP3 sur le VPS). Partagé par l'orchestrateur (son d'activation), les
   chorégraphies (pistes son), l'admin (écoute) et le chargeur d'assets. */

import { playAudioSample, preloadAudioSample, type ChimeSpec } from "./gxe/react";

export interface PowerSoundPreset {
  label: string;
  sampleUrl: string;
  duckMusicMs: number;
  /** Conservé pour rétrocompatibilité de type avec les anciens consommateurs. */
  spec: ChimeSpec;
}

const POWER_AUDIO_BASE = "/assets/njambo/audio/powers";

function preset(key: string, label: string, duckMusicMs = 1350): PowerSoundPreset {
  const sampleUrl = `${POWER_AUDIO_BASE}/${key}.mp3`;
  return {
    label,
    sampleUrl,
    duckMusicMs,
    spec: { sampleUrl, volume: 1, duckMusicMs, duckDepth: 0.35, notes: [] },
  };
}

/** Les 11 préréglages validés (`engine/power/validate.ts` → `SOUND_PRESET_NAMES`). */
export const POWER_SOUND_PRESETS: Record<string, PowerSoundPreset> = {
  pouvoir: preset("pouvoir", "Pouvoir royal (défaut)", 1350),
  tambour: preset("tambour", "Tambour djembé", 1450),
  eclair: preset("eclair", "Éclair & tonnerre", 1500),
  vent: preset("vent", "Vent & cartes", 1450),
  givre: preset("givre", "Éclat cristallin", 1350),
  gong: preset("gong", "Gong de bronze", 1700),
  pieces: preset("pieces", "Pluie de pièces & cauris", 1350),
  magie: preset("magie", "Sortilège mystique", 1450),
  alarme: preset("alarme", "Corne d'alerte", 1400),
  sceau: preset("sceau", "Sceau & verrou", 1250),
  souffle: preset("souffle", "Sablier du temps", 1450),
};

/** Attribution sonore par défaut pour chacune des cartes pouvoir livrées avec le jeu.
 *  Si une carte a un son personnalisé défini dans l'admin (`def.sound`), celui-ci
 *  a toujours priorité. */
export const DEFAULT_CARD_POWER_SOUNDS: Record<string, string> = {
  tambour_appel: "preset:tambour",
  cri_chef: "preset:alarme",
  eclair_mfoundi: "preset:eclair",
  coupe_circuit: "preset:eclair",
  vent_nord: "preset:vent",
  pagne_changeant: "preset:vent",
  troc_cible: "preset:vent",
  pluie_etoiles: "preset:givre",
  main_griot: "preset:magie",
  bouclier_village: "preset:gong",
  totem_ancetres: "preset:gong",
  cauris_chanceux: "preset:pieces",
  benediction_chef: "preset:pieces",
  feu_camp: "preset:pouvoir",
  oeil_sorcier: "preset:magie",
  marche_nuit: "preset:magie",
  masque_bluffeur: "preset:magie",
  pacte_mains: "preset:magie",
  filet_pecheur: "preset:alarme",
  sceau_entrave: "preset:sceau",
  sable_temps: "preset:souffle",
  noix_kola: "preset:givre",
  gris_gris: "preset:gong",
  ngam_araignee: "preset:magie",
  regard_hibou: "preset:magie",
  liane_fon: "preset:sceau",
  vent_harmattan: "preset:vent",
  main_leste: "preset:magie",
  danse_bikutsi: "preset:tambour",
  mvet_conteur: "preset:magie",
  calebasse_vin: "preset:pieces",
  rugissement_panthere: "preset:eclair",
  offrande_ngondo: "preset:pieces",
  njangi_tontine: "preset:pieces",
  baton_lutteur: "preset:eclair",
  miroir_marabout: "preset:gong",
  echo_tamtam: "preset:tambour",
  silence_sorcier: "preset:souffle",
  oracle_cauris: "preset:magie",
  boussole_carrefour: "preset:souffle",
  sac_cauris: "preset:magie",
  coffre_notable: "preset:magie",
  coffre_chefferie: "preset:magie",
  chasse_au_trois: "preset:vent",
  troc_des_braves: "preset:vent",
  cloche_du_marche: "preset:gong",
  pari_du_cauris: "preset:pieces",
  veille_du_village: "preset:magie",
  sceau_des_petits_coups: "preset:sceau",
};

export const isPresetSound = (ref: string) => ref.startsWith("preset:");

/** Retourne le préréglage sonore par défaut adapté à l'identifiant d'une carte pouvoir. */
export function defaultPowerSoundRef(cardId: string): string {
  return DEFAULT_CARD_POWER_SOUNDS[cardId] ?? "preset:pouvoir";
}

/** Résout une référence (`preset:<nom>` ou URL directe) en URL audio réelle. */
export function resolvePowerSoundUrl(ref: string | null | undefined): string | null {
  if (!ref) return null;
  if (isPresetSound(ref)) {
    return POWER_SOUND_PRESETS[ref.slice("preset:".length)]?.sampleUrl ?? null;
  }
  return ref;
}

/** Durée max de chargement tolérée pour un son de pouvoir s'il n'était pas encore décodé en RAM.
 *  Les animations de pouvoir durent 1,5 à 3,5 s : couper à 450 ms (défaut UI) faisait rater
 *  les sons uploadés (.wav / VPS) dès que le téléchargement + décodage dépassait 0,45 s. */
const POWER_SOUND_MAX_LOAD_DELAY_MS = 3000;

export function playPowerSound(ref: string | null | undefined, volume = 1): Promise<boolean> {
  if (!ref) return Promise.resolve(false);
  if (isPresetSound(ref)) {
    const entry = POWER_SOUND_PRESETS[ref.slice("preset:".length)];
    if (!entry) return Promise.resolve(false);
    return playAudioSample(entry.sampleUrl, volume, {
      duckMusicMs: entry.duckMusicMs,
      duckDepth: 0.35,
      maxPolyphony: 3,
      maxLoadDelayMs: POWER_SOUND_MAX_LOAD_DELAY_MS,
    });
  }
  return playAudioSample(ref, volume, {
    duckMusicMs: 1400,
    duckDepth: 0.35,
    maxPolyphony: 3,
    maxLoadDelayMs: POWER_SOUND_MAX_LOAD_DELAY_MS,
  });
}

/** Préchargement (chargeur d'assets) : décode aussi les préréglages IA pour 0 ms de latence. */
export function preloadPowerSound(ref: string | null | undefined): Promise<boolean> {
  const url = resolvePowerSoundUrl(ref);
  if (!url) return Promise.resolve(true);
  return preloadAudioSample(url);
}
