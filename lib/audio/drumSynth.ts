"use client";

/* ═══════════════ Tam-tams synthétisés (mini-jeu « Tam-tam du griot ») ═══════════════
   Quatre tambours de hauteurs différentes, fabriqués à la volée en Web Audio :
   une membrane (sinus dont la hauteur chute vite) + un claquement de bruit filtré.
   Aucun fichier à charger, latence minimale, et le son passe par le bus SFX du
   moteur audio : volume et coupure des effets des Réglages s'appliquent. */

import { audioEngine } from "@/lib/audio/AudioEngine";

/** Du plus grave (ngoma) au plus aigu (petit tama). */
const DRUMS = [
  { pitch: 92, drop: 0.55, decay: 0.42, click: 900 },
  { pitch: 138, drop: 0.6, decay: 0.34, click: 1300 },
  { pitch: 196, drop: 0.62, decay: 0.28, click: 1800 },
  { pitch: 262, drop: 0.66, decay: 0.22, click: 2600 },
] as const;

let noise: AudioBuffer | null = null;

function noiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === ctx.sampleRate) return noise;
  const length = Math.floor(ctx.sampleRate * 0.08);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  noise = buffer;
  return buffer;
}

/** Frappe le tambour `index` (0..3). `accent` > 1 pour un coup plus fort. */
export function playDrum(index: number, accent = 1): void {
  const output = audioEngine.getSfxOutput();
  if (!output) return;
  const { ctx, bus } = output;
  if (ctx.state !== "running") return;
  const drum = DRUMS[Math.max(0, Math.min(DRUMS.length - 1, Math.floor(index)))];
  const t = ctx.currentTime + 0.005;
  const level = Math.min(1.4, 0.9 * accent);

  try {
    // Membrane
    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = "sine";
    body.frequency.setValueAtTime(drum.pitch * 1.9, t);
    body.frequency.exponentialRampToValueAtTime(drum.pitch, t + 0.035);
    body.frequency.exponentialRampToValueAtTime(drum.pitch * drum.drop, t + drum.decay);
    bodyGain.gain.setValueAtTime(0.0001, t);
    bodyGain.gain.exponentialRampToValueAtTime(level, t + 0.006);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + drum.decay);
    body.connect(bodyGain).connect(bus);
    body.start(t);
    body.stop(t + drum.decay + 0.02);

    // Claquement de la main sur la peau
    const slap = ctx.createBufferSource();
    slap.buffer = noiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = drum.click;
    filter.Q.value = 1.4;
    const slapGain = ctx.createGain();
    slapGain.gain.setValueAtTime(level * 0.55, t);
    slapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    slap.connect(filter).connect(slapGain).connect(bus);
    slap.start(t);
    slap.stop(t + 0.08);
  } catch {
    // Contexte audio fermé ou refusé : on joue sans le son.
  }
}

/** À appeler dans un geste (appui) pour débloquer le son avant la première démonstration. */
export function warmUpDrums(): void {
  audioEngine.ensureContext();
}
