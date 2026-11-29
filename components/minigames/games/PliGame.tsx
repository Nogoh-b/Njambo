"use client";

/* Pli éclair : une carte est demandée au centre ; dans ta main de 4 cartes, une
   seule remporte le pli (même couleur ET plus forte : la règle du Njambo).
   Tape-la le plus vite possible pendant 20 s. Mauvaise carte : −2 s au chrono
   et la bonne carte s'allume pour apprendre. Gratuit, gain plafonné par le
   serveur (qui borne aussi le nombre de plis au temps réellement écoulé). */

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { PlayCard } from "@/components/cards/PlayCard";
import { GAME_CONFIG } from "@/config/gameConfig";
import { MINI_GAMES_BY_ID, PLI_DURATION_MS, PLI_PENALTY_MS, pliReward, pliRound, type PliCard, type PliRound } from "@/domain";
import { useViewport } from "@/hooks/useViewport";
import type { Card } from "@/types/game";
import { badFeedback, goodFeedback, tapFeedback, throwFeedback, useCountdownTicks } from "../feedback";
import { GameStage, PlayButton, TimerBar, useLater } from "../MiniGameKit";
import { recordNote, useMiniGameRecord, useSkillSession, type MiniGameProps } from "../useMiniGames";
import styles from "../MiniGames.module.css";

const game = MINI_GAMES_BY_ID.pli;
const GOOD_MS = 170;
const BAD_MS = 700;

/** Main d'exemple affichée avant de jouer : le 9♥ prend le 6♥, pas le 10♠. */
const DEMO: PliRound = {
  led: { suit: 1, value: 6 },
  hand: [{ suit: 0, value: 10 }, { suit: 1, value: 9 }, { suit: 1, value: 4 }, { suit: 2, value: 8 }],
  winner: 1,
};

function toCard(card: PliCard, key: string): Card {
  const suit = GAME_CONFIG.suits[card.suit % GAME_CONFIG.suits.length];
  return { rank: String(card.value), value: card.value, suit: suit.s, color: suit.color, id: `pli-${key}-${card.suit}-${card.value}` };
}

const label = (card: PliCard) => `${card.value}${GAME_CONFIG.suits[card.suit % GAME_CONFIG.suits.length].s}`;

