# Cartes de pouvoir — deuxième vague (18 cartes)

18 nouvelles cartes s'ajoutent aux 21 premières, soit **39 cartes**. 14 d'entre elles assemblent des briques
que le moteur connaissait déjà ; 4 reposent sur des briques ajoutées pour l'occasion (Miroir, Écho,
Silence, Oracle), que l'admin peut ensuite réutiliser dans l'éditeur de cartes.

## Les cartes

| Carte | Catégorie | Rareté | Prix (cauris / Nkap) | Livre | Effet |
| --- | --- | --- | --- | --- | --- |
| Noix de Kola | Défense | Commune | 26 / 420 | Village | Gèle ton minuteur 4 s ; la prochaine attaque contre ton temps est bloquée |
| Gris-gris | Défense | Rare | 34 / 560 | Notable | La prochaine carte qui t'impose, t'interdit ou te scelle une carte est bloquée |
| Ngam, l'Araignée devin | Offensive | Épique | 62 / 1000 | Chef | Tu vois la main de chaque adversaire, 3 s chacune, l'une après l'autre |
| Regard du Hibou | Offensive | Commune | 22 / 360 | Village | Tu vois 4 s la main d'un adversaire tiré au hasard |
| Liane du Fon | Offensive | Épique | 58 / 930 | Chef | La plus forte carte jouable de la cible est entravée à son prochain tour |
| Vent d'Harmattan | Perturbation | Épique | 55 / 900 | Chef | La plus forte carte de la cible part au fond de la pioche, elle reçoit la carte du dessus |
| Main Leste du Marché | Tactique | Légendaire | 88 / 1450 | **Hors livres** | Ta plus faible carte contre la plus forte de la cible |
| Danse du Bikutsi | Perturbation | Commune | 24 / 380 | Village | Une carte au hasard de ta main contre une carte au hasard d'un adversaire tiré au sort |
| Mvet du Conteur | Tactique | Légendaire | 80 / 1350 | Ancêtre | Ta plus faible carte contre une carte au hasard de la cible, puis tu lis sa main 4 s |
| Calebasse de Vin de Palme | Score | Commune | 20 / 330 | Village | +150 Nkap au pot si tu remportes le pli en cours |
| Rugissement de la Panthère | Score | Rare | 34 / 560 | Notable | Pot ×1,5 (arrondi) si tu remportes le pli en cours |
| Offrande du Ngondo | Économie | Rare | 30 / 520 | Notable | +200 Nkap au pot tout de suite, quel que soit le gagnant |
| Njangi, la Tontine | Économie | Épique | 50 / 820 | Chef | 80 % de ta mise remboursés si tu perds (avant le dernier pli) |
| Bâton du Lutteur | Offensive | Commune | 22 / 350 | Village | Ta prochaine carte vaut +1 |
| Miroir du Marabout | Défense | Légendaire | 75 / 1250 | Ancêtre | La prochaine attaque ciblée contre toi est renvoyée à son lanceur (sinon bloquée) |
| Écho du Tam-tam | Tactique | Épique | 56 / 920 | Chef | Rejoue le dernier pouvoir joué par un adversaire cette manche |
| Silence du Sorcier | Défense | Épique | 60 / 980 | Chef | Le prochain pouvoir joué par un adversaire cette manche est annulé |
| Oracle des Cauris | Tactique | Rare | 32 / 540 | Notable | Tu vois les 3 cartes du dessus de la pioche pendant 4 s |

Changement par rapport à la liste proposée : **Mvet du Conteur** devait laisser cliquer une carte dans la
main révélée. Le client envoie ses choix avant que le serveur ne révèle la main ; ce choix « après
lecture » demanderait une activation en deux temps. La carte échange donc ta plus faible contre une
carte au hasard, puis te montre la main de la cible.

## Les nouvelles briques (moteur)

Tout passe par `engine/power/activate.ts` (`runPowerActivation`), désormais partagé par le jeu local,
le serveur, l'Académie et le bac à sable de l'admin.

- **Protection par joueur contre les effets de groupe** : contre une carte qui touche plusieurs joueurs
  (Ngam, Cri du Chef…), chaque joueur oppose sa propre protection et n'est épargné que lui
  (`resolved.protectedSeats`). Si tous sont protégés, la carte est contrée. Une carte à cible unique se
  comporte comme avant.
