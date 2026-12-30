/** What people say to the player: stuck behind them, nearly run into, knocked down, honked at, or let through. Most of them are kind or funny; a bus driver is always patient. */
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
    "J'y vais, j'y vais !",
    "Ça va, ça va, je me pousse !",
    "Pardon, j'étais dans mes pensées.",
    "Oh, doucement, hein !",
    "Voilà, voilà, passe !",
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
  robbed: [
    "Hé ! C'est ma voiture !",
    "Au voleur ! Arrêtez-le !",
    "Il me restait trois mensualités !",
    "Mes clés de maison sont dedans !",
    "Rends-la au moins avec le plein !",
    "J'ai mis dix ans à la payer !",
    "Attention, elle tire à droite !",
    "Y a mon doudou à l'arrière !",
  ],
  crashed: [
    "Mais regarde où tu vas !",
    "Ma voiture ! Elle est toute neuve !",
    "On fait un constat ?",
    "T'as eu ton permis à la fête foraine ?",
    "Et le frein, c'est pour décorer ?",
    "Super. Et mon rendez-vous ?",
    "Ouvre les yeux !",
    "Je note ta plaque, hein.",
  ],
  shoved: [
    "Hé ! Je travaille, moi !",
    "Et les poubelles, tu vas les vider ?",
    "Mais t'es malade ! Il démarre !",
    "Attends-moi, chef !",
    "Trois rues à pied, merci bien !",
    "J'avais une bonne place, là-haut !",
  ],
  bumped: [
    "Hé, doucement !",
    "Tu peux pas faire attention ?",
    "Y a un feu quelque part ?",
    "Pardon, surtout !",
    "Oh ! Mon café !",
    "Le trottoir est assez large, non ?",
    "Regarde devant toi !",
    "T'es pressé, toi.",
  ],
  hit: [
    "Aïe ! Mais t'es pas bien !",
    "Hé ! Ça va pas ?",
    "Mais arrête !",
    "Qu'est-ce que je t'ai fait ?",
    "Pas le visage, j'ai un entretien !",
    "Au secours !",
    "Mes lunettes !",
    "Je vais le dire à ma mère !",
  ],
  fights: [
    "Ah ouais ? Viens !",
    "Tu veux jouer à ça ?",
    "J'ai fait six mois de judo, moi !",
    "Mauvais choix, mon gars.",
    "Tu vas le regretter !",
    "Tiens, prends ça !",
    "Tu sais à qui tu parles ?",
  ],
  beaten: ["C'est bon, c'est bon !", "D'accord, t'as gagné...", "Ouille... je vois des étoiles.", "Stop ! Pouce !", "Je rentre chez moi."],
  hurt: [
    "Aïe ! Ça va pas, non ?",
    "Rien de cassé... je crois.",
    "Mon dos !",
    "Et mes courses, alors ?",
    "Tu l'as eu où, ton permis ?",
    "Ouille, ouille, ouille...",
    "J'ai vu trois lampadaires d'un coup.",
    "On regarde la route, d'habitude !",
    "T'as de la chance que je sois souple.",
    "Bon. Je finis à pied.",
    "Je vais boiter jusqu'à dimanche.",
    "La prochaine fois, klaxonne !",
  ],
  shocked: [
    "Oh ! Mais t'es malade !",
    "Hé ! Tu viens de renverser quelqu'un !",
    "Arrête-toi ! Reviens !",
    "Vite, appelez les secours !",
    "Non mais ça va pas la tête ?",
    "Oh là là ! Il bouge plus !",
    "Hé ! On s'arrête quand on renverse quelqu'un !",
    "J'ai tout filmé !",
    "Lève le pied, espèce de fou !",
  ],
  waits: ["Vas-y, passe.", "Passe, je t'en prie.", "Allez-y, j'attends.", "Après toi !", "Je suis pas pressé, vas-y.", "Passe, passe."],
};
export type Why = keyof typeof WORDS;

/** How each kind of sentence is said: the recordings are made with it. */
export type Mood = "calm" | "cross" | "shouted" | "hurt";
export const MOODS: Record<Why, Mood> = {
  blocked: "cross",
  bus: "calm",
  scared: "shouted",
  honked: "cross",
  thanks: "calm",
  robbed: "shouted",
  crashed: "shouted",
  shoved: "shouted",
  bumped: "cross",
  hit: "shouted",
  fights: "shouted",
  beaten: "hurt",
  hurt: "hurt",
  shocked: "shouted",
  waits: "calm",
};

/** Draws from a list without ever saying the same thing twice before everything has been said. */
export class Bag<T> {
  private left: T[] = [];
  private last: T | undefined;
  constructor(readonly all: readonly T[]) {}

  draw(): T {
    if (!this.left.length) this.left = this.all.filter((x) => x !== this.last || this.all.length === 1);
    this.last = this.left.splice(Math.floor(Math.random() * this.left.length), 1)[0];
    return this.last;
  }
}
