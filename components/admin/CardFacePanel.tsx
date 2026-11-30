"use client";

/* ═══════════════ Sélecteur admin : faces des cartes à jouer (3 → 10) ═══════════════
   Galerie temps réel des 11 faces (Actuelle + 10 itérations) rendues avec le vrai
   composant PlayCard sur un tapis émeraude (éventail 5 cartes + inspection complète
   des 8 valeurs 3→10) et interrupteur global 4 couleurs.
   Synchronisé instantanément partout via runtime_config/asset_pack.cardFace. */

import { useMemo, useState } from "react";
import { PlayCard } from "@/components/cards/PlayCard";
import {
  CARD_FACES,
  cardFaceDefinition,
  type CardFaceConfig,
  type CardFaceId,
} from "@/domain/cardFaces";
import { setCardFaceConfig, useGlobalCardFaceConfig } from "@/lib/cardFaceStore";
import type { Card } from "@/types/game";
import { adminApi, adminErrorText } from "./adminApi";
import styles from "./AdminConsole.module.css";

type HandPresetKey = "mixed" | "flush" | "low" | "high";
type SeriesFilter = "all" | "njambo" | "classique";
type DeckSuitFilter = "mix" | "♠" | "♥" | "♦" | "♣";

function mkCard(rank: string, suit: string): Card {
  const red = suit === "♥" || suit === "♦";
  return {
    id: `preview-${rank}${suit}`,
    rank,
    value: Number(rank) || 10,
    suit,
    color: red ? "#c1292e" : "#1e1e1e",
  };
}

const HAND_PRESETS: Record<HandPresetKey, { label: string; cards: Card[] }> = {
  mixed: {
    label: "Mixte (3♦ · 6♥ · 8♣ · 9♠ · 10♥)",
    cards: [mkCard("3", "♦"), mkCard("6", "♥"), mkCard("8", "♣"), mkCard("9", "♠"), mkCard("10", "♥")],
  },
  flush: {
    label: "Couleur ♥ (3 · 5 · 7 · 9 · 10)",
    cards: [mkCard("3", "♥"), mkCard("5", "♥"), mkCard("7", "♥"), mkCard("9", "♥"), mkCard("10", "♥")],
  },
  low: {
    label: "Somme < 21 (3♠ · 3♣ · 4♦ · 5♥ · 5♠)",
    cards: [mkCard("3", "♠"), mkCard("3", "♣"), mkCard("4", "♦"), mkCard("5", "♥"), mkCard("5", "♠")],
  },
  high: {
    label: "Plis forts (7♣ · 8♦ · 9♥ · 10♠ · 10♣)",
    cards: [mkCard("7", "♣"), mkCard("8", "♦"), mkCard("9", "♥"), mkCard("10", "♠"), mkCard("10", "♣")],
  },
};

const ALL_RANKS = ["3", "4", "5", "6", "7", "8", "9", "10"] as const;
const MIX_SUITS = ["♠", "♥", "♦", "♣", "♠", "♥", "♦", "♣"] as const;
const PREVIEW_WIDTHS = [34, 54, 68] as const;

const FELT_STAGE_STYLE = {
  background:
    "radial-gradient(ellipse 76% 68% at 50% 48%, #157759 0%, #0d543f 56%, #062b21 100%)",
  border: "1px solid rgba(215, 169, 87, 0.32)",
  borderRadius: 10,
} as const;

