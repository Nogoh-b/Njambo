"use client";

/* Tam-tam du griot : le griot frappe un rythme sur 4 tambours, tu le rejoues.
   À chaque manche réussie, le rythme s'allonge d'un coup (et accélère un peu).
   Un coup de travers, ou 7 s sans frapper, termine la partie. Le score est le
   nombre de rythmes rejoués ; le serveur le borne au temps réellement écoulé.
   Sons synthétisés à la volée (lib/audio/minigameSynth.ts) : réponse immédiate. */

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MINI_GAMES_BY_ID, TAMTAM_DRUMS, TAMTAM_MAX_LEVEL, tamtamReward } from "@/domain";
import { playDrum, warmUpDrums } from "@/lib/audio/minigameSynth";
import { goodFeedback, loseFeedback } from "../feedback";
import { GameStage, PlayButton, useLater } from "../MiniGameKit";
import { recordNote, useMiniGameRecord, useSkillSession, type MiniGameProps } from "../useMiniGames";
import styles from "../MiniGames.module.css";

const game = MINI_GAMES_BY_ID.tamtam;
const DRUM_NAMES = ["grave", "médium", "aigu", "très aigu"];
const IDLE_LIMIT_MS = 7_000;
const BETWEEN_ROUNDS_MS = 650;

type Phase = "idle" | "listen" | "play" | "over";

const randomDrum = () => Math.floor(Math.random() * TAMTAM_DRUMS);
/** Écart entre deux coups du griot : il accélère avec les manches. */
const beatInterval = (level: number) => Math.max(330, 600 - level * 20);

