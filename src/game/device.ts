import type { Preset } from "./settings.ts";

/** Name of the graphics card, when the browser gives it. It is read once and never leaves the page. */
let card: string | null = null;
function graphicsCard() {
  if (card !== null) return card;
  card = "";
  if (typeof document === "undefined") return card;
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return card;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return card;
}

const STRONG = /RTX|GTX 1[06-9]|Radeon (RX|Pro)|Arc.* A\d{3}|Apple M\d/i;
const WEAK = /SwiftShader|llvmpipe|Basic Render|HD Graphics|UHD|Mali|Adreno|PowerVR|GeForce (MX|GT) /i;
const STRONG_PHONE = /Adreno.* [78]\d\d|Immortalis|Mali-G7[1-9]\d|Xclipse/i;

/** Image settings that suit this device: smooth first, beautiful second. */
export function recommended(mobile: boolean, name = graphicsCard()): Preset {
  if (mobile) return STRONG_PHONE.test(name) ? "medium" : "low";
  if (WEAK.test(name)) return "low";
  return STRONG.test(name) ? "high" : "medium";
}
