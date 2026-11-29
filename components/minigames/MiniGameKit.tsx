"use client";

/* Briques communes à tous les mini-jeux : mise en page (titre + « Lots &
   chances », zone de jeu, bouton), bouton de lancement (coût ou « Gratuit »),
   chrono fluide, bandeau de gain (sans fenêtre à fermer : on rejoue d'un appui),
   fenêtre des probabilités, minuteries annulées quand on quitte le jeu. */

import Image from "@/components/ui/GameImage";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { GameModal } from "@/components/ui/GameModal";
import { miniGameOdds, type MiniGameDef, type Reward } from "@/domain";
import { rewardIconSrc, rewardLabel } from "@/lib/shopVisuals";
import { costIcon, costLabel } from "./useMiniGames";
import styles from "./MiniGames.module.css";

export function GameStage({
  game, onOdds, children, footer, hint,
}: { game: MiniGameDef; onOdds: () => void; children: ReactNode; footer: ReactNode; hint?: ReactNode }) {
  return (
    <section className={`${styles.stage} ${styles[`tone_${game.tone}`]}`} aria-label={game.title}>
      <div className={styles.stageHead}>
        <div>
          <h2>{game.title}</h2>
          <p>{game.tagline}</p>
        </div>
        <button data-nj-skin="none" type="button" className={styles.oddsLink} onClick={onOdds}>
          Lots &amp; chances
        </button>
      </div>
      <div className={styles.stageBody}>{children}</div>
      {hint && <p className={styles.stageHint} role="status" aria-live="polite">{hint}</p>}
      <div className={styles.stageFoot}>{footer}</div>
    </section>
  );
}

export function PlayButton({
  game, free, guest, busy, disabled, blocked, label, onClick,
}: {
  game: MiniGameDef;
  free: number;
  guest: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** Partie impossible d'avance (solde, limite du jour) : bouton grisé et raison affichée. */
  blocked?: string | null;
  label: string;
  onClick: () => void;
}) {
  const icon = costIcon(game.cost);
  const stop = !guest && !busy && blocked ? blocked : null;
  return (
    <button
      data-nj-skin="none"
      type="button"
      className={`${styles.playBtn} ${styles[`btn_${game.tone}`]}${busy ? ` ${styles.playBtnBusy}` : ""}`}
      disabled={disabled || busy || Boolean(stop)}
      aria-busy={busy || undefined}
      onClick={onClick}
    >
      <strong>{guest ? "SE CONNECTER" : busy ? "UN INSTANT…" : label}</strong>
      {!guest && (
        <small className={styles.costTag}>
          {stop ? (
            <>
              {icon && <Image src={icon} alt="" width={16} height={16} />}
              {stop}
            </>
          ) : free > 0 ? (
            <>Gratuit{free > 1 ? ` · ${free} restants` : ""}</>
          ) : (
            <>
              {icon && <Image src={icon} alt="" width={16} height={16} />}
              {costLabel(game.cost)}
            </>
          )}
        </small>
      )}
    </button>
  );
}

/** Chrono : la barre se vide d'elle-même (animation sur le compositeur), sans rendu React par image.
 *  Changer `endsAt` (pénalité, reprise) relance la barre depuis le temps restant. */
export function TimerBar({ endsAt, durationMs, low }: { endsAt: number; durationMs: number; low?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== "function") return;
    const remaining = Math.max(0, endsAt - Date.now());
    const from = Math.max(0, Math.min(1, remaining / durationMs));
    const animation = el.animate([{ transform: `scaleX(${from})` }, { transform: "scaleX(0)" }], { duration: Math.max(1, remaining), easing: "linear", fill: "forwards" });
    return () => animation.cancel();
  }, [endsAt, durationMs]);
  return (
    <div className={`${styles.timerBar}${low ? ` ${styles.timerLow}` : ""}`} aria-hidden="true">
      <span ref={ref} />
    </div>
  );
}

/** Minuteries liées au jeu affiché : quitter le jeu les annule toutes (plus de lot qui
 *  s'affiche dans un autre jeu). `sleep` ne se résout jamais si le jeu a été quitté. */
