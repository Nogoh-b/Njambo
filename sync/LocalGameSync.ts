/* ═══════════════ sync/LocalGameSync.ts ═══════════════
   Implémentation locale du GameSync pour le mode bot.
   Contient toute la logique de jeu (deck, deal, plays, resolve).
   Le TableScreen ne fait que le rendu + appelle playCard(). */

import { buildDeck, shuffle } from "@/engine/deck";
import { depositToss } from "@/engine/depositToss";
import {
  checkInstantWin,
  lastCardDoubles,
  legalCards,
  nextTrickSeat,
  trickWinner,
} from "@/engine/rules";
import { botChooseCard } from "@/engine/bot";
import {
  botPowerActivationChance,
  botPowerTargetCount,
  isBotPlayablePower,
  selectBotPowerLoadout,
} from "@/engine/botPowers";
import { canActivatePower } from "@/engine/power/canActivate";
import { pushPowerHistory, revealedHandsOf, runPowerActivation, type PowerHistoryEntry } from "@/engine/power/activate";
import { bluffHand } from "@/engine/power/bluff";
import { resolveTargets } from "@/engine/power/targets";
import { PowerRuntimeState } from "@/engine/power/runtimeState";
import {
  applyTrickPowerRewards,
  consumeNextCardModifiers,
} from "@/engine/power/rewards";
import type { PowerChoices, PowerStateAdapter } from "@/engine/power";
import { POWER_CARDS_BY_ID } from "@/config/powerCards";
import { getPowerModule, listPowerModules, powerScriptOf } from "@/config/powers";
import { powerDrawPool } from "@/engine/power/draw";
import { powerAnimationBudgetMs } from "@/engine/power/animBudget";
import { DEV } from "@/config/devConfig";
import { dealDurationMs, matchCountFor, seriesWinner } from "@/domain/gameplayConfig";
import type { BOTS as BotsType } from "@/data/mock";
import type {
  BotDifficulty,
  Card,
  DepositedCard,
  GameConfig,
  GameState,
  GameSyncActions,
  Phase,
  Player,
  PowerCardActivation,
  PowerCardId,
  ActivePowerEffect,
  Result,
  SyncStatus,
  TrickPlay,
  WinInfo,
  Profile,
} from "@/types/game";

interface LocalSyncOptions {
  profile: Profile;
  bots: typeof BotsType;
  cfg: GameConfig;
  getConfig?: () => GameConfig;
  mise: number;
  initialBotCount: number;
  difficulty?: BotDifficulty;
  onResult: (result: Result) => void;
  onUpdateBalance: (balance: number) => void;
  onBanner: (text: string) => void;
}

type Unsubscribe = () => void;

export class LocalGameSync implements GameSyncActions {
  private players: Player[] = [];
  private phase: Phase = "idle";
  private trickNo = 1;
  private leader = 0;
  private turnIdx = 0;
  private turnDirection: 1 | -1 = 1;
  private trickPlays: TrickPlay[] = [];
  private pot = 0;
  private dominantIdx: number | null = null;
  private result: Result | null = null;
  private seriesRound = 1;
  private seriesWinners: number[] = [];
  private get seriesTotal() { return matchCountFor(this.opts.cfg, "bot", this.opts.initialBotCount + 1); }

  /** Pioche restante (pour Vent du Nord). */
  private deck: Card[] = [];
  /** Effets de pouvoir actifs sur le pli courant. */
  private activePowerEffects: ActivePowerEffect[] = [];
  /** Restrictions de jeu, timers gelés et pénalités différées (moteur partagé). */
  private powerRuntime = new PowerRuntimeState();
  /** Pouvoirs joués pendant la manche (Écho du Tam-tam). */
  private powerHistory: PowerHistoryEntry[] = [];
  /** Graine incrémentée à chaque nouvelle partie/donne pour varier les cartes IA. */
  private roundSeed = 0;
  /** Animations actives (TableScreen) : cadence la pause après le pouvoir d'un bot. */
  private motionEnabled = true;

  /** Port du moteur générique vers l'état local (tout est indexé par seat = idx). */
  private buildAdapter(): PowerStateAdapter {
    return {
      maxCardValue: this.opts.cfg.ranks.max,
      getState: () => this.buildGameState(),
      getDeck: () => this.deck,
      setDeck: (deck) => {
        this.deck = deck;
      },
      setHand: (seat, hand) => {
        const ps = this.players.map((p) => ({ ...p }));
        if (ps[seat]) ps[seat].hand = hand;
        this.players = ps;
      },
      setTurnDirection: (direction) => { this.turnDirection = direction; },
      setTemporaryPowers: (seat, temporaryPowers) => {
        this.players = this.players.map((player, index) => index === seat ? { ...player, temporaryPowers } : player);
      },
      addPot: (amount) => {
        this.pot += amount;
      },
      multiplyPot: (factor) => {
        this.pot *= factor;
      },
      pushEffect: (effect) => {
        this.activePowerEffects.push(effect);
      },
      takeEffect: (pred) => {
        const found = this.activePowerEffects.find(pred);
        if (found) {
          this.activePowerEffects = this.activePowerEffects.filter((e) => e !== found);
        }
        return found;
      },
      freezeTimer: (seat, untilMs) => this.powerRuntime.freeze(seat, untilMs),
      applyTimerDelta: (seat, seconds) => this.applyTimerDelta(seat, seconds),
      addPendingTimerPenalty: (seat, seconds) => this.powerRuntime.addTimerPenalty(seat, seconds),
      setPlayRestriction: (seat, restriction) => this.powerRuntime.setRestriction(seat, restriction),
    };
  }

