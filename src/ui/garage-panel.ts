import { UnreadableModel } from "../data/own-model.ts";
import { el } from "../shared/dom.ts";
import { broughtCars, garage, type Model } from "../world/life/cars/garage.ts";
import { ownFit } from "../world/life/cars/own-body.ts";
import { OWN_LENGTH, type OwnFit } from "../world/life/cars/own-car.ts";

export interface GarageActions {
  /** The car of the player, and its length in meters. */
  now: () => { model: Model; length: number };
  /** How many brought cars can wait here. */
  places: () => number;
  /** What it looks like, from the side. */
  picture: (model: Model) => Promise<HTMLCanvasElement>;
  drive: (model: Model) => Promise<void>;
  /** What the player should know before they go on, if the file is a heavy one. */
  warns: (file: File) => Promise<string | null>;
  bring: (file: File) => Promise<void>;
  fit: (model: Model, fit: OwnFit) => Promise<void>;
  remove: (model: Model) => Promise<void>;
}

/** The garage of the player: every car they can drive, those of the game and those they bring. Everything stays on this device, and it says so. */
export function garagePanel(actions: GarageActions): HTMLElement {
  const box = el("div", { class: "garage" });
  const news = el("p", { class: "label", role: "status" });
  const input = el("input", { type: "file", accept: ".glb,model/gltf-binary", id: "own-car", hidden: true });
  const pictures = new Map<string, HTMLCanvasElement>();
  const attempt = async (what: string, work: () => Promise<void>, done: string) => {
    news.textContent = what;
    box.inert = true;
    try {
      await work();
      news.textContent = done;
    } catch (e) {
      news.textContent = e instanceof UnreadableModel ? `${e.message}.` : "Cette voiture n'a pas pu être lue. Essaie un autre fichier.";
      if (!(e instanceof UnreadableModel)) console.warn("Own car:", e);
    }
    box.inert = false;
    draw();
  };
  input.addEventListener("change", () => {
    const [file] = input.files ?? [];
    input.value = "";
    if (file) void ask(file);
  });
  const bring = (file: File) => attempt("Je lis ta voiture…", () => actions.bring(file), "Elle est dans ton garage : tu es au volant.");
  /** A heavy car is the choice of the player: they are told, and asked once. */
  const ask = async (file: File) => {
    const warning = await actions.warns(file).catch(() => null);
    if (!warning) return bring(file);
    const cancel = button("Annuler", () => {
      question = null;
      news.textContent = "";
      draw();
    });
    question = el(
      "div",
      { class: "question", role: "alertdialog", "aria-label": "Voiture très détaillée" },
      el("p", {}, warning),
      cancel,
      button("Continuer quand même", () => {
        question = null;
        void bring(file);
      }),
    );
    draw();
    cancel.focus();
  };
  let question: HTMLElement | null = null;
  const button = (text: string, click: () => void) => {
    const b = el("button", { type: "button" }, text);
    b.addEventListener("click", click);
    return b;
  };

  /** One car to choose, with its picture as soon as it is drawn. */
  const place = (model: Model, chosen: boolean) => {
    const frame = el("span", { class: "picture" });
    const known = pictures.get(model.id);
    if (known) frame.replaceChildren(known);
    else
      actions
        .picture(model)
        .then((picture) => {
          pictures.set(model.id, picture);
          frame.replaceChildren(picture);
        })
        .catch(() => {});
    const card = el("button", { type: "button", class: "bay", "aria-pressed": String(chosen) }, frame, el("span", {}, model.name));
    card.addEventListener("click", () => {
      if (!chosen) void attempt("Un instant…", () => actions.drive(model), `${model.name} : à toi de conduire.`);
    });
    return card;
  };

  /** What may have to be put right on a car that was brought. */
  const corrections = (model: Model, long: number) => {
    const fit = ownFit(model);
    const length = el("input", {
      type: "range",
      id: "own-length",
      min: String(OWN_LENGTH.min),
      max: String(OWN_LENGTH.max),
      step: "0.05",
      value: String(long),
    });
    const written = el("output", {});
    const write = () => (written.textContent = `${length.valueAsNumber.toFixed(2).replace(".", ",")} m`);
    write();
    const again = (changed: Partial<OwnFit>) => {
      pictures.delete(model.id);
      return attempt("Un instant…", () => actions.fit(model, { ...fit, ...changed }), "C'est fait.");
    };
    length.addEventListener("input", write);
    length.addEventListener("change", () => void again({ length: length.valueAsNumber }));
    return [
      el("label", { class: "slider" }, el("span", {}, `Longueur : ${model.name}`), length, written),
      button("Elle roule à l'envers : la retourner", () => void again({ turned: !fit.turned })),
      button("La retirer du garage", () => void attempt("Un instant…", () => actions.remove(model), "Elle n'est plus dans ton garage.")),
    ];
  };

  const draw = () => {
    const { model, length } = actions.now();
    const full = broughtCars().length >= actions.places();
    const add = button("Ajouter une voiture (.glb)", () => input.click());
    add.disabled = full;
    box.replaceChildren(
      el("div", { class: "bays" }, ...garage().map((m) => place(m, m === model))),
      ...(model.bytes ? corrections(model, length) : []),
      question ?? add,
      input,
      news,
      el(
        "p",
        { class: "label" },
        full
          ? "Ton garage est plein : retire une voiture pour en ajouter une autre."
          : "Le fichier reste sur cet appareil : il n'est envoyé à personne, et les autres joueurs ne le voient pas. Il faut le rouvrir à chaque partie.",
      ),
    );
  };
  draw();
  // The car may have been changed from the street since the last time.
  box.addEventListener("shown", draw);
  return box;
}