export function useLater() {
  const timers = useRef<Set<number>>(new Set());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    return () => {
      alive.current = false;
      pending.forEach((id) => window.clearTimeout(id));
      pending.clear();
    };
  }, []);
  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      if (alive.current) fn();
    }, ms);
    timers.current.add(id);
    return id;
  }, []);
  const sleep = useCallback((ms: number) => new Promise<void>((resolve) => { later(resolve, ms); }), [later]);
  return { later, sleep, alive };
}

/** Compteur qui monte en douceur vers sa cible (gains) et descend d'un coup (dépenses). */
export function useCountUp(target: number, durationMs = 700): number {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);
  useEffect(() => {
    const from = shownRef.current;
    if (target <= from || typeof requestAnimationFrame !== "function") {
      shownRef.current = target;
      setShown(target);
      return;
    }
    const t0 = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / durationMs);
      const value = Math.round(from + (target - from) * (1 - (1 - u) ** 3));
      shownRef.current = value;
      setShown(value);
      if (u < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      shownRef.current = target;
    };
  }, [target, durationMs]);
  return shown;
}

export interface BannerState {
  id: number;
  reward: Reward;
  title: string;
  note?: string;
  /** Gros lot ou record : bandeau doré plus marqué. */
  big?: boolean;
}

/** Bandeau de gain : s'affiche sous l'en-tête, ne bloque rien, se referme seul. */
export function RewardBanner({ banner, onClose }: { banner: BannerState | null; onClose: () => void }) {
  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(onClose, banner.big ? 4_600 : 3_800);
    return () => window.clearTimeout(id);
  }, [banner, onClose]);
  if (!banner) return null;
  const { reward } = banner;
  const stored = reward.type !== "nkap" && reward.type !== "cauris";
  return (
    <div className={styles.bannerSlot} role="status" aria-live="polite">
      <button key={banner.id} data-nj-skin="none" type="button" className={`${styles.banner}${banner.big ? ` ${styles.bannerBig}` : ""}`} onClick={onClose} aria-label={`Gagné : ${rewardLabel(reward)}. Fermer`}>
        <span className={styles.bannerOrb}><Image src={rewardIconSrc(reward)} alt="" width={40} height={40} /></span>
        <span className={styles.bannerCopy}>
          <small>{banner.title} · {banner.big ? "Gros lot !" : "Gagné !"}</small>
          <strong>{rewardLabel(reward)}</strong>
          <em>{banner.note ?? (stored ? "Ajouté à Ma collection" : "Ajouté à ton portefeuille")}</em>
        </span>
        <span className={styles.bannerClose} aria-hidden="true">×</span>
      </button>
    </div>
  );
}

export function OddsModal({ game, open, onClose }: { game: MiniGameDef; open: boolean; onClose: () => void }) {
  const rows = miniGameOdds(game.id);
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  const plays = game.freePerDay > 0 ? `${game.freePerDay} partie${game.freePerDay > 1 ? "s" : ""} gratuite${game.freePerDay > 1 ? "s" : ""} par jour` : "Pas de partie gratuite";
  return (
    <GameModal open={open} onClose={onClose} size="sm" kicker="Lots & chances" title={game.title} tone="gold">
      <ul className={styles.oddsList}>
        {rows.map((row) => (
          <li key={row.label}>
            <span>{row.label}</span>
            {total > 0 && row.weight > 0 && <b>{((row.weight / total) * 100).toFixed(row.weight / total < 0.1 ? 1 : 0)} %</b>}
          </li>
        ))}
      </ul>
      <p className={styles.oddsNote}>
        {plays}
        {game.cost.type !== "free" ? `, puis ${costLabel(game.cost)} la partie.` : "."}{" "}
        {game.kind === "skill"
          ? "Ton gain dépend de ton score ; le serveur le vérifie et le plafonne. Quitter en pleine partie encaisse le score atteint."
          : "Le résultat est tiré par le serveur."}
      </p>
    </GameModal>
  );
}
