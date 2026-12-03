"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { MotionProfileProvider, reducedSceneVariants, sceneVariants, useMotionProfile } from "@/lib/motion";
import { GameProvider, useGame } from "@/contexts/GameContext";
import { consumeEventDeepLink, eventIdFromWorkerMessage } from "@/lib/eventDeepLink";
import { consumeAcademyDeepLink } from "@/lib/academy/deepLink";
import { CoachLayer } from "@/components/academy/CoachLayer";
import { useAcademyRewardSync } from "@/components/academy/useAcademyRewardSync";
import type { AcademyScene, SceneOutcome } from "@/engine/academy/types";
import { academyProgress } from "@/lib/academy/academyProgress";
import { BASICS_COURSE, POWERS_COURSE, stepScene, type AcademyStep } from "@/data/academy/course";
import { academyRewardCard } from "@/domain/academyRewards";
import { useAcademyRewards } from "@/hooks/useAcademyRewards";
import { useEquipTour } from "@/components/academy/useEquipTour";
import { EQUIP_TOUR_STEP_ID, equipTour } from "@/lib/academy/equipTour";
import { EntryDoor } from "@/components/academy/EntryDoor";
import { entryDoorAtBoot, markEntryDoor, shouldOpenEntryDoor, type EntryDoorChoice } from "@/lib/academy/entryDoor";
import { useMyCosmetics } from "@/hooks/useMyCosmetics";
import { usePowerCatalogLoader, usePowerCatalogRevision } from "@/hooks/usePowerCatalog";
import { useAssetPackSync } from "@/hooks/useAssetPackSync";
import { useAudioCatalogSync } from "@/hooks/useAudioCatalogSync";
import { useMomentPreviewFromUrl, useMotifCatalogLoader, useStylePreviewFromUrl } from "@/hooks/useMotifCatalog";
import { SettingsProvider, useSettings } from "@/contexts/SettingsContext";
import { PerformanceHud } from "@/components/perf/PerformanceHud";
import { markPerformance } from "@/lib/performanceMetrics";
import { acquireIdlePreloadPause, schedulePostSplashPreload } from "@/lib/idlePreload";
import { SCENE_IMPORTS, peekScene, preloadSceneChunk } from "@/lib/scenePreload";
import { navCommitted, navDone } from "@/lib/navPerf";
import { EconomyProvider, useInventory } from "@/contexts/EconomyContext";
import { LoadingGate } from "@/components/ui/LoadingGate";
import { MatchLoadingScreen } from "@/components/ui/MatchLoadingScreen";
import { prefetchAssets } from "@/lib/assets/AssetLoader";
import { sceneManifest, tableManifest, TABLE_APPROACH_SCENES } from "@/lib/assets/manifests";
import {
  clearActiveGameSession,
  closeTopModal,
  loadActiveGameSession,
  saveActiveGameSession,
  updateActiveGameMatchId,
} from "@/lib/navigation";
import { devEquippedPowers } from "@/config/devConfig";
import { LobbyProvider, useLobbySession } from "@/contexts/LobbyContext";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { MenuScreen } from "@/components/scenes/MenuScreen";
import type { BotDifficulty, GameMode, PowerCardId, Result, RoomDoc, RoomPlayer } from "@/types/game";

/** Écrans riches en images protégés par la porte de chargement (titre affiché).
 *  Si les assets sont déjà décodés (préchargement post-splash ou survol),
 *  LoadingGate rend immédiatement sans aucune latence.
 *  Note : `play` partage les icônes déjà décodées du Salon (comme `bot_setup`,
 *  `online_setup`, `friends_invite`) — ne pas le bloquer derrière LoadingGate. */
const SCENE_GATES: Record<string, string> = {
  shop: "Ouverture du marché",
  power_shop: "Ouverture du marché",
  power_collection: "Ta collection arrive",
  minigames: "Préparation des mini-jeux",
  wallet: "Ouverture du coffre",
  profile: "Chargement de ton profil",
};

/** Écran courant → écran riche probablement visité ensuite (préchargement d'approche). */
const SCENE_APPROACH: Record<string, string> = {
  profile: "power_collection",
  menu: "shop",
  power_collection: "shop",
  shop: "power_collection",
};

const loading = () => null;

/** Écran chargé à la demande, mais rendu SANS suspension dès que son chunk est déjà là
 *  (préchargé au repos ou au survol). Voir `peekScene` dans lib/scenePreload.ts. */
function lazyScene<M, P extends object>(load: () => Promise<M>, pick: (module: M) => ComponentType<P>): ComponentType<P> {
  const Lazy = dynamic(() => load().then(pick), { loading }) as ComponentType<P>;
  function Scene(props: P) {
    // Choix figé au montage : basculer de Lazy au composant réel en cours de vie remonterait l'écran.
    const [Component] = useState<ComponentType<P>>(() => {
      const loaded = peekScene(load);
      return loaded ? pick(loaded) : Lazy;
    });
    return <Component {...props} />;
  }
  return Scene;
}
const BotSetupScreen = lazyScene(SCENE_IMPORTS.BotSetupScreen, (module) => module.BotSetupScreen);
const OnlineSetupScreen = lazyScene(SCENE_IMPORTS.OnlineSetupScreen, (module) => module.OnlineSetupScreen);
const FriendsSetupScreen = lazyScene(SCENE_IMPORTS.FriendsSetupScreen, (module) => module.FriendsSetupScreen);
const LobbyScreen = lazyScene(SCENE_IMPORTS.LobbyScreen, (module) => module.LobbyScreen);
const TableScreen = lazyScene(SCENE_IMPORTS.TableScreen, (module) => module.TableScreen);
const ResultScreen = lazyScene(SCENE_IMPORTS.ResultScreen, (module) => module.ResultScreen);
const ProfileScreen = lazyScene(SCENE_IMPORTS.ProfileScreen, (module) => module.ProfileScreen);
const LeaderboardScreen = lazyScene(SCENE_IMPORTS.LeaderboardScreen, (module) => module.LeaderboardScreen);
const FriendsScreen = lazyScene(SCENE_IMPORTS.FriendsScreen, (module) => module.FriendsScreen);
const PlayersScreen = lazyScene(SCENE_IMPORTS.PlayersScreen, (module) => module.PlayersScreen);
const FriendRequestsScreen = lazyScene(SCENE_IMPORTS.FriendRequestsScreen, (module) => module.FriendRequestsScreen);
const NotificationsScreen = lazyScene(SCENE_IMPORTS.NotificationsScreen, (module) => module.NotificationsScreen);
const MessagesScreen = lazyScene(SCENE_IMPORTS.MessagesScreen, (module) => module.MessagesScreen);
const ChatScreen = lazyScene(SCENE_IMPORTS.ChatScreen, (module) => module.ChatScreen);
const PublicProfileScreen = lazyScene(SCENE_IMPORTS.PublicProfileScreen, (module) => module.PublicProfileScreen);
const OptionsScreen = lazyScene(SCENE_IMPORTS.OptionsScreen, (module) => module.OptionsScreen);
const HistoryScreen = lazyScene(SCENE_IMPORTS.HistoryScreen, (module) => module.HistoryScreen);
const RulesScreen = lazyScene(SCENE_IMPORTS.RulesScreen, (module) => module.RulesScreen);
const PowerCollectionScreen = lazyScene(SCENE_IMPORTS.PowerCollectionScreen, (module) => module.PowerCollectionScreen);
const PlayHubScreen = lazyScene(SCENE_IMPORTS.PlayHubScreen, (module) => module.PlayHubScreen);
const ShopScreen = lazyScene(SCENE_IMPORTS.ShopScreen, (module) => module.ShopScreen);
const EventsScreen = lazyScene(SCENE_IMPORTS.EventsScreen, (module) => module.EventsScreen);
const SeasonScreen = lazyScene(SCENE_IMPORTS.SeasonScreen, (module) => module.SeasonScreen);
const EventDetailScreen = lazyScene(SCENE_IMPORTS.EventDetailScreen, (module) => module.EventDetailScreen);
const EventMatchmakingOverlay = lazyScene(SCENE_IMPORTS.EventMatchmakingOverlay, (module) => module.EventMatchmakingOverlay);
const WalletScreen = lazyScene(SCENE_IMPORTS.WalletScreen, (module) => module.WalletScreen);
const MiniGamesScreen = lazyScene(SCENE_IMPORTS.MiniGamesScreen, (module) => module.MiniGamesScreen);

