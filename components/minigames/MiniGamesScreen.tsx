"use client";

/* ═══════════════ Le coin des jeux ═══════════════
   Grille des mini-jeux (+ la roue des retrouvailles). Toucher une carte ouvre
   le jeu sur le même écran ; « ← Jeux » revient à la grille.

   Réactivité :
   - le portefeuille est « retenu » pendant l'animation : le coût s'affiche dès la
     réponse du serveur, le gain seulement quand le jeu le dévoile (compteur animé) ;
   - le gain s'affiche dans un bandeau qui ne bloque rien : on rejoue d'un appui ;
   - quitter un jeu en pleine animation affiche quand même le lot déjà crédité. */

import Image from "@/components/ui/GameImage";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { AuthGate } from "@/components/ui/AuthGate";
import { GameModal } from "@/components/ui/GameModal";
import { GameShell } from "@/components/ui/GameShell";
import { useGame } from "@/contexts/GameContext";
import { MINI_GAMES, MINI_GAMES_BY_ID, type MiniGameId, type Reward } from "@/domain";
import { CaurisGame } from "./games/CaurisGame";
import { CoinRainGame } from "./games/CoinRainGame";
import { DiceGame } from "./games/DiceGame";
import { HiLoGame } from "./games/HiLoGame";
import { MemoryGame } from "./games/MemoryGame";
import { PickGame } from "./games/PickGame";
import { PliGame } from "./games/PliGame";
import { ScratchGame } from "./games/ScratchGame";
import { TamTamGame } from "./games/TamTamGame";
import { WheelGame } from "./games/WheelGame";
import { coinFeedback, usePreloadMiniGameSounds, winFeedback } from "./feedback";
import { OddsModal, RewardBanner, useCountUp, type BannerState } from "./MiniGameKit";
import { costIcon, costLabel, isRecordNote, useMiniGames, type MiniGameProps } from "./useMiniGames";
import styles from "./MiniGames.module.css";
import { sysAsset } from "@/lib/assetPack";
import { playGameSound } from "@/lib/audio/audioCatalogStore";
import { useMotionProfile } from "@/lib/motion";
import { loadPowerParticles } from "@/lib/scenePreload";

/* Confettis des gros lots : chargés à la demande (tsparticles n'alourdit pas l'écran). */
const Confetti = dynamic(() => import("@/components/power/PowerParticles"), { ssr: false });

/* Fonction : les images suivent le pack d'assets actif à chaque affichage. */
const gameArt = (): Record<MiniGameId, ReactNode> => ({
  wheel: <Image src={sysAsset("/assets/njambo/economy/loyalty-wheel-128.webp")} alt="" width={56} height={56} />,
  scratch: <Image src={sysAsset("/assets/njambo/tickets/ticket-bronze-128.webp")} alt="" width={56} height={56} />,
  cauris: <Image src={sysAsset("/assets/njambo/economy/cauri-128.webp")} alt="" width={56} height={56} />,
  dice: (
    <span className={styles.artDice} aria-hidden="true">
      <i /><i /><i /><i /><i />
    </span>
  ),
  hilo: <span className={styles.artHiLo} aria-hidden="true"><b>7</b><span>▲▼</span></span>,
  pick: <Image src={sysAsset("/assets/njambo/books/card-back-128.webp")} alt="" width={44} height={60} />,
  chests: <Image src={sysAsset("/assets/njambo/economy/cauris-pouch-128.webp")} alt="" width={56} height={56} />,
  memory: <Image src={sysAsset("/assets/njambo/economy/energy-flask-128.webp")} alt="" width={56} height={56} />,
  coinrain: <Image src={sysAsset("/assets/njambo/economy/nkap-128.webp")} alt="" width={56} height={56} />,
  pli: (
    <span className={styles.artPli} aria-hidden="true">
      <i><b>6</b>♥</i>
      <i><b>9</b>♥</i>
    </span>
  ),
  tamtam: (
    <span className={styles.artDrum} aria-hidden="true">
      <i />
    </span>
  ),
});

