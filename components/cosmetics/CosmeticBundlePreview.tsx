"use client";

import { memo } from "react";
import { COSMETIC_TYPE_LABELS, type CosmeticDefinition, type CosmeticRarity } from "@/domain";
import { PlayCard } from "@/components/cards/PlayCard";
import { cosmeticPreviewUrl } from "@/lib/cosmeticVisuals";
import { DEFAULT_CARD_BACK_ASSET } from "@/lib/assets/manifests";
import { sysAsset } from "@/lib/assetPack";
import styles from "./CosmeticBundlePreview.module.css";

const PREVIEW_CARD = { id: "bundle-10H", rank: "10", value: 10, suit: "♥", color: "#c1292e" } as const;

export interface CosmeticBundlePreviewProps {
  /** Pièces unitaires résolues qui composent cet ensemble. */
  items: CosmeticDefinition[];
  /** Illustration marketing personnalisée (facultative). */
  customImageUrl?: string | null;
  /** Si vrai, affiche toujours le diorama composite même si `customImageUrl` existe. */
  preferComposite?: boolean;
  /** Libellé accessible. */
  title?: string;
  /** Rareté de l'ensemble (bordure & aura). */
  rarity?: CosmeticRarity;
  /** Format visuel. */
  size?: "sm" | "md" | "lg";
  /** Affiche la pastille « ✦ N pièces ». */
  showCountBadge?: boolean;
  className?: string;
}

