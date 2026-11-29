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
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AuthGate } from "@/components/ui/AuthGate";
import { GameModal } from "@/components/ui/GameModal";
import { GameShell } from "@/components/ui/GameShell";
import { useGame } from "@/contexts/GameContext";
import { MINI_GAMES, MINI_GAMES_BY_ID, type MiniGameId, type Reward } from "@/domain";
import { requestShopTab } from "@/lib/shopDeepLink";
import { CaurisGame } from "./games/CaurisGame";
import { CoinRainGame } from "./games/CoinRainGame";
import { DiceGame } from "./games/DiceGame";
import { HiLoGame } from "./games/HiLoGame";
import { MemoryGame } from "./games/MemoryGame";
import { PickGame } from "./games/PickGame";
import { PliGame } from "./games/PliGame";
import { ScratchGame } from "./games/ScratchGame";
import { TamTamGame } from "./games/TamTamGame";
import { OddsModal, RewardBanner, useCountUp, type BannerState } from "./MiniGameKit";
import { costIcon, costLabel, useMiniGames, type MiniGameProps } from "./useMiniGames";
import styles from "./MiniGames.module.css";
import { sysAsset } from "@/lib/assetPack";
import { playGameSound } from "@/lib/audio/audioCatalogStore";

/* Fonction : les images suivent le pack d'assets actif à chaque affichage. */
const gameArt = (): Record<MiniGameId, ReactNode> => ({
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

/** Le portefeuille affiché : figé pendant l'appel au serveur, puis sans le gain tant
 *  que le jeu ne l'a pas dévoilé. */
type Hold = { kind: "frozen"; wallet: Wallet } | { kind: "pending"; reward: Reward; gameId: MiniGameId };

function GameCard({ id, onOpen }: { id: MiniGameId; onOpen: () => void }) {
  const mg = useMiniGames();
  const { game, free, left } = mg.status(id);
  const icon = costIcon(game.cost);
  const badge = mg.guest
    ? null
    : left < 1
      ? <span className={`${styles.cardBadge} ${styles.badgeDone}`}>Demain</span>
      : free > 0
        ? <span className={`${styles.cardBadge} ${styles.badgeFree}`}>{free > 1 ? `${free} gratuits` : "1 gratuit"}</span>
        : null;
  return (
    <button data-nj-skin="none" type="button" className={`${styles.gameCard} ${styles[`tone_${game.tone}`]}${!mg.guest && left < 1 ? ` ${styles.gameCardDone}` : ""}`} onClick={onOpen}>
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

function WalletLine({ icon, value, guest, gain }: { icon: string; value: number; guest: boolean; gain: { id: number; amount: number } | null }) {
  const shown = useCountUp(value);
  return (
    <span className={styles.walletLine}>
      <Image src={sysAsset(icon)} alt="" width={16} height={16} />
      {guest ? "–" : shown.toLocaleString("fr-FR")}
      {gain && gain.amount > 0 && <b key={gain.id} className={styles.walletGain} aria-hidden="true">+{gain.amount.toLocaleString("fr-FR")}</b>}
    </span>
  );
}

export function MiniGamesScreen() {
  const { goBack, backLabelFor, navigateTo } = useGame();
  const mg = useMiniGames();
  const [openId, setOpenId] = useState<MiniGameId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [oddsOpen, setOddsOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [gain, setGain] = useState<{ id: number; delta: Wallet } | null>(null);
  const [hold, setHoldState] = useState<Hold | null>(null);
  const holdRef = useRef<Hold | null>(null);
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

  const reveal = useCallback((reward: Reward, gameId: MiniGameId, note?: string) => {
    setHold(null);
    playGameSound("minigame_win");
    const now = Date.now();
    setGain({ id: now, delta: rewardDelta(reward) });
    setBanner({ id: now, reward, title: MINI_GAMES_BY_ID[gameId].title, note });
  }, [setHold]);

  const openRef = useRef(openId);
  openRef.current = openId;

  /* Appels serveur enveloppés : le portefeuille est figé pendant l'appel, puis le gain
     reste masqué jusqu'à ce que le jeu le dévoile (onReward). */
  const api = useMemo(() => {
    const held = async <T extends { reward?: Reward | null }>(gameId: MiniGameId, call: () => Promise<T>) => {
      setHold({ kind: "frozen", wallet: displayedRef.current });
      try {
        const res = await call();
        if (!res.reward) setHold(null);
        // Jeu quitté pendant l'appel : le lot est crédité, on l'annonce tout de suite.
        else if (openRef.current !== gameId) reveal(res.reward, gameId);
        else setHold({ kind: "pending", reward: res.reward, gameId });
        return res;
      } catch (cause) {
        setHold(null);
        throw cause;
      }
    };
    return {
      ...mg.api,
      play: (gameId: MiniGameId, choice?: number) => held(gameId, () => mg.api.play(gameId, choice)),
      guessHiLo: (sessionId: string, guess: "higher" | "lower") => held("hilo", () => mg.api.guessHiLo(sessionId, guess)),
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

  const freeCount = mg.guest ? 0 : MINI_GAMES.filter((game) => mg.status(game.id).free > 0).length;
  const shown = MINI_GAMES.filter((game) => {
    if (filter === "skill") return game.kind === "skill";
    if (filter === "luck") return game.kind !== "skill";
    if (filter === "free") return !mg.guest && mg.status(game.id).free > 0;
    return true;
  });
  const showWheel = filter === "all" || filter === "luck" || (filter === "free" && !mg.guest && spins > 0);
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
          <WalletLine icon="/assets/njambo/economy/nkap-stack-64.webp" value={displayed.nkap} guest={mg.guest} gain={gainFor("nkap")} />
          <WalletLine icon="/assets/njambo/economy/cauris-pouch-64.webp" value={displayed.cauris} guest={mg.guest} gain={gainFor("cauris")} />
          <WalletLine icon="/assets/njambo/tickets/ticket-bronze-64.webp" value={displayed.bronze} guest={mg.guest} gain={gainFor("bronze")} />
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
        <div key={openGame.id} className={styles.gameView}>{renderGame(openGame.id)}</div>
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
          <div className={styles.grid}>
            {showWheel && (
              <button
                data-nj-skin="none"
                type="button"
                className={`${styles.gameCard} ${styles.tone_pink} ${styles.wheelCard}`}
                onClick={() => { requestShopTab("wheel"); navigateTo("shop"); }}
              >
                {!mg.guest && spins > 0 && <span className={`${styles.cardBadge} ${styles.badgeFree}`}>{spins} lancer{spins > 1 ? "s" : ""}</span>}
                <span className={styles.cardArt}><Image src={sysAsset("/assets/njambo/economy/loyalty-wheel-128.webp")} alt="" width={56} height={56} /></span>
                <span className={styles.cardCopy}>
                  <strong>Roue des retrouvailles</strong>
                  <small>7 connexions = 1 lancer</small>
                </span>
                <span className={styles.cardCost}>Fidélité</span>
              </button>
            )}
            {shown.map((game) => (
              <GameCard key={game.id} id={game.id} onOpen={() => { playGameSound("ui_button"); setOpenId(game.id); setError(null); setBanner(null); }} />
            ))}
            {shown.length === 0 && !showWheel && (
              <p className={styles.gridEmpty}>Plus de partie gratuite aujourd’hui. Reviens demain, ou essaie un jeu de chance !</p>
            )}
          </div>
        </>
      )}

      {openGame && <OddsModal game={openGame} open={oddsOpen} onClose={() => setOddsOpen(false)} />}

      <GameModal open={authOpen} onClose={() => setAuthOpen(false)} kicker="Compte Njambo" title="Connecte-toi pour jouer" tone="gold">
        <AuthGate tone="gold" accountBar="none">
          <p className={styles.oddsNote}>Compte connecté ! Tu peux lancer ta partie.</p>
        </AuthGate>
      </GameModal>
    </GameShell>
  );
}
