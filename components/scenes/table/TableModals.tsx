"use client";

/* ═══════════════ Modales de la table de jeu (Salon Royal) ═══════════════
   Extraites de TableScreen pour alléger la scène principale :
   - QuitConfirmModal  : confirmation de sortie / abandon
   - TestPowerDrawer   : tiroir scrollable mode test (> 3 cartes pouvoir)
   - PowerPreviewModal : aperçu complet d'une carte pouvoir + activation
   - QuickHelpModal    : mémo rapide des règles + raccourcis clavier desktop */

import { Fragment, memo } from "react";
import { CoachLevelPicker } from "@/components/academy/CoachLevelPicker";
import { PowerCardView } from "@/components/power/PowerCardView";
import { NjamboIcon, NjamboMark } from "@/components/ui/Art";
import { Btn } from "@/components/ui/Btn";
import { Chip } from "@/components/ui/Chip";
import { DEV } from "@/config/devConfig";
import { POWER_CARDS_BY_ID } from "@/config/powerCards";
import type { PowerCardId, PowerCategory } from "@/types/game";
import styles from "../TableScreen.module.css";

const TEST_FILTER_CATEGORIES: Array<{ id: "all" | PowerCategory; label: string }> = [
  { id: "all", label: "Toutes" },
  { id: "offensive", label: "Attaque" },
  { id: "defense", label: "Défense" },
  { id: "tactical", label: "Tactique" },
  { id: "perturbation", label: "Bluff" },
  { id: "score", label: "Score" },
  { id: "economy", label: "Nkap" },
];

export const QuitConfirmModal = memo(function QuitConfirmModal({
  isLocalSync,
  gameMode,
  playerCount,
  onStay,
  onQuit,
}: {
  isLocalSync: boolean;
  gameMode: "bot" | "online" | "friends" | "event";
  playerCount: number;
  onStay: () => void;
  onQuit: () => void;
}) {
  return (
    <div className={styles.modalBackdrop} onClick={onStay}>
      <div className={styles.modalCard} style={{ maxWidth: 320 }} onClick={(e) => e.stopPropagation()}>
        <NjamboMark size={44} />
        <h2 className={styles.modalTitle}>Quitter la partie ?</h2>
        <p className={styles.modalSub}>
          {isLocalSync
            ? "La manche en cours sera perdue."
            : gameMode === "event"
              ? "Abandonner compte comme une défaite de l'événement."
              : playerCount <= 2
                ? "Abandonner compte comme une défaite et donne la victoire à l'adversaire."
                : "Vous serez éliminé de cette partie. Les autres joueurs continueront."}
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", width: "100%", marginTop: 4 }}>
          <Btn tone="teal" fill="soft" size="md" onClick={onStay} style={{ flex: 1 }}>
            Rester
          </Btn>
          <Btn tone="red" fill="solid" size="md" onClick={onQuit} style={{ flex: 1 }}>
            Quitter
          </Btn>
        </div>
      </div>
    </div>
  );
});