/** Miniature unitaire homogène pour afficher n'importe quelle pièce d'un ensemble. */
export const CosmeticPieceThumb = memo(function CosmeticPieceThumb({
  item,
  size = 38,
}: {
  item: CosmeticDefinition;
  size?: number;
}) {
  const previewSrc = cosmeticPreviewUrl(item);
  if (item.type === "card_face" && item.cardFace) {
    return (
      <span className={styles.pieceThumbFace} style={{ width: size, height: size }}>
        <PlayCard
          card={PREVIEW_CARD}
          faceOverride={item.cardFace.face}
          fourColorOverride={item.cardFace.fourColor}
          w={Math.max(22, Math.round(size * 0.66))}
        />
      </span>
    );
  }
  if (previewSrc) {
    const isCard = item.type === "card_back" || item.type === "power_pack";
    const isCover = item.type === "table_skin" || item.type === "power_pack";
    return (
      <span className={styles.pieceThumbMedia} style={{ width: size, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={previewSrc}
          alt={item.name}
          className={isCard ? styles.pieceImgCard : isCover ? styles.pieceImgCover : styles.pieceImgContain}
        />
      </span>
    );
  }
  if (item.type === "emote_pack") {
    return (
      <span className={styles.pieceThumbGlyph} style={{ width: size, height: size }} aria-label={item.name}>
        {(item.emotes ?? ["🔥", "👑"]).slice(0, 2).join("")}
      </span>
    );
  }
  if (item.type === "power_border") {
    return (
      <span className={styles.pieceThumbBorder} style={{ width: size, height: size }} aria-label={item.name}>
        ❖
      </span>
    );
  }
  if (item.type === "anim_style") {
    return (
      <span className={styles.pieceThumbGlyph} style={{ width: size, height: size }} aria-label={item.name}>
        ✦
      </span>
    );
  }
  return (
    <span className={styles.pieceThumbTitle} style={{ width: size, height: size }} aria-label={item.name}>
      «»
    </span>
  );
});

/**
 * Représentation visuelle d'un ensemble / mélange cosmétique :
 * - Si une image clé sur mesure (`customImageUrl`) est fournie et `preferComposite` est faux,
 *   l'affiche avec un sceau « ✦ N pièces ».
 * - Sinon, compose automatiquement une mini-scène de table combinant les vrais assets
 *   inclus : plateau (`table_skin`), éventail dos (`card_back`) + face (`card_face`),
 *   arche de main (`hand_arc`) et médaillons des autres pièces (bordure, pack, cadre, émojis, titre…).
 */
export const CosmeticBundlePreview = memo(function CosmeticBundlePreview({
  items,
  customImageUrl,
  preferComposite = false,
  title = "Ensemble cosmétique",
  rarity = "epique",
  size = "md",
  showCountBadge = true,
  className = "",
}: CosmeticBundlePreviewProps) {
  const count = items.length;

  // Mode image clé sur mesure (ex. vitrine boutique pour un set phare).
  if (customImageUrl && !preferComposite) {
    return (
      <div
        className={`${styles.stage} ${styles[`size_${size}`]} ${styles[`rarity_${rarity}`]} ${className}`}
        aria-label={`${title}${count > 0 ? ` (${count} pièces)` : ""}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={customImageUrl} alt={title} className={styles.customArt} />
        {showCountBadge && count >= 2 && (
          <span className={styles.countBadge}>✦ {count} pièces</span>
        )}
      </div>
    );
  }

  // Mode diorama composite automatique à partir des pièces du mélange.
  const tableSkin = items.find((i) => i.type === "table_skin" && i.imageUrl);
  const cardBack = items.find((i) => i.type === "card_back" && i.imageUrl);
  const cardFace = items.find((i) => i.type === "card_face" && i.cardFace);
  const handArc = items.find((i) => i.type === "hand_arc" && i.imageUrl);
  const powerPack = items.find((i) => i.type === "power_pack");
  const powerBorder = items.find((i) => i.type === "power_border");
  const titleItem = items.find((i) => i.type === "title");

  const hasPlayingCards = Boolean(cardBack || cardFace);
  const heroIds = new Set<string>(
    [
      tableSkin?.id,
      cardBack?.id,
      cardFace?.id,
      handArc?.id,
      !hasPlayingCards ? powerPack?.id : undefined,
      !hasPlayingCards && !powerPack ? powerBorder?.id : undefined,
      titleItem?.id,
    ].filter((id): id is string => Boolean(id)),
  );
  const sideExtras = items.filter((item) => !heroIds.has(item.id));
  const visibleExtras = sideExtras.slice(0, size === "sm" ? 2 : 3);
  const overflowExtras = Math.max(0, sideExtras.length - visibleExtras.length);

  const cardWidth = size === "lg" ? 64 : size === "sm" ? 36 : 48;
  const sideThumbSize = size === "lg" ? 34 : size === "sm" ? 22 : 26;

  // Repli si aucun élément résolu (ex. catalogue encore en chargement)
  if (count === 0) {
    return (
      <div
        className={`${styles.stage} ${styles[`size_${size}`]} ${styles[`rarity_${rarity}`]} ${className}`}
        aria-label={title}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={sysAsset("/assets/njambo/economy/pack-chefferie-256.webp")}
          alt={title}
          className={styles.fallbackChest}
        />
      </div>
    );
  }

  const powerPackSrc = powerPack ? cosmeticPreviewUrl(powerPack) : null;

  return (
    <div
      className={`${styles.stage} ${styles[`size_${size}`]} ${styles[`rarity_${rarity}`]} ${className}`}
      aria-label={`${title} : ${items.map((i) => COSMETIC_TYPE_LABELS[i.type]).join(", ")}`}
    >
      {/* 1. Fond : Plateau de table (table_skin) ou feutrine royale */}
      {tableSkin?.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={tableSkin.imageUrl} alt="" aria-hidden="true" className={styles.tableBackdrop} />
      ) : (
        <span className={styles.defaultFelt} aria-hidden="true" />
      )}
      <span className={styles.vignette} aria-hidden="true" />

      {/* 2. Centre : Éventail Dos + Face (ou Pack Pouvoir / Bordure si pas de cartes à jouer) */}
      <div className={`${styles.centerGroup}${handArc ? ` ${styles.centerRaised}` : ""}`}>
        {hasPlayingCards ? (
          <div className={styles.cardFan}>
            {cardBack?.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={cardBack.imageUrl}
                alt={cardBack.name}
                className={`${styles.backCard} ${cardFace ? styles.cardLeft : styles.cardLeftSolo}`}
                style={{ width: cardWidth, height: Math.round(cardWidth * 1.42) }}
              />
            ) : cardFace ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={DEFAULT_CARD_BACK_ASSET}
                alt=""
                aria-hidden="true"
                className={`${styles.backCard} ${styles.cardLeft} ${styles.cardGhost}`}
                style={{ width: cardWidth, height: Math.round(cardWidth * 1.42) }}
              />
            ) : null}

            {cardFace?.cardFace ? (
              <span className={`${styles.faceCardWrap} ${styles.cardRight}`}>
                <PlayCard
                  card={PREVIEW_CARD}
                  faceOverride={cardFace.cardFace.face}
                  fourColorOverride={cardFace.cardFace.fourColor}
                  w={cardWidth}
                />
              </span>
            ) : cardBack?.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={cardBack.imageUrl}
                alt=""
                aria-hidden="true"
                className={`${styles.backCard} ${styles.cardRight}`}
                style={{ width: cardWidth, height: Math.round(cardWidth * 1.42) }}
              />
            ) : null}
          </div>
        ) : powerPackSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={powerPackSrc}
            alt={powerPack?.name ?? "Pack Pouvoir"}
            className={styles.heroPowerCard}
            style={{ width: Math.round(cardWidth * 1.15), height: Math.round(cardWidth * 1.55) }}
          />
        ) : powerBorder ? (
          <div className={styles.heroBorderCrest}>
            <span>❖</span>
            <small>{powerBorder.name}</small>
          </div>
        ) : visibleExtras.length > 0 ? (
          <div className={styles.heroMedallionRow}>
            {items.slice(0, 3).map((item) => (
              <CosmeticPieceThumb key={item.id} item={item} size={Math.round(cardWidth * 0.9)} />
            ))}
          </div>
        ) : null}
      </div>

      {/* 3. Arche de main ancrée en bas si incluse */}
      {handArc?.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={handArc.imageUrl} alt={handArc.name} className={styles.handArcLayer} />
      )}

      {/* 4. Titre stylisé en bandeau si inclus */}
      {titleItem && (
        <span className={styles.titleRibbon}>« {titleItem.name} »</span>
      )}

      {/* 5. Médaillons des pièces complémentaires (cadre, badge, émojis, packs UI/Système, bordure…) */}
      {(hasPlayingCards || powerPackSrc || powerBorder) && visibleExtras.length > 0 && (
        <div className={styles.extrasRail} aria-hidden="true">
          {visibleExtras.map((extra) => (
            <span key={extra.id} className={styles.extraBubble} title={`${COSMETIC_TYPE_LABELS[extra.type]} · ${extra.name}`}>
              <CosmeticPieceThumb item={extra} size={sideThumbSize} />
            </span>
          ))}
          {overflowExtras > 0 && (
            <span className={styles.extraOverflow}>+{overflowExtras}</span>
          )}
        </div>
      )}

      {/* 6. Pastille compteur d'éléments */}
      {showCountBadge && count >= 2 && (
        <span className={styles.countBadge}>✦ {count} pièces</span>
      )}
    </div>
  );
});
