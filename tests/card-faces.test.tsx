import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { PlayCard } from "@/components/cards/PlayCard";
import { readAssetPacks } from "@/domain/assetPacks";
import {
  CARD_FACES,
  CARD_FACE_IDS,
  DEFAULT_CARD_FACE_CONFIG,
  cardFaceDefinition,
  isCardFaceId,
  readCardFaceConfig,
} from "@/domain/cardFaces";
import { readPowerBorderConfig } from "@/domain/powerBorders";
import {
  applyCardFaceDoc,
  getCardFaceConfig,
  setCardFaceConfig,
} from "@/lib/cardFaceStore";
import type { Card } from "@/types/game";

const SAMPLE_CARDS: Card[] = [
  { id: "c-3d", rank: "3", value: 3, suit: "♦", color: "#c1292e" },
  { id: "c-6h", rank: "6", value: 6, suit: "♥", color: "#c1292e" },
  { id: "c-9s", rank: "9", value: 9, suit: "♠", color: "#1e1e1e" },
  { id: "c-10c", rank: "10", value: 10, suit: "♣", color: "#1e1e1e" },
];

afterEach(() => {
  setCardFaceConfig(DEFAULT_CARD_FACE_CONFIG, false);
});

describe("faces des cartes à jouer (admin + rendu PlayCard)", () => {
  it("expose la face classique actuelle plus 10 itérations complètes", () => {
    expect(CARD_FACES).toHaveLength(11);
    expect(CARD_FACE_IDS).toEqual([
      "classique",
      "acajou_ivoire",
      "solaire_mboa",
      "cloisonne_cauri",
      "double_vue_s",
      "braise_astrolabe",
      "salon_royal",
      "ndop_cauri",
      "arcade_xl",
      "obsidienne_or",
      "gravure_wouri",
    ]);

    const njamboSeries = CARD_FACES.filter((item) => item.series === "njambo");
    const classicSeries = CARD_FACES.filter((item) => item.series === "classique");
    expect(njamboSeries).toHaveLength(5);
    expect(classicSeries).toHaveLength(5);

    for (const item of CARD_FACES) {
      expect(isCardFaceId(item.id)).toBe(true);
      expect(cardFaceDefinition(item.id).id).toBe(item.id);
    }
    expect(isCardFaceId("face_inconnue")).toBe(false);
  });

  it("lit cardFace depuis runtime_config/asset_pack sans perturber readAssetPacks ni readPowerBorderConfig", () => {
    const doc = {
      pack: "acajou-sculpte",
      uiPack: "email-royal",
      powerPack: "double-vue",
      powerBorder: { border: "braise", particles: "normal", onPortrait: true, textLayout: "plaque" },
      cardFace: { face: "acajou_ivoire", fourColor: true },
    };

    expect(readAssetPacks(doc)).toEqual({
      system: "acajou-sculpte",
      interface: "email-royal",
      powers: "double-vue",
    });
    expect(readPowerBorderConfig(doc)).toEqual({
      border: "braise",
      particles: "normal",
      onPortrait: true,
      textLayout: "plaque",
    });
    expect(readCardFaceConfig(doc)).toEqual({
      face: "acajou_ivoire",
      fourColor: true,
    });
    expect(readCardFaceConfig({ cardFace: { face: "invalide", fourColor: "oui" } })).toEqual(
      DEFAULT_CARD_FACE_CONFIG,
    );
    expect(readCardFaceConfig(undefined)).toEqual(DEFAULT_CARD_FACE_CONFIG);
  });

  it("synchronise le store client à réception du document runtime_config/asset_pack", () => {
    applyCardFaceDoc({ cardFace: { face: "cloisonne_cauri", fourColor: true } });
    expect(getCardFaceConfig()).toEqual({
      face: "cloisonne_cauri",
      fourColor: true,
    });

    setCardFaceConfig({ face: "solaire_mboa" }, false);
    expect(getCardFaceConfig()).toEqual({
      face: "solaire_mboa",
      fourColor: true,
    });
  });

  it("rend PlayCard sans erreur pour les 11 faces et en mode 4 couleurs", () => {
    for (const faceId of CARD_FACE_IDS) {
      for (const card of SAMPLE_CARDS) {
        const html = renderToStaticMarkup(
          <PlayCard card={card} w={64} faceOverride={faceId} fourColorOverride={true} />,
        );
        expect(html, `${faceId}-${card.id}`).toContain("nj-playcard");
        expect(html, `${faceId}-${card.id}`).toContain(`data-card-face="${faceId}"`);
        expect(html, `${faceId}-${card.id}`).toContain(card.rank);
        if (faceId !== "classique") {
          expect(html, `${faceId}-${card.id}`).toContain("<svg");
        }
      }
    }
  });
});
