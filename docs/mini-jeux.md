# Mini-jeux — « Le coin des jeux »

Accès : tuile **Jeux** de l'accueil (badge = parties gratuites du jour) → écran `minigames`.

| Jeu | Type | Coût | Gratuit / jour | Limite / jour |
|---|---|---|---|---|
| Roue des retrouvailles | instantané | 8 cauris | lancer offert tous les 7 jours de connexion | 15 tours payants |
| Ticket à gratter | instantané | 1 ticket Bronze | 1 | 30 |
| Lancer de cauris | instantané | 3 cauris | 1 | 30 |
| Les dés du quartier | instantané | 100 Nkap | 1 | 40 |
| Plus haut ou plus bas | plusieurs étapes | mise 100 Nkap | 0 | 40 |
| Tire ta carte | instantané | 10 cauris | 0 | 20 |
| Coffres du marché | instantané | 5 cauris | 0 | 20 |
| Paires du marché | adresse | gratuit | 3 | 3 |
| Pluie de Nkap | adresse | gratuit | 1 | 1 |
| Pli éclair | adresse | gratuit | 2 | 2 |
| Tam-tam du griot | adresse | gratuit | 2 | 2 |

La **Roue des retrouvailles** se joue directement dans le coin des jeux (et toujours dans l'onglet
Roulette de la boutique) : le lancer offert de fidélité (7 connexions = 1 lancer, `spinLoyaltyWheel`)
reste gratuit ; en dehors, un tour coûte `WHEEL_SPIN_CAURIS` = 8 cauris (`playMiniGame` « wheel »,
15 par jour), avec les mêmes cases et les mêmes chances. Aux prix de la boutique (20 cauris =
1 000 Nkap, ticket Bronze 20, pass 1 h 25, Livre Normal 20), un tour vaut ≈ 7,3 cauris : la roue
payante rend ≈ 91 % en moyenne (vérifié par `tests/minigames.test.ts`).
Des filtres (Tous, Gratuits, Adresse, Chance) trient la grille.

### Les deux jeux d'adresse ajoutés

