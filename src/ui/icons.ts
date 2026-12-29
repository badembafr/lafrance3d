const SVG = "http://www.w3.org/2000/svg";

/** Icons of the interface, drawn for this project: lines on a grid of 24. */
const LINES = {
  home: "M4 11.5 12 4.5l8 7M6.5 9.5V19.5h11V9.5",
  sound: "M4 10v4h3.5l4.5 3.8V6.2L7.5 10zM15.5 9.2a4 4 0 0 1 0 5.6M18 6.8a7.4 7.4 0 0 1 0 10.4",
  mute: "M4 10v4h3.5l4.5 3.8V6.2L7.5 10zM16 9.8l4.4 4.4M20.4 9.8 16 14.2",
  day: "M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
  night: "M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z",
  settings: "M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9M15 5.3v4.4M9 14.3v4.4",
  photo: "M4 8.5h3.2L9 6h6l1.8 2.5H20v10H4zM12 10.4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  eye: "M3 12s3.4-6 9-6 9 6 9 6-3.4 6-9 6-9-6-9-6zM12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z",
  screen: "M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15",
  close: "M6 6l12 12M18 6 6 18",
  flyover: "M12 3.5 18.5 20 12 16.4 5.5 20z",
  bike: "M6 13.2a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2zM18 13.2a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2zM6 16.8l3.8-7h5.6l2.6 7M9.8 9.8l3 7H6M8 7h3M15.4 9.8 14.3 6h2.6",
  car: "M4.5 12.5 6.5 7h11l2 5.5M3.8 12.5h16.4v5H3.8zM6 17.5v2M18 17.5v2M7 15h1.6M15.4 15H17",
  foot: "M13 3.6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12.4 8.6l-1.7 5 3 2.6.8 4.6M10.7 13.6 8.5 20.8M12.4 8.6 8.8 10.2l-.9 3M12.4 8.6l2.9 2.7 2.6.5",
  tour: "M6 20.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 18.5h7.5a3.3 3.3 0 0 0 0-6.5h-7a3.3 3.3 0 0 1 0-6.5H16",
  bell: "M6.5 16v-4.8a5.5 5.5 0 0 1 11 0V16l1.5 2H5zM10.2 20.5a2 2 0 0 0 3.6 0",
  wheel: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 9.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM3.6 11h6.5M13.9 11h6.5M12 14.2v6.2",
  color: "M12 4s6 6.3 6 10.3a6 6 0 0 1-12 0C6 10.3 12 4 12 4z",
  gas: "M6.5 12.5 12 7l5.5 5.5M6.5 18 12 12.5l5.5 5.5",
  brake: "M6.5 6 12 11.5 17.5 6M6.5 11.5 12 17l5.5-5.5",
  slide: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v5M12 15.8v.2",
  beam: "M10 6.5c-4 0-6 2.4-6 5.5s2 5.5 6 5.5zM13 7.5l7-1.5M13 10.5h7M13 13.5h7M13 16.5l7 1.5",
  more: "M5.5 12h.01M12 12h.01M18.5 12h.01",
  share: "M12 15V4.5M8 8l4-3.8L16 8M7 11H5.5v9h13v-9H17",
  install: "M7 3.5h10v17H7zM12 7.5v7M9.2 11.8l2.8 2.8 2.8-2.8",
  talk: "M4.5 5.5h15v10h-8l-4 3.6v-3.6h-3z",
  tram: "M7 4.5h10v12H7zM7 11.5h10M9 19.5l1.4-3M15 19.5l-1.4-3M9.6 14h.01M14.4 14h.01M10 4.5 12 2.5l2 2",
  fist: "M6 11V8.5a1.5 1.5 0 0 1 3 0V11M9 9V7a1.5 1.5 0 0 1 3 0v3M12 9V7.3a1.5 1.5 0 0 1 3 0V11M15 9.6a1.5 1.5 0 0 1 3 .2V14c0 3.3-2.2 5.5-5.6 5.5C8.6 19.5 6 17.3 6 14v-3h5.5a1.7 1.7 0 0 1 0 3.4H9.5",
  jump: "M5.5 19.5h13M12 15.5v-11M7.5 9 12 4.5 16.5 9",
} as const;
export type IconName = keyof typeof LINES;

/** The icon says nothing to a screen reader: its button carries the name. */
export function icon(name: IconName) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", LINES[name]);
  svg.append(path);
  return svg;
}
