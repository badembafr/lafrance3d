/**
 * Pictures that stay compressed in the graphics card (KTX2, ETC1S): eight times less memory than a webp for the same size on the network.
 * The free encoder of Basis Universal is fetched the first time, on Linux and Windows. On a Mac: `brew install basis_universal`, then `BASISU=basisu` before the command.
 * By hand: `npx tsx tools/materials/compress.ts <picture> <output.ktx2> [--layers n] [--data]`, `--layers` for a sheet of square pictures one under the other.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp, { type Sharp } from "sharp";

const ENCODER = "basis_universal@1.16.4-1";
const FOLDER = "cache/basisu";
const WINDOWS = process.platform === "win32";
/** Its package forgets to make it executable, so it is started from here rather than by npx. */
function encoder() {
  if (process.env.BASISU) return process.env.BASISU;
  const file = path.resolve(FOLDER, "node_modules/basis_universal/bin", WINDOWS ? "basisu.exe" : "basisu");
  if (!existsSync(file)) {
    execFileSync("npm", ["install", "--prefix", FOLDER, "--no-save", "--ignore-scripts", ENCODER], { stdio: "ignore", shell: WINDOWS });
    chmodSync(file, 0o755);
  }
  return file;
}

export interface Compression {
  /** Relief, gloss or masks instead of a color. */
  data?: boolean;
  /** From 1 to 255. */
  quality?: number;
}

/** Writes one texture, or one texture of several layers, with its reduced levels. The first row of a picture is the top one, as everywhere else in the game. */
export async function compress(layers: Sharp[], output: string, { data = false, quality = data ? 230 : 255 }: Compression = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), "ktx2-"));
  try {
    const files = await Promise.all(
      layers.map(async (layer, k) => {
        const name = path.join(folder, `${k}.png`);
        await layer.png({ compressionLevel: 1 }).toFile(name);
        return name;
      }),
    );
    execFileSync(
      encoder(),
      [
        "-ktx2",
        "-mipmap",
        "-y_flip",
        "-comp_level",
        "2",
        "-q",
        String(quality),
        ...(data ? ["-linear", "-normal_map"] : []),
        ...(layers.length > 1 ? ["-tex_type", "2darray"] : []),
        ...files.flatMap((f) => ["-file", f]),
        "-output_file",
        path.resolve(output),
      ],
      { stdio: "ignore" },
    );
  } finally {
    rmSync(folder, { recursive: true });
  }
}

if (process.argv[1]?.endsWith("compress.ts")) {
  const { values, positionals } = parseArgs({
    options: { layers: { type: "string", default: "1" }, data: { type: "boolean", default: false }, quality: { type: "string" } },
    allowPositionals: true,
  });
  const [input, output] = positionals;
  const n = Number(values.layers);
  const { width, height } = await sharp(input).metadata();
  if (!width || !height || !output) throw new Error("npx tsx tools/materials/compress.ts <picture> <output.ktx2>");
  const side = height / n;
  const layers = Array.from({ length: n }, (_, k) => sharp(input).extract({ left: 0, top: k * side, width, height: side }));
  await compress(layers, output, { data: values.data, ...(values.quality && { quality: Number(values.quality) }) });
}
