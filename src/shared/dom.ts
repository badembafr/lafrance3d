type Child = Node | string;

/** Creates an element. Text always goes through text nodes: no data can become code in the page. */
export function el<B extends keyof HTMLElementTagNameMap>(
  tag: B,
  attrs: Record<string, string | boolean> = {},
  ...children: Child[]
): HTMLElementTagNameMap[B] {
  const e = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (/^on/i.test(name)) throw new Error(`forbidden attribute: ${name}`);
    if (value !== false) e.setAttribute(name, value === true ? "" : value);
  }
  e.append(...children);
  return e;
}

/** Link to another site: https only, and the target site receives nothing from this page. */
export function externalLink(url: string, text: string) {
  const on = /^https:\/\//.test(url);
  return el("a", on ? { href: url, target: "_blank", rel: "noopener noreferrer" } : {}, text);
}