export function TamTamGame(props: MiniGameProps) {
  const { mg, onOdds } = props;
  const { free, left, blocked } = mg.status("tamtam");
  const skill = useSkillSession(props, "tamtam");
  const record = useMiniGameRecord("tamtam");
  const { later } = useLater();
  const [phase, setPhase] = useState<Phase>("idle");
  const [sequence, setSequence] = useState<number[]>([]);
  const [step, setStep] = useState(0);
  const [level, setLevel] = useState(0);
  const [lit, setLit] = useState<{ drum: number; id: number } | null>(null);
  const [wrong, setWrong] = useState<number | null>(null);
  const [endReason, setEndReason] = useState<string | null>(null);
  const idleTimer = useRef<number | null>(null);
  const levelRef = useRef(0);
  const finishRef = useRef(skill.finish);
  finishRef.current = skill.finish;
  const recordRef = useRef(record.submit);
  recordRef.current = record.submit;

  const clearIdle = () => {
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    idleTimer.current = null;
  };
  useEffect(() => clearIdle, []);

  const flash = (drum: number, ms: number) => {
    const id = Date.now() + drum;
    setLit({ drum, id });
    later(() => setLit((current) => (current?.id === id ? null : current)), ms);
  };

  const end = (reason: string) => {
    clearIdle();
    setPhase("over");
    setEndReason(reason);
    const reached = levelRef.current;
    const isRecord = recordRef.current(reached);
    void finishRef.current(reached, 0, () => (isRecord ? recordNote(`${reached} rythme${reached > 1 ? "s" : ""} !`) : undefined));
  };

  const armIdle = () => {
    clearIdle();
    idleTimer.current = window.setTimeout(() => {
      loseFeedback();
      end("Trop tard ! Le griot attendait ton coup.");
    }, IDLE_LIMIT_MS);
  };

  /** Le griot joue le rythme, puis c'est au joueur. */
  const listen = (seq: number[], currentLevel: number) => {
    setPhase("listen");
    setStep(0);
    const interval = beatInterval(currentLevel);
    seq.forEach((drum, k) => {
      later(() => {
        playDrum(drum, k === 0 ? 1.15 : 1);
        flash(drum, Math.round(interval * 0.6));
      }, 260 + k * interval);
    });
    later(() => {
      setPhase("play");
      armIdle();
    }, 260 + seq.length * interval);
  };

  const start = async () => {
    warmUpDrums();
    setEndReason(null);
    setWrong(null);
    setLevel(0);
    levelRef.current = 0;
    if (await skill.start()) {
      const first = [randomDrum()];
      setSequence(first);
      listen(first, 0);
    }
  };

  const hit = (drum: number) => {
    if (phase !== "play") return;
    playDrum(drum);
    flash(drum, 160);
    if (drum !== sequence[step]) {
      loseFeedback();
      setWrong(drum);
      end(`Raté : le griot attendait le tambour ${DRUM_NAMES[sequence[step]]}.`);
      return;
    }
    const nextStep = step + 1;
    if (nextStep < sequence.length) {
      setStep(nextStep);
      armIdle();
      return;
    }
    // Rythme complet rejoué.
    clearIdle();
    // Rythme rejoué : une note qui monte d'un cran à chaque manche.
    goodFeedback(Math.round((levelRef.current + 1) * 1.5));
    const reached = levelRef.current + 1;
    levelRef.current = reached;
    skill.progress.current = { score: reached, timeLeftMs: 0 };
    setLevel(reached);
    setStep(nextStep);
    if (reached >= TAMTAM_MAX_LEVEL) {
      end("Le griot s’incline : rythme parfait jusqu’au bout !");
      return;
    }
    const longer = [...sequence, randomDrum()];
    setSequence(longer);
    setPhase("listen");
    later(() => listen(longer, reached), BETWEEN_ROUNDS_MS);
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, drum: number) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      hit(drum);
    }
  };

  const preview = (tamtamReward(level) as { amount: number }).amount;
  const idleHint = left < 1
    ? "Plus de partie aujourd’hui, reviens demain !"
    : record.best !== null
      ? `Écoute, puis rejoue le rythme · ton record : ${record.best}`
      : "Écoute le griot, puis rejoue son rythme sur les tambours";
  const hint = skill.finishing
    ? endReason ?? "Le griot compte tes rythmes…"
    : phase === "listen"
      ? `Écoute le griot… · rythme ${level + 1} (${sequence.length} coup${sequence.length > 1 ? "s" : ""})`
      : phase === "play"
        ? `À toi ! ${step}/${sequence.length} · ${level} rythme${level > 1 ? "s" : ""} · ${preview} Nkap`
        : phase === "over" && endReason
          ? `${endReason}${left < 1 ? " Plus de partie aujourd’hui." : ""}`
          : idleHint;

  const inGame = skill.running || phase === "listen" || phase === "play";

  return (
    <GameStage
      game={game}
      onOdds={onOdds}
      hint={hint}
      footer={inGame ? (
        <div className={styles.tamtamProgress} aria-hidden="true">
          {sequence.map((_, k) => (
            <i key={k} className={phase === "play" && k < step ? styles.tamtamBeatDone : phase === "listen" ? styles.tamtamBeatListen : ""} />
          ))}
        </div>
      ) : (
        <PlayButton game={game} free={free} guest={mg.guest} blocked={blocked} busy={skill.busy} disabled={!mg.guest && left < 1} label={phase === "over" ? "REJOUER" : "ÉCOUTER LE GRIOT"} onClick={() => void start()} />
      )}
    >
      <div className={`${styles.tamtamBoard}${phase === "listen" ? ` ${styles.tamtamListening}` : ""}`}>
        {Array.from({ length: TAMTAM_DRUMS }, (_, drum) => (
          <button
            key={drum}
            data-nj-skin="none"
            type="button"
            className={`${styles.drum} ${styles[`drum${drum}`]}${lit?.drum === drum ? ` ${styles.drumLit}` : ""}${wrong === drum ? ` ${styles.drumWrong}` : ""}`}
            disabled={phase !== "play"}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              hit(drum);
            }}
            onKeyDown={(e) => onKey(e, drum)}
            aria-label={`Tambour ${DRUM_NAMES[drum]}`}
          >
            <span className={styles.drumSkin} key={lit?.drum === drum ? lit.id : "rest"} />
            {lit?.drum === drum && <span key={`ripple-${lit.id}`} className={styles.drumRipple} aria-hidden="true" />}
          </button>
        ))}
        {inGame && <b key={level} className={`${styles.tamtamLevel}${level > 0 ? ` ${styles.tamtamLevelUp}` : ""}`} aria-label={`${level} rythmes rejoués`}>{level}</b>}
      </div>
    </GameStage>
  );
}
