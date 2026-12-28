import type { P } from "../zone/geo.ts";

/** What is laid over a picture taken from above: a grid in game coordinates, the name of the picture, and other lines already drawn at its scale. */
export function grid([x, z]: P, side: number, size: number, label: string, lines = "") {
  const half = side / 2;
  const px = (v: number) => Math.round((v / side) * size);
  const step = side <= 24 ? 2 : side <= 40 ? 5 : side <= 80 ? 10 : 20;
  const along = (c: number) =>
    Array.from({ length: Math.floor((c + half) / step) - Math.ceil((c - half) / step) + 1 }, (_, k) => (Math.ceil((c - half) / step) + k) * step);
  const [columns, rows] = [along(x), along(z)];
  return Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
<g stroke="#ffe600" stroke-opacity=".45" fill="none">${columns.map((v) => `<path d="M${px(v - x + half)} 0V${size}"/>`).join("")}${rows.map((v) => `<path d="M0 ${px(v - z + half)}H${size}"/>`).join("")}</g>${lines}
<g fill="#ffe600" stroke="#000" stroke-width="3" paint-order="stroke" font-family="sans-serif" font-size="13">${columns
      .map((v) => `<text x="${px(v - x + half) + 3}" y="13">${v}</text>`)
      .join("")}${rows.map((v) => `<text x="3" y="${px(v - z + half) - 3}">${v}</text>`).join("")}</g>
<rect x="0" y="${size - 24}" width="${label.length * 9 + 16}" height="24"/><text x="8" y="${size - 7}" fill="#fff" font-family="sans-serif" font-size="16">${label}</text></svg>`,
  );
}
