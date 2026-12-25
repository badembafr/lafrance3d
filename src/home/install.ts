import { el } from "../shared/dom.ts";
import { icon } from "../ui/icons.ts";

/** Chromium offers to install the game with one click; the other browsers only have their own menu. */
interface InstallOffer extends Event {
  prompt: () => Promise<unknown>;
}
let offer: InstallOffer | null = null;
let offered = () => {};
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  offer = e as InstallOffer;
  offered();
});

const installed = () =>
  matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches || ("standalone" in navigator && navigator.standalone === true);
/** Phones of Apple have no full screen for a page: only the icon on the home screen gives it. */
export const needsIcon = () => !document.fullscreenEnabled && !installed() && self === top;
const onApple = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes("Mac") && navigator.maxTouchPoints > 1);

/** A small window with one thing to read. */
function sheet(title: string, ...content: (Node | string)[]) {
  const close = el("button", { type: "button", class: "ok" }, "Compris");
  const dialog = el("dialog", { class: "sheet", "aria-label": title }, el("h2", {}, title), ...content, close);
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** Explains how to get the icon that opens the game in full screen, or does it at once where the browser allows it. */
export async function install() {
  if (offer) {
    await offer.prompt().catch(() => {});
    offer = null;
    return;
  }
  const steps = onApple()
    ? [
        "Touche le bouton Partager du navigateur (le carré avec une flèche).",
        "Choisis « Sur l'écran d'accueil ».",
        "Lance le jeu depuis son icône : il prend tout l'écran. Tiens ton téléphone couché, c'est encore mieux.",
      ]
    : [
        "Ouvre le menu du navigateur (les trois points).",
        "Choisis « Installer » ou « Ajouter à l'écran d'accueil ».",
        "Lance le jeu depuis son icône : il prend tout l'écran.",
      ];
  sheet("Joue en plein écran", el("ol", {}, ...steps.map((s) => el("li", {}, s))));
}

/** Address of the game, without the district when none is open. */
async function share(title: string, id: string) {
  const url = `${location.origin}${location.pathname}#${id}`;
  const text = `Viens te promener à ${title}, en 3D dans le navigateur.`;
  if (navigator.share) return navigator.share({ title: "La France 3D", text, url }).catch(() => {}); // closed without sharing
  const field = el("input", { type: "text", readonly: true, value: url, "aria-label": "Lien à copier" });
  sheet("Partage ce quartier", el("p", {}, "Copie ce lien et envoie-le :"), field);
  field.select();
}

/** Two small buttons under the menu: share the district, and put the game on the home screen. */
export function shareButtons(name: string, id: string): HTMLElement {
  if (self !== top) return el("p", { hidden: true }); // shown inside another page, which has its own way to share
  const button = (label: string, image: "share" | "install", action: () => void) => {
    const b = el("button", { type: "button" }, icon(image), label);
    b.addEventListener("click", action);
    return b;
  };
  const add = button("Mettre sur l'écran d'accueil", "install", () => void install());
  const useful = () => (add.hidden = installed() || (!offer && !matchMedia("(pointer: coarse)").matches));
  useful();
  offered = useful;
  return el(
    "p",
    { class: "extras" },
    button("Partager", "share", () => void share(name, id)),
    add,
  );
}
