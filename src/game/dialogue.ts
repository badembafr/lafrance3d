import type { TimeOfDay } from "../rendering/times-of-day.ts";

/** What someone met in the street may say. `street`: where they are, or an empty string. */
interface Moment {
  street: string;
  time: TimeOfDay;
  tram: boolean;
}

const GREETING: Record<TimeOfDay, string[]> = {
  morning: ["Bonjour ! T'es matinal, toi.", "Salut ! Pas encore bu mon café, sois indulgent."],
  day: ["Salut ! Ça va ?", "Bonjour !", "Hé, salut. Tu cherches quelque chose ?"],
  golden: ["Salut ! T'as vu la lumière, là ?", "Bonsoir ! Belle fin de journée, non ?"],
  night: ["Bonsoir ! Tu rentres tard.", "Salut. C'est calme, ce soir."],
};
const ANYTHING = [
  "Ici, tout le monde se connaît, ou presque.",
  "Traverse bien sur le passage piéton, les voitures filent un peu.",
  "Si tu as un vélo, les quais, c'est le meilleur moment de la journée.",
  "Monte sur un point haut avec la vue du ciel, tu verras tout le quartier.",
  "J'ai vu passer une voiture électrique, on ne l'entend même pas arriver.",
  "On dit que le quartier va encore s'agrandir. Rue après rue.",
  "Je marche une heure par jour. Mon téléphone est fier de moi.",
  "Tu sais que chaque bâtiment ici existe pour de vrai ?",
  "Je voulais prendre un raccourci. Mauvaise idée.",
  "Le meilleur banc du quartier ? Je garde le secret.",
];
const GOODBYE = ["Allez, bonne route !", "Bon, j'y vais. À plus !", "Fais attention à toi !", "À la prochaine !"];

const pick = (list: string[], seed: number) => list[Math.floor(Math.abs(Math.sin(seed * 91.7) * 9973)) % list.length];

/** A short conversation: hello, one or two things to say, goodbye. */
export function conversation(seed: number, { street, time, tram }: Moment): string[] {
  const about = [...ANYTHING];
  if (street)
    about.push(
      `${street} ? J'y passe tous les jours, et je découvre encore des détails.`,
      `Tu vas vers le bout de ${street} ? Tout droit, tu ne peux pas te tromper.`,
    );
  if (tram)
    about.push("Le tram passe souvent. Attends qu'il s'arrête, puis monte.", "Moi, je prends le tram. On voit tout le boulevard sans se fatiguer.");
  if (time === "night") about.push("La nuit, avec les lampadaires, on dirait un film.");
  const [first, second] = [pick(about, seed + 1), pick(about, seed + 2.3)];
  return [pick(GREETING[time], seed), first, ...(second !== first ? [second] : []), pick(GOODBYE, seed + 3)];
}
