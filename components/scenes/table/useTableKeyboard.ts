"use client";

/* ═══════════════ Raccourcis clavier desktop sur la table ═══════════════
   - 1..5        : jouer directement la carte légale correspondante
   - ← / →       : déplacer le focus parmi les cartes jouables
   - Entrée / Espace : jouer la carte focalisée
   - A / Z / E   : prévisualiser (ou activer si déjà ouverte) les pouvoirs 1, 2, 3
   - ? / H       : ouvrir/fermer le mémo des règles
   - Échap       : fermer la modale active ou demander la sortie
   Ignoré automatiquement si le focus est dans un champ texte (chat libre). */

import { useEffect, useState } from "react";
import type { PowerCardId } from "@/types/game";

interface UseTableKeyboardArgs {
  paused: boolean;
  hasModalOpen: boolean;
  isYourTurnReady: boolean;
  legalCards: number[] | null;
  equippedPowers: readonly PowerCardId[];
  onPlayCard: (cardIdx: number) => void;
  onPowerShortcut: (cardId: PowerCardId) => void;
  onToggleHelp: () => void;
  onEscape: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function useTableKeyboard({
  paused,
  hasModalOpen,
  isYourTurnReady,
  legalCards,
  equippedPowers,
  onPlayCard,
  onPowerShortcut,
  onToggleHelp,
  onEscape,
}: UseTableKeyboardArgs): number | null {
  const [focusedCardIdx, setFocusedCardIdx] = useState<number | null>(null);

  // Réinitialise le focus dès que le tour change ou que la carte focalisée n'est plus légale.
  useEffect(() => {
    if (!isYourTurnReady || !legalCards || legalCards.length === 0) {
      setFocusedCardIdx(null);
      return;
    }
    setFocusedCardIdx((prev) => (prev !== null && legalCards.includes(prev) ? prev : null));
  }, [isYourTurnReady, legalCards]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (paused || event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === "Escape") {
        event.preventDefault();
        onEscape();
        return;
      }

      if (isEditableTarget(event.target)) return;

      if (event.key === "?" || (event.key.toLowerCase() === "h" && !hasModalOpen)) {
        event.preventDefault();
        onToggleHelp();
        return;
      }

      if (hasModalOpen) return;

      // Raccourcis pouvoirs : A / Z / E (disposition AZERTY) + Q / W (QWERTY)
      const lower = event.key.toLowerCase();
      if (lower === "a" || lower === "q") {
        const id = equippedPowers[0];
        if (id) {
          event.preventDefault();
          onPowerShortcut(id);
        }
        return;
      }
      if (lower === "z" || lower === "w") {
        const id = equippedPowers[1];
        if (id) {
          event.preventDefault();
          onPowerShortcut(id);
        }
        return;
      }
      if (lower === "e") {
        const id = equippedPowers[2];
        if (id) {
          event.preventDefault();
          onPowerShortcut(id);
        }
        return;
      }

      if (!isYourTurnReady || !legalCards || legalCards.length === 0) return;

      // Touches 1..5 : jouer la carte à cet emplacement si elle est légale
      if (/^[1-5]$/.test(event.key)) {
        const idx = Number(event.key) - 1;
        if (legalCards.includes(idx)) {
          event.preventDefault();
          setFocusedCardIdx(null);
          onPlayCard(idx);
        }
        return;
      }

      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const dir = event.key === "ArrowRight" ? 1 : -1;
        setFocusedCardIdx((current) => {
          if (current === null) return dir > 0 ? legalCards[0]! : legalCards[legalCards.length - 1]!;
          const pos = legalCards.indexOf(current);
          const nextPos = pos < 0 ? 0 : (pos + dir + legalCards.length) % legalCards.length;
          return legalCards[nextPos]!;
        });
        return;
      }

      if ((event.key === "Enter" || event.key === " ") && focusedCardIdx !== null && legalCards.includes(focusedCardIdx)) {
        event.preventDefault();
        const toPlay = focusedCardIdx;
        setFocusedCardIdx(null);
        onPlayCard(toPlay);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    equippedPowers,
    focusedCardIdx,
    hasModalOpen,
    isYourTurnReady,
    legalCards,
    onEscape,
    onPlayCard,
    onPowerShortcut,
    onToggleHelp,
    paused,
  ]);

  return focusedCardIdx;
}
