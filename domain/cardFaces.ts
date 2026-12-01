/* ═══════════════ Faces des cartes à jouer (3 → 10) ═══════════════
   11 styles sélectionnables dans l'admin : la face classique d'origine +
   10 itérations complètes (5 directions classiques/éditoriales + 5 créations
   ancrées dans les matières et packs de Njambo).
   Le réglage global vit dans `runtime_config/asset_pack` sous la clé
   `cardFace` (lu en direct avec les packs d'assets et les bordures Pouvoir). */

export type CardFaceSeries = "base" | "classique" | "njambo";

export const CARD_FACES = [
  {
    id: "classique",
    num: "00",
    series: "base" as CardFaceSeries,
    name: "Classique (Actuelle)",
    badge: "Actuel",
    subtitle: "Fond crème raphia · Médaillon central unique",
    description: "Rendu d'origine de PlayCard : fond crème texturé raphia, coins Georgia et médaillon rond unique au centre.",
    detail: "Identique du 3 au 10 · Glyphes système",
  },
  {
    id: "acajou_ivoire",
    num: "06",
    series: "njambo" as CardFaceSeries,
    name: "Tablette d’Acajou",
    badge: "Acajou Sculpté",
    subtitle: "Marqueterie bois crénelé · Cœur ivoire · Gemmes émeraude",
    description: "Cadre en bois d’acajou sculpté en escaliers incrusté d’une plaque d’ivoire lumineuse, équerres d’or et cabochons émeraude.",
    detail: "Pips sculptés 3→10 · Losange émeraude sur le 3 Ngata",
  },
  {
    id: "solaire_mboa",
    num: "07",
    series: "njambo" as CardFaceSeries,
    name: "Solaire Mboa",
    badge: "Thème App",
    subtitle: "Parchemin solaire · Encre vert forêt · Arches & guirlande",
    description: "Calée sur la palette solaire de l’interface : parchemin chaud, encre vert forêt (#1b342a), arches solaires et micro-guirlande vert-jaune-rouge.",
    detail: "Cadran solaire central · Éclipse dorée sur le 3 Ngata",
  },
  {
    id: "cloisonne_cauri",
    num: "08",
    series: "njambo" as CardFaceSeries,
    name: "Cloisonné Émail & Koris",
    badge: "Émail Royal",
    subtitle: "Ogive nacre · Émail émeraude · Pips cabochons sertis d’or",
    description: "Cadre en émail émeraude bombé et or poli sertissant une grande ogive en nacre de Koris, avec enseignes façon cabochons joailliers.",
    detail: "Cabochons rubis/turquoise · Serti 4 perles sur le 3",
  },
  {
    id: "double_vue_s",
    num: "09",
    series: "njambo" as CardFaceSeries,
    name: "Éventail Double-Vue",
    badge: "Double Vue",
    subtitle: "Rubans courbes en S · Zigzags tambour · Sérigraphie 180°",
    description: "Transposition du pack Double Vue : ruban sinueux vermillon, cobalt et ocre en symétrie 180°, cartouches sérigraphiés et zigzags de tambour.",
    detail: "Surimpression riso · Sablier-tambour sur le 3 Ngata",
  },
  {
    id: "braise_astrolabe",
    num: "10",
    series: "njambo" as CardFaceSeries,
    name: "Braise & Astrolabe",
    badge: "Chefferie Nocturne",
    subtitle: "Acajou volcanique · Astrolabe chefferie · Or & braise",
    description: "Jumeau recto du dos astrolabe et de l’arche Soleil de Chefferie : acajou volcanique, tranche ivoire nette, anneaux gradués et braises.",
    detail: "Or solaire & corail braise · Étoile 8 branches sur le 3",
  },
  {
    id: "salon_royal",
    num: "01",
    series: "classique" as CardFaceSeries,
    name: "Salon Royal",
    badge: "Classique Premium",
    subtitle: "Ivoire velouté · Double filet or · Vrais pips 3→10",
    description: "Ivoire lumineux à double filet laiton biseauté, vrais pips géométriques de 3 à 10, rouge carmin profond et filigrane astrolabe.",
    detail: "Évolution directe du jeu · Halo solaire sur le 3 Ngata",
  },
  {
    id: "ndop_cauri",
    num: "02",
    series: "classique" as CardFaceSeries,
    name: "Ndop & Koris",
    badge: "Ndop Héritage",
    subtitle: "Porcelaine · Frise textile · Enseignes facettées",
    description: "Porcelaine chaude, frises géométriques Ndop, enseignes sculptées en facettes, encre indigo nuit et sceau central à perles de rang.",
    detail: "Indigo Ndop (#152242) · Perles numériques exactes",
  },
  {
    id: "arcade_xl",
    num: "03",
    series: "classique" as CardFaceSeries,
    name: "Arcade Index XL",
    badge: "Perf Mobile",
    subtitle: "Mobile-first · Ruban d’index · Ultra-lisible 15 s",
    description: "Colonne d’index gauche teintée pour séparer les cartes en éventail, gros centre haute lisibilité, 6/9 soulignés et pastille ×2 sur le 3.",
    detail: "Imbattable en petit format · Idéale en 4 couleurs",
  },
  {
    id: "obsidienne_or",
    num: "04",
    series: "classique" as CardFaceSeries,
    name: "Nuit d’Obsidienne",
    badge: "Obsidienne",
    subtitle: "Laque ébène · Pips or & rubis · Liseré ivoire",
    description: "Surface ébène laquée, filet champagne joaillerie, enseignes or et rubis à fort contraste et fine tranche externe ivoire.",
    detail: "Pips gravés 3→10 · Contraste fort sur tapis vert",
  },
  {
    id: "gravure_wouri",
    num: "05",
    series: "classique" as CardFaceSeries,
    name: "Gravure du Wouri",
    badge: "Éditorial Indé",
    subtitle: "Papier coton · Constellations 180° · Risographie",
    description: "Papier coton chaud, vagues ocre du Wouri, constellations géométriques reliant les pips selon le rang et palette outremer/vermillon.",
    detail: "Symétrie 180° · Ombrage riso ocre subtil",
  },
] as const;

