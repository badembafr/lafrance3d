import { el } from "../shared/dom.ts";

/** One value among a few, side by side. */
export function choice<T extends string>(name: string, list: [T, string][], value: T | null, change: (v: T) => void) {
  const buttons = list.map(([v, text]) => {
    const input = el("input", { type: "radio", name, id: `${name}-${v}`, value: v, checked: v === value });
    input.addEventListener("change", () => change(v));
    return el("label", {}, input, el("span", {}, text));
  });
  return el("div", { class: "choice", role: "radiogroup" }, ...buttons);
}