  private adapter: PowerStateAdapter | null = null;

  private getAdapter(): PowerStateAdapter {
    if (!this.adapter) this.adapter = this.buildAdapter();
    return this.adapter;
  }

  private opts: LocalSyncOptions;
  private timerHandle: ReturnType<typeof setTimeout> | null = null;
  private botHandle: ReturnType<typeof setTimeout> | null = null;
  /** Fin de la pause qui suit la carte d'une IA (atterrissage + lecture). */
  private botAfterPlayUntil = 0;
  private dealHandle: ReturnType<typeof setTimeout> | null = null;
  private shuffleBannerHandle: ReturnType<typeof setTimeout> | null = null;
  private trickHandle: ReturnType<typeof setTimeout> | null = null;
  private bannerHandle: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  private stopAllTimers() {
    this.stopTimer();
    if (this.botHandle) {
      clearTimeout(this.botHandle);
      this.botHandle = null;
    }
    if (this.dealHandle) {
      clearTimeout(this.dealHandle);
      this.dealHandle = null;
    }
    if (this.shuffleBannerHandle) {
      clearTimeout(this.shuffleBannerHandle);
      this.shuffleBannerHandle = null;
    }
    if (this.trickHandle) {
      clearTimeout(this.trickHandle);
      this.trickHandle = null;
    }
    if (this.bannerHandle) {
      clearTimeout(this.bannerHandle);
      this.bannerHandle = null;
    }
  }

  private flashBanner(text: string, ms: number) {
    if (this.destroyed || this.phase === "result") return;
    if (this.bannerHandle) clearTimeout(this.bannerHandle);
    this.opts.onBanner(text);
    this.bannerHandle = setTimeout(() => {
      this.bannerHandle = null;
      if (!this.destroyed && this.phase !== "result") this.opts.onBanner("");
    }, ms);
  }

  /* Listeners */
  private stateListeners = new Set<(state: GameState) => void>();
  private playCardListeners = new Set<(play: { playerIdx: number; cardIdx: number; card: Card }) => void>();
  private trickEndListeners = new Set<(winnerIdx: number) => void>();
  private roundEndListeners = new Set<(result: Result) => void>();
  private timerListeners = new Set<(seconds: number) => void>();
  private syncStatusListeners = new Set<(status: SyncStatus) => void>();
  private powerActivatedListeners = new Set<(activation: PowerCardActivation) => void>();

  private seconds = 0;

  constructor(opts: LocalSyncOptions) {
    this.opts = opts;
  }

  /* ── Démarrer la partie ── */
  start() {
    const { profile, bots, cfg, initialBotCount } = this.opts;
    const equippedPowers = DEV.unlimitedPowers ? profile.equippedPowers : profile.equippedPowers?.slice(0, cfg.maxEquippedPowers);
    const ps: Player[] = [{ ...profile, equippedPowers, isYou: true, hand: [], deposit: [] }];
    for (let i = 0; i < initialBotCount; i++)
      ps.push({ ...bots[i], balance: cfg.startingBalance, isYou: false, hand: [], deposit: [] });
    this.dealRound(ps, cfg.firstLeaderIndex);
  }

  /* ── Manche suivante ── */
  nextRound() {
    if (!this.result) return;
    if (this.opts.getConfig) this.opts.cfg = this.opts.getConfig();
    this.players = this.players.map((player) => ({ ...player, equippedPowers: (player.isYou ? this.opts.profile.equippedPowers : player.equippedPowers)?.slice(0, this.opts.cfg.maxEquippedPowers) }));
    this.seriesRound = 1;
    this.seriesWinners = [];
    const winIdx = this.result.winnerIdx;
    const newLeader = this.opts.cfg.winnerPlaysLastNextRound
      ? (winIdx + 1) % this.players.length
      : this.opts.cfg.firstLeaderIndex;
    this.dealRound(this.players, newLeader);
  }

  /* ═══════════════ Logique de jeu ═══════════════ */

  private botPowerLoadout(playerIdx: number, humanEquippedCount: number): PowerCardId[] {
    if (playerIdx === 0) return [];
    const targetCount = botPowerTargetCount(humanEquippedCount, this.opts.cfg.maxEquippedPowers);
    if (targetCount === 0) return [];
    const availableCards = listPowerModules()
      .filter(isBotPlayablePower)
      .map((mod) => mod.def.id);
    return selectBotPowerLoadout({
      count: targetCount,
      difficulty: this.opts.difficulty ?? "normal",
      seatIndex: playerIdx,
      availableCards,
      seed: this.roundSeed,
    });
  }

