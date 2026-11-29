"use client";

/* Paires du marché : 12 cartes (6 paires d'objets du marché), 25 secondes.
   La partie est comptée par le serveur dès le départ ; le gain dépend des
   paires trouvées et du temps restant, plafonné côté serveur.

   Réactivité : les cartes se retournent dès que le doigt touche l'écran
   (pointerdown), un 3e appui referme aussitôt une paire ratée au lieu d'être
   ignoré, et le chrono se vide sans rendu React à chaque image.
   Son : chaque paire trouvée d'affilée sonne un cran plus haut ; tic-tac des
   3 dernières secondes. */

import Image from "@/components/ui/GameImage";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { MEMORY_DURATION_MS, MEMORY_PAIRS, MINI_GAMES_BY_ID, memoryReward } from "@/domain";
import { goodFeedback, missFeedback, tapFeedback, throwFeedback, useCountdownTicks } from "../feedback";
import { GameStage, PlayButton, TimerBar, useLater } from "../MiniGameKit";
import { recordNote, useMiniGameRecord, useSkillSession, type MiniGameProps } from "../useMiniGames";
import styles from "../MiniGames.module.css";
import { sysAsset } from "@/lib/assetPack";

const game = MINI_GAMES_BY_ID.memory;
const SYMBOLS = [
  "/assets/njambo/economy/nkap-stack-64.webp",
  "/assets/njambo/economy/cauris-pouch-64.webp",
  "/assets/njambo/economy/energy-flask-64.webp",
  "/assets/njambo/tickets/ticket-bronze-64.webp",
  "/assets/njambo/books/book-normal-64.webp",
  "/assets/njambo/economy/cauri-64.webp",
];
const MISMATCH_MS = 650;

function shuffled(): number[] {
  const deck = [...SYMBOLS.keys(), ...SYMBOLS.keys()];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function MemoryGame(props: MiniGameProps) {
  const { mg, onOdds } = props;
  const { free, left, blocked } = mg.status("memory");
  const skill = useSkillSession(props, "memory");
  const record = useMiniGameRecord("memory");
  const { later } = useLater();
  const [deck, setDeck] = useState<number[]>(() => shuffled());
  const [open, setOpen] = useState<number[]>([]);
  const [found, setFound] = useState<Set<number>>(new Set());
  const [endsAt, setEndsAt] = useState(0);
  const [now, setNow] = useState(0);
  const [miss, setMiss] = useState<number[]>([]);
  const mismatchTimer = useRef<number | null>(null);
  const combo = useRef(0);
  const [deal, setDeal] = useState(0);

  const running = skill.running && !skill.finishing;
  const timeLeft = skill.running ? Math.max(0, endsAt - now) : MEMORY_DURATION_MS;
  const pairs = found.size;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    skill.progress.current = { score: pairs, timeLeftMs: timeLeft };
  }, [pairs, timeLeft, skill.progress]);

  useCountdownTicks(endsAt, running && pairs < MEMORY_PAIRS);

  useEffect(() => {
    if (!running) return;
    if (pairs === MEMORY_PAIRS) {
      const msLeft = Math.max(0, endsAt - Date.now());
      const isRecord = record.submit(Math.ceil(msLeft / 1000));
      void skill.finish(pairs, msLeft, () => (isRecord ? recordNote(`${Math.ceil(msLeft / 1000)} s d’avance !`) : undefined));
    } else if (timeLeft <= 0) {
      void skill.finish(pairs, 0);
    }
  }, [running, timeLeft, pairs, endsAt, record, skill]);

  const start = async () => {
    tapFeedback();
    setDeck(shuffled());
    setOpen([]);
    setMiss([]);
    setFound(new Set());
    combo.current = 0;
    if (await skill.start()) {
      throwFeedback();
      setDeal((d) => d + 1);
      const t = Date.now();
      setNow(t);
      setEndsAt(t + MEMORY_DURATION_MS);
    }
  };

  const closeMismatch = () => {
    if (mismatchTimer.current !== null) window.clearTimeout(mismatchTimer.current);
    mismatchTimer.current = null;
    setMiss([]);
    setOpen([]);
  };

  const flip = (index: number) => {
    if (!running || found.has(deck[index])) return;
    let current = open;
    // Paire ratée encore visible : le 3e appui la referme et retourne la nouvelle carte tout de suite.
    if (current.length === 2) {
      closeMismatch();
      current = [];
    }
    if (current.includes(index)) return;
    tapFeedback();
    const next = [...current, index];
    setOpen(next);
    if (next.length < 2) return;
    const [a, b] = next;
    if (deck[a] === deck[b]) {
      // Paire trouvée : elle reste retournée (état « trouvée »), on peut enchaîner aussitôt.
      goodFeedback(combo.current * 2);
      combo.current += 1;
      setFound((f) => new Set(f).add(deck[a]));
      setOpen([]);
    } else {
      combo.current = 0;
      missFeedback();
      setMiss(next);
      mismatchTimer.current = later(closeMismatch, MISMATCH_MS);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      flip(index);
    }
  };

  const preview = memoryReward(pairs, timeLeft).type === "nkap" ? (memoryReward(pairs, timeLeft) as { amount: number }).amount : 0;
  const idleHint = left < 1
    ? "Plus de partie aujourd’hui, reviens demain !"
    : record.best !== null
      ? `Retrouve les 6 paires · ton record : ${record.best} s d’avance`
      : "Retrouve les 6 paires avant la fin du temps";

  return (
    <GameStage
      game={game}
      onOdds={onOdds}
      hint={skill.finishing ? "On compte tes paires…" : running ? `${pairs}/${MEMORY_PAIRS} paires · ${Math.ceil(timeLeft / 1000)} s · ${preview} Nkap` : idleHint}
      footer={skill.running ? (
        <TimerBar endsAt={endsAt} durationMs={MEMORY_DURATION_MS} low={timeLeft <= 5_000} />
      ) : (
        <PlayButton game={game} free={free} guest={mg.guest} blocked={blocked} busy={skill.busy} disabled={!mg.guest && left < 1} label="COMMENCER" onClick={() => void start()} />
      )}
    >
      <div className={styles.memoryGrid}>
        {deck.map((symbol, i) => {
          const isFound = found.has(symbol);
          const shown = open.includes(i) || isFound;
          return (
            <button
              key={`${deal}-${i}`}
              data-nj-skin="none"
              type="button"
              style={{ "--i": i } as CSSProperties}
              className={`${styles.memoryCard}${deal > 0 ? ` ${styles.memoryDeal}` : ""}${shown ? ` ${styles.memoryShown}` : ""}${isFound ? ` ${styles.memoryFound}` : ""}${miss.includes(i) ? ` ${styles.memoryMiss}` : ""}`}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                flip(i);
              }}
              onKeyDown={(e) => onKey(e, i)}
              disabled={!running}
              aria-label={shown ? "Carte retournée" : "Carte cachée"}
            >
              <span className={styles.memoryInner}>
                <span className={styles.memoryBack} />
                <span className={styles.memoryFront}><Image src={sysAsset(SYMBOLS[symbol])} alt="" width={40} height={40} /></span>
              </span>
            </button>
          );
        })}
      </div>
    </GameStage>
  );
}