type Filter = "all" | "free" | "skill" | "luck";

interface Wallet { nkap: number; cauris: number; bronze: number }

function rewardDelta(reward: Reward): Wallet {
  return {
    nkap: reward.type === "nkap" ? reward.amount : 0,
    cauris: reward.type === "cauris" ? reward.amount : 0,
    bronze: reward.type === "ticket" && reward.tier === "bronze" ? reward.amount : 0,
  };
}

/** Gros lot : confettis et fanfare. Un record battu compte aussi. */
function isBigWin(reward: Reward, note?: string): boolean {
  if (isRecordNote(note)) return true;
  if (reward.type === "nkap") return reward.amount >= 300;
  if (reward.type === "cauris") return reward.amount >= 12;
  return reward.type === "ticket" || reward.type === "energy_pass" || reward.type === "booster_book";
}

const FLY_ICON: Record<keyof Wallet, string> = {
  nkap: "/assets/njambo/economy/nkap-64.webp",
  cauris: "/assets/njambo/economy/cauri-64.webp",
  bronze: "/assets/njambo/tickets/ticket-bronze-64.webp",
};

/** Combien de pièces s'envolent vers le portefeuille (assez pour se sentir, pas trop pour le GPU). */
function flightCount(reward: Reward, lite: boolean): number {
  const n = reward.type === "nkap"
    ? Math.round(reward.amount / 22)
    : reward.type === "cauris"
      ? reward.amount
      : reward.type === "ticket"
        ? reward.amount
        : 0;
  return Math.max(reward.type === "ticket" ? 1 : 3, Math.min(lite ? 5 : 12, n));
}

/** Le portefeuille affiché : figé pendant l'appel au serveur, puis sans le gain tant
 *  que le jeu ne l'a pas dévoilé. */
type Hold = { kind: "frozen"; wallet: Wallet } | { kind: "pending"; reward: Reward; gameId: MiniGameId };

function GameCard({ id, index, onOpen }: { id: MiniGameId; index: number; onOpen: () => void }) {
  const mg = useMiniGames();
  const { game, free, left } = mg.status(id);
  const icon = costIcon(game.cost);
  const spins = id === "wheel" ? mg.economy?.daily.availableSpins ?? 0 : 0;
  const badge = mg.guest
    ? null
    : spins > 0
      ? <span className={`${styles.cardBadge} ${styles.badgeFree}`}>{spins > 1 ? `${spins} lancers offerts` : "1 lancer offert"}</span>
      : left < 1
      ? <span className={`${styles.cardBadge} ${styles.badgeDone}`}>Demain</span>
      : free > 0
        ? <span className={`${styles.cardBadge} ${styles.badgeFree}`}>{free > 1 ? `${free} gratuits` : "1 gratuit"}</span>
        : null;
  return (
    <button data-nj-skin="none" type="button" className={`${styles.gameCard} ${styles[`tone_${game.tone}`]}${!mg.guest && left < 1 ? ` ${styles.gameCardDone}` : ""}`} style={{ "--i": index } as CSSProperties} onClick={onOpen}>
      {badge}
      <span className={styles.cardArt}>{gameArt()[id]}</span>
      <span className={styles.cardCopy}>
        <strong>{game.title}</strong>
        <small>{game.tagline}</small>
      </span>
      <span className={styles.cardCost}>
        {icon && <Image src={icon} alt="" width={14} height={14} />}
        {game.kind === "skill" ? "Adresse · gratuit" : costLabel(game.cost)}
      </span>
    </button>
  );
}

