"use client";

/* Plus haut ou plus bas : avec les cartes Njambo (3 à 10). Chaque bonne
   réponse fait monter le gain (×1,2 → ×5) ; on peut encaisser à tout moment.
   Une égalité perd. La carte suivante est tirée par le serveur.

   Réactivité : la carte suivante « frémit » dès l'appui (avant la réponse du
   serveur), chaque bouton affiche sa chance de gagner, et la carte qui a fait
   perdre reste visible jusqu'à la partie suivante.
   Son : chaque marche de l'échelle franchie sonne un cran plus haut. */

import { useEffect, useRef, useState } from "react";
import { PlayCard } from "@/components/cards/PlayCard";
import { GAME_CONFIG } from "@/config/gameConfig";
import { HILO_MAX_STEPS, HILO_MULTIPLIERS, HILO_RANK_MAX, HILO_RANK_MIN, MINI_GAMES_BY_ID, hiloPayout, hiloWinChance, type HiLoGuess } from "@/domain";
import type { Card } from "@/types/game";
import { goodFeedback, loseFeedback, revealFeedback, tapFeedback, throwFeedback, tickFeedback } from "../feedback";
import { GameStage, PlayButton, useLater } from "../MiniGameKit";
import { miniGameError, type MiniGameProps } from "../useMiniGames";
import styles from "../MiniGames.module.css";

const game = MINI_GAMES_BY_ID.hilo;

function cardOf(value: number, draw: number): Card {
  const suit = GAME_CONFIG.suits[(value + draw) % GAME_CONFIG.suits.length];
  return { rank: String(value), value, suit: suit.s, color: suit.color, id: `hilo-${draw}-${value}` };
}

const mult = (m: number) => `×${String(m).replace(".", ",")}`;

interface Round { sessionId: string; stake: number; wins: number; current: number; draw: number }
interface Reveal { value: number; won: boolean; draw: number }