  private dealRound(basePlayers: Player[], leaderIdx: number, continuing = false) {
    if (this.destroyed) return;
    // Annuler tout timer/distribution/pli précédent (évite un double deal ou bot résiduel)
    this.stopAllTimers();
    const { cfg, mise } = this.opts;
    if (!continuing) this.roundSeed += 1;
    const humanEquippedCount = (basePlayers.find((p) => p.isYou)?.equippedPowers ?? []).length;
    const ps: Player[] = basePlayers.map((p, index) => ({
      ...p,
      hand: [],
      deposit: [],
      powerActivations: continuing ? p.powerActivations : [],
      temporaryPowers: [],
      equippedPowers: p.isYou
        ? p.equippedPowers
        : continuing && p.equippedPowers
          ? p.equippedPowers
          : this.botPowerLoadout(index, humanEquippedCount),
    }));
    if (!continuing) ps.forEach((p) => (p.balance -= mise));
    const deck = shuffle(buildDeck(cfg));
    for (let k = 0; k < cfg.cardsPerPlayer; k++) for (const p of ps) p.hand.push(deck.shift()!);

    this.players = ps;
    if (!continuing) this.pot = mise * ps.length;
    this.trickNo = 1;
    this.trickPlays = [];
    this.dominantIdx = null;
    this.result = null;
    this.deck = deck; // Garder la pioche restante pour Vent du Nord
    this.activePowerEffects = [];
    this.powerRuntime.reset();
    this.turnDirection = 1;
    this.powerHistory = [];
    this.botAfterPlayUntil = 0;
    this.leader = leaderIdx;
    this.phase = "dealing";
    this.emitState();

    const shuffleMs = this.motionEnabled ? (cfg.anim.dealShuffle ?? 0) : 0;
    const rotateMs = this.motionEnabled ? (cfg.anim.dealRotate ?? 0) : 0;
    if (shuffleMs > 0) {
      this.opts.onBanner("Mélange des cartes…");
      this.shuffleBannerHandle = setTimeout(() => {
        this.shuffleBannerHandle = null;
        if (!this.destroyed && this.phase === "dealing") {
          this.opts.onBanner("Distribution…");
        }
      }, shuffleMs);
    } else {
      this.opts.onBanner("Distribution…");
    }

    const dealTime = dealDurationMs(
      { perCardMs: cfg.anim.dealPerCard, flightMs: cfg.anim.dealFlight, shuffleMs, rotateMs },
      ps.length,
      cfg.cardsPerPlayer,
    ) + 180;

    this.dealHandle = setTimeout(() => {
      this.dealHandle = null;
      if (this.destroyed) return;
      this.opts.onBanner("");
      const inst = checkInstantWin(ps, cfg);
      if (inst) {
        this.resolveWin(ps, inst.winnerIdx, {
          type: "instant",
          winnerIdx: inst.winnerIdx,
          reason: inst.reason,
          total: inst.total,
          doubles: inst.doubles,
        });
        return;
      }
      this.turnIdx = leaderIdx;
      this.phase = "turns";
      this.startTurnSeconds();
      this.emitState();
      this.startTimer();
      this.scheduleBotTurn();
    }, dealTime);
  }

  /* ── Interface GameSyncActions.playCard ── */
  playCard = (cardIdx: number) => {
    if (this.phase !== "turns" || this.turnIdx !== 0) return; // seul le joueur humain appelle ça directement
    // Restriction de jeu (Coupe-Circuit, Filet…) : la carte imposée remplace le choix
    const led = this.trickPlays[0]?.card.suit ?? null;
    const forcedIdx = this.powerRuntime.resolveForcedPlay(0, this.players[0].hand, led);
    if (forcedIdx !== null) {
      this.executePlay(0, forcedIdx);
      return;
    }
    this.executePlay(0, cardIdx);
  };

  /* ── Interface GameSyncActions.usePowerCard ── */
  usePowerCard = (cardId: PowerCardId, targetIdx?: number, choices?: PowerChoices) => {
    if (this.phase !== "turns") return;

    const me = this.players[0];
    if (!me) return;

    // Vérifier que la carte est équipée
    const equipped = me.equippedPowers ?? [];
    if (!equipped.includes(cardId) && !me.temporaryPowers?.includes(cardId)) return;

    // Vérifier qu'elle n'est pas déjà utilisée (bypass en dev : usage illimité)
    const activations = me.powerActivations ?? [];
    if (!DEV.unlimitedPowers && activations.some((a) => a.cardId === cardId && a.used)) return;

    this.activatePower(cardId, 0, targetIdx, choices);
  };

