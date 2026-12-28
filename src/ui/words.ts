/** What people say to the player: stuck behind them, nearly run into, honked at, or let through. Most of them are kind or funny; a bus driver is always patient. */
export const WORDS = {
  blocked: [
    "Prends ton temps.",
    "Tout va bien ?",
    "Besoin d'un coup de main ?",
    "Quand tu veux !",
    "Pas de souci, j'attends.",
    "Je peux passer, s'il te plaît ?",
    "T'admires la vue ?",
    "Elle est belle, ta voiture. Elle avance, aussi ?",
    "J'ai mis ma chanson préférée, prends ton temps.",
    "Tu me laisses passer ?",
    "T'es en panne ? Il y a un garage pas loin.",
    "Je vais être en retard, moi !",
  ],
  bus: [
    "Prenez votre temps, je patiente.",
    "Bonjour ! Je peux passer ?",
    "Attention, le bus est large.",
    "Merci de laisser passer le bus.",
    "On a le temps, le café est encore chaud.",
    "Mes passagers vous saluent !",
  ],
  scared: [
    "Oh là, attention !",
    "Doucement !",
    "Ouh, j'ai eu chaud !",
    "Eh oh !",
    "Je t'ai vu arriver, heureusement !",
    "C'est pas une piste de course !",
    "Hé, ralentis un peu !",
    "Mon café !",
    "Olé !",
    "Beau dérapage. Mais loin de moi !",
  ],
  honked: [
    "Oui, oui, j'avance !",
    "C'est bon, je t'ai vu !",
    "Deux secondes !",
    "Ça réveille, dis donc.",
    "Salut à toi aussi !",
    "On se connaît ?",
    "Joli klaxon !",
    "Pas la peine de klaxonner !",
    "Pardon, j'étais dans mes pensées.",
  ],
  thanks: [
    "Merci !",
    "Merci, bonne route !",
    "C'est gentil !",
    "Ah, merci.",
    "Trop aimable !",
    "Merci chef !",
    "Bonne journée !",
    "Ça fait plaisir, merci.",
  ],
  waits: ["Vas-y, passe.", "Passe, je t'en prie.", "Allez-y, j'attends.", "Après toi !", "Je suis pas pressé, vas-y.", "Passe, passe."],
};
export type Why = keyof typeof WORDS;

/** Draws from a list without ever saying the same thing twice before everything has been said. */
export class Bag<T> {
  private left: T[] = [];
  private last: T | undefined;
  constructor(private readonly all: readonly T[]) {}

  draw(): T {
    if (!this.left.length) this.left = this.all.filter((x) => x !== this.last || this.all.length === 1);
    this.last = this.left.splice(Math.floor(Math.random() * this.left.length), 1)[0];
    return this.last;
  }
}
