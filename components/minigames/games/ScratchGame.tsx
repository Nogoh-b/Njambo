"use client";

/* Ticket à gratter : 6 cases recouvertes d'une pellicule dorée que l'on gratte
   au doigt (canvas). Trois symboles identiques = le lot de ce symbole.

   Réactivité : la part grattée est suivie sur une grille grossière à partir des
   points du doigt (aucune relecture des pixels du canvas, qui bloquait le
   GPU des téléphones), le cadre du canvas est mesuré une fois par geste, et les
   points intermédiaires du doigt (getCoalescedEvents) rendent le trait continu.
   Son : grain de grattage synthétisé dont la force suit la vitesse du doigt ;
   à la révélation, les trois cases gagnantes s'allument l'une après l'autre. */

import Image from "@/components/ui/GameImage";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { MINI_GAMES_BY_ID, type InstantScript, type Reward } from "@/domain";
import { rewardIconSrc } from "@/lib/shopVisuals";
import { goodFeedback, revealFeedback, tapFeedback, throwFeedback } from "../feedback";
import { playScratchGrain } from "@/lib/audio/minigameSynth";
import { GameStage, PlayButton, useLater } from "../MiniGameKit";
import { miniGameError, type MiniGameProps } from "../useMiniGames";
import styles from "../MiniGames.module.css";

const game = MINI_GAMES_BY_ID.scratch;
const REVEAL_AT = 0.55; // part grattée à partir de laquelle tout se dévoile
const BRUSH = 34; // épaisseur du trait (px CSS)
const COLS = 18;
const ROWS = 12;

function shortLabel(reward: Reward): [string, string] {
  if (reward.type === "nkap") return [String(reward.amount), "Nkap"];
  if (reward.type === "cauris") return [String(reward.amount), "cauris"];
  if (reward.type === "energy_pass") return ["1 h", "Énergie"];
  if (reward.type === "ticket") return ["Ticket", "Bronze"];
  return ["Livre", "Normal"];
}