  /**
   * Chemin d'activation COMMUN humain/bot, entièrement générique :
   * ciblage → validation → interception (bouclier/masque) → interprétation
   * du script → application des ops. La carte n'est pas consommée si le
   * script n'a aucun effet concret (resolved.impact === false).
   */
  private activatePower(
    cardId: PowerCardId,
    activatedBy: number,
    requestedTarget?: number,
    choices?: PowerChoices,
  ): boolean {
    // Interrupteur d'urgence (admin) : carte coupée = refusée partout, bots compris.
    if (POWER_CARDS_BY_ID[cardId]?.disabled) {
      if (activatedBy === 0) this.flashBanner("Cette carte est temporairement désactivée.", 2000);
      return false;
    }
    const isTemporary = this.players[activatedBy]?.temporaryPowers?.includes(cardId) ?? false;
    const script = powerScriptOf(cardId);
    const targets = resolveTargets(script.target, {
      activatedBy,
      playerCount: this.players.length,
      requested: requestedTarget,
    });
    const ctx = {
      state: this.buildGameState(),
      activatedBy,
      targets,
      deck: this.deck,
      maxValue: this.opts.cfg.ranks.max,
      drawPool: powerDrawPool(listPowerModules()),
      choices,
    };

    if (canActivatePower(script, ctx)) return false;

    // Écho → Silence → interception (bouclier, masque, miroir) → interprétation → application (moteur partagé).
    const outcome = runPowerActivation({
      cardId,
      script,
      ctx,
      effects: this.activePowerEffects,
      adapter: this.getAdapter(),
      trickNo: this.trickNo,
      history: this.powerHistory,
      scriptOf: (id) => getPowerModule(id)?.script,
    });
    const blocked = Boolean(outcome.blockedBy);
    const bluffedByCardId = outcome.bluffedBy?.cardId;
    if (!blocked && !outcome.bluffedBy) {
      if (outcome.used) {
        const def = POWER_CARDS_BY_ID[cardId];
        if (def) this.flashBanner(`${def.name} !`, 2000);
      } else if (activatedBy === 0) {
        // Sans effet réel (ex: Marché de Nuit sans carte plus forte dans la
        // pioche, Écho sans pouvoir à copier) → la carte n'est PAS consommée, on informe juste le joueur.
        const name = POWER_CARDS_BY_ID[cardId]?.name ?? "Pouvoir";
        this.flashBanner(outcome.noEffectReason ? `${name} — ${outcome.noEffectReason}` : `${name} — aucun effet, carte non consommée`, 2000);
      }
    }
    this.powerHistory = pushPowerHistory(this.powerHistory, outcome.historyEntry);
    const revealed = revealedHandsOf(
      outcome,
      (seat) => this.players[seat]?.hand ?? [],
      (seat) => bluffHand(ctx.state, activatedBy, seat),
    );

    // Bloquée = consommée quand même (elle a été contrée)
    const consumed = outcome.used;
    const uidOf = (seat: number) => (seat === 0 ? "local" : `bot-${seat}`);
    const blockedBy = outcome.blockedBy;
    const activation: PowerCardActivation = {
      cardId,
      activatedByUid: uidOf(activatedBy),
      targetUid: outcome.targets[0] !== undefined ? uidOf(outcome.targets[0]) : undefined,
      trickNo: this.trickNo,
      used: consumed,
      playId: `local-${Date.now()}-${Math.random()}`,
      blockedByCardId: blockedBy?.cardId,
      ...(blockedBy && outcome.blockMode === "counter" ? { counteredByCardId: blockedBy.cardId, blockedByUid: uidOf(blockedBy.activatedBy) } : {}),
      ...(blockedBy && outcome.blockMode === "reflect" ? { reflectedByCardId: blockedBy.cardId } : {}),
      ...(outcome.echoOfCardId ? { echoOfCardId: outcome.echoOfCardId } : {}),
      // Je suis l'attaquant : je ne sais pas que j'ai été trompé (même règle que le serveur).
      bluffedByCardId: activatedBy === 0 ? undefined : bluffedByCardId,
      consumedCardIds: consumed && !isTemporary ? [cardId] : [],
      resolved: activatedBy !== 0 && outcome.resolved?.drawnPowerIds
        ? { ...outcome.resolved, drawnPowerIds: undefined }
        : outcome.resolved,
      scriptVersion: 1,
      ...revealed,
    };

    const ps = this.players.map((p) => ({ ...p }));
    if (!ps[activatedBy].powerActivations) ps[activatedBy].powerActivations = [];
    ps[activatedBy].powerActivations!.push(activation);
    if (consumed && isTemporary) {
      ps[activatedBy].temporaryPowers = ps[activatedBy].temporaryPowers?.filter((id) => id !== cardId);
    }
    this.players = ps;

    // Activation secrète d'un bot (Masque du Bluffeur) : je ne la vois pas.
    if (!(outcome.script.secret && activatedBy !== 0)) this.powerActivatedListeners.forEach((cb) => cb(activation));
    this.emitState();
    return true;
  }

