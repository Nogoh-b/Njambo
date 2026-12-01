"use client";

/* Identité cosmétique équipée du joueur connecté (players/{uid}.equippedCosmetics),
   filtrée en temps réel selon la configuration admin (`runtime_config/cosmetics_identity`).
   Quand `applyIdentity` est activé (monté à la racine de l'app), applique immédiatement
   TOUS les aspects de son identité personnelle :
   - Dos de carte (`--nj-card-back`) & Arche de main (`--nj-hand-arc`)
   - Face des cartes à jouer 3→10 (`cardFaceStore`)
   - Bordure & particules des cartes Pouvoir (`powerBorderStore`)
   - Packs d'assets personnels : Cartes Pouvoir (`powers`), Interface (`interface`), Système (`system`)
   Tout emplacement non équipé (ou désactivé par l'admin) retombe automatiquement
   sur le réglage global par défaut configuré en admin. */

import { useEffect, useMemo, useState } from "react";
import { filterPlayerCosmeticsByConfig, readPlayerCosmetics, type PlayerCosmetics } from "@/domain";
import { useAuth } from "@/hooks/useAuth";
import { useCosmeticIdentityConfig } from "@/hooks/useCosmeticIdentityConfig";
import { useDefaultCosmetics } from "@/hooks/useDefaultCosmetics";
import { setPlayerAssetPackOverrides } from "@/lib/assetPack";
import { setPlayerCardFaceOverride } from "@/lib/cardFaceStore";
import { setPlayerPowerBorderOverride } from "@/lib/powerBorderStore";
import { subscribePlayerDoc } from "@/lib/playerDocStore";

function cssUrlValue(url: string): string {
  return `url("${url.replace(/"/g, "%22")}")`;
}

export function useMyCosmetics(applyIdentity = false): PlayerCosmetics {
  const { user } = useAuth();
  const { defaultCardBackUrl, defaultHandArcUrl } = useDefaultCosmetics();
  const identityConfig = useCosmeticIdentityConfig();
  const [rawCosmetics, setRawCosmetics] = useState<PlayerCosmetics>({});
  const uid = user && !user.isAnonymous ? user.uid : null;

  useEffect(() => {
    if (!uid) {
      setRawCosmetics((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    return subscribePlayerDoc(
      uid,
      (snapshot) => {
        const next = readPlayerCosmetics(snapshot.get("equippedCosmetics"));
        setRawCosmetics((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      },
      () => setRawCosmetics((prev) => (Object.keys(prev).length === 0 ? prev : {})),
    );
  }, [uid]);

  const cosmetics = useMemo(
    () => filterPlayerCosmeticsByConfig(rawCosmetics, identityConfig),
    [rawCosmetics, identityConfig],
  );

  const effectiveCardBack = cosmetics.cardBack?.imageUrl ?? defaultCardBackUrl;
  const effectiveHandArc = cosmetics.handArc?.imageUrl ?? defaultHandArcUrl;
  const effectiveCardFace = cosmetics.cardFace?.cardFace ?? null;
  const effectivePowerBorder = cosmetics.powerBorder?.powerBorder ?? null;
  const effectivePowerPack = cosmetics.powerPack?.assetPackId;
  const effectiveUiPack = cosmetics.uiPack?.assetPackId;
  const effectiveSystemPack = cosmetics.systemPack?.assetPackId;

  useEffect(() => {
    if (!applyIdentity) return;
    const root = document.documentElement;
    if (effectiveCardBack) root.style.setProperty("--nj-card-back", cssUrlValue(effectiveCardBack));
    else root.style.removeProperty("--nj-card-back");
    if (effectiveHandArc) root.style.setProperty("--nj-hand-arc", cssUrlValue(effectiveHandArc));
    else root.style.removeProperty("--nj-hand-arc");

    setPlayerCardFaceOverride(effectiveCardFace);
    setPlayerPowerBorderOverride(effectivePowerBorder);
    setPlayerAssetPackOverrides({
      powers: effectivePowerPack,
      interface: effectiveUiPack,
      system: effectiveSystemPack,
    });
  }, [
    applyIdentity,
    effectiveCardBack,
    effectiveHandArc,
    effectiveCardFace,
    effectivePowerBorder,
    effectivePowerPack,
    effectiveUiPack,
    effectiveSystemPack,
  ]);

  // Réinitialise proprement les surcharges personnelles si la racine démonte (ex. déconnexion complète).
  useEffect(() => {
    if (!applyIdentity) return;
    return () => {
      setPlayerCardFaceOverride(null);
      setPlayerPowerBorderOverride(null);
      setPlayerAssetPackOverrides({});
    };
  }, [applyIdentity]);

  return cosmetics;
}