/* ═══════════════ SceneRouter ═══════════════
   Orchestrateur de scènes : gère la navigation réelle (pile + hash + Capacitor),
   l'écran de chargement au lancement d'une partie et les états partagés
   entre scènes (table → result). */

function SceneRouter({ revealed = true }: { revealed?: boolean }) {
  const {
    scene,
    navigateTo,
    goBack,
    registerBackInterceptor,
    endTransition,
    profile,
    setProfile,
    cfg,
    eventDetailId,
    setEventDetailId,
    eventReturn,
    setEventReturn,
    restoredRoomId,
    clearRestoredRoomId,
    exitToast,
  } = useGame();
  const { animationsOn } = useSettings();
  const motionProfile = useMotionProfile();

  /* ── Accueil gardé monté (keep-alive) ──
     L'accueil est la scène pivot : presque tous les retours y mènent. Le démonter puis le
     reconstruire à chaque aller-retour coûtait ~200 ms de JS et ~800 ms de rastérisation GPU
     (51 calques, 7,6 × la surface de l'écran) : sur téléphone, écran vide ~1 s au retour.
     Il reste donc monté dans un calque fixe SOUS les autres scènes : masqué (visibility),
     inerte et animations en pause dès qu'une scène l'a entièrement recouvert. */
  const allowCrossfade = motionProfile.allowNavigationMotion;
  const [menuMounted, setMenuMounted] = useState(scene === "menu");
  const [menuCovered, setMenuCovered] = useState(scene !== "menu" || !allowCrossfade);
  const onMenu = scene === "menu";
  if (onMenu && !menuMounted) setMenuMounted(true);
  if (onMenu && allowCrossfade && menuCovered) setMenuCovered(false);
  if (onMenu && !allowCrossfade && !menuCovered) setMenuCovered(true);
  /* Calque de scène : ni pour l'accueil (calque permanent ci-dessus), ni pour la table (rendue par
     les overlays MatchLoadingScreen/TableScreen/ResultScreen). Un calque VIDE de 100dvh en z-index 1
     recouvrait sinon la table et captait tous les appuis (cartes, boutons) pendant la partie. */
  const sceneLayer = !onMenu && scene !== "table";
  // Visible pendant le fondu d'entrée de la scène suivante (fondu enchaîné), masqué immédiatement sinon.
  const menuVisible = onMenu || (sceneLayer && allowCrossfade && !menuCovered);
  const sceneRefForPerf = useRef(scene);
  sceneRefForPerf.current = scene;
  const coverMenu = useCallback(() => {
    setMenuCovered(true);
    endTransition();
    navDone(sceneRefForPerf.current);
  }, [endTransition]);
  /* Mesure de navigation (?perf=1) : écran validé ; sans fondu, il est complet dès sa 1re image. */
  useLayoutEffect(() => {
    navCommitted(scene, !allowCrossfade || !(sceneLayer || onMenu));
  }, [scene]); // eslint-disable-line react-hooks/exhaustive-deps -- une mesure par changement d'écran
  useEffect(() => {
    // Sans fondu d'entrée (pas de calque de scène, ou animations de navigation coupées),
    // rien ne signale la fin du recouvrement : on garantit l'état couvert sans re-rendu superflu.
    if (!onMenu && (!sceneLayer || !allowCrossfade)) setMenuCovered(true);
  }, [onMenu, sceneLayer, allowCrossfade]);
  const {
    currentRoom,
    resumeActiveRoom,
    restoreWaitingRoom,
    activeRoomHint,
    refreshActiveRoomHint,
    leaveRoom,
  } = useLobbySession();
  const { user, loading: authLoading } = useAuth();
  // Dos de carte équipé (phase 5) appliqué à toutes les cartes face cachée.
  const myCosmetics = useMyCosmetics(true);
  const inventory = useInventory();
  // Modèles d'animation puis cartes pouvoir publiés depuis l'admin : chargés puis re-rendu à chaque publication.
  useMotifCatalogLoader();
  useMomentPreviewFromUrl();
  useStylePreviewFromUrl();
  usePowerCatalogLoader();
  usePowerCatalogRevision();
  // Pack d'assets système + catalogue audio global choisis dans l'admin.
  useAssetPackSync();
  useAudioCatalogSync();
  // Académie : chaque chapitre fini est récompensé par le serveur, une fois par compte.
  useAcademyRewardSync(cfg);
  // Académie A13 : parcours guidé pour équiper la carte offerte au chapitre 4.
  useEquipTour();
  const academyRewards = useAcademyRewards();
  const academySteps = useSyncExternalStore(academyProgress.subscribe, academyProgress.getSnapshot, academyProgress.getServerSnapshot).steps;
  const equipCardId = academyRewardCard(academyRewards, "ch4");
  // Seul un compte possède des cartes ; sans pouvoirs, pas de chapitre 4 ni de parcours.
  const canEquipTour = Boolean(user && !user.isAnonymous && cfg.maxEquippedPowers > 0 && equipCardId);
  const startEquipTour = useCallback(() => {
    if (!equipCardId) return;
    equipTour.start(equipCardId);
    navigateTo("power_collection");
  }, [equipCardId, navigateTo]);

  /* État partagé entre MatchLoadingScreen, TableScreen et ResultScreen */
  const [gameResult, setGameResult] = useState<Result | null>(null);
  const [gameMise, setGameMise] = useState(cfg.stakes[1]);
  const [gameBotCount, setGameBotCount] = useState(2);
  const [gameDifficulty, setGameDifficulty] = useState<BotDifficulty>("normal");
  const [gameMode, setGameMode] = useState<GameMode>("bot");
  const [eventRunId, setEventRunId] = useState<string | null>(null);
  /** eventId de l'événement en cours (pour le thème de l'overlay de file). */
  const [eventId, setEventId] = useState<string | null>(null);
  /** True tant qu'un événement PvP cherche des adversaires (interface d'attente AVANT la table). */
  const [eventMatchmaking, setEventMatchmaking] = useState(false);
  /** True juste après la complétion d'une file PvP (ouverture de table rapide). */
  const [eventPvpEntry, setEventPvpEntry] = useState(false);
  /** Infos de l'étape courante pour l'overlay de file et l'écran de chargement. */
  const [eventStageLabel, setEventStageLabel] = useState<string>("");
  const [eventRequiredPlayers, setEventRequiredPlayers] = useState<number>(4);
  /** True quand une session de jeu est lancée. */
  const [gameActive, setGameActive] = useState(false);
  /** True tant que l'écran de chargement / ouverture de scène est affiché. */
  const [matchLoading, setMatchLoading] = useState(false);
  /** True dès le pré-montage silencieux de la table (~1 s avant l'ouverture, 60 fps garanti). */
  const [tableMounted, setTableMounted] = useState(false);
  /** True au feu vert de l'Acte III : la table lance la donne et le chrono. */
  const [tableUnlocked, setTableUnlocked] = useState(false);
  /** True si on reprend automatiquement une partie après actualisation. */
  const [resumingMatch, setResumingMatch] = useState(false);
  /** matchId serveur à reconnecter après actualisation sans relancer startMatch. */
  const [reconnectMatchId, setReconnectMatchId] = useState<string | null>(null);
  /** Identifiant monotone de lancement pour réinitialiser proprement la table. */
  const [launchNonce, setLaunchNonce] = useState(0);
  /** Scène de l'Académie jouée sur la table (null : partie normale). */
  const [academyScene, setAcademyScene] = useState<AcademyScene | null>(null);
  /** Partie de fin d'Académie en cours sur la table (vraie donne locale). */
  const [academyFinal, setAcademyFinal] = useState(false);
  /** Parcours en cours (chapitres enchaînés) ; null pour une scène seule. */
  const [academyRun, setAcademyRun] = useState<{ steps: AcademyStep[]; index: number; returnTo?: "rules" } | null>(null);

  /* Refs d'interception du bouton Retour */
  const nextRoundRef = useRef<(() => void) | null>(null);
  const loadingBackRef = useRef<(() => "stay" | "handled") | null>(null);
  const tableBackRef = useRef<(() => "stay" | "handled") | null>(null);
  const resultBackRef = useRef<(() => boolean) | null>(null);
  const lobbyBackRef = useRef<(() => "stay" | "handled") | null>(null);
  const matchmakingBackRef = useRef<(() => "stay" | "handled") | null>(null);
  const tableRestoreAttemptedRef = useRef(false);
  const lobbyRestoreAttemptedRef = useRef<string | null>(null);

  /* Dérivés du lobby (partagés via LobbyContext) */
  const isRoomMode = gameMode === "online" || gameMode === "friends";
  const roomId = currentRoom?.id ?? null;
  const roomPlayers = useMemo(() => currentRoom?.players ?? [], [currentRoom?.players]);
  const roomHostId = currentRoom?.hostId ?? "";
  // Sans la scène de l'Académie : les chapitres s'enchaînent sur la même table.
  const tableKey = `${launchNonce}-${gameMode}-${gameBotCount}-${gameMise}-${gameDifficulty}-${isRoomMode && roomId ? roomId : ""}-${eventRunId ?? ""}-${reconnectMatchId ?? ""}`;

  const displayPlayerCount = isRoomMode
    ? Math.max(2, roomPlayers.length || currentRoom?.maxPlayers || 2)
    : gameMode === "event"
      ? Math.max(2, eventRequiredPlayers || 4)
      : gameBotCount + 1;

  useEffect(() => {
    markPerformance(`navigation:${scene}`);
  }, [scene]);

  /* Garder l'identifiant de salle synchronisé dans l'URL hash (#/lobby?room=...)
     pour pouvoir restaurer la salle d'attente après actualisation. */
  useEffect(() => {
    if (scene === "lobby" && currentRoom?.id && restoredRoomId !== currentRoom.id) {
      navigateTo("lobby", { replace: true, roomId: currentRoom.id });
    }
  }, [scene, currentRoom?.id, restoredRoomId, navigateTo]);

  /* Chargeur d'assets — table : pouvoirs équipés (visuels + sons), dos de
     carte équipé, tapis ; cosmétiques connus des participants. */
  const myEquippedPowers = useMemo(
    () =>
      (user && !user.isAnonymous
        ? devEquippedPowers((inventory.equippedCards ?? []) as PowerCardId[])
        : (profile?.equippedPowers ?? [])) as PowerCardId[],
    [inventory.equippedCards, profile?.equippedPowers, user],
  );

  /* Préchargement d'approche : dès qu'on s'approche de la table (choix du
     mode, lobby, détail d'événement), on charge ses assets au repos après
     la transition d'entrée (évite getComputedStyle + 30+ requêtes pendant le montage). */
  const approachingTable = TABLE_APPROACH_SCENES.has(scene);
  const powersKey = myEquippedPowers.join(",");
  useEffect(() => {
    if (!approachingTable) return;
    const timer = window.setTimeout(() => {
      const manifest = tableManifest({ myPowers: powersKey ? powersKey.split(",") : [], participants: [myCosmetics] });
      prefetchAssets([...manifest.critical, ...manifest.background]);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [approachingTable, powersKey, myCosmetics]);

  /* Approche des autres écrans riches : profil → collection, menu → boutique (+ chunk Jouer).
     Différé après la stabilisation de l'ouverture (évite 24 décodages WebP pendant l'entrée du Salon). */
  useEffect(() => {
    if (!revealed) return;
    const next = SCENE_APPROACH[scene];
    if (!next) return;
    const delayMs = scene === "menu" ? 1400 : 800;
    const timer = window.setTimeout(() => {
      if (scene === "menu") preloadSceneChunk("play");
      prefetchAssets(sceneManifest(next).critical);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [revealed, scene]);

  /* Pour tout écran protégé par LoadingGate, lancer le chunk JS en parallèle des images
     au lieu d'attendre que LoadingGate monte ses enfants (évite une double attente en série). */
  useEffect(() => {
    if (SCENE_GATES[scene]) preloadSceneChunk(scene);
  }, [scene]);

  /* Notifications d'événement : /?event=<id> au démarrage, ou clic sur une
     notification alors que l'app est déjà ouverte (message du service worker). */
  useEffect(() => {
    const open = (id: string | null) => {
      if (!id) return;
      closeTopModal();
      setEventDetailId(id);
      navigateTo("event_detail", { eventDetailId: id });
    };
    open(consumeEventDeepLink());
    const onWorkerMessage = (message: MessageEvent) => open(eventIdFromWorkerMessage(message.data));
    navigator.serviceWorker?.addEventListener("message", onWorkerMessage);
    return () => navigator.serviceWorker?.removeEventListener("message", onWorkerMessage);
  }, [navigateTo, setEventDetailId]);

  useEffect(() => {
    if (!revealed) return;
    schedulePostSplashPreload();
  }, [revealed, scene]);

  /* Suspend le préchargement post-splash (chunks + décodages audio/images des autres écrans)
     pendant un chargement de partie, une partie active ou une file PvP. */
  useEffect(() => {
    if (!gameActive && !matchLoading && !eventMatchmaking && scene !== "table") return;
    return acquireIdlePreloadPause("active-match");
  }, [eventMatchmaking, gameActive, matchLoading, scene]);

  useEffect(() => {
    if (!user) return;
    setProfile((prev) => ({
      ...prev,
      name: user.name,
      emoji: user.emoji,
    }));
  }, [setProfile, user]);

  useEffect(() => {
    if (scene === "events") {
      // Sur le hub Événements, la prochaine étape probable est le détail d'un événement (pas la table).
      // Différé après la stabilisation de l'écran (le survol/appui sur une carte précharge déjà plus tôt).
      const timer = window.setTimeout(() => {
        void SCENE_IMPORTS.EventDetailScreen();
      }, 1200);
      return () => window.clearTimeout(timer);
    }
    if (!["play", "bot_setup", "online_setup", "friends_invite", "lobby", "event_detail"].includes(scene)) return;
    // Après la stabilisation complète : ~500 Ko de JS + CSS à parser ne doivent pas voler le CPU à la transition.
    const timer = window.setTimeout(() => {
      void SCENE_IMPORTS.TableScreen();
      void SCENE_IMPORTS.ResultScreen();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [scene]);

  /* Protection contre actualisation / fermeture accidentelle de l'onglet en pleine partie. */
  useEffect(() => {
    if (!gameActive || gameResult) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [gameActive, gameResult]);

  const enterTable = useCallback((options?: { replace?: boolean; resuming?: boolean; reconnectId?: string | null }) => {
    tableRestoreAttemptedRef.current = true;
    setAcademyScene(null);
    setAcademyRun(null);
    setAcademyFinal(false);
    setResumingMatch(Boolean(options?.resuming));
    setReconnectMatchId(options?.reconnectId ?? null);
    setLaunchNonce((n) => n + 1);
    setGameResult(null);
    setTableMounted(false);
    setTableUnlocked(false);
    setMatchLoading(true);
    setGameActive(true);
    navigateTo("table", { replace: options?.replace });
  }, [navigateTo]);

  /** Étape de l'Académie sur la table déjà ouverte : une scène, ou la partie de fin (vraie donne). */
  const openAcademyStep = useCallback((step: AcademyStep) => {
    setAcademyFinal(Boolean(step.final));
    setAcademyScene(step.final ? null : stepScene(step));
  }, []);

  /* --- Académie : une scène sur la table, sans écran de chargement ni mise --- */
  const startAcademyScene = useCallback((academy: AcademyScene | null) => {
    // Rien à reprendre après actualisation : une scène se rejoue depuis le début.
    clearActiveGameSession();
    tableRestoreAttemptedRef.current = true;
    setAcademyScene(academy);
    setAcademyFinal(false);
    setGameMode("bot");
    // Trois joueurs : toi, Mado et Ya (aussi pour la partie de fin).
    setGameBotCount(academy ? academy.seats.length - 1 : 2);
    setGameMise(0);
    setGameDifficulty("easy");
    setEventRunId(null);
    setEventId(null);
    setEventMatchmaking(false);
    setResumingMatch(false);
    setReconnectMatchId(null);
    setLaunchNonce((n) => n + 1);
    setGameResult(null);
    setMatchLoading(false);
    setTableMounted(true);
    setTableUnlocked(true);
    setGameActive(true);
    navigateTo("table");
  }, [navigateTo]);

  /** Parcours : la première étape s'ouvre sur la table, les suivantes viennent avec « Continuer ». */
  const startAcademyCourse = useCallback((steps: AcademyStep[], returnTo?: "rules") => {
    startAcademyScene(null);
    openAcademyStep(steps[0]);
    setAcademyRun({ steps, index: 0, returnTo });
  }, [openAcademyStep, startAcademyScene]);

  /* --- Porte d'entrée (A5) : un seul passage, puis plus jamais --- */
  const [entryDoorOpen, setEntryDoorOpen] = useState(false);
  const answerEntryDoor = useCallback((choice: EntryDoorChoice) => {
    markEntryDoor(choice);
    setEntryDoorOpen(false);
    // « Je découvre » : le chapitre 1 directement. « Je connais » : le guide, futur hub (chapitre 4 à venir).
    if (choice === "discover") startAcademyCourse(BASICS_COURSE);
    else if (choice === "known") navigateTo("rules");
  }, [navigateTo, startAcademyCourse]);

  useEffect(() => {
    const link = consumeAcademyDeepLink();
    if (link?.course) startAcademyCourse(link.course);
    else if (link?.scene) startAcademyScene(link.scene);
    else if (link?.equipTour) startEquipTour();
    // Tout premier lancement, arrivé sur l'accueil : la porte d'entrée de l'Académie.
    else if (link?.door || shouldOpenEntryDoor(entryDoorAtBoot())) setEntryDoorOpen(true);
    // Une seule lecture du lien, au démarrage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* --- Bot setup --- */
  const handleBotStart = useCallback((
    botCount: number,
    mise: number,
    difficulty: BotDifficulty = "normal",
    options?: { replace?: boolean; resuming?: boolean; reconnectId?: string | null },
  ) => {
    setGameMode("bot");
    setGameBotCount(botCount);
    setGameDifficulty(difficulty);
    setGameMise(mise);
    setEventRunId(null);
    setEventId(null);
    setEventMatchmaking(false);
    saveActiveGameSession({
      mode: "bot",
      mise,
      botCount,
      difficulty,
      matchId: options?.reconnectId ?? null,
    });
    enterTable(options);
  }, [enterTable]);

  /* --- Game starts from lobby --- */
  const startOnlineGame = useCallback((
    room: RoomDoc | null | undefined,
    options?: { replace?: boolean; resuming?: boolean; reconnectId?: string | null },
  ) => {
    if (!room) return;
    const mode: GameMode = room.roomType === "friends" ? "friends" : "online";
    setGameMode(mode);
    setGameMise(room.stake);
    setEventRunId(null);
    setEventId(null);
    setEventMatchmaking(false);
    saveActiveGameSession({
      mode,
      mise: room.stake,
      botCount: Math.max(1, (room.players?.length ?? room.maxPlayers) - 1),
      difficulty: "normal",
      roomId: room.id,
      matchId: options?.reconnectId ?? null,
    });
    enterTable(options);
  }, [enterTable]);

  const handleGameStart = useCallback(() => {
    startOnlineGame(currentRoom);
  }, [currentRoom, startOnlineGame]);

  const handleEventStart = useCallback((
    runId: string,
    mode: "pve" | "pvp" = "pve",
    evtId: string = "",
    stage0?: { title: string; playerCount: number; currentMatchId?: string | null },
    options?: { replace?: boolean; resuming?: boolean; reconnectId?: string | null },
  ) => {
    const stageTitle = stage0?.title ?? "";
    const requiredPlayers = Math.max(2, stage0?.playerCount ?? 4);
    const existingMatchId = options?.reconnectId ?? stage0?.currentMatchId ?? null;
    const needsMatchmaking = mode === "pvp" && !existingMatchId;

    setGameMode("event");
    setEventRunId(runId);
    setEventId(evtId || null);
    if (evtId) setEventDetailId(evtId);
    setGameMise(0);
    setGameBotCount(Math.max(1, requiredPlayers - 1));
    setEventStageLabel(stageTitle);
    setEventRequiredPlayers(requiredPlayers);
    setEventPvpEntry(false);

    if (needsMatchmaking) {
      // PvP : l'interface d'attente s'affiche AVANT d'entrer dans la table.
      // La table ne s'ouvre qu'une fois tous les joueurs réunis (handleEventMatchReady).
      setEventMatchmaking(true);
      setGameResult(null);
      setMatchLoading(false);
      setTableMounted(false);
      setTableUnlocked(false);
      setGameActive(false);
      saveActiveGameSession({
        mode: "event",
        mise: 0,
        botCount: Math.max(1, requiredPlayers - 1),
        difficulty: "normal",
        eventRunId: runId,
        eventId: evtId || null,
        eventMatchmaking: true,
        eventStageLabel: stageTitle,
        eventRequiredPlayers: requiredPlayers,
        matchId: null,
      });
      return;
    }

    setEventMatchmaking(false);
    saveActiveGameSession({
      mode: "event",
      mise: 0,
      botCount: Math.max(1, requiredPlayers - 1),
      difficulty: "normal",
      eventRunId: runId,
      eventId: evtId || null,
      eventMatchmaking: false,
      eventStageLabel: stageTitle,
      eventRequiredPlayers: requiredPlayers,
      matchId: existingMatchId,
    });
    enterTable({ ...options, reconnectId: existingMatchId });
  }, [enterTable, setEventDetailId]);

  const handleEventMatchReady = useCallback((matchId: string) => {
    setEventMatchmaking(false);
    setEventPvpEntry(true);
    saveActiveGameSession({
      mode: "event",
      mise: 0,
      botCount: Math.max(1, eventRequiredPlayers - 1),
      difficulty: "normal",
      eventRunId,
      eventId,
      eventMatchmaking: false,
      eventStageLabel,
      eventRequiredPlayers,
      matchId,
    });
    enterTable({ reconnectId: matchId });
  }, [enterTable, eventId, eventRequiredPlayers, eventRunId, eventStageLabel]);

  const handleEventMatchmakingAbort = useCallback((reason?: string) => {
    setEventMatchmaking(false);
    setEventPvpEntry(false);
    clearActiveGameSession();
    if (reason === "cancelled" || reason === "no_match") {
      setEventReturn(null);
    }
    const targetEventId = eventId ?? eventDetailId;
    if (scene === "table") {
      if (targetEventId) navigateTo("event_detail", { replace: true, eventDetailId: targetEventId });
      else navigateTo("events", { replace: true });
    }
  }, [eventDetailId, eventId, navigateTo, scene, setEventReturn]);

  const handleResumeGame = useCallback(async () => {
    const room = currentRoom?.status === "playing" ? currentRoom : await resumeActiveRoom();
    if (!room) {
      refreshActiveRoomHint();
      return;
    }
    startOnlineGame(room, { resuming: true });
  }, [currentRoom, resumeActiveRoom, refreshActiveRoomHint, startOnlineGame]);

  /* Restauration automatique de la salle d'attente après actualisation (#/lobby?room=...). */
  useEffect(() => {
    if (scene !== "lobby" || currentRoom) return;
    if (authLoading) return;
    if (!restoredRoomId) {
      navigateTo("online_setup", { replace: true });
      return;
    }
    if (lobbyRestoreAttemptedRef.current === restoredRoomId) return;
    lobbyRestoreAttemptedRef.current = restoredRoomId;

    if (!user) {
      clearRestoredRoomId();
      navigateTo("online_setup", { replace: true });
      return;
    }
    let cancelled = false;
    void restoreWaitingRoom(restoredRoomId).then((room) => {
      if (cancelled) return;
      if (!room) {
        clearRestoredRoomId();
        navigateTo("online_setup", { replace: true });
      } else if (room.status === "playing") {
        startOnlineGame(room, { replace: true, resuming: true });
      }
    });
    return () => { cancelled = true; };
  }, [
    authLoading,
    clearRestoredRoomId,
    currentRoom,
    navigateTo,
    restoreWaitingRoom,
    restoredRoomId,
    scene,
    startOnlineGame,
    user,
  ]);

  /* Restauration automatique d'une partie active après actualisation sur #/table. */
  useEffect(() => {
    if (scene !== "table" || gameActive) return;
    if (authLoading) return;
    if (tableRestoreAttemptedRef.current) return;
    tableRestoreAttemptedRef.current = true;

    const saved = loadActiveGameSession();
    if (!saved) {
      navigateTo("menu", { replace: true, resetStack: true });
      return;
    }

    if (saved.mode === "online" || saved.mode === "friends") {
      if (!user) {
        clearActiveGameSession();
        navigateTo("menu", { replace: true, resetStack: true });
        return;
      }
      let cancelled = false;
      void resumeActiveRoom().then((room) => {
        if (cancelled) return;
        if (room) {
          startOnlineGame(room, { replace: true, resuming: true, reconnectId: saved.matchId ?? null });
        } else {
          clearActiveGameSession();
          navigateTo("menu", { replace: true, resetStack: true });
        }
      });
      return () => { cancelled = true; };
    }

    if (saved.mode === "event" && saved.eventRunId) {
      if (!user) {
        clearActiveGameSession();
        navigateTo("events", { replace: true });
        return;
      }
      if (saved.eventId) setEventDetailId(saved.eventId);
      if (saved.eventMatchmaking && !saved.matchId) {
        // Rechargement pendant la file d'attente : revenir sur la fiche et rouvrir l'interface d'attente.
        if (saved.eventId) navigateTo("event_detail", { replace: true, eventDetailId: saved.eventId });
        else navigateTo("events", { replace: true });
      }
      handleEventStart(
        saved.eventRunId,
        saved.eventMatchmaking ? "pvp" : "pve",
        saved.eventId ?? "",
        { title: saved.eventStageLabel ?? "", playerCount: saved.eventRequiredPlayers ?? 4, currentMatchId: saved.matchId ?? null },
        { replace: true, resuming: true, reconnectId: saved.matchId ?? null },
      );
      return;
    }

    if (saved.mode === "bot") {
      const isGuest = !user || user.isAnonymous;
      if (isGuest) {
        handleBotStart(saved.botCount, saved.mise, saved.difficulty, { replace: true, resuming: true });
        return;
      }
      if (saved.matchId) {
        handleBotStart(saved.botCount, saved.mise, saved.difficulty, {
          replace: true,
          resuming: true,
          reconnectId: saved.matchId,
        });
        return;
      }
      // Partie bot serveur actualisée avant création du matchId : revenir au setup sans double-débit.
      clearActiveGameSession();
      navigateTo("bot_setup", { replace: true });
      return;
    }

    clearActiveGameSession();
    navigateTo("menu", { replace: true, resetStack: true });
  }, [
    authLoading,
    gameActive,
    handleBotStart,
    handleEventStart,
    navigateTo,
    resumeActiveRoom,
    scene,
    setEventDetailId,
    startOnlineGame,
    user,
  ]);

  /* Type de la partie reprenable (pilote la chip Reprendre du menu). */
  const resumeRoomType = currentRoom?.status === "playing"
    ? (currentRoom.roomType === "friends" ? "friends" as const : "online" as const)
    : activeRoomHint?.roomType ?? null;

  /* À chaque retour au menu, revalider l'indice (la partie a pu se terminer). */
  useEffect(() => {
    if (scene === "menu") refreshActiveRoomHint();
  }, [scene, refreshActiveRoomHint]);

  /* --- Résultat de partie --- */
  const handleResult = useCallback((result: Result) => {
    markPerformance("result");
    setGameResult(result);
    if (gameMode === "bot") updateActiveGameMatchId(null);
    if (gameMode === "event" && result.eventOutcome) {
      const ev = result.eventOutcome;
      const targetEventId = ev.eventId || eventId || eventDetailId || "";
      if (targetEventId) {
        setEventId(targetEventId);
        setEventDetailId(targetEventId);
        setEventReturn({
          runId: ev.runId,
          eventId: targetEventId,
          stageIndex: ev.stageIndex,
          losses: ev.won ? ev.losses : Math.max(0, ev.losses - 1),
          score: eventReturn?.score,
          rank: eventReturn?.rank ?? null,
          takenAt: Date.now(),
          matchOutcome: ev,
        });
      }
    }
  }, [eventDetailId, eventId, eventReturn?.rank, eventReturn?.score, gameMode, setEventDetailId, setEventReturn]);

  const handleNextRound = useCallback(() => {
    nextRoundRef.current?.();
  }, []);

  const resetActiveGameState = useCallback(() => {
    clearActiveGameSession();
    tableRestoreAttemptedRef.current = false;
    setGameResult(null);
    setTableMounted(false);
    setTableUnlocked(false);
    setMatchLoading(false);
    setGameActive(false);
    setResumingMatch(false);
    setReconnectMatchId(null);
    setEventMatchmaking(false);
    setEventPvpEntry(false);
    setAcademyScene(null);
    setAcademyRun(null);
    setAcademyFinal(false);
    nextRoundRef.current = null;
    if (currentRoom) void leaveRoom().finally(() => refreshActiveRoomHint());
  }, [currentRoom, leaveRoom, refreshActiveRoomHint]);

  const handleReturnToEvent = useCallback(() => {
    const targetEventId = gameResult?.eventOutcome?.eventId || eventId || eventDetailId;
    resetActiveGameState();
    if (targetEventId) {
      setEventDetailId(targetEventId);
      navigateTo("event_detail", { replace: true, eventDetailId: targetEventId });
      return;
    }
    navigateTo("events", { replace: true });
  }, [eventDetailId, eventId, gameResult?.eventOutcome?.eventId, navigateTo, resetActiveGameState, setEventDetailId]);

  const handleMenu = useCallback(() => {
    resetActiveGameState();
    navigateTo("menu", { replace: true, resetStack: true });
  }, [navigateTo, resetActiveGameState]);

  /** « Continuer » en fin de scène : étape suivante sur la même table, ou retour (hub ou menu). */
  const handleAcademyDone = useCallback((outcome?: SceneOutcome, then?: "equip") => {
    // Étape finie (réussie, ou rejeu regardé) : elle compte pour la progression du hub.
    if (academyRun && outcome !== "failure") academyProgress.stepDone(academyRun.steps[academyRun.index].id);
    const next = academyRun?.steps[academyRun.index + 1];
    if (!academyRun || !next || then === "equip") {
      handleMenu();
      // « Viens l'équiper » (fin du chapitre 4) : la carte offerte arrive dans la Collection, le parcours y guide.
      if (then === "equip") startEquipTour();
      else if (academyRun?.returnTo === "rules") navigateTo("rules");
      return;
    }
    setAcademyRun({ ...academyRun, index: academyRun.index + 1 });
    openAcademyStep(next);
  }, [academyRun, handleMenu, navigateTo, openAcademyStep, startEquipTour]);

  /** Dernière étape du chapitre 4, parcours jamais vu : la fin propose « Viens l'équiper ». */
  const academyStepId = academyRun?.steps[academyRun.index]?.id;
  const academyEquipOffer = canEquipTour
    && !(EQUIP_TOUR_STEP_ID in academySteps)
    && academyStepId === POWERS_COURSE.at(-1)?.id;

  const handleLobbyBack = useCallback(() => {
    clearRestoredRoomId();
    lobbyRestoreAttemptedRef.current = null;
    const fallback = currentRoom?.roomType === "friends" ? "friends_invite" : "online_setup";
    goBack(fallback);
  }, [clearRestoredRoomId, currentRoom?.roomType, goBack]);

  const handleMatchIdChange = useCallback((id: string | null) => {
    updateActiveGameMatchId(id);
  }, []);

  const handleReconnectFailed = useCallback(() => {
    clearActiveGameSession();
    tableRestoreAttemptedRef.current = false;
    setTableMounted(false);
    setTableUnlocked(false);
    setMatchLoading(false);
    setGameActive(false);
    setResumingMatch(false);
    setReconnectMatchId(null);
    setEventMatchmaking(false);
    setEventPvpEntry(false);
    const targetEventId = eventId ?? eventDetailId;
    if (gameMode === "event" && targetEventId) {
      setEventDetailId(targetEventId);
      navigateTo("event_detail", { replace: true, eventDetailId: targetEventId });
      return;
    }
    navigateTo(gameMode === "event" ? "events" : gameMode === "bot" ? "bot_setup" : "menu", { replace: true });
  }, [eventDetailId, eventId, gameMode, navigateTo, setEventDetailId]);

  /* Interception propre du bouton Retour (navigateur / matériel Android Capacitor / in-app) :
     - Sur ResultScreen / Revanche : revient au résultat puis quitte proprement (vers l'événement en mode event).
     - Pendant l'interface d'attente PvP : quitte la file proprement vers l'événement.
     - Pendant MatchLoadingScreen : demande confirmation avant d'annuler le lancement.
     - Sur TableScreen en cours : ferme une modale ou ouvre « Quitter la partie ? ».
     - Sur LobbyScreen : demande confirmation si d'autres joueurs attendent, puis quitte la salle. */
  useEffect(() => {
    registerBackInterceptor(() => {
      if (gameResult) {
        const stayedOnResult = resultBackRef.current?.() ?? false;
        return stayedOnResult ? "stay" : "handled";
      }
      if (eventMatchmaking) {
        return matchmakingBackRef.current?.() ?? "stay";
      }
      if (gameActive && matchLoading) {
        return loadingBackRef.current?.() ?? "stay";
      }
      if (gameActive || scene === "table") {
        return tableBackRef.current?.() ?? "stay";
      }
      if (scene === "lobby") {
        return lobbyBackRef.current?.() ?? false;
      }
      return false;
    });
    return () => registerBackInterceptor(null);
  }, [
    eventMatchmaking,
    gameActive,
    gameResult,
    matchLoading,
    registerBackInterceptor,
    scene,
  ]);

  /* Rendu de la scène courante (hors table/result, gérés séparément en overlay).
     Les écrans riches en images passent par la porte de chargement. */
  const renderScene = (): ReactNode => {
    const content = renderSceneContent();
    const gate = SCENE_GATES[scene];
    if (!gate) return content;
    return <LoadingGate key={scene} name={scene} title={gate} maxWaitMs={4000} manifest={() => sceneManifest(scene)}>{content}</LoadingGate>;
  };

  const renderSceneContent = (): ReactNode => {
    switch (scene) {
      case "menu": return null; // rendu une seule fois, dans son calque permanent (voir menuMounted)
      case "profile": return <ProfileScreen />;
      case "leaderboard": return <LeaderboardScreen />;
      case "friends": return <FriendsScreen />;
      case "players": return <PlayersScreen />;
      case "friend_requests": return <FriendRequestsScreen />;
      case "notifications": return <NotificationsScreen />;
      case "messages": return <MessagesScreen />;
      case "chat": return <ChatScreen />;
      case "public_profile": return <PublicProfileScreen />;
      case "options": return <OptionsScreen />;
      case "history": return <HistoryScreen />;
      case "rules": return (
        <RulesScreen
          onPlayChapter={(chapter) => startAcademyCourse(chapter.steps, "rules")}
          onEquipTour={canEquipTour ? startEquipTour : undefined}
        />
      );
      case "power_shop": return <ShopScreen />;
      case "power_collection": return <PowerCollectionScreen />;
      case "play": return <PlayHubScreen onBotStart={handleBotStart} />;
      case "shop": return <ShopScreen />;
      case "events": return <EventsScreen />;
      case "event_detail": return <EventDetailScreen onStart={handleEventStart} waitingInMatchmaking={eventMatchmaking} />;
      case "season": return <SeasonScreen />;
      case "wallet": return <WalletScreen />;
      case "minigames": return <MiniGamesScreen />;
      case "bot_setup": return <BotSetupScreen onStart={handleBotStart} />;
      case "online_setup": return <OnlineSetupScreen onBotStart={handleBotStart} />;
      case "friends_invite": return <FriendsSetupScreen onBotStart={handleBotStart} />;
      case "lobby":
        return roomId ? (
          <LobbyScreen
            onGameStart={handleGameStart}
            onBack={handleLobbyBack}
            onBackRequestRef={lobbyBackRef}
          />
        ) : (
          <div className="nj-shell" aria-busy="true" aria-label="Reconnexion à la salle d'attente" />
        );
      default: return null; // "table" : géré par MatchLoadingScreen + TableScreen ci-dessous
    }
  };

  return (
    <MotionConfig reducedMotion={motionProfile.enabled ? "user" : "always"}>
      <div
        className={[
          motionProfile.enabled ? "nj-motion-on" : motionProfile.reduced ? "nj-motion-reduced" : "nj-motion-off",
          `nj-motion-level-${motionProfile.mode}`,
          animationsOn ? "nj-animations-enabled" : "nj-animations-disabled",
        ].join(" ")}
        style={{ minHeight: "100vh", position: "relative" }}
      >
        {menuMounted && (
          <div
            className={menuVisible ? undefined : "nj-scene-dormant"}
            aria-hidden={onMenu && revealed ? undefined : true}
            inert={!onMenu || !revealed}
            style={{ position: "fixed", inset: 0, zIndex: 0, visibility: menuVisible ? "visible" : "hidden" }}
          >
            <MenuScreen
              resumeRoomType={resumeRoomType}
              onResumeGame={handleResumeGame}
              dormant={!onMenu || !revealed}
              revealed={revealed}
            />
          </div>
        )}

        {motionProfile.allowNavigationMotion ? (
          <AnimatePresence
            mode="wait"
            initial={false}
            onExitComplete={() => {
              endTransition();
              navDone(sceneRefForPerf.current);
            }}
          >
            {sceneLayer && (
              <motion.div
                key={scene}
                variants={motionProfile.reduced ? reducedSceneVariants : sceneVariants}
                initial="out"
                animate="in"
                exit="exit"
                onAnimationComplete={(definition) => {
                  if (definition === "in") coverMenu();
                }}
                style={{ minHeight: "100dvh", willChange: "opacity", position: "relative", zIndex: 1 }}
              >
                {renderScene()}
              </motion.div>
            )}
          </AnimatePresence>
        ) : (
          sceneLayer && <div style={{ minHeight: "100dvh", position: "relative", zIndex: 1 }}>{renderScene()}</div>
        )}

        {/* Écran de chargement plein écran + cinématique d'ouverture en 3 actes
            (portes acajou/laiton à sceau fendu, faisceau d'or, envolée de cartes). */}
        {gameActive && matchLoading && (
          <MatchLoadingScreen
            key={`loader-${tableKey}`}
            gameMode={gameMode}
            mise={gameMise}
            playerCount={displayPlayerCount}
            difficulty={gameDifficulty}
            stageLabel={eventStageLabel}
            equippedPowers={myEquippedPowers}
            participants={[myCosmetics]}
            resuming={resumingMatch}
            minDisplayMs={eventPvpEntry ? 1800 : 5000}
            maxWaitMs={isRoomMode || eventPvpEntry ? 8000 : 10000}
            onPreMountTable={() => setTableMounted(true)}
            onUnlockGame={() => {
              setTableMounted(true);
              setTableUnlocked(true);
            }}
            onReady={() => {
              setTableMounted(true);
              setTableUnlocked(true);
              setMatchLoading(false);
            }}
            onCancel={gameMode === "bot" ? handleMenu : undefined}
            onBackRequestRef={loadingBackRef}
          />
        )}

        {/* TableScreen — pré-monté derrière les portes opaques (~1 s avant
            l'ouverture) pour garantir 60 fps pendant la cinématique, puis
            déverrouillé (donne + chrono) pile à l'Acte III (« À table ! »). */}
        {gameActive && tableMounted && (
          <TableScreen
            key={tableKey}
            gameMode={gameMode}
            initialBotCount={gameBotCount}
            initialMise={gameMise}
            initialDifficulty={gameDifficulty}
            roomId={isRoomMode ? roomId ?? undefined : undefined}
            roomPlayers={isRoomMode && roomPlayers.length > 0 ? roomPlayers as RoomPlayer[] : undefined}
            roomHostId={isRoomMode ? roomHostId || undefined : undefined}
            eventRunId={eventRunId ?? undefined}
            reconnectMatchId={reconnectMatchId ?? undefined}
            onMatchIdChange={handleMatchIdChange}
            onReconnectFailed={handleReconnectFailed}
            onResult={handleResult}
            onRoundRestart={() => {
              setGameResult(null);
            }}
            onMenu={gameMode === "event" ? handleReturnToEvent : handleMenu}
            onNextRoundRef={nextRoundRef}
            onBackRequestRef={tableBackRef}
            paused={Boolean(gameResult)}
            waitForReveal={!tableUnlocked}
            academyScene={academyScene ?? undefined}
            academyTitle={academyRun?.steps[academyRun.index]?.title}
            academyFinal={academyFinal}
            academyEquipOffer={academyEquipOffer}
            onAcademyDone={handleAcademyDone}
          />
        )}

        {/* Coach de l'Académie : un seul calque, au-dessus de la table et des écrans. */}
        <CoachLayer />

        {revealed && entryDoorOpen && (
          <EntryDoor
            onDiscover={() => answerEntryDoor("discover")}
            onKnown={() => answerEntryDoor("known")}
            onSkip={() => answerEntryDoor("skipped")}
          />
        )}

        {/* Interface d'attente de joueurs PvP — affichée AVANT d'entrer dans la table.
            L'entrée dans la table ne se déclenche qu'une fois le groupe complet. */}
        {eventMatchmaking && !gameActive && eventRunId && eventId && (
          <EventMatchmakingOverlay
            key={`mm-${eventRunId}`}
            runId={eventRunId}
            eventId={eventId}
            stageTitle={eventStageLabel}
            requiredPlayers={eventRequiredPlayers}
            onMatchStart={handleEventMatchReady}
            onAbort={handleEventMatchmakingAbort}
            onBackRequestRef={matchmakingBackRef}
          />
        )}

        {/* ResultScreen — overlay plein écran par-dessus la table */}
        {gameResult && (
          <ResultScreen
            result={gameResult}
            gameMode={gameMode}
            mise={gameMise}
            onNext={handleNextRound}
            onMenu={handleMenu}
            onReturnToEvent={gameMode === "event" ? handleReturnToEvent : undefined}
            canNext={gameMode !== "event" && !!profile && profile.balance >= gameMise}
            nextRequiresConsensus={gameMode === "online" || gameMode === "friends"}
            onBackRequestRef={resultBackRef}
          />
        )}

        {/* Toast discret mobile Capacitor (double-retour pour quitter à la racine) */}
        {exitToast && (
          <div
            role="status"
            aria-live="polite"
            style={{
              position: "fixed",
              left: "50%",
              bottom: "max(24px, env(safe-area-inset-bottom))",
              transform: "translateX(-50%)",
              zIndex: 500,
              padding: "10px 18px",
              borderRadius: 999,
              border: "1px solid rgba(255, 212, 92, 0.52)",
              background: "rgba(17, 13, 10, 0.94)",
              color: "#fff8ea",
              fontSize: "0.84rem",
              fontWeight: 700,
              boxShadow: "0 12px 30px rgba(0, 0, 0, 0.55)",
              whiteSpace: "nowrap",
              pointerEvents: "none",
            }}
          >
            {exitToast}
          </div>
        )}

        <PerformanceHud />
      </div>
    </MotionConfig>
  );
}

/* ═══════════════ Composant racine ═══════════════ */
export default function NjamboApp({ revealed = true }: { revealed?: boolean }) {
  return (
    <AuthProvider>
      <EconomyProvider>
        <SettingsProvider>
          <GameProvider>
            <MotionProfileProvider clientOnly revealed={revealed}>
              <LobbyProvider>
                <SceneRouter revealed={revealed} />
              </LobbyProvider>
            </MotionProfileProvider>
          </GameProvider>
        </SettingsProvider>
      </EconomyProvider>
    </AuthProvider>
  );
}