function WalletLine({ icon, value, guest, gain, lineRef }: { icon: string; value: number; guest: boolean; gain: { id: number; amount: number } | null; lineRef: RefObject<HTMLSpanElement | null> }) {
  const shown = useCountUp(value, 900);
  return (
    <span ref={lineRef} className={styles.walletLine}>
      <Image src={sysAsset(icon)} alt="" width={16} height={16} />
      {guest ? "–" : shown.toLocaleString("fr-FR")}
      {gain && gain.amount > 0 && <b key={gain.id} className={styles.walletGain} aria-hidden="true">+{gain.amount.toLocaleString("fr-FR")}</b>}
    </span>
  );
}

export function MiniGamesScreen() {
  const { goBack, backLabelFor } = useGame();
  const mg = useMiniGames();
  const [openId, setOpenId] = useState<MiniGameId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [oddsOpen, setOddsOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [gain, setGain] = useState<{ id: number; delta: Wallet } | null>(null);
  const [hold, setHoldState] = useState<Hold | null>(null);
  const [confetti, setConfetti] = useState(0);
  const motion = useMotionProfile();
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const fxRef = useRef<HTMLDivElement>(null);
  const gameViewRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const nkapRef = useRef<HTMLSpanElement>(null);
  const caurisRef = useRef<HTMLSpanElement>(null);
  const bronzeRef = useRef<HTMLSpanElement>(null);
  const holdRef = useRef<Hold | null>(null);
  usePreloadMiniGameSounds();
  const setHold = useCallback((next: Hold | null) => {
    holdRef.current = next;
    setHoldState(next);
  }, []);

  /* ── Portefeuille affiché ── */
  const actual: Wallet = {
    nkap: mg.economy?.nkap ?? 0,
    cauris: mg.economy?.cauris ?? 0,
    bronze: Number(mg.inventory.tickets?.bronze ?? 0),
  };
  let displayed = actual;
  if (hold?.kind === "frozen") displayed = hold.wallet;
  else if (hold?.kind === "pending") {
    const delta = rewardDelta(hold.reward);
    displayed = {
      nkap: Math.max(0, actual.nkap - delta.nkap),
      cauris: Math.max(0, actual.cauris - delta.cauris),
      bronze: Math.max(0, actual.bronze - delta.bronze),
    };
  }
  const displayedRef = useRef(displayed);
  displayedRef.current = displayed;

  // Filet de sécurité : un gain jamais dévoilé (erreur d'animation) finit par s'afficher.
  useEffect(() => {
    if (!hold) return;
    const id = window.setTimeout(() => setHold(null), 9_000);
    return () => window.clearTimeout(id);
  }, [hold, setHold]);

  const openRef = useRef(openId);
  openRef.current = openId;

  // Confettis : module préchargé dès l'écran ouvert (le premier gros lot ne l'attend pas) ;
  // la couche se retire d'elle-même, on la démonte un peu après.
  useEffect(() => {
    if (!motion.allowParticles) return;
    const id = window.setTimeout(() => { void loadPowerParticles(); }, 1_200);
    return () => window.clearTimeout(id);
  }, [motion.allowParticles]);
  useEffect(() => {
    if (!confetti) return;
    const id = window.setTimeout(() => setConfetti(0), 4_500);
    return () => window.clearTimeout(id);
  }, [confetti]);

  /** Les pièces du lot s'envolent du jeu vers leur ligne du portefeuille ; `onFirst` part quand la
   *  première arrive (le compteur monte alors pendant que les suivantes tombent dedans).
   *  Renvoie false si aucune animation n'a été lancée. */
  const flyToWallet = useCallback((reward: Reward, onFirst: () => void): boolean => {
    const profile = motionRef.current;
    const delta = rewardDelta(reward);
    const key = (Object.keys(delta) as Array<keyof Wallet>).find((k) => delta[k] > 0);
    const layer = fxRef.current;
    const line = key ? { nkap: nkapRef, cauris: caurisRef, bronze: bronzeRef }[key].current : null;
    const source = (openRef.current ? gameViewRef : gridRef).current;
    if (!key || !layer || !line || !source || !profile.enabled || profile.reduced || typeof layer.animate !== "function") return false;
    const from = source.getBoundingClientRect();
    const to = (line.querySelector("img") ?? line).getBoundingClientRect();
    const sx = from.left + from.width / 2;
    const sy = from.top + from.height * 0.42;
    const tx = to.left + to.width / 2;
    const ty = to.top + to.height / 2;
    const count = flightCount(reward, profile.level === "lite");
    const icon = sysAsset(FLY_ICON[key]);
    let first = true;
    for (let i = 0; i < count; i++) {
      const coin = document.createElement("img");
      coin.src = icon;
      coin.alt = "";
      coin.className = styles.flyCoin;
      layer.appendChild(coin);
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const spread = 46 + Math.random() * 50;
      const mx = sx + Math.cos(angle) * spread;
      const my = sy + Math.sin(angle) * spread * 0.7 - 24;
      const flight = coin.animate(
        [
          { transform: `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(0.3) rotate(0deg)`, opacity: 0 },
          { transform: `translate(${mx}px, ${my}px) translate(-50%, -50%) scale(1.15) rotate(${(Math.random() - 0.5) * 120}deg)`, opacity: 1, offset: 0.32 },
          { transform: `translate(${tx}px, ${ty}px) translate(-50%, -50%) scale(0.5) rotate(0deg)`, opacity: 0.9 },
        ],
        { duration: 720 + Math.random() * 120, delay: i * 55, easing: "cubic-bezier(0.35, 0.6, 0.35, 1)", fill: "backwards" },
      );
      const step = i;
      flight.onfinish = () => {
        coin.remove();
        coinFeedback(step, 0.7);
        line.animate([{ transform: "scale(1)" }, { transform: "scale(1.22)" }, { transform: "scale(1)" }], { duration: 200, easing: "ease-out" });
        if (first) {
          first = false;
          onFirst();
        }
      };
      flight.oncancel = () => coin.remove();
    }
    return true;
  }, []);

  const reveal = useCallback((reward: Reward, gameId: MiniGameId, note?: string) => {
    const big = isBigWin(reward, note);
    winFeedback(big);
    const now = Date.now();
    setBanner({ id: now, reward, title: MINI_GAMES_BY_ID[gameId].title, note, big });
    if (big && motionRef.current.allowParticles) setConfetti(now);
    // Le compteur du portefeuille ne monte qu'à l'arrivée de la première pièce.
    const pending = holdRef.current;
    const release = () => {
      if (holdRef.current === pending) setHold(null);
      setGain({ id: Date.now(), delta: rewardDelta(reward) });
    };
    if (!flyToWallet(reward, release)) release();
  }, [flyToWallet, setHold]);

  /* Appels serveur enveloppés : le portefeuille est figé pendant l'appel, puis le gain
     reste masqué jusqu'à ce que le jeu le dévoile (onReward). */
  const api = useMemo(() => {
    const held = async <T extends { reward?: Reward | null }>(gameId: MiniGameId, call: () => Promise<T>) => {
      setHold({ kind: "frozen", wallet: displayedRef.current });
      try {
        const res = await call();
        if (!res.reward) {
          setHold(null);
          return res;
        }
        const pending: Hold = { kind: "pending", reward: res.reward, gameId };
        setHold(pending);
        // Jeu quitté pendant l'appel : le lot est crédité ; s'il n'est pas dévoilé tout de suite
        // (le jeu n'est plus là pour le faire), on l'annonce nous-mêmes.
        if (openRef.current !== gameId) {
          const reward = res.reward;
          window.setTimeout(() => { if (holdRef.current === pending) reveal(reward, gameId); }, 0);
        }
        return res;
      } catch (cause) {
        setHold(null);
        throw cause;
      }
    };
    /** Jeu d'adresse ou encaissement : le gain est dévoilé aussitôt, mais les pièces doivent
     *  encore voler jusqu'au portefeuille. Sans jeu ouvert (partie quittée), appel direct. */
    const heldIfOpen = <T extends { reward?: Reward | null }>(call: () => Promise<T>) => {
      const gameId = openRef.current;
      return gameId ? held(gameId, call) : call();
    };
    return {
      ...mg.api,
      play: (gameId: MiniGameId, choice?: number) => held(gameId, () => mg.api.play(gameId, choice)),
      guessHiLo: (sessionId: string, guess: "higher" | "lower") => held("hilo", () => mg.api.guessHiLo(sessionId, guess)),
      spinLoyalty: () => held("wheel", () => mg.api.spinLoyalty()),
      cashOutHiLo: (sessionId: string) => held("hilo", () => mg.api.cashOutHiLo(sessionId)),
      finishSkill: (sessionId: string, score: number, timeLeftMs?: number) => heldIfOpen(() => mg.api.finishSkill(sessionId, score, timeLeftMs)),
    };
  }, [mg.api, reveal, setHold]);

  const gameMg = useMemo(() => ({ ...mg, api }), [mg, api]);

  // Chaque jeu reçoit son propre onReward : un jeu d'adresse quitté en pleine partie
  // dévoile son gain après coup, sous le bon titre.
  const propsFor = (id: MiniGameId): MiniGameProps => ({
    mg: gameMg,
    onReward: (reward, note) => reveal(reward, id, note),
    onError: (msg) => {
      if (msg) playGameSound("ui_error");
      setError(msg);
    },
    onAuth: () => setAuthOpen(true),
    onOdds: () => setOddsOpen(true),
  });

  /** Retour à la grille : un lot déjà tiré mais pas encore dévoilé s'affiche quand même. */
  const closeGame = () => {
    const current = holdRef.current;
    if (current?.kind === "pending") reveal(current.reward, current.gameId);
    else setHold(null);
    setOpenId(null);
    setError(null);
    setOddsOpen(false);
  };

  const renderGame = (id: MiniGameId) => {
    const p = propsFor(id);
    switch (id) {
      case "wheel": return <WheelGame {...p} />;
      case "scratch": return <ScratchGame {...p} />;
      case "cauris": return <CaurisGame {...p} />;
      case "dice": return <DiceGame {...p} />;
      case "hilo": return <HiLoGame {...p} />;
      case "pick": return <PickGame {...p} variant="pick" />;
      case "chests": return <PickGame {...p} variant="chests" />;
      case "memory": return <MemoryGame {...p} />;
      case "coinrain": return <CoinRainGame {...p} />;
      case "pli": return <PliGame {...p} />;
      case "tamtam": return <TamTamGame {...p} />;
    }
  };

  const openGame = openId ? MINI_GAMES_BY_ID[openId] : null;
  const spins = mg.economy?.daily.availableSpins ?? 0;
  const closeBanner = useCallback(() => setBanner(null), []);

  // « Gratuit » : parties offertes du jour, et la roue quand un lancer de fidélité attend.
  const isFree = (id: MiniGameId) => !mg.guest && (mg.status(id).free > 0 || (id === "wheel" && spins > 0));
  const freeCount = MINI_GAMES.filter((game) => isFree(game.id)).length;
  const shown = MINI_GAMES.filter((game) => {
    if (filter === "skill") return game.kind === "skill";
    if (filter === "luck") return game.kind !== "skill";
    if (filter === "free") return isFree(game.id);
    return true;
  });
  const filters: Array<{ id: Filter; label: string }> = [
    { id: "all", label: "Tous" },
    { id: "free", label: freeCount > 0 ? `Gratuits · ${freeCount}` : "Gratuits" },
    { id: "skill", label: "Adresse" },
    { id: "luck", label: "Chance" },
  ];

  const gainFor = (key: keyof Wallet) => (gain ? { id: gain.id, amount: gain.delta[key] } : null);

  return (
    <GameShell dock={false} scroll={false} contentClassName={styles.shell}>
      <header className={styles.hud}>
        {openGame ? (
          <button data-nj-skin="none" type="button" className="nj-sr-back" onClick={closeGame}>
            <span className="nj-sr-back-arrow" aria-hidden="true">←</span>
            <span>Jeux</span>
          </button>
        ) : (
          <button data-nj-skin="none" type="button" className="nj-sr-back" onClick={() => goBack("menu")}>
            <span className="nj-sr-back-arrow" aria-hidden="true">←</span>
            <span>{backLabelFor("menu")}</span>
          </button>
        )}
        <div className={styles.hudCenter}>
          <span className={styles.hudKicker}>LE COIN DES JEUX</span>
          <h1 className={styles.hudTitle}>{openGame ? openGame.title : "Mini-jeux"}</h1>
        </div>
        <div className={styles.wallet} aria-label="Tes ressources">
          <WalletLine lineRef={nkapRef} icon="/assets/njambo/economy/nkap-stack-64.webp" value={displayed.nkap} guest={mg.guest} gain={gainFor("nkap")} />
          <WalletLine lineRef={caurisRef} icon="/assets/njambo/economy/cauris-pouch-64.webp" value={displayed.cauris} guest={mg.guest} gain={gainFor("cauris")} />
          <WalletLine lineRef={bronzeRef} icon="/assets/njambo/tickets/ticket-bronze-64.webp" value={displayed.bronze} guest={mg.guest} gain={gainFor("bronze")} />
        </div>
      </header>

      <RewardBanner banner={banner} onClose={closeBanner} />

      {error && (
        <div className={styles.errorBar} role="alert">
          <span>{error}</span>
          <button data-nj-skin="none" type="button" onClick={() => setError(null)} aria-label="Fermer">×</button>
        </div>
      )}

      {openGame ? (
        <div key={openGame.id} ref={gameViewRef} className={`${styles.gameView}${motion.allowNavigationMotion ? ` ${styles.gameViewIn}` : ""}`}>{renderGame(openGame.id)}</div>
      ) : (
        <>
          <div className={styles.filters} role="tablist" aria-label="Trier les jeux">
            {filters.map((f) => (
              <button
                key={f.id}
                data-nj-skin="none"
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                className={`${styles.filterChip}${filter === f.id ? ` ${styles.filterOn}` : ""}`}
                onClick={() => { playGameSound("ui_tab"); setFilter(f.id); }}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div ref={gridRef} className={`${styles.grid}${motion.allowEntranceCascade ? ` ${styles.gridCascade}` : ""}`}>
            {shown.map((game, i) => (
              <GameCard key={game.id} id={game.id} index={i} onOpen={() => { playGameSound("ui_button"); setOpenId(game.id); setError(null); setBanner(null); }} />
            ))}
            {shown.length === 0 && (
              <p className={styles.gridEmpty}>Plus de partie gratuite aujourd’hui. Reviens demain, ou essaie un jeu de chance !</p>
            )}
          </div>
        </>
      )}

      {confetti > 0 && (
        <div key={confetti} className={styles.confettiLayer} aria-hidden="true">
          <Confetti variant="confetti" intensity={motion.level === "full" ? "full" : "balanced"} zIndex={1} />
        </div>
      )}
      <div ref={fxRef} className={styles.fxLayer} aria-hidden="true" />

      {openGame && <OddsModal game={openGame} open={oddsOpen} onClose={() => setOddsOpen(false)} />}

      <GameModal open={authOpen} onClose={() => setAuthOpen(false)} kicker="Compte Njambo" title="Connecte-toi pour jouer" tone="gold">
        <AuthGate tone="gold" accountBar="none">
          <p className={styles.oddsNote}>Compte connecté ! Tu peux lancer ta partie.</p>
        </AuthGate>
      </GameModal>
    </GameShell>
  );
}