- **Pli éclair** (20 s) : une carte est demandée ; dans la main de 4 cartes, une seule prend le
  pli (même couleur ET plus forte, la règle du Njambo). Mauvaise carte : −2 s, et la bonne carte
  s'allume avec l'explication. 5 Nkap par pli, de 10 à 100 Nkap. Les mains sont distribuées par
  `pliRound()` (toujours exactement une carte gagnante, des pièges de même couleur trop faibles
  ou plus forts d'une autre couleur).
- **Tam-tam du griot** : le griot frappe un rythme sur 4 tambours, on le rejoue ; il s'allonge
  d'un coup à chaque manche. Un coup de travers ou 7 s sans frapper termine la partie.
  7 Nkap par rythme rejoué, de 10 à 100 Nkap. Sons synthétisés en Web Audio
  (`lib/audio/minigameSynth.ts`), via le bus SFX : volume et coupure des Réglages s'appliquent.

## Animations et sons

- **Pièces qui volent** du jeu jusqu'à la ligne du portefeuille (Nkap, cauris ou ticket) ; le compteur
  monte quand la première arrive et chaque pièce tinte un cran plus haut.
- **Gros lot** (≥ 300 Nkap, ≥ 12 cauris, ticket, pass, livre) ou **record battu** : fanfare, bandeau doré
  avec rayons et étincelles (sur tous les appareils), et confettis sur les appareils puissants
  (`allowParticles` du profil d'animation).
- **Séries qui montent** : plis d'affilée, paires d'affilée, pièces attrapées en rafale, marches de
  l'échelle, rythmes du tam-tam : le son monte d'un cran à chaque coup (option `rate` du moteur audio).
- **Par jeu** : dés qui sautillent puis s'écrasent en se posant, cliquetis qui ralentissent avec eux ;
  cauris qui cliquettent dans la calebasse puis claquent un à un (gauche/droite) ; grattage au son du
  doigt, cases gagnantes qui s'allument tour à tour ; rayons de lumière derrière le lot choisi ; cartes
  des paires distribuées en cascade, étincelles sur une paire ; bulle du Pli éclair qui s'enflamme
  dès 3 plis d'affilée ; onde sur chaque tambour ; tic-tac des 3 dernières secondes.
- **Sons réglables dans la Régie** (catégorie « Gains, résultats & mini-jeux ») : `minigame_coin`,
  `minigame_throw`, `minigame_reveal`, `minigame_tick`, `minigame_countdown`, `minigame_lose`,
  `minigame_big_win` (en plus de `minigame_action` et `minigame_win`). Préchargés à l'ouverture de
  l'écran pour que le premier appui sonne tout de suite. Grain de grattage et tam-tams synthétisés
  (`lib/audio/minigameSynth.ts`).
- Tout respecte « mouvement réduit » et le niveau d'animation de l'appareil.

## Réactivité et confort de jeu

- **Portefeuille retenu** : pendant l'animation, l'en-tête n'affiche pas encore le gain (le coût,
  lui, s'affiche dès la réponse du serveur) ; le gain arrive au moment où le jeu le dévoile, avec
  un compteur animé et un « +X ».
- **Bandeau de gain** au lieu d'une fenêtre à fermer : on rejoue d'un seul appui.
  Quitter un jeu pendant l'animation affiche quand même le lot déjà crédité.
- **Pas de relance pendant le gain** (dés, cauris, carte, coffres, ticket) et minuteries annulées
  en quittant un jeu (`useLater`) : plus de lot qui s'affiche dans un autre jeu.
- **Bouton honnête** : « Il te faut 3 cauris », « Reviens demain »… s'affichent avant l'appui.
- **Toucher** : son `minigame_action` + vibration brève (`components/minigames/feedback.ts`) ;
  cartes des paires, du Pli éclair, tambours et pièces réagissent au contact du doigt (pointerdown).
- **Ticket à gratter** : la part grattée est suivie sur une grille à partir des points du doigt,
  sans relire les pixels du canvas (qui bloquait le GPU des téléphones).
- **Paires du marché** : un 3e appui referme aussitôt une paire ratée au lieu d'être ignoré.
- **Plus haut ou plus bas** : chances affichées sur chaque bouton (`hiloWinChance`), la carte
  « frémit » dès l'appui, et la carte qui a fait perdre reste visible.
- **Chronos** (`TimerBar`) animés sur le compositeur, sans rendu React à chaque image.
- **Records personnels** des jeux d'adresse, gardés sur l'appareil (aucun effet sur les gains).
- **Quitter un jeu d'adresse en pleine partie** encaisse le score atteint (la partie était déjà
  comptée au départ).
- Les images internes aux jeux sont préchargées en tâche de fond à l'ouverture de l'écran.

## Où régler quoi

Tout est dans **`domain/minigames.ts`** (partagé serveur + appli) :

- `MINI_GAMES` : titre, coût, `freePerDay`, `maxPerDay` de chaque jeu ;
- `SCRATCH_REWARDS`, `PICK_REWARDS`, `CHEST_REWARDS` : tables de lots pondérées ;
- `CAURIS_TIERS`, `dicePayout`, `HILO_MULTIPLIERS` : barèmes ;
- `memoryReward`, `coinRainReward`, `pliReward`, `tamtamReward` : gains plafonnés des jeux d'adresse ;
- `skillGameReward` : gain final d'un jeu d'adresse, **utilisé par le serveur** (score borné par le
  temps réellement écoulé : `PLI_MIN_MS_PER_TRICK`, `TAMTAM_MIN_MS_PER_BEAT`, puis plafonné).

Après un changement de barème, lancer `npx vitest run tests/minigames.test.ts` : il vérifie
notamment que chaque jeu payant rapporte **en moyenne moins que son coût**
(dés ≈ 89 %, plus haut / plus bas ≤ 87 % même pour un joueur parfait).

## Sécurité

- Le **serveur tire tout** (`functions/src/minigameCommands.ts`) : coût, partie gratuite, lot.
  L'appli reçoit un « script » (symboles, dés, cauris, cartes…) qu'elle ne fait qu'animer.
- Plus haut / plus bas : la carte suivante est dérivée d'un HMAC (`NJAMBO_MINIGAME_SECRET`,
  à défaut `NJAMBO_GRID_SECRET`) ; elle n'est jamais stockée côté client.
- Jeux d'adresse : partie comptée dès le départ, durée minimale contrôlée par le serveur,
  gains plafonnés quel que soit le score envoyé. Pli éclair : au plus 1 pli par 450 ms écoulées ;
  Tam-tam : atteindre le niveau k demande 1 + 2 + … + k coups écoutés puis rejoués (≥ 420 ms
  chacun), donc un niveau 10 exige au moins 23,1 s de partie.
- Chaque partie est inscrite au journal (`miniGame`), visible dans le Portefeuille.

## Tests

- `tests/minigames.test.ts` : cohérence des scripts, économie, compteurs du jour.
- `server/scripts/smoke-minigames.cjs` : 33 contrôles contre un vrai Postgres
  (`npm --prefix server run build && DATABASE_URL=… node server/scripts/smoke-minigames.cjs`,
  base **jetable**).
