/** Preferences kept in the visitor's browser: nothing leaves it. Without storage (private browsing), they are forgotten. */
const PREFIXE = "lafrance3d-";

export const storage = {
  read(key: string) {
    try {
      return localStorage.getItem(PREFIXE + key);
    } catch {
      return null;
    }
  },
  write(key: string, value: string) {
    try {
      localStorage.setItem(PREFIXE + key, value);
    } catch {
      // stockage refusé : la préférence vaut pour cette visite seulement
    }
  },
};
