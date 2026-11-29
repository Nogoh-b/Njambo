"use client";

/* Pluie de Nkap : pendant 10 s, des pièces tombent ; on les touche pour les
   attraper. Pièces animées en transform (Web Animations API). Gratuit,
   1 partie par jour, gain plafonné par le serveur.

   Réactivité : une pièce touchée éclate sur place avec un « +4 » à l'endroit du
   doigt, toutes les pièces ont fini de tomber avant la fin du chrono, et le
   chrono se vide sans rendu React à chaque image.
   Son : chaque pièce attrapée dans la foulée de la précédente (< 0,7 s) sonne un
   cran plus haut et affiche la série (×3, ×4…) ; tic-tac des 3 dernières secondes. */

import Image from "@/components/ui/GameImage";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { COINRAIN_DURATION_MS, COINRAIN_MAX_COINS, MINI_GAMES_BY_ID, coinRainReward } from "@/domain";
import { coinFeedback, tapFeedback, throwFeedback, useCountdownTicks } from "../feedback";
import { GameStage, PlayButton, TimerBar, useLater } from "../MiniGameKit";
import { recordNote, useMiniGameRecord, useSkillSession, type MiniGameProps } from "../useMiniGames";
import styles from "../MiniGames.module.css";
import { sysAsset } from "@/lib/assetPack";

const game = MINI_GAMES_BY_ID.coinrain;
const NKAP_PER_COIN = 4;
/** La dernière pièce touche le sol avant la fin de la manche. */
const SPAWN_WINDOW_MS = COINRAIN_DURATION_MS - 3_100;

interface Coin { id: number; x: number; delay: number; fall: number; size: number }
interface Pop { id: number; x: number; y: number; combo: number }
const COMBO_WINDOW_MS = 700;

function makeCoins(): Coin[] {
  return Array.from({ length: COINRAIN_MAX_COINS }, (_, id) => ({
    id,
    x: 6 + Math.random() * 82,
    delay: (id / COINRAIN_MAX_COINS) * SPAWN_WINDOW_MS + Math.random() * 300,
    fall: 1_700 + Math.random() * 900,
    size: 40 + Math.random() * 14,
  }));
}