export const TestPowerDrawer = memo(function TestPowerDrawer({
  equippedPowers,
  filteredTestPowers,
  temporaryPowerCount,
  testCategoryFilter,
  usedPowers,
  targetingCard,
  previewPowerCard,
  onFilterChange,
  onSelectCard,
  onClose,
}: {
  equippedPowers: readonly PowerCardId[];
  filteredTestPowers: readonly PowerCardId[];
  temporaryPowerCount: number;
  testCategoryFilter: "all" | PowerCategory;
  usedPowers: ReadonlySet<PowerCardId>;
  targetingCard: PowerCardId | null;
  previewPowerCard: PowerCardId | null;
  onFilterChange: (cat: "all" | PowerCategory) => void;
  onSelectCard: (cardId: PowerCardId) => void;
  onClose: () => void;
}) {
  return (
    <div className={styles.testDrawerBackdrop} onClick={onClose}>
      <div
        className={styles.testPowerDrawer}
        role="dialog"
        aria-label="Cartes pouvoir de la partie"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.testDrawerHead}>
          <div className={styles.testDrawerTitle}>
            <span className={styles.testBadge}>
              {temporaryPowerCount > 0 ? `${temporaryPowerCount} pour cette manche` : "Mon deck"}
            </span>
            <span>
              {filteredTestPowers.length} / {equippedPowers.length} cartes
            </span>
          </div>
          <button
            data-nj-skin="none"
            type="button"
            className={styles.testDrawerClose}
            onClick={onClose}
            aria-label="Fermer le tiroir des pouvoirs"
          >
            ×
          </button>
        </div>

        <div className={styles.testFilterRow} role="tablist" aria-label="Filtrer par catégorie">
          {TEST_FILTER_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              data-nj-skin="none"
              type="button"
              role="tab"
              aria-selected={testCategoryFilter === cat.id}
              className={`${styles.testFilterPill}${testCategoryFilter === cat.id ? ` ${styles.testFilterActive}` : ""}`}
              onClick={() => onFilterChange(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className={styles.testCardGrid}>
          {filteredTestPowers.map((cardId) => {
            const def = POWER_CARDS_BY_ID[cardId];
            if (!def) return null;
            const used = Boolean(def.disabled) || (!DEV.unlimitedPowers && usedPowers.has(cardId));
            const active = targetingCard === cardId || previewPowerCard === cardId;
            return (
              <button
                key={cardId}
                data-nj-skin="none"
                type="button"
                className={styles.testCardCell}
                onClick={() => onSelectCard(cardId)}
                aria-label={`${def.name} — voir et activer`}
                style={{ opacity: used ? 0.48 : 1 }}
              >
                <PowerCardView card={def} compact disableParticles showMeta={false} selected={active} disabled={used} />
                {used && (
                  <span className={styles.powerUsedOverlay}>
                    <NjamboIcon name="check" tone="light" size={18} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});

export const PowerPreviewModal = memo(function PowerPreviewModal({
  cardId,
  used,
  blockedReason,
  isYourTurn,
  canActivateNow,
  onClose,
  onActivate,
}: {
  cardId: PowerCardId;
  used: boolean;
  blockedReason: string | null;
  isYourTurn: boolean;
  canActivateNow: boolean;
  onClose: () => void;
  onActivate: (cardId: PowerCardId) => void;
}) {
  const def = POWER_CARDS_BY_ID[cardId];
  if (!def) return null;

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modalCard} style={{ maxWidth: 340 }} onClick={(e) => e.stopPropagation()}>
        <PowerCardView card={def} showMeta />
        <p className={styles.modalSub} data-academy-anchor="power-effect">
          {def.description}
        </p>
        <Chip
          strong
          tone={canActivateNow ? "teal" : used || blockedReason ? "pink" : "gold"}
          style={{ fontSize: 11.5, padding: "5px 12px" }}
        >
          {used
            ? "Déjà utilisée durant cette manche"
            : blockedReason
              ? blockedReason
              : isYourTurn
                ? "Prête — activable gratuitement pendant ton tour"
                : "Activable uniquement quand c'est ton tour"}
        </Chip>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", width: "100%", marginTop: 4 }}>
          <Btn tone="teal" fill="soft" size="md" onClick={onClose} style={{ flex: 1 }}>
            Fermer
          </Btn>
          {canActivateNow && (
            <span style={{ flex: 1, display: "flex" }} data-academy-anchor="power-activate">
              <Btn
                tone="gold"
                fill="solid"
                size="md"
                onClick={() => onActivate(cardId)}
                style={{ flex: 1 }}
              >
                Activer
              </Btn>
            </span>
          )}
        </div>
      </div>
    </div>
  );
});

export const QuickHelpModal = memo(function QuickHelpModal({
  instantWinLabels,
  showCoachPicker,
  onClose,
}: {
  instantWinLabels: readonly string[];
  showCoachPicker: boolean;
  onClose: () => void;
}) {
  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, width: "100%" }}>
          <h2 className={styles.modalTitle}>Comment gagner au Njambo ?</h2>
          <Chip strong tone="gold" style={{ fontSize: 10.5 }}>
            Mémo
          </Chip>
        </div>

        <div className={styles.ruleCard}>
          <strong className={styles.ruleHeadingGold}>1. Suivre la tendance (couleur)</strong>
          <div style={{ marginTop: 3, opacity: 0.85 }}>
            Le 1er joueur pose une couleur (♠ ♥ ♦ ♣). Si tu en as, tu <b>dois</b> la jouer. La plus forte carte dans la tendance gagne le pli et lance le tour suivant.
          </div>
        </div>

        <div className={styles.ruleCard}>
          <strong className={styles.ruleHeadingTeal}>2. Défausser intelligemment</strong>
          <div style={{ marginTop: 3, opacity: 0.85 }}>
            Si tu n&apos;as pas la couleur demandée, tu peux poser n&apos;importe quelle carte, mais <b>elle ne peut jamais gagner le pli</b>. Garde tes grosses cartes pour plus tard !
          </div>
        </div>

        <div className={`${styles.ruleCard} ${styles.ruleCardGold}`}>
          <strong className={styles.ruleHeadingGold}>3. Seul le 5e tour (Ngata) donne le pot !</strong>
          <div style={{ marginTop: 3, opacity: 0.88 }}>
            Les 4 premiers plis servent à prendre ou garder la main. Le joueur qui remporte le <b>5e et dernier pli</b> rafle tout le pot ! Gagner ce 5e pli avec un <b>3 double les gains (×2)</b>.
          </div>
        </div>

        <div className={styles.ruleCard}>
          <strong className={styles.ruleHeadingPink}>4. Victoires instantanées &amp; Pouvoirs</strong>
          <div style={{ marginTop: 3, opacity: 0.85 }}>
            {instantWinLabels.length > 0 && (
              <>
                Dès la donne, une main dont la somme est{" "}
                {instantWinLabels.map((label, index) => (
                  <Fragment key={label}>
                    {index > 0 && (index === instantWinLabels.length - 1 ? " ou " : ", ")}
                    <b>{label}</b>
                  </Fragment>
                ))}{" "}
                gagne immédiatement.{" "}
              </>
            )}
            Touche une carte pouvoir pour voir son effet, ou <b>double-tape</b> à ton tour pour l&apos;activer aussitôt.
          </div>
        </div>

        <div className={styles.ruleCard}>
          <strong className={styles.ruleHeadingTeal}>Raccourcis clavier (ordinateur)</strong>
          <div style={{ marginTop: 3, opacity: 0.85 }}>
            <b>1–5</b> ou <b>← / → + Entrée</b> pour jouer une carte · <b>A / Z / E</b> pour les pouvoirs · <b>?</b> pour ce mémo · <b>Échap</b> pour fermer.
          </div>
        </div>

        {showCoachPicker && (
          <div className={styles.ruleCard}>
            <strong className={styles.ruleHeadingGold}>Coach de Tonton René</strong>
            <div style={{ marginTop: 6 }}>
              <CoachLevelPicker compact />
            </div>
          </div>
        )}

        <Btn
          tone="gold"
          fill="solid"
          size="md"
          onClick={onClose}
          style={{ width: "100%", marginTop: 4 }}
        >
          J&apos;ai compris, reprendre la manche
        </Btn>
      </div>
    </div>
  );
});
