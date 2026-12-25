/** A color of the car; the player's choice is remembered by its `id`. */
export interface Finish {
  id: string;
  name: string;
  paint: number;
  roughness: number;
  metalness: number;
  varnish: number;
}
export const FINISHES: Finish[] = [
  { id: "black", name: "Noir intégral", paint: 0x040405, roughness: 0.28, metalness: 0.3, varnish: 1 },
  { id: "matte", name: "Gris mat", paint: 0x2b2d30, roughness: 0.52, metalness: 0.55, varnish: 0 },
  { id: "white", name: "Blanc nacré", paint: 0xd9dadb, roughness: 0.32, metalness: 0.1, varnish: 1 },
  { id: "red", name: "Rouge profond", paint: 0x5e0508, roughness: 0.3, metalness: 0.45, varnish: 1 },
];
export const finishOf = (id: string | null) => FINISHES.find((f) => f.id === id) ?? FINISHES[0];
