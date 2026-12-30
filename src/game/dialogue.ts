import type { TimeOfDay } from "../rendering/times-of-day.ts";
import { Bag } from "../ui/words.ts";

/** What someone met in the street may say. `street`: where they are, or an empty string. */
interface Moment {
  street: string;
  time: TimeOfDay;
  tram: boolean;
}

export const GREETING: Record<TimeOfDay, Bag<string>> = {
  morning: new Bag([
    "Bonjour ! T'es matinal, toi.",
    "Salut ! Pas encore bu mon café, sois indulgent.",
    "Bonjour ! Ça sent le pain chaud, non ?",
    "Salut, bien dormi ?",
    "Ah, bonjour ! Belle journée qui commence.",
  ]),
  day: new Bag([
    "Salut ! Ça va ?",
    "Bonjour !",
    "Hé, salut. Tu cherches quelque chose ?",
    "Ah, tiens, bonjour !",
    "Salut ! Je t'avais pas vu.",
    "Bonjour ! Tu te promènes ?",
    "Hé ! Ça fait plaisir de voir du monde.",
  ]),
  golden: new Bag([
    "Salut ! T'as vu la lumière, là ?",
    "Bonsoir ! Belle fin de journée, non ?",
    "Salut ! Journée finie, enfin.",
    "Bonsoir ! On respire, à cette heure-ci.",
  ]),
  night: new Bag([
    "Bonsoir ! Tu rentres tard.",
    "Salut. C'est calme, ce soir.",
    "Bonsoir ! Toi non plus, tu dors pas ?",
    "Salut ! Il fait frais, hein ?",
  ]),
};
/** Each one is a small story, told in one to three sentences that follow each other. */
export const STORIES = new Bag<string[]>([
  ["J'apprends à faire du pain.", "Le premier ressemblait à une brique. Le deuxième aussi.", "Mais le troisième, on l'a mangé !"],
  ["Mon petit frère veut devenir conducteur de tram.", "Il fait déjà la sonnerie à table. Tous les soirs."],
  ["Je marche une heure par jour.", "Mon téléphone est fier de moi. Mes chaussures, un peu moins."],
  ["Le meilleur banc du quartier ?", "Je garde le secret. Mais il est au soleil à quatre heures."],
  ["J'ai repris la guitare.", "Les voisins ont repris le casque."],
  ["J'attends un ami qui arrive toujours dans cinq minutes.", "Ça fait une demi-heure de cinq minutes."],
  ["J'ai vu passer une péniche ce matin.", "Le marinier m'a fait signe. Ça m'a mis de bonne humeur pour la journée."],
  ["On prépare un repas entre voisins.", "Chacun apporte un plat. L'an dernier, on a eu onze taboulés."],
  ["Je voulais prendre un raccourci.", "Mauvaise idée. Mais j'ai découvert une cour magnifique."],
  ["Si tu as un vélo, va sur les quais.", "Le soir, l'eau est toute orange. C'est le meilleur moment."],
  ["Ma fille a marqué deux buts ce week-end.", "Elle en a déjà raconté cinq."],
  ["J'ai arrêté le café.", "Hier. J'ai repris ce matin."],
  ["Je dessine les façades du quartier.", "Il n'y en a pas deux pareilles, regarde bien les balcons."],
  ["Tu sais que chaque bâtiment ici existe pour de vrai ?", "Même celui que tu regardes."],
  ["J'ai trouvé un chaton sous une voiture.", "Je devais juste le nourrir un soir. Il a son fauteuil, maintenant."],
  ["Je cherche mes clés depuis dix minutes.", "Elles étaient dans ma main."],
  ["Mon voisin répare tout : vélos, radios, grille-pain.", "La seule chose qu'il a jamais réparée, c'est sa sonnette."],
  ["J'ai commencé la course à pied.", "Pour l'instant, c'est surtout de la marche avec une tenue."],
  ["Monte voir le quartier du ciel, un jour.", "On comprend tout : le canal, les rails, les jardins cachés."],
  ["Une voiture électrique m'a doublé tout à l'heure.", "Rien entendu. J'ai cru que c'était le vent."],
  ["Le quartier va encore s'agrandir.", "Rue après rue. J'ai hâte de voir la suite."],
  ["J'ai planté des tomates sur mon balcon.", "Il y en a une. On l'a baptisée."],
  ["Je répète un entretien d'embauche dans ma tête.", "Là, tu viens de m'embaucher. Merci !"],
  ["Traverse bien au passage piéton.", "Certains conduisent comme dans un jeu vidéo."],
]);
export const GOODBYE = new Bag([
  "Allez, bonne route !",
  "Bon, j'y vais. À plus !",
  "Fais attention à toi !",
  "À la prochaine !",
  "Ça m'a fait plaisir de te croiser !",
  "Allez, je file. Ciao !",
  "Bonne balade !",
  "Prends soin de toi.",
  "On se recroise sûrement !",
]);

/** A short conversation: hello, one small story, sometimes a word about the place, goodbye. Nobody hears the same thing twice in a row. */
export function conversation({ street, time, tram }: Moment): string[] {
  const place = [
    street && `${street} ? J'y passe tous les jours, et je découvre encore des détails.`,
    street && `Au bout de ${street}, c'est tout droit, tu ne peux pas te tromper.`,
    tram && "Le tram passe souvent. Attends qu'il s'arrête, puis monte.",
    time === "night" && "La nuit, avec les lampadaires, on dirait un film.",
  ].filter(Boolean) as string[];
  const local = place.length && Math.random() < 0.35 ? [place[Math.floor(Math.random() * place.length)]] : [];
  return [GREETING[time].draw(), ...STORIES.draw(), ...local, GOODBYE.draw()];
}
