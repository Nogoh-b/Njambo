/* ═══════════════ Moteur FX pur de la table (sans React / sans DOM) ═══════════════
   Simule les projectiles d'émojis (arc de Bézier quadratique, ricochet sur bande,
   collision en plein vol, parade), particules d'impact, ondes de choc et traces
   éphémères sur le feutre. Entièrement testable sous Vitest et borné en mémoire. */

export interface FxPoint {
  x: number;
  y: number;
}

export type FxTarget = number | "pot";
export type FxDecalKind = "splat" | "frost" | "burn";

export interface FxProjectileInput {
  id?: string;
  fromSeat: number;
  toTarget: FxTarget;
  from: FxPoint;
  to: FxPoint;
  emoji: string;
  color?: string;
  charged?: boolean;
  fast?: boolean;
  curveBias?: number;
  ricochetPoint?: FxPoint | null;
  durationMs?: number;
}

export interface FxProjectile {
  id: string;
  fromSeat: number;
  toTarget: FxTarget;
  emoji: string;
  color: string;
  charged: boolean;
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  t: number;
  durationMs: number;
  spin: number;
  ricochetPoint: FxPoint | null;
  bounced: boolean;
  collided: boolean;
}

export type FxParticleShape = "dot" | "streak" | "diamond" | "star";
export type FxPowerPreset = "mystic" | "wind" | "frost" | "time" | "goldRain" | "shield" | "revealMist" | "lock" | "boost";
export type FxPowerIntensity = "subtle" | "standard" | "spectacular";

export interface FxParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  decay: number;
  color: string;
  glyph?: string;
  shape?: FxParticleShape;
  drag?: number;
  gravity?: number;
  angle?: number;
  spin?: number;
  additive?: boolean;
}

export interface FxHalo {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  decay: number;
  color: string;
  dashed?: boolean;
  ring?: boolean;
}

export interface FxPowerBurstInput {
  x: number;
  y: number;
  preset: FxPowerPreset;
  color: string;
  radius: number;
  intensity?: FxPowerIntensity;
  durationMs?: number;
}

export interface FxShockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  color: string;
}

export interface FxDecal {
  x: number;
  y: number;
  kind: FxDecalKind;
  life: number;
  r: number;
  drip: number;
}

export interface FxImpactEvent {
  kind: "impact" | "collision" | "bounce";
  x: number;
  y: number;
  projectile: FxProjectile;
  other?: FxProjectile;
}

export interface FxEngineOptions {
  lite?: boolean;
  maxProjectiles?: number;
  maxParticles?: number;
  enableCollisions?: boolean;
  enableDecals?: boolean;
  enableSignatureFx?: boolean;
  enableEmbers?: boolean;
  /** Générateur pseudo-aléatoire injectable pour des tests déterministes. */
  random?: () => number;
}

function defaultColorForEmoji(emoji: string): string {
  if (emoji === "🧊") return "#7fd6ff";
  if (emoji === "🍅" || emoji === "🌶️") return "#ff5c7a";
  if (emoji === "⚡") return "#78ffdf";
  return "#ffcf40";
}

export function decalKindForEmoji(emoji: string): FxDecalKind | null {
  if (emoji === "🍅") return "splat";
  if (emoji === "🧊") return "frost";
  if (emoji === "🌶️" || emoji === "💣" || emoji === "🔥") return "burn";
  return null;
}

export interface FxEmber {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
}

export interface FxCardRay {
  x: number;
  y: number;
  angle: number;
  dist: number;
  len: number;
  life: number;
  color: string;
}

export class FxEngine {
  projectiles: FxProjectile[] = [];
  particles: FxParticle[] = [];
  shockwaves: FxShockwave[] = [];
  decals: FxDecal[] = [];
  embers: FxEmber[] = [];
  cardRays: FxCardRay[] = [];
  halos: FxHalo[] = [];

  private lite: boolean;
  private maxProjectiles: number;
  private maxParticles: number;
  private enableCollisions: boolean;
  private enableDecals: boolean;
  private enableSignatureFx: boolean;
  private enableEmbers: boolean;
  private viewportW = 400;
  private viewportH = 700;
  private readonly rand: () => number;
  private seq = 0;

  constructor(options: FxEngineOptions = {}) {
    this.lite = options.lite === true;
    this.maxProjectiles = options.maxProjectiles ?? 8;
    this.maxParticles = options.maxParticles ?? 96;
    this.enableCollisions = options.enableCollisions === true;
    this.enableDecals = options.enableDecals === true;
    this.enableSignatureFx = options.enableSignatureFx === true;
    this.enableEmbers = options.enableEmbers === true;
    this.rand = options.random ?? Math.random;
  }