export function CardFacePanel() {
  const active = useGlobalCardFaceConfig();
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [series, setSeries] = useState<SeriesFilter>("all");
  const [handKey, setHandKey] = useState<HandPresetKey>("mixed");
  const [previewW, setPreviewW] = useState<(typeof PREVIEW_WIDTHS)[number]>(54);
  const [simulateTurn, setSimulateTurn] = useState(false);
  const [inspectFace, setInspectFace] = useState<CardFaceId | null>(null);
  const [deckSuit, setDeckSuit] = useState<DeckSuitFilter>("mix");

  const visibleFaces = useMemo(() => {
    if (series === "all") return CARD_FACES;
    return CARD_FACES.filter((item) => item.series === series || item.id === "classique");
  }, [series]);

  const activeDef = cardFaceDefinition(active.face);
  const inspectedDef = inspectFace ? cardFaceDefinition(inspectFace) : null;
  const hand = HAND_PRESETS[handKey].cards;

  async function saveConfig(next: CardFaceConfig, label: string, key: string) {
    setSaving(key);
    setMessage(null);
    try {
      await adminApi.saveCardFace(next);
      setCardFaceConfig(next);
      setMessage({
        kind: "ok",
        text: `${label} — appliqué instantanément sur toutes les tables du jeu.`,
      });
    } catch (error) {
      setMessage({ kind: "error", text: `Enregistrement impossible : ${adminErrorText(error)}` });
    } finally {
      setSaving(null);
    }
  }

  const pickFace = (face: CardFaceId) => {
    const def = cardFaceDefinition(face);
    void saveConfig({ ...active, face }, `Face « ${def.name} » activée`, `face:${face}`);
  };

  const toggleFourColor = () => {
    const nextFourColor = !active.fourColor;
    void saveConfig(
      { ...active, fourColor: nextFourColor },
      nextFourColor
        ? "Jeu 4 couleurs activé (♦ bleu, ♣ vert)"
        : "Jeu 2 couleurs classique rétabli",
      "fourColor",
    );
  };

  return (
    <section id="admin-card-faces" className={styles.panel}>
      <div className={styles.row} style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ marginBottom: 4 }}>Faces des cartes à jouer (11 styles)</h2>
          <p className={styles.hint} style={{ marginTop: 0 }}>
            Compare la face actuelle et les 10 itérations en temps réel sur un éventail de 5 cartes. La face choisie s&apos;applique aussitôt sur la table, dans les règles, l&apos;écran de résultat et le bac à sable.
          </p>
        </div>
        <div
          style={{
            padding: "6px 10px",
            borderRadius: 999,
            background: "#261b0e",
            border: "1px solid rgba(242, 187, 69, 0.45)",
            fontSize: 12,
            color: "#f2bb45",
            fontWeight: 700,
          }}
        >
          ● Active : {activeDef.name} · {active.fourColor ? "4 couleurs" : "2 couleurs"}
        </div>
      </div>

      {/* Barre de contrôles d'aperçu + réglage global 4 couleurs */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 12px",
          borderRadius: 10,
          background: "#120d08",
          border: "1px solid #352719",
          marginBottom: 12,
        }}
      >
        <div className={styles.row} style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className={`${styles.btn} ${styles.small} ${series === "all" ? styles.primary : ""}`}
            onClick={() => setSeries("all")}
          >
            Toutes (11)
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.small} ${series === "njambo" ? styles.primary : ""}`}
            onClick={() => setSeries("njambo")}
          >
            Thème Njambo (06–10)
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.small} ${series === "classique" ? styles.primary : ""}`}
            onClick={() => setSeries("classique")}
          >
            Classiques &amp; Éditorial (01–05)
          </button>
        </div>

        <div className={styles.row} style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className={`${styles.btn} ${styles.small} ${active.fourColor ? styles.primary : ""}`}
            disabled={saving !== null}
            onClick={toggleFourColor}
          >
            {saving === "fourColor"
              ? "Enregistrement…"
              : active.fourColor
                ? "✦ 4 couleurs : Activé (♦ bleu · ♣ vert)"
                : "○ 4 couleurs : Désactivé"}
          </button>

          <select
            className={styles.inlineSelect}
            aria-label="Main d'aperçu des faces"
            value={handKey}
            onChange={(e) => setHandKey(e.target.value as HandPresetKey)}
          >
            {(Object.keys(HAND_PRESETS) as HandPresetKey[]).map((key) => (
              <option key={key} value={key}>
                {HAND_PRESETS[key].label}
              </option>
            ))}
          </select>

          <div className={styles.row} style={{ gap: 4 }}>
            {PREVIEW_WIDTHS.map((size) => (
              <button
                key={size}
                type="button"
                className={`${styles.btn} ${styles.small} ${previewW === size ? styles.primary : ""}`}
                onClick={() => setPreviewW(size)}
              >
                {size} px
              </button>
            ))}
          </div>

          <label className={styles.check} style={{ fontSize: 12 }}>
            <input
              type="checkbox"
              checked={simulateTurn}
              onChange={(e) => setSimulateTurn(e.target.checked)}
            />
            Simuler tour
          </label>
        </div>
      </div>

      {message && <div className={`${styles.notice} ${styles[message.kind]}`}>{message.text}</div>}

      {/* Inspecteur complet 3 → 10 pour une face sélectionnée */}
      {inspectedDef && (
        <div
          style={{
            marginBottom: 14,
            padding: 14,
            borderRadius: 12,
            background: "#16100a",
            border: "1px solid #f2bb45",
          }}
        >
          <div className={styles.row} style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
            <div>
              <strong>
                Jeu complet 3 → 10 · {inspectedDef.num} {inspectedDef.name}
              </strong>
              <span className={styles.hint} style={{ marginLeft: 8 }}>
                {inspectedDef.subtitle}
              </span>
            </div>
            <div className={styles.row} style={{ gap: 6, flexWrap: "wrap" }}>
              {(["mix", "♠", "♥", "♦", "♣"] as const).map((suit) => (
                <button
                  key={suit}
                  type="button"
                  className={`${styles.btn} ${styles.small} ${deckSuit === suit ? styles.primary : ""}`}
                  onClick={() => setDeckSuit(suit)}
                >
                  {suit === "mix" ? "Mixte" : suit}
                </button>
              ))}
              <button
                type="button"
                className={`${styles.btn} ${styles.small}`}
                onClick={() => setInspectFace(null)}
              >
                Fermer
              </button>
            </div>
          </div>

          <div
            style={{
              ...FELT_STAGE_STYLE,
              padding: "18px 14px",
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 12,
            }}
          >
            {ALL_RANKS.map((rank, idx) => {
              const suit = deckSuit === "mix" ? MIX_SUITS[idx] : deckSuit;
              return (
                <div key={rank} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                  <PlayCard
                    card={mkCard(rank, suit)}
                    w={Math.max(54, previewW)}
                    faceOverride={inspectedDef.id}
                    fourColorOverride={active.fourColor}
                  />
                  <span style={{ fontSize: 11, color: "rgba(255, 244, 223, 0.78)", fontFamily: "monospace" }}>
                    {rank}{suit}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Grille des 11 styles de faces de cartes */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 14 }}>
        {visibleFaces.map((item) => {
          const isActive = item.id === active.face;
          const isInspected = inspectFace === item.id;
          const isNjamboSeries = item.series === "njambo";
          const center = (hand.length - 1) / 2;

          return (
            <div
              key={item.id}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 10,
                padding: 12,
                borderRadius: 12,
                background: "#1b140d",
                border: isActive ? "2px solid #f2bb45" : "1px solid #352719",
              }}
            >
              <div className={styles.row} style={{ justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <span
                  className={styles.hint}
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: isActive ? "#f2bb45" : isNjamboSeries ? "#78e8c0" : "#bda98d",
                  }}
                >
                  {item.id === "classique" ? "00 · Actuel" : `${item.num} · ${item.badge}`}
                </span>
                {isActive && <span style={{ color: "#f2bb45", fontSize: 11, fontWeight: 700 }}>● actif</span>}
              </div>

              {/* Aperçu éventail 5 cartes sur tapis émeraude */}
              <div
                style={{
                  ...FELT_STAGE_STYLE,
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  minHeight: Math.max(122, Math.round(previewW * 1.45) + 46),
                  padding: "24px 10px 18px",
                  overflow: "hidden",
                }}
              >
                <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
                  {hand.map((card, i) => {
                    const rot = (i - center) * 8;
                    const playable = !simulateTurn || i === 1 || i === 4;
                    const dim = simulateTurn && !playable;
                    const glow = simulateTurn && playable;
                    const lift = glow ? -Math.round(previewW * 0.18) : Math.round(Math.pow(Math.abs(i - center), 1.5) * 3.5);
                    return (
                      <div
                        key={card.id}
                        style={{
                          marginLeft: i === 0 ? 0 : -Math.round(previewW * 0.48),
                          zIndex: i + 1,
                        }}
                      >
                        <PlayCard
                          card={card}
                          w={previewW}
                          rot={rot}
                          lift={lift}
                          dim={dim}
                          glow={glow}
                          faceOverride={item.id}
                          fourColorOverride={active.fourColor}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <strong>{item.name}</strong>
                <div className={styles.hint} style={{ marginTop: 2 }}>{item.description}</div>
                <div className={styles.hint} style={{ marginTop: 4, color: "#d4c3a7" }}>
                  ✦ {item.detail}
                </div>
              </div>

              <div className={styles.row} style={{ marginTop: "auto", gap: 6 }}>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.small}`}
                  onClick={() => setInspectFace(isInspected ? null : item.id)}
                >
                  {isInspected ? "Masquer 3→10" : "Voir 3→10"}
                </button>
                <button
                  type="button"
                  className={`${styles.btn} ${isActive ? "" : styles.primary}`}
                  style={{ flex: 1 }}
                  disabled={isActive || saving !== null}
                  onClick={() => pickFace(item.id)}
                >
                  {saving === `face:${item.id}` ? "Activation…" : isActive ? "Face active" : "Utiliser cette face"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