export function CoinRainGame(props: MiniGameProps) {
  const { mg, onOdds } = props;
  const { free, left, blocked } = mg.status("coinrain");
  const skill = useSkillSession(props, "coinrain");
  const record = useMiniGameRecord("coinrain");
  const { later } = useLater();
  const [coins, setCoins] = useState<Coin[]>([]);
  const [caught, setCaught] = useState<Set<number>>(new Set());
  const [pops, setPops] = useState<Pop[]>([]);
  const [secondsLeft, setSecondsLeft] = useState(COINRAIN_DURATION_MS / 1000);
  const [endsAt, setEndsAt] = useState(0);
  const fieldRef = useRef<HTMLDivElement>(null);
  const caughtRef = useRef(0);
  const finishRef = useRef(skill.finish);
  finishRef.current = skill.finish;
  const recordRef = useRef(record.submit);
  recordRef.current = record.submit;

  const running = skill.running;
  const playing = running && !skill.finishing;
  const combo = useRef({ count: 0, at: 0 });
  useCountdownTicks(endsAt, playing);

  /* Lance la chute de chaque pièce ; fin de manche au bout de 10 s. */
  useEffect(() => {
    if (!running || !fieldRef.current) return;
    const field = fieldRef.current;
    const height = field.getBoundingClientRect().height;
    const animations: Animation[] = [];
    field.querySelectorAll<HTMLElement>("[data-coin]").forEach((el) => {
      const coin = coins[Number(el.dataset.coin)];
      animations.push(el.animate(
        [{ transform: "translateY(-70px) rotate(0deg)" }, { transform: `translateY(${height + 70}px) rotate(${coin.x > 50 ? 260 : -260}deg)` }],
        { duration: coin.fall, delay: coin.delay, easing: "cubic-bezier(0.45, 0.05, 0.75, 0.95)", fill: "both" },
      ));
    });
    const started = Date.now();
    setEndsAt(started + COINRAIN_DURATION_MS);
    const tick = window.setInterval(() => setSecondsLeft(Math.max(0, Math.ceil((COINRAIN_DURATION_MS - (Date.now() - started)) / 1000))), 250);
    const end = window.setTimeout(() => {
      const score = caughtRef.current;
      const isRecord = recordRef.current(score);
      void finishRef.current(score, 0, () => (isRecord ? recordNote(`${score} pièces attrapées !`) : undefined));
    }, COINRAIN_DURATION_MS);
    return () => {
      animations.forEach((a) => a.cancel());
      window.clearInterval(tick);
      window.clearTimeout(end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const start = async () => {
    tapFeedback();
    const fresh = makeCoins();
    caughtRef.current = 0;
    setCaught(new Set());
    setPops([]);
    setSecondsLeft(COINRAIN_DURATION_MS / 1000);
    setEndsAt(0);
    setCoins(fresh);
    combo.current = { count: 0, at: 0 };
    if (await skill.start()) throwFeedback();
  };

  const catchCoin = (id: number, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!playing || caught.has(id)) return;
    caughtRef.current += 1;
    skill.progress.current = { score: caughtRef.current, timeLeftMs: 0 };
    const now = performance.now();
    combo.current = { count: now - combo.current.at < COMBO_WINDOW_MS ? combo.current.count + 1 : 0, at: now };
    coinFeedback(combo.current.count);
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try { navigator.vibrate(6); } catch { /* sans vibration */ }
    }
    setCaught((c) => new Set(c).add(id));
    const box = fieldRef.current?.getBoundingClientRect();
    if (box) {
      const pop = { id: Date.now() + id, x: e.clientX - box.left, y: e.clientY - box.top, combo: combo.current.count + 1 };
      setPops((p) => [...p.slice(-6), pop]);
      later(() => setPops((p) => p.filter((q) => q.id !== pop.id)), 650);
    }
  };

  const count = caught.size;
  const preview = (coinRainReward(count) as { amount: number }).amount;
  const idleHint = left < 1
    ? "Plus de pluie aujourd’hui, reviens demain !"
    : record.best !== null
      ? `Touche les pièces avant le sol · ton record : ${record.best} pièces`
      : "Touche les pièces avant qu’elles touchent le sol";

  return (
    <GameStage
      game={game}
      onOdds={onOdds}
      hint={skill.finishing ? `On compte tes ${count} pièce${count > 1 ? "s" : ""}…` : running ? `${count} pièce${count > 1 ? "s" : ""} · ${secondsLeft} s · ${preview} Nkap` : idleHint}
      footer={running ? (
        <TimerBar endsAt={endsAt || Date.now() + COINRAIN_DURATION_MS} durationMs={COINRAIN_DURATION_MS} low={secondsLeft <= 3} />
      ) : (
        <PlayButton game={game} free={free} guest={mg.guest} blocked={blocked} busy={skill.busy} disabled={!mg.guest && left < 1} label="FAIRE PLEUVOIR" onClick={() => void start()} />
      )}
    >
      <div ref={fieldRef} className={styles.rainField}>
        {running && coins.map((coin) => (
          <button
            key={coin.id}
            data-coin={coin.id}
            data-nj-skin="none"
            type="button"
            tabIndex={-1}
            className={`${styles.rainCoin}${caught.has(coin.id) ? ` ${styles.rainCaught}` : ""}`}
            style={{ left: `${coin.x}%`, width: coin.size, height: coin.size }}
            onPointerDown={(e) => catchCoin(coin.id, e)}
            aria-label="Pièce de Nkap"
          >
            <Image src={sysAsset("/assets/njambo/economy/nkap-64.webp")} alt="" width={56} height={56} />
          </button>
        ))}
        {pops.map((pop) => (
          <span key={pop.id} className={styles.rainPop} style={{ left: pop.x, top: pop.y }} aria-hidden="true">
            +{NKAP_PER_COIN}
            {pop.combo >= 3 && <small>×{pop.combo}</small>}
          </span>
        ))}
        {!running && <span className={styles.rainIdle} aria-hidden="true"><Image src={sysAsset("/assets/njambo/economy/nkap-stack-128.webp")} alt="" width={96} height={96} /></span>}
      </div>
    </GameStage>
  );
}
