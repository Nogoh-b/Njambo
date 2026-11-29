"use client";

/* Roue des retrouvailles : la même roue que la boutique, jouable à tout moment.
   - Lancer OFFERT tous les 7 jours de connexion (spinLoyaltyWheel), comme avant ;
   - sinon, un tour pour WHEEL_SPIN_CAURIS cauris (playMiniGame « wheel »), 15 par jour.
   La roue part dès l'appui (léger élan arrière), tourne librement pendant que le
   serveur tire le lot, puis ralentit et s'arrête EXACTEMENT sur sa case ; l'aiguille
   bute sur chaque clou (cliquetis). Le gain s'affiche ensuite dans le bandeau commun
   et ses pièces s'envolent vers le portefeuille. */

import { useRef, useState } from "react";
import { FortuneWheel, type FortuneWheelHandle } from "@/components/shop/FortuneWheel";
import { MINI_GAMES_BY_ID, WHEEL_SPIN_CAURIS, type Reward } from "@/domain";
import { playGameSound } from "@/lib/audio/audioCatalogStore";
import { useMotionProfile } from "@/lib/motion";
import { rewardLabel } from "@/lib/shopVisuals";
import { throwFeedback } from "../feedback";
import { GameStage, PlayButton } from "../MiniGameKit";
import { miniGameError, type MiniGameProps } from "../useMiniGames";
import styles from "../MiniGames.module.css";

const game = MINI_GAMES_BY_ID.wheel;
const LOYALTY_DAYS = 7;

export function WheelGame({ mg, onReward, onError, onAuth, onOdds }: MiniGameProps) {
  const { free, blocked } = mg.status("wheel");
  const motion = useMotionProfile();
  const wheelRef = useRef<FortuneWheelHandle>(null);
  const lastTick = useRef(0);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Reward | null>(null);
  const spins = mg.guest ? 0 : mg.economy?.daily.availableSpins ?? 0;
  const loyalty = Math.max(0, Math.min(LOYALTY_DAYS, mg.economy?.daily.loyaltyPoints ?? 0));

  const spin = async (mode: "loyalty" | "paid") => {
    if (mg.guest) return onAuth();
    if (busy) return;
    setBusy(true);
    setLast(null);
    playGameSound("wheel_spin");
    throwFeedback();
    wheelRef.current?.start();
    let landed = false;
    try {
      const res = mode === "loyalty" ? await mg.api.spinLoyalty() : await mg.api.play("wheel");
      await wheelRef.current?.landOn(res.reward, 450);
      landed = true;
      setLast(res.reward);
      onReward(res.reward, mode === "loyalty" ? "Lancer offert pour ta fidélité" : undefined);
    } catch (cause) {
      if (!landed) wheelRef.current?.abort();
      onError(miniGameError(cause));
    } finally {
      setBusy(false);
    }
  };

  // Au plus un cliquet toutes les 55 ms : à pleine vitesse, ça crépite sans saturer.
  const tick = () => {
    const now = performance.now();
    if (now - lastTick.current < 55) return;
    lastTick.current = now;
    playGameSound("wheel_tick");
  };

  const hint = busy
    ? "La roue tourne…"
    : last
      ? `La roue s’arrête sur ${rewardLabel(last)} !`
      : spins > 0
        ? `Tu as ${spins} lancer${spins > 1 ? "s" : ""} offert${spins > 1 ? "s" : ""} · sinon ${WHEEL_SPIN_CAURIS} cauris le tour`
        : `${WHEEL_SPIN_CAURIS} cauris le tour · 1 lancer offert tous les 7 jours de connexion`;

  return (
    <GameStage
      game={game}
      onOdds={onOdds}
      hint={hint}
      footer={spins > 0 ? (
        <div className={styles.wheelActions}>
          <PlayButton game={game} free={spins} guest={mg.guest} busy={busy} label="LANCER OFFERT" onClick={() => void spin("loyalty")} />
          <button data-nj-skin="none" type="button" className={styles.wheelPaid} disabled={busy || Boolean(blocked)} onClick={() => void spin("paid")}>
            <strong>ou {WHEEL_SPIN_CAURIS} cauris</strong>
            <small>{blocked ?? "le tour"}</small>
          </button>
        </div>
      ) : (
        <PlayButton game={game} free={free} guest={mg.guest} blocked={blocked} busy={busy} label="TOURNER LA ROUE" onClick={() => void spin("paid")} />
      )}
    >
      <div className={styles.wheelStage}>
        <FortuneWheel ref={wheelRef} animated={motion.enabled} ready={!mg.guest && !busy && (spins > 0 || !blocked)} onTick={tick} />
        <div className={styles.wheelLoyalty} aria-label={`Fidélité : ${loyalty} jour${loyalty > 1 ? "s" : ""} sur ${LOYALTY_DAYS}`}>
          {Array.from({ length: LOYALTY_DAYS }, (_, d) => (
            <i key={d} className={`${d < loyalty ? styles.loyaltyOn : ""}${d === LOYALTY_DAYS - 1 ? ` ${styles.loyaltyGift}` : ""}`}>{d === LOYALTY_DAYS - 1 ? "★" : d + 1}</i>
          ))}
          <small>7 connexions = 1 lancer offert</small>
        </div>
      </div>
    </GameStage>
  );
}
