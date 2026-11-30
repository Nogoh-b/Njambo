/* eslint-disable @typescript-eslint/no-require-imports -- script Node (CommonJS) lancé sur dist/ */
/* Test d'intégration des briques de la deuxième vague de cartes de pouvoir, sur le vrai serveur :
   Silence du Sorcier (contre-sort), Miroir du Marabout (renvoi), Écho du Tam-tam (pouvoir rejoué),
   Oracle des Cauris (pioche lue, expurgée à la diffusion), Vent d'Harmattan (cartes cachées à tous),
   Ngam (révélation de groupe, joueur protégé épargné), Noix de Kola contre Cri du Chef.
   Usage : DATABASE_URL=… (base JETABLE). */
const path = require("path");
const dist = path.join(__dirname, "..", "dist");
const { createPgFirestore } = require(path.join(dist, "server/src/firestoreCompat/pg.js"));
const core = require(path.join(dist, "functions/src/core.js"));
const cards = require(path.join(dist, "functions/src/powerCardAdminCommands.js"));
const match = require(path.join(dist, "functions/src/matchCommands.js"));
const powers = require(path.join(dist, "functions/src/powerCommands.js"));
const key = () => "k_" + Math.random().toString(36).slice(2) + Date.now();
const as = (uid, data) => ({ auth: { uid, token: {} }, data: { idempotencyKey: key(), ...data } });
const assert = (cond, msg) => { if (!cond) { console.error("ÉCHEC:", msg); process.exit(1); } console.log("ok -", msg); };
if (!process.env.DATABASE_URL) { console.error("DATABASE_URL requis (base jetable)"); process.exit(1); }

let counter = 0;
async function startAgainstBots(equipped, botCount = 1) {
  counter += 1;
  const uid = `vague2Joueur${String(counter).padStart(10, "0")}`;
  await core.db.doc(`players/${uid}`).set({ uid, name: "Ngo Bassa", emoji: "🎴" });
  await core.db.doc(`economies/${uid}`).set({ nkap: 5000, cauris: 100 });
  await core.db.doc(`inventories/${uid}`).set({ cards: Object.fromEntries(equipped.map((id) => [id, { count: 1 }])), equippedCards: equipped, tickets: {} });
  const started = await match.startMatchHandler(as(uid, { mode: "bot", botCount, stake: 100 }));
  const ref = core.db.doc(`matches/${started.matchId}`);
  const doc = (await ref.get()).data();
  const me = doc.participants.findIndex((participant) => participant.uid === uid);
  const bots = doc.participants.map((participant, seat) => ({ ...participant, seat })).filter((participant) => participant.bot);
  await ref.set({ status: "playing", turnIndex: me, leaderIndex: me, trickPlays: [] }, { merge: true });
  const engineRef = core.db.doc(`matches/${started.matchId}/private/__engine`);
  const setEngine = async (patch) => engineRef.set({ ...(await engineRef.get()).data(), ...patch });
  const engine = async () => (await engineRef.get()).data();
  const use = (cardId, targetUid) => powers.usePowerCardHandler(as(uid, { matchId: started.matchId, cardId, ...(targetUid ? { targetUid } : {}) }));
  const broadcast = async () => ((await ref.get()).get("recentPowerActivations") ?? [])[0];
  const hand = async (participantUid) => (await core.db.doc(`matches/${started.matchId}/private/${participantUid}`).get()).get("hand") ?? [];
  return { uid, matchId: started.matchId, ref, me, bots, setEngine, engine, use, broadcast, hand };
}

