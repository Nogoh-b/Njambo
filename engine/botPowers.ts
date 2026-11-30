/* ═══════════════ Cartes pouvoir des bots (IA locale & serveur) ═══════════════
   Garantit que chaque IA reçoit exactement le même nombre de cartes pouvoir
   que le joueur humain (borné par `maxEquippedPowers` de la table), avec des
   cartes distinctes, jouables sans interaction manuelle et adaptées au niveau
   de difficulté. */

import type { PowerModule, PowerScript } from "./power/types";
import type { BotDifficulty, PowerCardId } from "../types/game";

/** Pools de cartes pouvoir jouables automatiquement par une IA selon la difficulté. */
export const BOT_POWER_POOLS: Record<BotDifficulty, readonly PowerCardId[]> = {
  easy: [
    "tambour_appel",
    "feu_camp",
    "cauris_chanceux",
    "bouclier_village",
    "vent_nord",
    "benediction_chef",
  ],
  normal: [
    "tambour_appel",
    "feu_camp",
    "coupe_circuit",
    "bouclier_village",
    "cauris_chanceux",
    "cri_chef",
    "pluie_etoiles",
    "vent_nord",
    "benediction_chef",
    "totem_ancetres",
  ],
  hard: [
    "eclair_mfoundi",
    "filet_pecheur",
    "coupe_circuit",
    "cauris_chanceux",
    "feu_camp",
    "bouclier_village",
    "cri_chef",
    "sable_temps",
    "pluie_etoiles",
    "totem_ancetres",
    "benediction_chef",
    "masque_bluffeur",
  ],
};

/** Vrai si le script demande un choix interactif au joueur (clic de carte, couleur…). */
export function hasInteractiveChoice(script: PowerScript | undefined): boolean {
  return Boolean(script?.steps.some((step) => Boolean(step.choice)));
}

/** Une carte pouvoir est jouable par une IA si elle est active et ne requiert
 *  aucun choix interactif (clic de carte ou sélection de couleur côté UI). */
export function isBotPlayablePower(mod: PowerModule | undefined): boolean {
  if (!mod || mod.def.disabled || mod.dev) return false;
  if (hasInteractiveChoice(mod.script)) return false;
  return true;
}

/** Nombre de cartes pouvoir attribuées à chaque IA : aligné sur celui du joueur
 *  humain, plafonné par la limite de table `maxEquippedPowers`. */
export function botPowerTargetCount(humanEquippedCount: number, maxEquippedPowers: number): number {
  const safeHuman = Number.isFinite(humanEquippedCount) ? Math.max(0, Math.floor(humanEquippedCount)) : 0;
  const safeLimit = Number.isFinite(maxEquippedPowers) ? Math.max(0, Math.floor(maxEquippedPowers)) : 0;
  return Math.min(safeHuman, safeLimit);
}

/** Probabilité qu'une IA déclenche l'une de ses cartes pouvoir à son tour. */
export function botPowerActivationChance(difficulty: BotDifficulty = "normal"): number {
  if (difficulty === "easy") return 0.22;
  if (difficulty === "hard") return 0.65;
  return 0.4;
}

/** Tire `count` cartes pouvoir distinctes pour une IA, variées par siège et par manche. */
export function selectBotPowerLoadout(opts: {
  count: number;
  difficulty?: BotDifficulty;
  seatIndex: number;
  availableCards?: readonly PowerCardId[];
  seed?: number;
}): PowerCardId[] {
  const count = Math.max(0, Math.floor(opts.count));
  if (count === 0) return [];

  const difficulty = opts.difficulty ?? "normal";
  const pool = BOT_POWER_POOLS[difficulty] ?? BOT_POWER_POOLS.normal;
  const allowed = opts.availableCards ? new Set<PowerCardId>(opts.availableCards) : null;

  const filteredPool = allowed ? pool.filter((id) => allowed.has(id)) : [...pool];
  const extras = opts.availableCards
    ? opts.availableCards.filter((id) => !filteredPool.includes(id))
    : [];

  const rotate = (list: readonly PowerCardId[], offset: number): PowerCardId[] => {
    if (list.length === 0) return [];
    const shift = ((offset % list.length) + list.length) % list.length;
    return [...list.slice(shift), ...list.slice(0, shift)];
  };

  const offset = Math.max(0, opts.seatIndex) * 2 + Math.max(0, opts.seed ?? 0);
  const ordered = [...rotate(filteredPool, offset), ...rotate(extras, opts.seatIndex)];

  const picked: PowerCardId[] = [];
  for (const id of ordered) {
    if (picked.includes(id)) continue;
    picked.push(id);
    if (picked.length >= count) break;
  }
  return picked;
}