  private executePlay(playerIdx: number, cardIdx: number) {
    if (this.phase !== "turns" || this.turnIdx !== playerIdx) return;
    const led = this.trickPlays[0]?.card.suit ?? null;
    const legal = legalCards(this.players[playerIdx].hand, led);
    if (!legal.includes(cardIdx)) return;

    let restrictedIdx = this.powerRuntime.resolvePlay(
      playerIdx,
      this.players[playerIdx].hand,
      led,
      cardIdx,
    );
    if (restrictedIdx === null && !this.players[playerIdx].isYou) {
      for (const alternative of legal) {
        if (alternative === cardIdx) continue;
        restrictedIdx = this.powerRuntime.resolvePlay(
          playerIdx,
          this.players[playerIdx].hand,
          led,
          alternative,
        );
        if (restrictedIdx !== null) break;
      }
    }
    if (restrictedIdx === null) {
      this.flashBanner("Cette carte est bloquée — choisis-en une autre.", 1600);
      return;
    }
    cardIdx = restrictedIdx;

    // Pause systématique après chaque coup (humain ET bot) : laisse la carte
    // atterrir puis l'arche/main sortir de surbrillance avant le tour suivant.
    const { dropFlight, landSettle, botAfterPlay } = this.opts.cfg.anim;
    this.botAfterPlayUntil = Date.now() + dropFlight + landSettle + botAfterPlay;

    const card = this.players[playerIdx].hand[cardIdx];
    // Jeté calculé depuis la carte : le vol de la table vise exactement cette place.
    const drop = depositToss(card.id);

    // Émettre l'événement playCard pour l'animation
    this.playCardListeners.forEach((cb) => cb({ playerIdx, cardIdx, card }));

    this.commitPlay(playerIdx, cardIdx, drop);
  }

  private commitPlay(playerIdx: number, cardIdx: number, drop: { dropRot?: number; dx?: number; dy?: number }) {
    const ps = this.players.map((p) => ({ ...p, hand: [...p.hand], deposit: [...p.deposit] }));
    const removed = ps[playerIdx].hand.splice(cardIdx, 1)[0];
    // Modificateurs « prochaine carte » (Éclair, Pagne Changeant) — helper partagé
    const modifiers = consumeNextCardModifiers(
      this.activePowerEffects,
      playerIdx,
      removed,
      this.trickPlays[0]?.card.suit ?? null,
      this.opts.cfg.ranks.max,
    );
    this.activePowerEffects = modifiers.effects;
    const resolvedCard = modifiers.card;
    const card: DepositedCard = { ...resolvedCard, ...drop };
    ps[playerIdx].deposit.push(card);
    this.trickPlays = [...this.trickPlays, { playerIdx, card: { ...resolvedCard } }];
    this.players = ps;

    if (this.trickPlays.length === ps.length) {
      const led = this.trickPlays[0].card.suit;
      const win = trickWinner(this.trickPlays, led);
      // Dernier pli : les bonus « si tu gagnes la manche » se règlent maintenant.
      const rewards = applyTrickPowerRewards(this.activePowerEffects, this.trickNo, win, this.pot, this.trickNo >= this.opts.cfg.cardsPerPlayer);
      this.pot = rewards.pot;
      this.activePowerEffects = rewards.effects;
      this.dominantIdx = win;
      this.phase = "trickEnd";
      this.stopTimer();
      this.emitState();
      this.opts.onBanner(`${ps[win].name} domine le tour`);
      this.trickEndListeners.forEach((cb) => cb(win));

      this.trickHandle = setTimeout(() => {
        this.trickHandle = null;
        if (this.destroyed || this.phase === "result") return;
        this.opts.onBanner("");
        this.dominantIdx = null;
        if (this.trickNo >= this.opts.cfg.cardsPerPlayer) {
          const lastCard = this.trickPlays.find((p) => p.playerIdx === win)!.card;
          this.resolveWin(ps, win, {
            type: "lastTrick",
            winnerIdx: win,
            doubles: lastCardDoubles(lastCard, this.opts.cfg),
            lastCard,
          });
        } else {
          this.trickNo++;
          this.trickPlays = [];
          this.leader = win;
          this.turnIdx = win;
          this.phase = "turns";
          this.startTurnSeconds();
          this.emitState();
          this.startTimer();
          this.scheduleBotTurn();
        }
      }, Math.max(this.opts.cfg.anim.trickPause, this.botAfterPlayUntil - Date.now()));
    } else {
      // Leader courant en direct sur le pli : la couronne suit la carte dominante à chaque pose.
      const led = this.trickPlays[0].card.suit;
      this.dominantIdx = trickWinner(this.trickPlays, led);
      this.turnIdx = nextTrickSeat(playerIdx, ps.length, this.turnDirection, (seat) =>
        !this.trickPlays.some((play) => play.playerIdx === seat));
      const afterPlay = this.botAfterPlayUntil - Date.now();
      if (afterPlay > 0) {
        this.phase = "trickEnd";
        this.stopTimer();
        this.emitState();
        this.trickHandle = setTimeout(() => {
          if (this.destroyed) return;
          this.phase = "turns";
          this.startTurnSeconds();
          this.emitState();
          this.startTimer();
          this.scheduleBotTurn();
        }, afterPlay);
        return;
      }
      this.startTurnSeconds();
      this.emitState();
      this.stopTimer();
      this.startTimer();
      this.scheduleBotTurn();
    }
  }

  /* ═══════════════ Effets des cartes pouvoir ═══════════════ */