export function HiLoGame({ mg, onReward, onError, onAuth, onOdds }: MiniGameProps) {
  const { free, blocked } = mg.status("hilo");
  const { later, sleep } = useLater();
  const [round, setRound] = useState<Round | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<HiLoGuess | null>(null);
  const [flash, setFlash] = useState<Reveal | null>(null);
  /** Fin de partie perdue : la carte visible et celle qui a fait perdre restent affichées. */
  const [lost, setLost] = useState<{ current: number; draw: number; next: Reveal } | null>(null);

  /** Parties terminées ici : un instantané du serveur en retard ne doit pas les « reprendre ». */
  const ended = useRef(new Set<string>());

  /* Reprise d'une partie en cours (application fermée en plein milieu). */
  useEffect(() => {
    const s = mg.session;
    if (!round && !busy && s?.game === "hilo" && typeof s.current === "number" && !ended.current.has(s.sessionId)) {
      setRound({ sessionId: s.sessionId, stake: s.stake ?? 0, wins: s.wins ?? 0, current: s.current, draw: (s.wins ?? 0) + 1 });
    }
  }, [mg.session, round, busy]);

  const start = async () => {
    if (mg.guest) return onAuth();
    throwFeedback();
    setBusy(true);
    setLost(null);
    setFlash(null);
    try {
      const { session } = await mg.api.startHiLo();
      setRound({ sessionId: session.sessionId, stake: session.stake ?? 0, wins: session.wins ?? 0, current: session.current ?? HILO_RANK_MIN, draw: (session.wins ?? 0) + 1 });
    } catch (cause) {
      onError(miniGameError(cause));
    } finally {
      setBusy(false);
    }
  };

  const guess = async (g: HiLoGuess) => {
    if (!round || busy) return;
    tapFeedback();
    setBusy(true);
    setPending(g);
    try {
      const res = await mg.api.guessHiLo(round.sessionId, g);
      setPending(null);
      const reveal = { value: res.next, won: res.won, draw: round.draw };
      setFlash(reveal);
      revealFeedback();
      if (res.won) {
        goodFeedback(res.wins * 2);
        // La marche atteinte s'allume avec un cliquetis un cran plus haut.
        later(() => tickFeedback(res.wins * 2), 160);
      } else {
        loseFeedback();
      }
      // Laisser le temps de voir la carte se retourner.
      await sleep(res.won && !res.finished ? 620 : 750);
      if (res.finished) ended.current.add(round.sessionId);
      if (!res.won) {
        setLost({ current: round.current, draw: round.draw - 1, next: reveal });
        setRound(null);
      } else if (res.finished) {
        setRound(null);
        if (res.reward) onReward(res.reward);
      } else {
        setRound({ ...round, wins: res.wins, current: res.next, draw: round.draw + 1 });
      }
      setFlash(null);
    } catch (cause) {
      setPending(null);
      onError(miniGameError(cause));
    } finally {
      setBusy(false);
    }
  };

  const cashOut = async () => {
    if (!round || busy) return;
    tapFeedback();
    setBusy(true);
    try {
      const res = await mg.api.cashOutHiLo(round.sessionId);
      ended.current.add(round.sessionId);
      setRound(null);
      onReward(res.reward);
    } catch (cause) {
      onError(miniGameError(cause));
    } finally {
      setBusy(false);
    }
  };

  const wins = round?.wins ?? 0;
  const payout = round ? hiloPayout(round.stake, wins) : 0;
  const nextPayout = round && wins < HILO_MAX_STEPS ? hiloPayout(round.stake, wins + 1) : 0;
  const up = round ? hiloWinChance(round.current, "higher") : 0;
  const down = round ? hiloWinChance(round.current, "lower") : 0;

  const hint = lost
    ? `Raté : ${lost.next.value} après ${lost.current}. La mise est perdue.`
    : round
      ? wins > 0
        ? `En poche : ${payout} Nkap · prochaine marche ${mult(HILO_MULTIPLIERS[wins + 1] ?? HILO_MULTIPLIERS[HILO_MAX_STEPS])} = ${nextPayout} Nkap`
        : "La suivante sera-t-elle plus haute ou plus basse ? Une égalité perd."
      : "Mise 100 Nkap et grimpe l’échelle jusqu’à ×5.";

  const leftCard = round ? cardOf(round.current, round.draw - 1) : lost ? cardOf(lost.current, lost.draw) : null;
  const shownNext = flash ?? lost?.next ?? null;

  return (
    <GameStage
      game={game}
      onOdds={onOdds}
      hint={hint}
      footer={round ? (
        <div className={styles.hiloActions}>
          <button data-nj-skin="none" type="button" className={`${styles.hiloBtn} ${styles.hiloUp}${pending === "higher" ? ` ${styles.hiloBtnPending}` : ""}`} disabled={busy || round.current >= HILO_RANK_MAX} onClick={() => void guess("higher")}>
            <span>▲ Plus haut</span>
            <small>{up} % de chances</small>
          </button>
          <button data-nj-skin="none" type="button" className={`${styles.hiloBtn} ${styles.hiloDown}${pending === "lower" ? ` ${styles.hiloBtnPending}` : ""}`} disabled={busy || round.current <= HILO_RANK_MIN} onClick={() => void guess("lower")}>
            <span>▼ Plus bas</span>
            <small>{down} % de chances</small>
          </button>
          <button data-nj-skin="none" type="button" className={styles.cashBtn} disabled={busy || wins < 1} onClick={() => void cashOut()}>
            {wins < 1 ? "Encaisser après 1 bonne réponse" : `Encaisser ${payout} Nkap`}
          </button>
        </div>
      ) : (
        <PlayButton game={game} free={free} guest={mg.guest} blocked={blocked} busy={busy} label={lost ? "REJOUER" : "MISER ET JOUER"} onClick={() => void start()} />
      )}
    >
      <div className={styles.hiloBoard}>
        <ol className={styles.hiloLadder} aria-label="Échelle des gains">
          {HILO_MULTIPLIERS.slice(1).map((m, i) => (
            <li key={m} className={`${i + 1 <= wins ? styles.ladderDone : ""}${i + 1 === wins && round ? ` ${styles.ladderJust}` : ""}${i + 1 === wins + 1 && round ? ` ${styles.ladderNext}` : ""}`}>
              {mult(m)}
            </li>
          )).reverse()}
        </ol>
        <div className={styles.hiloCards}>
          <div className={styles.hiloSlot}>
            {leftCard ? <PlayCard card={leftCard} w={92} /> : <PlayCard hidden w={92} />}
            <small>Carte visible</small>
          </div>
          <div
            key={shownNext ? `r-${shownNext.draw}-${shownNext.value}` : "hidden"}
            className={`${styles.hiloSlot}${shownNext ? ` ${styles.hiloFlip}` : ""}${shownNext && !shownNext.won ? ` ${styles.hiloLost}` : ""}${pending ? ` ${styles.hiloPending}` : ""}`}
          >
            {shownNext ? <PlayCard card={cardOf(shownNext.value, shownNext.draw)} w={92} glow={shownNext.won} /> : <PlayCard hidden w={92} />}
            <small>{lost ? "Perdu" : wins >= HILO_MAX_STEPS ? "" : "Suivante"}</small>
          </div>
        </div>
      </div>
    </GameStage>
  );
}
