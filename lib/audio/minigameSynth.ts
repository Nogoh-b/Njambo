"use client";

/* ═══════════════ Sons synthétisés des mini-jeux ═══════════════
   - Tam-tams (« Tam-tam du griot ») : quatre tambours de hauteurs différentes,
     une membrane (sinus dont la hauteur chute vite) + un claquement de bruit filtré ;
   - grain de grattage (« Ticket à gratter ») : bruit filtré très court, dont la
     force suit la vitesse du doigt.
   Fabriqués à la volée en Web Audio : aucun fichier à charger, latence minimale,
   et le son passe par le bus SFX du moteur audio (volume et coupure des Réglages). */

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

/** Grain de grattage : `intensity` ∈ [0, 1] (vitesse du doigt). À appeler au plus toutes les ~40 ms. */
export function playScratchGrain(intensity: number): void {
  const output = audioEngine.getSfxOutput();
  if (!output) return;
  const { ctx, bus } = output;
  if (ctx.state !== "running") return;
  const force = Math.max(0.15, Math.min(1, intensity));
  const t = ctx.currentTime + 0.002;
  try {
    const grain = ctx.createBufferSource();
    grain.buffer = noiseBuffer(ctx);
    grain.playbackRate.value = 0.7 + Math.random() * 0.5;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 2_600 + force * 2_400 + Math.random() * 600;
    band.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.16 + force * 0.22, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    grain.connect(band).connect(gain).connect(bus);
    grain.start(t);
    grain.stop(t + 0.06);
  } catch {
    // Contexte audio indisponible : on gratte en silence.
  }
}

/** À appeler dans un geste (appui) pour débloquer le son avant la première démonstration. */
export function warmUpDrums(): void {
  audioEngine.ensureContext();
}