  private buildGameState(): GameState {
    return {
      phase: this.phase,
      trickNo: this.trickNo,
      trickPlays: [...this.trickPlays],
      leaderIdx: this.leader,
      turnIdx: this.turnIdx,
      turnDirection: this.turnDirection,
      pot: this.pot,
      dominantIdx: this.dominantIdx,
      banner: "",
      activePowerEffects: [...this.activePowerEffects],
      dealTiming: {
        perCardMs: this.opts.cfg.anim.dealPerCard,
        flightMs: this.opts.cfg.anim.dealFlight,
        shuffleMs: this.opts.cfg.anim.dealShuffle,
        rotateMs: this.opts.cfg.anim.dealRotate,
      },
      players: this.players.map((p) => ({ ...p, hand: [...p.hand], deposit: [...p.deposit] })),
    };
  }

  /** Secondes de départ d'un tour = turnSeconds moins une éventuelle pénalité
      différée (Cri du Chef), consommée une seule fois. */
  private startTurnSeconds() {
    this.seconds = this.powerRuntime.consumeTimerPenalty(this.turnIdx, this.opts.cfg.turnSeconds);
  }

  private applyTimerDelta(playerIdx: number, seconds: number) {
    if (this.turnIdx !== playerIdx) return;
    this.seconds = Math.max(1, Math.min(this.opts.cfg.turnSeconds + 10, this.seconds + seconds));
    this.timerListeners.forEach((cb) => cb(this.seconds));
  }

  private resolveWin(ps: Player[], winnerIdx: number, info: WinInfo) {
    // Stopper immédiatement toute activité de jeu (timer, bots, plis, bannières).
    this.stopAllTimers();
    this.opts.onBanner("");
    this.seriesWinners.push(winnerIdx);
    if (this.seriesRound < this.seriesTotal) {
      this.phase = "trickEnd";
      this.opts.onBanner(`${ps[winnerIdx].name} remporte la manche ${this.seriesRound}`);
      this.emitState();
      this.trickHandle = setTimeout(() => {
        this.seriesRound += 1;
        const leader = this.opts.cfg.winnerPlaysLastNextRound ? (winnerIdx + 1) % ps.length : this.opts.cfg.firstLeaderIndex;
        this.dealRound(ps, leader, true);
      }, 2200);
      return;
    }
    winnerIdx = seriesWinner(this.seriesWinners, ps.map((_, index) => index));
    info = { ...info, winnerIdx };

    const final = ps.map((p) => ({ ...p }));
    let potNow = this.pot || this.opts.mise * ps.length;

    // Appliquer le multiplicateur de score (Bénédiction du Chef)
    const scoreMultiplier = this.activePowerEffects.find(
      (e) => e.activatedBy === winnerIdx && e.scoreMultiplier,
    )?.scoreMultiplier;
    if (scoreMultiplier && scoreMultiplier > 1) {
      potNow = potNow * scoreMultiplier;
    }

    final[winnerIdx].balance += potNow;
    /* Mise double par perdant (écran de résultat) : payée, ou évitée grâce au Totem des Ancêtres. */
    const doubleBy = new Map<number, { paid?: number; blocked?: boolean }>();
    if (info.doubles) {
      final.forEach((p, i) => {
        if (i !== winnerIdx) {
          const protectedByTotem = this.activePowerEffects.some((effect) => effect.activatedBy === i && effect.preventDoublePenalty);
          if (!protectedByTotem) {
            p.balance -= this.opts.mise;
            final[winnerIdx].balance += this.opts.mise;
            doubleBy.set(i, { paid: this.opts.mise });
          } else {
            doubleBy.set(i, { blocked: true });
          }
        }
      });
    }
    const doubleGain = [...doubleBy.values()].reduce((sum, entry) => sum + (entry.paid ?? 0), 0);
    let youRefund = 0;
    final.forEach((p, i) => {
      if (i === winnerIdx) return;
      const refund = this.activePowerEffects.find((effect) => effect.activatedBy === i && effect.refundOnLoss)?.refundOnLoss;
      if (refund) {
        const amount = Math.round(this.opts.mise * refund);
        p.balance += amount;
        if (p.isYou) youRefund = amount;
      }
    });
    this.players = final;
    this.phase = "result";
    this.dominantIdx = winnerIdx;
    this.pot = 0;
    this.activePowerEffects = []; // Nettoyer après résolution
    // Le remboursement reste purement local : cet adaptateur ne sert qu'à
    // l'entraînement invité et ne peut jamais écrire l'économie serveur.
    /* Règlement net sur la manche complète : `ps` avait déjà payé `this.opts.mise`
       à la donne, donc l'écart réel de manche vaut `(final - ps) - mise`.
       Aligné sur `functions/src/matchCommands.ts` : les perdants ont un delta
       négatif (leurs Nkap partent vers le pot) et le vainqueur un delta positif. */
    const settlement = final.map((player, index) => ({
      playerIdx: index,
      contributed: this.opts.mise,
      nkapDelta: (player.balance - ps[index].balance) - this.opts.mise,
      doublePenalty: doubleBy.get(index)?.paid,
      doubleBlocked: doubleBy.get(index)?.blocked,
      doubleGain: index === winnerIdx && doubleGain > 0 ? doubleGain : undefined,
    }));
    this.result = {
      ...info, winner: final[winnerIdx], gain: potNow, playersCount: ps.length,
      series: { total: this.seriesTotal, scores: final.map((_, index) => this.seriesWinners.filter((winner) => winner === index).length) },
      refund: youRefund || undefined, players: final, settlement,
    };

    // Mettre à jour le solde du profil
    const youPlayer = final.find((p) => p.isYou);
    if (youPlayer) this.opts.onUpdateBalance(youPlayer.balance);

    this.emitState();
    this.roundEndListeners.forEach((cb) => cb(this.result!));
    this.opts.onResult(this.result!);
  }

