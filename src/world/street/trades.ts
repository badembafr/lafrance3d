import type { V2 } from "../../shared/coordinates.ts";
import { d2 } from "../../shared/geometry.ts";

/** Sign of a shop: what is written, color of the board, and light at night. */
export interface Sign {
  name: string;
  board: number;
  glow: number;
}
/** A real shop surveyed by hand: same place and same colors, invented name. */
export interface ShopSurvey {
  at: V2;
  name: string;
  board?: string;
  ink?: string;
}

/** For each kind of shop of OpenStreetMap: its colors, and names that belong to nobody. */
const TRADES: Record<string, { board: number; glow: number; names: string[] }> = {
  bakery: { board: 0x7a3b1c, glow: 0xffb869, names: ["LE FOURNIL", "LA MIE DU MATIN", "L'ÉPI DE LA RUE", "AU PAIN CHAUD", "LA CROÛTE"] },
  convenience: { board: 0x1f6a3d, glow: 0x6dff9c, names: ["L'ÉPICERIE DU COIN", "CHEZ LE VOISIN", "ALIMENTATION DU QUARTIER", "LE PETIT PANIER"] },
  grocery: { board: 0x2c7a3f, glow: 0x8dffa8, names: ["LE CAGEOT", "FRUITS ET COMPAGNIE", "LE PRIMEUR"] },
  greengrocer: { board: 0x2c7a3f, glow: 0x8dffa8, names: ["LE CAGEOT", "FRUITS ET COMPAGNIE", "LE PRIMEUR"] },
  supermarket: { board: 0x9c1c22, glow: 0xff6d5e, names: ["LE GRAND PANIER", "SUPERMARCHÉ DU QUARTIER"] },
  hairdresser: { board: 0x26262b, glow: 0xff7ad0, names: ["COUPE ET PEIGNE", "LE SALON D'EN FACE", "DEUX CENTIMÈTRES"] },
  butcher: { board: 0x8c1d1d, glow: 0xff5a4a, names: ["BOUCHERIE DU CENTRE", "LE BILLOT"] },
  pharmacy: { board: 0x0f7a45, glow: 0x35ff8f, names: ["PHARMACIE"] },
  restaurant: { board: 0x5a2430, glow: 0xff9650, names: ["LA TABLE D'À CÔTÉ", "LE BON COUVERT", "CHEZ TANTE LINA", "L'ASSIETTE"] },
  fast_food: { board: 0xa33a14, glow: 0xff7a2e, names: ["LE GRILL DU COIN", "BRAISE ET PAIN", "LA BROCHE"] },
  cafe: { board: 0x3a2a20, glow: 0xffc27a, names: ["CAFÉ DES HABITUÉS", "LE PETIT NOIR", "CAFÉ DE L'ANGLE"] },
  bar: { board: 0x1d2b46, glow: 0x6aa8ff, names: ["LE COMPTOIR", "BAR DE LA PLACE"] },
  bank: { board: 0x18406e, glow: 0x7fb8ff, names: ["BANQUE DU QUARTIER"] },
  car_repair: { board: 0x2f4d73, glow: 0x8fc4ff, names: ["GARAGE DE LA RUE", "AUTO DÉPANN"] },
  laundry: { board: 0x1b6d8a, glow: 0x6fe3ff, names: ["LA BULLE", "LAVERIE DU COIN"] },
  clothes: { board: 0x2c2c30, glow: 0xffffff, names: ["LE CINTRE", "FIL ET TISSU"] },
  mobile_phone: { board: 0x4b2a78, glow: 0xc08aff, names: ["ALLÔ RÉPARE", "ÉCRAN NET"] },
  beauty: { board: 0x7b3359, glow: 0xff8ad2, names: ["LE BOUDOIR", "PEAU DOUCE"] },
  optician: { board: 0x23505f, glow: 0x9fe8ff, names: ["VUE CLAIRE", "L'ŒIL DU QUARTIER"] },
  tobacco: { board: 0x8c1d1d, glow: 0xff5040, names: ["TABAC PRESSE"] },
  florist: { board: 0x2f6a3a, glow: 0x9dff9a, names: ["LE BOUQUET", "TIGE ET PÉTALE"] },
};
const ANY = { board: 0x3b4247, glow: 0xffe0b0, names: ["LA BOUTIQUE", "LE MAGASIN DU COIN"] };
/** A survey speaks of the shop mapped this close, in meters. */
const SAME = 9;

const number = (hex: string) => parseInt(hex.slice(1), 16);

/** Sign of a shop of the map, or nothing when it is not one. The same place always gets the same name. */
export function signOf(tags: Record<string, string | undefined>, p: V2, surveys: ShopSurvey[]): Sign | null {
  const kind = tags.shop ?? tags.amenity ?? "";
  const trade = TRADES[kind] ?? (tags.shop ? ANY : null);
  if (!trade) return null;
  const seen = surveys.find((s) => d2(s.at, p) < SAME);
  const board = seen?.board ? number(seen.board) : trade.board;
  const pick = Math.abs(Math.round(p[0] * 7 + p[1] * 13)) % trade.names.length;
  return { name: seen?.name ?? trade.names[pick], board, glow: seen?.ink ? number(seen.ink) : trade.glow };
}
