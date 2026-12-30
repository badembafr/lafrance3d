import { UnreadableModel } from "../data/own-model.ts";
import { el } from "../shared/dom.ts";
import { ownFit } from "../world/life/cars/own-body.ts";
import { OWN_LENGTH, type OwnFit } from "../world/life/cars/own-car.ts";

export interface OwnCarActions {
  /** Is there one already? */
  present: () => boolean;
  /** Length it has in the game, in meters. */
  length: () => number;
  bring: (file: File) => Promise<void>;
  fit: (fit: OwnFit) => Promise<void>;
  remove: () => Promise<void>;
}

/** The car that the player brings: one button, then what may have to be put right. Everything stays on this device, and it says so. */
export function ownCar(actions: OwnCarActions): HTMLElement {
  const box = el("div", { class: "own-car" });
  const news = el("p", { class: "label", role: "status" });
  const input = el("input", { type: "file", accept: ".glb,model/gltf-binary", id: "own-car", hidden: true });
  const attempt = async (what: string, work: () => Promise<void>, done: string) => {
    news.textContent = what;
    box.inert = true;
    try {
      await work();
      news.textContent = done;
    } catch (e) {
      news.textContent = e instanceof UnreadableModel ? `${e.message}.` : "Ta voiture n'a pas pu être ajoutée. Essaie un autre fichier.";
      if (!(e instanceof UnreadableModel)) console.warn("Own car:", e);
    }
    box.inert = false;
    draw();
  };
  input.addEventListener("change", () => {
    const [file] = input.files ?? [];
    if (file) void attempt("Je lis ta voiture…", () => actions.bring(file), "C'est la tienne : monte dedans.");
    input.value = "";
  });
  const button = (text: string, click: () => void) => {
    const b = el("button", { type: "button" }, text);
    b.addEventListener("click", click);
    return b;
  };
  const draw = () => {
    if (!actions.present())
      return box.replaceChildren(
        button("Ajouter ma voiture (.glb)", () => input.click()),
        input,
        news,
        el(
          "p",
          { class: "label" },
          "Le fichier reste sur cet appareil : il n'est envoyé à personne, et les autres joueurs ne le voient pas. Il faut le rouvrir à chaque partie.",
        ),
      );
    const fit = ownFit();
    const length = el("input", {
      type: "range",
      id: "own-length",
      min: String(OWN_LENGTH.min),
      max: String(OWN_LENGTH.max),
      step: "0.05",
      value: String(actions.length()),
    });
    const written = el("output", {});
    const write = () => (written.textContent = `${length.valueAsNumber.toFixed(2).replace(".", ",")} m`);
    write();
    length.addEventListener("input", write);
    length.addEventListener("change", () => void attempt("Un instant…", () => actions.fit({ ...fit, length: length.valueAsNumber }), "C'est fait."));
    box.replaceChildren(
      el("label", { class: "slider" }, el("span", {}, "Longueur de ma voiture"), length, written),
      button(
        "Elle roule à l'envers : la retourner",
        () => void attempt("Un instant…", () => actions.fit({ ...fit, turned: !fit.turned }), "C'est fait."),
      ),
      button("Changer de fichier", () => input.click()),
      button("Retirer ma voiture", () => void attempt("Un instant…", actions.remove, "Ta voiture est retirée.")),
      input,
      news,
    );
  };
  draw();
  return box;
}