  /* ═══════════════ Timer ═══════════════ */

  private startTimer() {
    this.stopTimer();
    if (this.destroyed || this.phase !== "turns") return;
    // Temps illimité (réglage admin des tables contre l'IA, ou option de dev) → pas de décompte, aucun coup automatique.
    if (DEV.unlimitedTime || this.opts.cfg.unlimitedTurnsBot) {
      this.timerListeners.forEach((cb) => cb(this.seconds));
      return;
    }
    this.timerHandle = setInterval(() => {
      if (this.destroyed || this.phase !== "turns") {
        this.stopTimer();
        return;
      }
      if (this.powerRuntime.isFrozen(this.turnIdx)) {
        this.timerListeners.forEach((cb) => cb(this.seconds));
        return;
      }
      if (Date.now() < this.botAfterPlayUntil) return;
      this.seconds--;
      this.timerListeners.forEach((cb) => cb(this.seconds));

      if (this.seconds <= 5 && this.players[this.turnIdx]?.isYou) {
        // tick sonore — délégué au TableScreen via un callback si besoin
      }

      if (this.seconds <= 0) {
        this.stopTimer();
        // Auto-play la carte la plus faible
        const led = this.trickPlays[0]?.card.suit ?? null;
        const legal = legalCards(this.players[this.turnIdx].hand, led);
        const lowest = [...legal].sort(
          (a, b) => this.players[this.turnIdx].hand[a].value - this.players[this.turnIdx].hand[b].value,
        )[0];
        if (lowest !== undefined) this.executePlay(this.turnIdx, lowest);
      }
    }, 1000);
  }

  private stopTimer() {
    if (this.timerHandle) {
      clearInterval(this.timerHandle);
      this.timerHandle = null;
    }
  }

  /* ═══════════════ Bot AI ═══════════════ */

  /** @returns la pause à laisser avant le coup du bot (0 = aucun pouvoir activé) :
   *  le temps que l'annonce et la mise en scène du pouvoir se jouent en entier. */
  private maybeUseBotPower(): number {
    const botIdx = this.turnIdx;
    const difficulty = this.opts.difficulty ?? "normal";
    if (botIdx <= 0) return 0;

    const powers = this.players[botIdx]?.equippedPowers ?? [];
    const unused = powers.filter(
      (id) => !POWER_CARDS_BY_ID[id]?.disabled
        && !(this.players[botIdx].powerActivations ?? []).some((a) => a.cardId === id && a.used),
    );
    if (unused.length === 0) return 0;

    const chance = botPowerActivationChance(difficulty);
    if (Math.random() > chance) return 0;

    const start = (this.trickNo + botIdx) % unused.length;
    const ordered = [...unused.slice(start), ...unused.slice(0, start)];

    for (const cardId of ordered) {
      // Cible : si le script attend un choix de l'activateur, le bot tire un
      // adversaire au hasard (l'humain n'est plus systématiquement visé).
      const script = powerScriptOf(cardId);
      let targetIdx: number | undefined;
      if (script.target.count !== "none" && script.target.chooser !== "engine") {
        const opponents = this.players.map((_, i) => i).filter((i) => i !== botIdx);
        targetIdx = opponents[Math.floor(Math.random() * opponents.length)];
      }

      const activated = this.activatePower(cardId, botIdx, targetIdx);
      if (!activated) continue;
      const liveCfg = this.opts.getConfig?.() ?? this.opts.cfg;
      const minThink = Math.max(0, liveCfg.anim.replayBotThinkMin);
      // Activation secrète : rien n'est montré, simple beat. Animations coupées : idem.
      if (script.secret || !this.motionEnabled) return Math.max(liveCfg.anim.powerBeat, minThink);
      return powerAnimationBudgetMs(script, liveCfg.anim.powerMax);
    }
    return 0;
  }