  setViewport(w: number, h: number): void {
    this.viewportW = Math.max(1, w);
    this.viewportH = Math.max(1, h);
  }

  setOptions(patch: Partial<Omit<FxEngineOptions, "random">>): void {
    if (patch.lite !== undefined) this.lite = patch.lite;
    if (patch.maxProjectiles !== undefined) this.maxProjectiles = patch.maxProjectiles;
    if (patch.maxParticles !== undefined) this.maxParticles = patch.maxParticles;
    if (patch.enableCollisions !== undefined) this.enableCollisions = patch.enableCollisions;
    if (patch.enableDecals !== undefined) this.enableDecals = patch.enableDecals;
    if (patch.enableSignatureFx !== undefined) this.enableSignatureFx = patch.enableSignatureFx;
    if (patch.enableEmbers !== undefined) this.enableEmbers = patch.enableEmbers;
    if (this.lite) {
      if (this.decals.length > 0) this.decals.length = 0;
      if (this.embers.length > 0) this.embers.length = 0;
    }
  }

  isIdle(): boolean {
    if (this.enableEmbers && !this.lite) return false;
    return (
      this.projectiles.length === 0 &&
      this.particles.length === 0 &&
      this.shockwaves.length === 0 &&
      this.decals.length === 0 &&
      this.embers.length === 0 &&
      this.cardRays.length === 0 &&
      this.halos.length === 0
    );
  }

  /** Vrai uniquement si seules les braises d'ambiance tournent (permet de cadencer à 30 fps). */
  isAmbientOnly(): boolean {
    return (
      this.projectiles.length === 0 &&
      this.particles.length === 0 &&
      this.shockwaves.length === 0 &&
      this.decals.length === 0 &&
      this.cardRays.length === 0 &&
      this.halos.length === 0
    );
  }

  clear(): void {
    this.projectiles.length = 0;
    this.particles.length = 0;
    this.shockwaves.length = 0;
    this.decals.length = 0;
    this.embers.length = 0;
    this.cardRays.length = 0;
    this.halos.length = 0;
  }