export type CardFaceDefinition = (typeof CARD_FACES)[number];
export type CardFaceId = CardFaceDefinition["id"];

export const CARD_FACE_IDS = CARD_FACES.map((item) => item.id) as readonly CardFaceId[];

export interface CardFaceConfig {
  face: CardFaceId;
  /** Mode 4 couleurs (♦ bleu, ♣ vert) pour une lecture rapide des Couleurs. */
  fourColor: boolean;
}

export const DEFAULT_CARD_FACE_ID: CardFaceId = "classique";

export const DEFAULT_CARD_FACE_CONFIG: CardFaceConfig = {
  face: DEFAULT_CARD_FACE_ID,
  fourColor: false,
};

export function isCardFaceId(value: unknown): value is CardFaceId {
  return typeof value === "string" && (CARD_FACE_IDS as readonly string[]).includes(value);
}

export function cardFaceDefinition(id: CardFaceId): CardFaceDefinition {
  return CARD_FACES.find((item) => item.id === id) ?? CARD_FACES[0];
}

/** Lit `cardFace` depuis `runtime_config/asset_pack` (valeurs inconnues → défauts sûrs). */
export function readCardFaceConfig(data: unknown): CardFaceConfig {
  const root = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const raw = root.cardFace && typeof root.cardFace === "object"
    ? (root.cardFace as Record<string, unknown>)
    : root;
  const face = isCardFaceId(raw.face) ? raw.face : DEFAULT_CARD_FACE_CONFIG.face;
  const fourColor = typeof raw.fourColor === "boolean" ? raw.fourColor : DEFAULT_CARD_FACE_CONFIG.fourColor;
  return { face, fourColor };
}
