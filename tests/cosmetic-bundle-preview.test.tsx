import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CosmeticDefinition } from "../domain";
import { CosmeticBundlePreview } from "../components/cosmetics/CosmeticBundlePreview";

const SAMPLE_ITEMS: CosmeticDefinition[] = [
  {
    id: "dos_royal",
    type: "card_back",
    name: "Dos Royal",
    imageUrl: "/assets/njambo/books/card-back-256.webp",
    rarity: "rare",
    published: true,
  },
  {
    id: "face_acajou",
    type: "card_face",
    name: "Tablette d’Acajou",
    rarity: "epique",
    published: true,
    cardFace: { face: "acajou_ivoire", fourColor: false },
  },
  {
    id: "arche_soleil",
    type: "hand_arc",
    name: "Arche Soleil",
    imageUrl: "/assets/njambo/table/hand-arc-2a.webp",
    rarity: "epique",
    published: true,
  },
  {
    id: "plateau_maquis",
    type: "table_skin",
    name: "Maquis Néon",
    imageUrl: "/assets/njambo/table/skins/maquis-neon.svg",
    rarity: "epique",
    published: true,
  },
];

describe("CosmeticBundlePreview — asset de représentation composite et personnalisé", () => {
  it("compose automatiquement plateau + dos + face + arche sans image dédiée", () => {
    const markup = renderToStaticMarkup(
      <CosmeticBundlePreview
        items={SAMPLE_ITEMS}
        title="Set Royal du Mboa"
        rarity="legendaire"
        size="lg"
      />,
    );

    expect(markup).toContain("/assets/njambo/table/skins/maquis-neon.svg");
    expect(markup).toContain("/assets/njambo/books/card-back-256.webp");
    expect(markup).toContain("/assets/njambo/table/hand-arc-2a.webp");
    expect(markup).toContain('data-card-face="acajou_ivoire"');
    expect(markup).toContain("✦ 4 pièces");
  });

  it("affiche l'image clé personnalisée en vitrine quand fournie, et le diorama quand preferComposite est actif", () => {
    const customUrl = "/uploads/cosmetic/set-royal-hero.webp";
    const keyArt = renderToStaticMarkup(
      <CosmeticBundlePreview
        items={SAMPLE_ITEMS}
        customImageUrl={customUrl}
        title="Set Royal"
        rarity="legendaire"
        size="md"
      />,
    );
    expect(keyArt).toContain(customUrl);
    expect(keyArt).toContain("✦ 4 pièces");
    expect(keyArt).not.toContain('data-card-face="acajou_ivoire"');

    const composite = renderToStaticMarkup(
      <CosmeticBundlePreview
        items={SAMPLE_ITEMS}
        customImageUrl={customUrl}
        preferComposite
        title="Set Royal"
        rarity="legendaire"
        size="lg"
      />,
    );
    expect(composite).toContain('data-card-face="acajou_ivoire"');
    expect(composite).not.toContain(customUrl);
  });
});