  /** Salve radiale au lancement d'un pouvoir (remplace le 2e canvas PowerBurstCanvas). */
  spawnPowerLaunch(cx: number, cy: number, palette: readonly string[], count = 32, maxR = 180): void {
    if (this.lite || palette.length === 0) return;
    const safeCount = Math.max(4, Math.min(44, count));
    for (let i = 0; i < safeCount; i += 1) {
      if (this.particles.length >= this.maxParticles) this.particles.shift();
      const angle = (i / safeCount) * Math.PI * 2 + (this.rand() - 0.5) * 0.35;
      // Convertit la vitesse px/s en px/frame (60 fps) avec freinage exponentiel
      const speedPxPerFrame = (maxR * (0.55 + this.rand() * 0.95)) / 60;
      const lifeSec = 0.72 + this.rand() * 0.42;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speedPxPerFrame,
        vy: Math.sin(angle) * speedPxPerFrame,
        r: 2 + this.rand() * 3.2,
        life: 1,
        decay: 1 / (lifeSec * 60),
        color: palette[i % palette.length]!,
        drag: 0.965,
        gravity: 0.025,
        additive: true,
      });
    }
  }

  /** Éclat localisé d'une carte pouvoir (remplace les 20–32 nœuds DOM + mix-blend-mode de PowerParticleLayer). */
  spawnPowerBurst({
    x,
    y,
    preset,
    color,
    radius,
    intensity = "standard",
    durationMs = 900,
  }: FxPowerBurstInput): void {
    const baseCount = this.lite ? 7 : 22;
    const factor = intensity === "spectacular" ? 1.2 : intensity === "subtle" ? 0.65 : 1;
    const count = Math.max(4, Math.round(baseCount * factor));
    const safeDurationMs = Math.max(240, durationMs);
    const frames = Math.max(12, safeDurationMs / 16.6667);

    // Halo radial doux + anneau d'onde (remplace .nj-power-burst-halo & .nj-power-burst-ring)
    if (this.halos.length >= 16) this.halos.shift();
    this.halos.push({
      x,
      y,
      r: radius * 0.2,
      maxR: preset === "revealMist" ? radius * 1.45 : radius * 1.15,
      life: 1,
      decay: 1 / frames,
      color,
      ring: false,
    });
    if (!this.lite) {
      if (this.halos.length >= 16) this.halos.shift();
      this.halos.push({
        x,
        y,
        r: radius * 0.14,
        maxR: radius * 1.05,
        life: 1,
        decay: 1 / (frames * 0.92),
        color,
        ring: true,
        dashed: preset === "time",
      });
    }

    const shape: FxParticleShape =
      preset === "wind"
        ? "streak"
        : preset === "frost" || preset === "lock"
          ? "diamond"
          : preset === "boost"
            ? "star"
            : "dot";

    for (let i = 0; i < count; i += 1) {
      if (this.particles.length >= this.maxParticles) this.particles.shift();
      const angle = (i / count) * Math.PI * 2 + (this.rand() - 0.5) * 0.45;
      const dist = radius * (0.45 + this.rand() * 0.75);
      const speed = (dist / frames) * 1.85;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed + (preset === "goldRain" ? 0.5 : 0),
        r: 2 + this.rand() * (this.lite ? 2.6 : 4),
        life: 1,
        decay: (0.85 + this.rand() * 0.35) / frames,
        color,
        shape,
        drag: 0.955,
        gravity: preset === "goldRain" ? 0.08 : 0.015,
        angle,
        spin: (this.rand() - 0.5) * 0.16,
        additive: !this.lite,
      });
    }
  }

  /** Étincelle individuelle de traînée (remplace les <div> DOM créés toutes les 26 ms par playMotif). */
  spawnSpark(x: number, y: number, color: string): void {
    if (this.particles.length >= this.maxParticles) this.particles.shift();
    const angle = this.rand() * Math.PI * 2;
    const speed = 0.55 + this.rand() * 1.25;
    this.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed + 0.35,
      r: 1.5 + this.rand() * 1.8,
      life: 1,
      decay: 0.036,
      color,
      drag: 0.97,
      gravity: 0.03,
      additive: !this.lite,
    });
  }

  /** 4 rayons courts d'impact à l'atterrissage d'une carte sur un dépôt (remplace les <div> DOM). */
  spawnCardBurst(x: number, y: number, color = "#f2bb45"): void {
    if (this.lite) return;
    const angles = [0.21, 1.82, 3.42, 5.03];
    for (const angle of angles) {
      if (this.cardRays.length >= 24) this.cardRays.shift();
      this.cardRays.push({ x, y, angle, dist: 4, len: 18, life: 1, color });
    }
  }

  /** Déclenche 3 ondes de tam-tam concentriques (chorégraphie signature It. 8). */
  spawnDrumWaves(x: number, y: number, color = "#ffcf40"): void {
    if (this.lite) return;
    this.spawnShockwave(x, y, color, 88);
    this.spawnShockwave(x, y, "#1de4be", 148);
    this.spawnShockwave(x, y, color, 210);
  }

  launch(input: FxProjectileInput): FxProjectile {
    // Borne le nombre de projectiles simultanés pour garantir 60 fps même sous spam.
    if (this.projectiles.length >= this.maxProjectiles) {
      this.projectiles.shift();
    }
    const charged = Boolean(input.charged);
    const fast = Boolean(input.fast);
    const ricochetPoint = input.ricochetPoint ? { ...input.ricochetPoint } : null;
    const dist = Math.hypot(input.to.x - input.from.x, input.to.y - input.from.y);
    const arcLift = fast ? 26 : charged ? Math.min(110, Math.max(54, dist * 0.24)) : Math.min(82, Math.max(36, dist * 0.18));
    const bias = input.curveBias ?? (this.rand() - 0.5) * 44;
    const durationMs =
      input.durationMs ??
      (this.lite ? 320 : fast ? 340 : ricochetPoint ? 680 : charged ? 580 : 500);

    const proj: FxProjectile = {
      id: input.id ?? `fx_${++this.seq}`,
      fromSeat: input.fromSeat,
      toTarget: input.toTarget,
      emoji: input.emoji,
      color: input.color ?? defaultColorForEmoji(input.emoji),
      charged,
      sx: input.from.x,
      sy: input.from.y,
      cx: (input.from.x + input.to.x) / 2 + bias,
      cy: Math.min(input.from.y, input.to.y) - arcLift,
      tx: input.to.x,
      ty: input.to.y,
      x: input.from.x,
      y: input.from.y,
      t: 0,
      durationMs: Math.max(120, durationMs),
      spin: (this.rand() > 0.5 ? 1 : -1) * (charged ? 11 : fast ? 5 : 8),
      ricochetPoint,
      bounced: false,
      collided: false,
    };
    this.projectiles.push(proj);
    return proj;
  }

  /** Intercepte un projectile en plein vol et le renvoie à l'envoyeur (Parade). */
  parry(projectileId: string, returnTo: FxPoint): FxProjectile | null {
    const idx = this.projectiles.findIndex((item) => item.id === projectileId);
    if (idx === -1) return null;
    const [caught] = this.projectiles.splice(idx, 1);
    this.spawnShockwave(caught.x, caught.y, "#6ef7dc", 52);
    this.spawnBurst(caught.x, caught.y, "#6ef7dc", 12, 3.8);
    return this.launch({
      fromSeat: typeof caught.toTarget === "number" ? caught.toTarget : 0,
      toTarget: caught.fromSeat,
      from: { x: caught.x, y: caught.y },
      to: returnTo,
      emoji: caught.emoji,
      charged: true,
      fast: true,
    });
  }

  spawnBurst(x: number, y: number, color: string, count = 10, speed = 3, glyph?: string): void {
    const capped = this.lite ? Math.min(3, count) : count;
    for (let i = 0; i < capped; i += 1) {
      if (this.particles.length >= this.maxParticles) this.particles.shift();
      const angle = (Math.PI * 2 * i) / Math.max(1, capped) + (this.rand() - 0.5) * 0.5;
      const velocity = speed * (0.55 + this.rand() * 0.85);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity - 0.9,
        r: 2 + this.rand() * 3,
        life: 1,
        decay: 0.024 + this.rand() * 0.018,
        color,
        glyph,
      });
    }
  }

  spawnShockwave(x: number, y: number, color = "#ffcf40", maxR = 54): void {
    if (this.lite) return;
    if (this.shockwaves.length >= 12) this.shockwaves.shift();
    this.shockwaves.push({ x, y, r: 10, maxR, life: 1, color });
  }

  spawnDecal(x: number, y: number, kind: FxDecalKind): void {
    if (this.lite || !this.enableDecals) return;
    if (this.decals.length >= 8) this.decals.shift();
    this.decals.push({ x, y, kind, life: 1, r: kind === "splat" ? 24 : 28, drip: 0 });
  }

  /** Avance la simulation de `dtMs` millisecondes et retourne les événements d'impact. */
  step(dtMs: number): FxImpactEvent[] {
    const dt = Math.max(0, Math.min(48, dtMs));
    const frameFactor = dt / 16.6667;
    const events: FxImpactEvent[] = [];

    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i];
      p.t += dt / p.durationMs;

      if (p.t >= 1) {
        p.x = p.tx;
        p.y = p.ty;
        this.projectiles.splice(i, 1);
        if (this.enableSignatureFx && p.emoji === "🥁") {
          this.spawnDrumWaves(p.tx, p.ty, "#ffcf40");
          this.spawnBurst(p.tx, p.ty, "#ffcf40", 14, 3.6);
        } else if (this.enableSignatureFx && p.emoji === "🪙") {
          this.spawnBurst(p.tx, p.ty, "#ffe573", 7, 3.8, "🪙");
          this.spawnShockwave(p.tx, p.ty, "#ffe573", 60);
        } else if (this.enableSignatureFx && p.emoji === "👑") {
          this.spawnBurst(p.tx, p.ty, "#ffe573", 8, 3.2, "✨");
          this.spawnShockwave(p.tx, p.ty, "#ffe573", 76);
        } else if (this.enableSignatureFx && p.emoji === "💨") {
          this.spawnBurst(p.tx, p.ty, "#78ffdf", 14, 4.4);
          this.spawnShockwave(p.tx, p.ty, "#78ffdf", 66);
        } else {
          this.spawnBurst(p.tx, p.ty, p.color, p.charged ? 18 : 10, p.charged ? 4.2 : 3);
          this.spawnShockwave(p.tx, p.ty, p.color, p.charged ? 68 : 48);
        }
        const decal = decalKindForEmoji(p.emoji);
        if (decal) this.spawnDecal(p.tx, p.ty, decal);
        events.push({ kind: "impact", x: p.tx, y: p.ty, projectile: p });
        continue;
      }

      if (p.ricochetPoint) {
        if (p.t < 0.48) {
          const lt = p.t / 0.48;
          p.x = p.sx + (p.ricochetPoint.x - p.sx) * lt;
          p.y = p.sy + (p.ricochetPoint.y - p.sy) * lt;
        } else {
          if (!p.bounced) {
            p.bounced = true;
            this.spawnBurst(p.ricochetPoint.x, p.ricochetPoint.y, "#ffe573", 8, 3);
            this.spawnShockwave(p.ricochetPoint.x, p.ricochetPoint.y, "#ffe573", 38);
            events.push({ kind: "bounce", x: p.ricochetPoint.x, y: p.ricochetPoint.y, projectile: p });
          }
          const lt = (p.t - 0.48) / 0.52;
          p.x = p.ricochetPoint.x + (p.tx - p.ricochetPoint.x) * lt;
          p.y = p.ricochetPoint.y + (p.ty - p.ricochetPoint.y) * lt;
        }
      } else {
        const u = 1 - p.t;
        p.x = u * u * p.sx + 2 * u * p.t * p.cx + p.t * p.t * p.tx;
        p.y = u * u * p.sy + 2 * u * p.t * p.cy + p.t * p.t * p.ty;
      }

      if (!this.lite && this.rand() < (p.charged ? 0.85 : 0.48)) {
        if (this.particles.length < this.maxParticles) {
          this.particles.push({
            x: p.x,
            y: p.y,
            vx: (this.rand() - 0.5) * 0.6,
            vy: (this.rand() - 0.5) * 0.6,
            r: p.charged ? 3.5 : 2.2,
            life: 0.72,
            decay: 0.055,
            color: p.color,
          });
        }
      }
    }

    // Collisions en plein vol entre projectiles issus de sièges différents.
    if (this.enableCollisions && this.projectiles.length >= 2) {
      for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
        const p = this.projectiles[i];
        if (!p || p.collided) continue;
        for (let j = i - 1; j >= 0; j -= 1) {
          const q = this.projectiles[j];
          if (!q || q.collided || p.fromSeat === q.fromSeat) continue;
          if (Math.hypot(p.x - q.x, p.y - q.y) < 32) {
            p.collided = true;
            q.collided = true;
            const cx = (p.x + q.x) / 2;
            const cy = (p.y + q.y) / 2;
            this.spawnBurst(cx, cy, "#ff688c", 16, 4.2);
            this.spawnShockwave(cx, cy, "#ff688c", 64);
            events.push({ kind: "collision", x: cx, y: cy, projectile: p, other: q });
            this.projectiles.splice(i, 1);
            this.projectiles.splice(j, 1);
            i -= 1;
            break;
          }
        }
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.particles[i];
      if (pt.drag !== undefined) {
        const dragFactor = Math.pow(pt.drag, frameFactor);
        pt.vx *= dragFactor;
        pt.vy *= dragFactor;
      }
      pt.x += pt.vx * frameFactor;
      pt.y += pt.vy * frameFactor;
      pt.vy += (pt.gravity ?? 0.09) * frameFactor;
      if (pt.spin !== undefined) pt.angle = (pt.angle ?? 0) + pt.spin * frameFactor;
      pt.life -= pt.decay * frameFactor;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.halos.length - 1; i >= 0; i -= 1) {
      const halo = this.halos[i];
      halo.life -= halo.decay * frameFactor;
      const t = 1 - Math.max(0, halo.life);
      halo.r = halo.maxR * (0.16 + 0.84 * (1 - (1 - t) * (1 - t)));
      if (halo.life <= 0) this.halos.splice(i, 1);
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const sw = this.shockwaves[i];
      sw.life -= 0.045 * frameFactor;
      sw.r = 10 + (sw.maxR - 10) * (1 - Math.max(0, sw.life));
      if (sw.life <= 0) this.shockwaves.splice(i, 1);
    }

    for (let i = this.decals.length - 1; i >= 0; i -= 1) {
      const d = this.decals[i];
      d.life -= 0.0065 * frameFactor;
      if (d.kind === "splat") d.drip += 0.2 * frameFactor;
      if (d.life <= 0) this.decals.splice(i, 1);
    }

    if (this.enableEmbers && !this.lite && this.embers.length < 14 && this.rand() < 0.22 * frameFactor) {
      this.embers.push({
        x: this.rand() * this.viewportW,
        y: this.viewportH + 6,
        vx: (this.rand() - 0.5) * 0.45,
        vy: -(0.65 + this.rand() * 1.15),
        r: 1.4 + this.rand() * 2,
        life: 1,
      });
    }
    for (let i = this.embers.length - 1; i >= 0; i -= 1) {
      const e = this.embers[i];
      e.x += e.vx * frameFactor;
      e.y += e.vy * frameFactor;
      e.life -= 0.0075 * frameFactor;
      if (e.life <= 0 || e.y < -8) this.embers.splice(i, 1);
    }

    for (let i = this.cardRays.length - 1; i >= 0; i -= 1) {
      const ray = this.cardRays[i];
      ray.life -= 0.042 * frameFactor;
      ray.dist += 0.85 * frameFactor;
      if (ray.life <= 0) this.cardRays.splice(i, 1);
    }

    return events;
  }
}