  private scheduleBotTurn() {
    if (this.botHandle) clearTimeout(this.botHandle);
    const p = this.players[this.turnIdx];
    if (!p || p.isYou || this.phase !== "turns") return;

    // Pause après la carte précédente d'une IA (le temps qu'elle atterrisse et
    // qu'on la lise), puis temps de « réflexion » minimal configurable admin (défaut >= 2 s)
    // avant toute action (carte pouvoir ou carte simple).
    const liveCfg = this.opts.getConfig?.() ?? this.opts.cfg;
    const minThink = Math.max(0, liveCfg.anim.replayBotThinkMin);
    const maxThink = Math.max(minThink, liveCfg.anim.replayBotThinkMax);
    const afterPrevious = Math.max(0, this.botAfterPlayUntil - Date.now());
    const rawThink = minThink + Math.random() * (maxThink - minThink);
    const untimed = DEV.unlimitedTime || liveCfg.unlimitedTurnsBot;
    const think = untimed ? rawThink : Math.min(rawThink, Math.max(400, (this.seconds - 1) * 1000));

    this.botHandle = setTimeout(() => {
      const seatIdx = this.turnIdx;
      if (this.phase !== "turns" || this.players[seatIdx] !== p) return;

      // Le bot tente d'abord son pouvoir. Si activé, sa carte ne part qu'une fois
      // l'annonce et la mise en scène du pouvoir terminées — sinon tout se superpose.
      const powerPauseMs = this.maybeUseBotPower();

      // Choix + jeu de la carte, calculés APRÈS le pouvoir (état à jour). On
      // garde l'index numérique du siège : les effets pouvoir recréent les
      // objets `players`, la référence `p` peut devenir obsolète.
      const doPlay = () => {
        if (this.phase !== "turns" || this.turnIdx !== seatIdx) return;
        const led = this.trickPlays[0]?.card.suit ?? null;
        const best = this.trickPlays.length
          ? Math.max(0, ...this.trickPlays.filter((x) => x.card.suit === led).map((x) => x.card.value))
          : null;
        const idx = botChooseCard(
          this.players[seatIdx].hand,
          led,
          this.trickNo >= this.opts.cfg.cardsPerPlayer,
          best,
          {
            difficulty: this.opts.difficulty ?? "normal",
            // toutes les cartes déjà jouées ce round (dépôts) = mémoire du bot
            seen: this.players.flatMap((pl) => pl.deposit),
          },
        );
        this.executePlay(seatIdx, idx);
      };

      if (powerPauseMs > 0) {
        this.botHandle = setTimeout(doPlay, powerPauseMs);
      } else {
        doPlay();
      }
    }, afterPrevious + think);
  }

  /* ═══════════════ Émission d'état ═══════════════ */

  private emitState() {
    const state: GameState = {
      turnStartSeconds: this.opts.cfg.turnSeconds,
      dealTiming: {
        perCardMs: this.opts.cfg.anim.dealPerCard,
        flightMs: this.opts.cfg.anim.dealFlight,
        shuffleMs: this.opts.cfg.anim.dealShuffle,
        rotateMs: this.opts.cfg.anim.dealRotate,
      },
      unlimitedTurns: DEV.unlimitedTime || this.opts.cfg.unlimitedTurnsBot,
      series: {
        round: this.seriesRound, total: this.seriesTotal,
        scores: this.players.map((_, index) => this.seriesWinners.filter((winner) => winner === index).length),
        lastWinnerName: this.seriesWinners.length === this.seriesRound ? this.players[this.seriesWinners.at(-1) ?? -1]?.name : undefined,
      },
      phase: this.phase,
      trickNo: this.trickNo,
      trickPlays: [...this.trickPlays],
      leaderIdx: this.leader,
      turnIdx: this.turnIdx,
      turnDirection: this.turnDirection,
      pot: this.pot,
      dominantIdx: this.dominantIdx,
      banner: "",
      players: this.players.map((p) => ({
        ...p,
        hand: [...p.hand],
        deposit: [...p.deposit],
      })),
    };
    this.stateListeners.forEach((cb) => cb(state));
  }

  /* ═══════════════ Interface GameSyncActions ═══════════════ */

  setMotionEnabled = (enabled: boolean) => {
    this.motionEnabled = enabled;
  };

  onStateUpdate = (cb: (state: GameState) => void): Unsubscribe => {
    this.stateListeners.add(cb);
    // Émettre l'état actuel immédiatement
    this.emitState();
    return () => this.stateListeners.delete(cb);
  };

  onPlayCard = (cb: (play: { playerIdx: number; cardIdx: number; card: Card }) => void): Unsubscribe => {
    this.playCardListeners.add(cb);
    return () => this.playCardListeners.delete(cb);
  };

  onTrickEnd = (cb: (winnerIdx: number) => void): Unsubscribe => {
    this.trickEndListeners.add(cb);
    return () => this.trickEndListeners.delete(cb);
  };

  onRoundEnd = (cb: (result: Result) => void): Unsubscribe => {
    this.roundEndListeners.add(cb);
    return () => this.roundEndListeners.delete(cb);
  };

  onTimerTick = (cb: (seconds: number) => void): Unsubscribe => {
    this.timerListeners.add(cb);
    return () => this.timerListeners.delete(cb);
  };

  onSyncStatus = (cb: (status: SyncStatus) => void): Unsubscribe => {
    this.syncStatusListeners.add(cb);
    cb({ state: "live", updatedAt: Date.now() });
    return () => this.syncStatusListeners.delete(cb);
  };

  onPowerActivated = (cb: (activation: PowerCardActivation) => void): Unsubscribe => {
    this.powerActivatedListeners.add(cb);
    return () => this.powerActivatedListeners.delete(cb);
  };

  /* ═══════════════ Cleanup ═══════════════ */

  destroy() {
    this.destroyed = true;
    this.stopAllTimers();
    this.stateListeners.clear();
    this.playCardListeners.clear();
    this.trickEndListeners.clear();
    this.roundEndListeners.clear();
    this.timerListeners.clear();
    this.syncStatusListeners.clear();
    this.powerActivatedListeners.clear();
  }
}