export function ScratchGame({ mg, onReward, onError, onAuth, onOdds }: MiniGameProps) {
  const { free, blocked } = mg.status("scratch");
  const { later } = useLater();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ reward: Reward; script: Extract<InstantScript, { game: "scratch" }> } | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [paid, setPaid] = useState(false); // lot dévoilé : on peut reprendre un ticket
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const scratching = useRef(false);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const rect = useRef<DOMRect | null>(null);
  const cleared = useRef<Uint8Array>(new Uint8Array(COLS * ROWS));
  const clearedCount = useRef(0);
  const lastGrain = useRef(0);
  const done = useRef(false); // garde : plusieurs mouvements peuvent franchir le seuil avant le rendu

  /* Pellicule dorée avec motif, redessinée à chaque nouveau ticket. */
  const paintFoil = useCallback(() => {
    const canvas = canvasRef.current;
    const grid = gridRef.current;
    if (!canvas || !grid) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const { width, height } = grid.getBoundingClientRect();
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.globalCompositeOperation = "source-over";
    ctx.scale(ratio, ratio);
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "#f6dc8a");
    gradient.addColorStop(0.5, "#c8922c");
    gradient.addColorStop(1, "#f0cf72");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "rgba(90, 52, 8, 0.22)";
    for (let y = 8; y < height; y += 16) {
      for (let x = (y / 16) % 2 ? 8 : 0; x < width; x += 16) {
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = "rgba(60, 32, 4, 0.55)";
    ctx.font = "900 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("GRATTE ICI", width / 2, height / 2 + 4);
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = BRUSH;
    cleared.current = new Uint8Array(COLS * ROWS);
    clearedCount.current = 0;
  }, []);

  useEffect(() => {
    if (result && !revealed) paintFoil();
  }, [result, revealed, paintFoil]);

  const finish = useCallback(() => {
    if (!result || revealed || done.current) return;
    done.current = true;
    scratching.current = false;
    setRevealed(true);
    revealFeedback();
    for (let k = 0; k < 3; k++) later(() => goodFeedback(k * 2), 240 + k * 160);
    const reward = result.reward;
    later(() => {
      setPaid(true);
      onReward(reward);
    }, 1_100);
  }, [later, onReward, result, revealed]);

  /** Marque les cases de la grille grossière couvertes par le pinceau autour de (x, y). */
  const markAround = (x: number, y: number, width: number, height: number) => {
    const cw = width / COLS;
    const ch = height / ROWS;
    const r = BRUSH / 2;
    const c0 = Math.max(0, Math.floor((x - r) / cw));
    const c1 = Math.min(COLS - 1, Math.floor((x + r) / cw));
    const r0 = Math.max(0, Math.floor((y - r) / ch));
    const r1 = Math.min(ROWS - 1, Math.floor((y + r) / ch));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const i = row * COLS + col;
        if (cleared.current[i]) continue;
        const dx = (col + 0.5) * cw - x;
        const dy = (row + 0.5) * ch - y;
        if (dx * dx + dy * dy <= r * r) {
          cleared.current[i] = 1;
          clearedCount.current += 1;
        }
      }
    }
  };

  const scratchTo = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const box = rect.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !box) return;
    const x = clientX - box.left;
    const y = clientY - box.top;
    const from = lastPoint.current ?? { x, y };
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(x + 0.01, y);
    ctx.stroke();
    const distance = Math.hypot(x - from.x, y - from.y);
    // Grain de grattage, au plus toutes les 45 ms, plus fort quand le doigt va vite.
    const now = performance.now();
    if (now - lastGrain.current > 45 && distance > 1.5) {
      lastGrain.current = now;
      playScratchGrain(Math.min(1, distance / 24));
    }
    const steps = Math.max(1, Math.ceil(distance / (BRUSH / 3)));
    for (let s = 1; s <= steps; s++) markAround(from.x + ((x - from.x) * s) / steps, from.y + ((y - from.y) * s) / steps, box.width, box.height);
    lastPoint.current = { x, y };
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!scratching.current) return;
    const events = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [];
    if (events.length > 0) events.forEach((ev) => scratchTo(ev.clientX, ev.clientY));
    else scratchTo(e.clientX, e.clientY);
    if (clearedCount.current / (COLS * ROWS) > REVEAL_AT) finish();
  };

  const start = async () => {
    if (mg.guest) return onAuth();
    setBusy(true);
    done.current = false;
    setResult(null);
    setRevealed(false);
    setPaid(false);
    try {
      const res = await mg.api.play("scratch");
      if (res.script.game === "scratch") {
        throwFeedback();
        setResult({ reward: res.reward, script: res.script });
      }
    } catch (cause) {
      onError(miniGameError(cause));
    } finally {
      setBusy(false);
    }
  };

  const playing = result !== null && !revealed;
  const cells = result?.script.cells ?? [0, 1, 2, 3, 4, 5].map(() => -1);

  return (
    <GameStage
      game={game}
      onOdds={onOdds}
      hint={playing ? "Gratte la pellicule avec ton doigt" : revealed ? "Trois symboles pareils : c’est gagné !" : "Trois symboles pareils = tu gagnes ce lot"}
      footer={
        playing ? (
          <button data-nj-skin="none" type="button" className={styles.ghostBtn} onClick={finish}>Tout gratter d’un coup</button>
        ) : (
          <PlayButton game={game} free={free} guest={mg.guest} blocked={blocked} busy={busy} disabled={revealed && !paid} label={result ? "UN AUTRE TICKET" : "PRENDRE UN TICKET"} onClick={() => void start()} />
        )
      }
    >
      <div className={styles.scratchTicket}>
        <div ref={gridRef} className={styles.scratchGrid}>
          {cells.map((symbolIndex, i) => {
            const symbol = result?.script.symbols[symbolIndex];
            const winning = revealed && symbolIndex === result?.script.winning;
            const order = cells.slice(0, i).filter((c) => c === result?.script.winning).length;
            const [top, bottom] = symbol ? shortLabel(symbol) : ["?", ""];
            return (
              <div key={i} className={`${styles.scratchCell}${winning ? ` ${styles.scratchWin}` : ""}${revealed && !winning ? ` ${styles.scratchDim}` : ""}`} style={{ "--k": order } as CSSProperties}>
                {symbol ? <Image src={rewardIconSrc(symbol)} alt="" width={40} height={40} /> : <span className={styles.scratchQ}>?</span>}
                <strong>{top}</strong>
                <small>{bottom}</small>
              </div>
            );
          })}
          {result && (
            <canvas
              ref={canvasRef}
              className={`${styles.scratchFoil}${revealed ? ` ${styles.scratchFoilGone}` : ""}`}
              onPointerDown={(e) => {
                if (revealed) return;
                scratching.current = true;
                lastPoint.current = null;
                rect.current = e.currentTarget.getBoundingClientRect();
                e.currentTarget.setPointerCapture(e.pointerId);
                tapFeedback();
                scratchTo(e.clientX, e.clientY);
              }}
              onPointerMove={onMove}
              onPointerUp={() => { scratching.current = false; lastPoint.current = null; }}
              onPointerCancel={() => { scratching.current = false; lastPoint.current = null; }}
              aria-label="Pellicule à gratter"
            />
          )}
        </div>
        {!result && <div className={`${styles.scratchCover}${busy ? ` ${styles.scratchCoverBusy}` : ""}`} aria-hidden="true"><span>{busy ? "Impression du ticket…" : "Ticket du quartier"}</span></div>}
      </div>
    </GameStage>
  );
}