(async () => {
  core.setDbBackend(await createPgFirestore(process.env.DATABASE_URL));
  await cards.seedPowerCardsHandler({ auth: { uid: "adm", token: { admin: true } }, data: { idempotencyKey: key() } });

  // 1. Silence du Sorcier d'un adversaire : ma carte est annulée (consommée, sans effet), le silence est consommé.
  {
    const game = await startAgainstBots(["sable_temps"]);
    const bot = game.bots[0];
    await game.setEngine({ effects: [{ cardId: "silence_sorcier", activatedBy: bot.seat, scopeTrickNo: 1, counterNext: true }] });
    const response = await game.use("sable_temps", bot.uid);
    assert(response.activation.used && response.activation.blockedByCardId === "silence_sorcier" && response.activation.counteredByCardId === "silence_sorcier", "silence : carte annulée et consommée");
    assert(response.activation.blockedByUid === bot.uid, "silence : son porteur est désigné");
    const engine = await game.engine();
    assert(!engine.effects.some((effect) => effect.counterNext), "silence consommé");
    assert(!engine.runtime.pendingTimerPenalty?.[bot.seat], "silence : aucun effet appliqué");
  }

  // 2. Miroir du Marabout : le Sable du Temps revient sur le lanceur (−6 s tout de suite).
  {
    const game = await startAgainstBots(["sable_temps"]);
    const bot = game.bots[0];
    await game.setEngine({ effects: [{ cardId: "miroir_marabout", activatedBy: bot.seat, scopeTrickNo: 1, blocks: ["targeted"], shield: true, reflect: true }] });
    const before = (await game.ref.get()).get("actionDeadlineAt");
    const response = await game.use("sable_temps", bot.uid);
    const after = (await game.ref.get()).get("actionDeadlineAt");
    assert(response.activation.reflectedByCardId === "miroir_marabout" && response.activation.blockedByCardId === "miroir_marabout", "miroir : attaque renvoyée");
    const budget = (await game.ref.get()).get("powerAnimUntil") - (await game.ref.get()).get("updatedAt");
    assert(after - before === budget - 6000, `miroir : le lanceur perd 6 s (${(after - before - budget) / 1000} s)`);
    const engine = await game.engine();
    assert(!engine.runtime.pendingTimerPenalty?.[bot.seat], "miroir : la cible n'est pas touchée");
    assert(!engine.effects.some((effect) => effect.reflect), "miroir consommé");
  }

  // 3. Miroir contre Coupe-Circuit : la carte imposée devient celle du lanceur.
  {
    const game = await startAgainstBots(["coupe_circuit"]);
    const bot = game.bots[0];
    await game.setEngine({ effects: [{ cardId: "miroir_marabout", activatedBy: bot.seat, scopeTrickNo: 1, blocks: ["targeted"], reflect: true }] });
    await game.use("coupe_circuit", bot.uid);
    const engine = await game.engine();
    assert(engine.runtime.restrictions?.[game.me]?.mode === "forceSelector" && !engine.runtime.restrictions?.[bot.seat], "miroir : Coupe-Circuit imposé au lanceur");
  }

  // 4. Écho du Tam-tam : rien à rejouer → carte non consommée ; puis rejoue le Sable du Temps du bot contre lui.
  {
    const game = await startAgainstBots(["echo_tamtam"]);
    const bot = game.bots[0];
    const empty = await game.use("echo_tamtam");
    assert(empty.activation.used === false, "écho sans pouvoir adverse : carte non consommée");
    await game.setEngine({ powerHistory: [{ cardId: "sable_temps", seat: bot.seat }] });
    const response = await game.use("echo_tamtam");
    assert(response.activation.used && response.activation.echoOfCardId === "sable_temps", "écho : rejoue le Sable du Temps");
    assert(response.activation.targetUid === bot.uid, "écho : vise le lanceur d'origine");
    const engine = await game.engine();
    assert(engine.runtime.pendingTimerPenalty?.[bot.seat] === 6, "écho : le bot perdra 6 s à son tour");
    assert(engine.powerHistory.at(-1).cardId === "sable_temps" && engine.powerHistory.at(-1).seat === game.me, "écho : inscrit dans la mémoire de la manche");
  }

  // 5. Oracle des Cauris : 3 cartes du dessus pour le lanceur, rien pour les autres (sauf leur nombre).
  {
    const game = await startAgainstBots(["oracle_cauris"]);
    const deck = (await game.engine()).deck;
    const response = await game.use("oracle_cauris");
    const peek = response.activation.resolved?.peek ?? [];
    assert(peek.length === 3 && peek.every((card, index) => card.id === deck[index].id), "oracle : les 3 cartes du dessus pour le lanceur");
    const shared = await game.broadcast();
    assert(shared && !shared.resolved?.peek && shared.resolved?.peekCount === 3, "oracle : cartes expurgées de la diffusion, nombre conservé");
    assert(JSON.stringify((await game.engine()).deck) === JSON.stringify(deck), "oracle : pioche inchangée");
  }

  // 6. Vent d'Harmattan : la plus forte carte de la cible part au fond de la pioche ; personne ne voit les cartes.
  {
    const game = await startAgainstBots(["vent_harmattan"]);
    const bot = game.bots[0];
    const before = await game.hand(bot.uid);
    const strongest = [...before].sort((a, b) => b.value - a.value)[0];
    const top = (await game.engine()).deck[0];
    const response = await game.use("vent_harmattan", bot.uid);
    const after = await game.hand(bot.uid);
    assert(!after.some((card) => card.id === strongest.id) && after.some((card) => card.id === top.id), "harmattan : la plus forte part, le dessus de la pioche arrive");
    assert((await game.engine()).deck.at(-1).id === strongest.id, "harmattan : la carte emportée est au fond de la pioche");
    const moves = response.activation.resolved?.moves ?? [];
    assert(moves.length === 2 && moves.every((move) => move.cardIds.every((id) => id === "hidden") && !move.cardSnapshots), "harmattan : cartes cachées au lanceur");
    const shared = await game.broadcast();
    assert(shared.resolved.moves.every((move) => move.cardIds.every((id) => id === "hidden")), "harmattan : cartes cachées aux autres");
  }

  // 7. Ngam : deux adversaires, l'un protégé par son bouclier → seule l'autre main est révélée.
  {
    const game = await startAgainstBots(["ngam_araignee"], 2);
    const [shielded, open] = game.bots;
    await game.setEngine({ effects: [{ cardId: "bouclier_village", activatedBy: shielded.seat, scopeTrickNo: 1, blocks: ["targeted"], shield: true }] });
    const response = await game.use("ngam_araignee");
    const bySeat = response.activation.revealedHandsBySeat ?? {};
    assert(response.activation.used && !response.activation.blockedByCardId, "ngam : activation réussie");
    assert(Object.keys(bySeat).join() === String(open.seat), "ngam : seule la main non protégée est révélée");
    assert(JSON.stringify(bySeat[open.seat]) === JSON.stringify(await game.hand(open.uid)), "ngam : vraie main de l'adversaire");
    assert((response.activation.resolved?.protectedSeats ?? []).join() === String(shielded.seat), "ngam : le joueur protégé est signalé");
    const shared = await game.broadcast();
    assert(!shared.revealedHandsBySeat && !shared.revealedHand, "ngam : aucune main diffusée");
    assert(!(await game.engine()).effects.some((effect) => effect.cardId === "bouclier_village"), "ngam : bouclier consommé");
  }

  // 8. Noix de Kola contre Cri du Chef : l'adversaire protégé ne perd pas de temps, l'autre si.
  {
    const game = await startAgainstBots(["cri_chef"], 2);
    const [kola, other] = game.bots;
    await game.setEngine({ effects: [{ cardId: "noix_kola", activatedBy: kola.seat, scopeTrickNo: 1, blocks: ["timer_attack"] }] });
    await game.use("cri_chef");
    const engine = await game.engine();
    assert(!engine.runtime.pendingTimerPenalty?.[kola.seat] && engine.runtime.pendingTimerPenalty?.[other.seat] === 3, "kola : son porteur est épargné, l'autre perd 3 s");
    assert(!engine.effects.some((effect) => effect.cardId === "noix_kola"), "kola consommée");
  }

  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