- **Renvoi** (`grantShield` + `reflect`, Miroir du Marabout) : temps retiré, carte imposée ou scellée
  sont appliqués au lanceur ; le reste (lecture de main, échanges) est seulement bloqué.
- **Contre-sort** (`counterNextPower`, Silence du Sorcier) : annule le prochain pouvoir d'un autre
  joueur, quel qu'il soit. Les activations secrètes (Masque du Bluffeur) lui échappent.
- **Écho** (`echoLastPower`) : rejoue le dernier pouvoir d'un adversaire noté dans la mémoire de la
  manche (`powerHistory`, vidée à chaque manche). S'il visait quelqu'un, il vise son lanceur. Ne se
  rejouent pas : les cartes à clic, les activations secrètes, un autre écho. Rien à rejouer : la carte
  n'est pas consommée.
- **Lecture de la pioche** (`peekDeck` + animation `deckPeek`, Oracle) : cartes pour le lanceur seul,
  expurgées de la diffusion (les autres voient combien de cartes sont lues, de dos).
- **Cartes cachées à tous** (`hiddenFor: "all"`) : une main adverse vers la pioche (Vent d'Harmattan)
  n'est montrée à personne, lanceur compris.
- **Plusieurs mains révélées** (`revealedHandsBySeat`) : révélées l'une après l'autre sur la table.
- Le pot multiplié par un facteur non entier est arrondi au Nkap.

## Où les cartes sont branchées

- Boutique, collection, barres d'équipement, livres, grille du jour : via le catalogue (rien à changer).
- **Packs d'illustrations** : les 18 cartes sont déclinées dans les 9 packs (carrés et portraits) et dans
  le pack classique, en trois tailles. Admin → Packs de cartes, import et export ZIP inclus.
- Sons par défaut (`lib/powerSounds.ts`), gestes de l'Académie (`engine/academy/powers.ts`), éditeur de
  briques de l'admin (formulaires et libellés des 3 nouvelles briques, case « renvoyer » du bouclier).
- Écran de résultat et portefeuille : le remboursement s'appelle « Mise assurée » / « Remboursement
  d'assurance », car Cauris Chanceux n'est plus la seule carte qui rembourse.

## Illustrations

Les 18 cartes ont chacune une illustration propre dans les dix packs intégrés. Les visuels ont été
générés avec ImageGen à partir des illustrations de la première vague de chaque pack. Le jeu charge
les fichiers WebP de 720, 256 ou 128 px de large, en carré ou en portrait selon le pack.

Le script `scripts/draw-power-art-wave2.py` a servi aux maquettes initiales. Les illustrations peuvent
être personnalisées dans l’onglet **Identité → Visuel** d’une carte ou via **Admin → Packs de cartes**.

## Mise en production

1. Déployer le serveur, puis le front (le serveur valide les nouvelles briques).
2. Admin → Outils → **« Migrer les cartes de pouvoir en base »** : la migration ajoute les 18 cartes
   absentes sans toucher aux 21 existantes, et les publie aussitôt (boutique et livres).

## Tests

- `tests/power-wave2.test.ts` (16 tests : Silence, Miroir, Écho, Oracle, protections de groupe,
  Main Leste, Harmattan, arrondi du pot, Mvet).
- `server/scripts/smoke-power-wave2.cjs` : 29 vérifications sur le vrai serveur (base jetable).
- Les tests existants comptent désormais 39 cartes (catalogue, packs, budgets d'animation).

## Recette en partie (à faire)

- [ ] Chaque carte s'achète, s'équipe et se joue contre l'IA ; l'animation et le texte sont lisibles.
- [ ] Ngam avec 3 adversaires : trois mains l'une après l'autre ; un adversaire au bouclier est épargné.
- [ ] Miroir : un Sable du Temps revient sur l'attaquant (−6 s), un Coupe-Circuit lui impose sa carte.
- [ ] Silence : « ANNULÉ » sur la carte suivante d'un adversaire, le badge 🤫 tombe.
- [ ] Écho après un pouvoir adverse : la mise en scène est celle de la carte rejouée.
- [ ] Oracle : le lanceur voit 3 cartes de face, les autres 3 cartes de dos.
- [ ] Changer de pack d'illustrations : les 39 cartes changent d'image.