export function PliGame(props: MiniGameProps) {
  const { mg, onOdds } = props;
  const { free, left, blocked } = mg.status("pli");
  const skill = useSkillSession(props, "pli");
  const record = useMiniGameRecord("pli");
  const { later } = useLater();
  const { w: vw, h: vh } = useViewport();
  const [round, setRound] = useState<PliRound>(DEMO);
  const [deal, setDeal] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [endsAt, setEndsAt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(PLI_DURATION_MS / 1000);
  const [feedback, setFeedback] = useState<{ kind: "good" | "bad"; index: number } | null>(null);
  const [lesson, setLesson] = useState<string | null>(null);
  const locked = useRef(false);
  const scoreRef = useRef(0);
  const finishRef = useRef(skill.finish);
  finishRef.current = skill.finish;
  const recordRef = useRef(record.submit);
  recordRef.current = record.submit;

  const playing = skill.running && !skill.finishing;
  const streakRef = useRef(0);
  useCountdownTicks(endsAt, playing);
  const handW = Math.round(Math.max(54, Math.min(84, (Math.min(vw, 760) - 72) / 4.3, (vh - 380) / 2.9)));
  const ledW = Math.round(handW * 1.1);

  /* Chrono : fin de manche à `endsAt` (avancé par les pénalités). */
  useEffect(() => {
    if (!playing || !endsAt) return;
    const tick = window.setInterval(() => setSecondsLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))), 200);
    const end = window.setTimeout(() => {
      locked.current = true;
      const tricks = scoreRef.current;
      const isRecord = recordRef.current(tricks);
      void finishRef.current(tricks, 0, () => (isRecord ? recordNote(`${tricks} plis !`) : undefined));
    }, Math.max(0, endsAt - Date.now()));
    setSecondsLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(end);
    };
  }, [playing, endsAt]);

  const nextRound = () => {
    setRound(pliRound());
    setDeal((d) => d + 1);
    setFeedback(null);
    locked.current = false;
  };

  const start = async () => {
    tapFeedback();
    setScore(0);
    setStreak(0);
    setLesson(null);
    setFeedback(null);
    scoreRef.current = 0;
    streakRef.current = 0;
    if (await skill.start()) {
      throwFeedback();
      locked.current = false;
      setEndsAt(Date.now() + PLI_DURATION_MS);
      nextRound();
    }
  };

  const play = (index: number) => {
    if (!playing || locked.current) return;
    locked.current = true;
    if (index === round.winner) {
      // Chaque pli d'une série sonne un cran plus haut.
      goodFeedback(Math.min(streakRef.current, 12));
      streakRef.current += 1;
      scoreRef.current += 1;
      skill.progress.current = { score: scoreRef.current, timeLeftMs: 0 };
      setScore(scoreRef.current);
      setStreak((s) => s + 1);
      setLesson(null);
      setFeedback({ kind: "good", index });
      later(nextRound, GOOD_MS);
    } else {
      badFeedback();
      streakRef.current = 0;
      setStreak(0);
      setFeedback({ kind: "bad", index });
      const right = round.hand[round.winner];
      const wrong = round.hand[index];
      setLesson(wrong.suit !== round.led.suit
        ? `${label(wrong)} n’est pas de la couleur demandée : il fallait ${label(right)}.`
        : `${label(wrong)} est trop faible : il fallait ${label(right)}.`);
      setEndsAt((t) => t - PLI_PENALTY_MS);
      later(nextRound, BAD_MS);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      play(index);
    }
  };

  const preview = (pliReward(score) as { amount: number }).amount;
  const idleHint = left < 1
    ? "Plus de partie aujourd’hui, reviens demain !"
    : record.best !== null
      ? `Même couleur ET plus forte = pli gagné · ton record : ${record.best} plis`
      : "Même couleur ET plus forte que la carte demandée = pli gagné";
  const hint = skill.finishing
    ? `On compte tes ${score} pli${score > 1 ? "s" : ""}…`
    : playing
      ? lesson ?? `${score} pli${score > 1 ? "s" : ""} · ${secondsLeft} s · ${preview} Nkap${streak >= 3 ? ` · série de ${streak} !` : ""}`
      : idleHint;

  return (
    <GameStage
      game={game}
      onOdds={onOdds}
      hint={hint}
      footer={skill.running ? (
        <TimerBar endsAt={endsAt || Date.now() + PLI_DURATION_MS} durationMs={PLI_DURATION_MS} low={secondsLeft <= 5} />
      ) : (
        <PlayButton game={game} free={free} guest={mg.guest} blocked={blocked} busy={skill.busy} disabled={!mg.guest && left < 1} label="DISTRIBUER" onClick={() => void start()} />
      )}
    >
      <div className={`${styles.pliBoard}${!skill.running ? ` ${styles.pliDemo}` : ""}`}>
        <div className={styles.pliLed}>
          <small>Carte demandée</small>
          <div key={`led-${deal}`} className={styles.pliLedCard}>
            <PlayCard card={toCard(round.led, `led-${deal}`)} w={ledW} />
          </div>
          {playing && <b key={score} className={`${styles.pliScore}${score > 0 ? ` ${styles.pliScorePop}` : ""}${streak >= 3 ? ` ${styles.pliHot}` : ""}`} aria-label={`${score} plis`}>{score}</b>}
        </div>
        <div className={styles.pliHand} role="group" aria-label="Ta main">
          {round.hand.map((card, i) => {
            const state = feedback?.index === i ? feedback.kind : feedback?.kind === "bad" && i === round.winner ? "answer" : null;
            return (
              <button
                key={`${deal}-${i}`}
                data-nj-skin="none"
                type="button"
                className={`${styles.pliCard}${state === "good" ? ` ${styles.pliGood}` : ""}${state === "bad" ? ` ${styles.pliBad}` : ""}${state === "answer" ? ` ${styles.pliAnswer}` : ""}`}
                style={{ animationDelay: `${i * 35}ms` }}
                disabled={!playing}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  play(i);
                }}
                onKeyDown={(e) => onKey(e, i)}
                aria-label={`Jouer ${label(card)}`}
              >
                <PlayCard card={toCard(card, `${deal}-${i}`)} w={handW} glow={!skill.running && i === round.winner} />
              </button>
            );
          })}
        </div>
      </div>
    </GameStage>
  );
}
