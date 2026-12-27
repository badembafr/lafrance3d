import sharp from "sharp";

export const SIZE = { width: 640, height: 360 };

/** Turns the part of a 360° photo that faces `azimuth` into an ordinary view. `heading`: where the middle of the photo looks. */
export async function flatten(file: string | Buffer, heading: number, azimuth: number, angle: number, tilt = 6): Promise<Buffer> {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = SIZE;
  const out = Buffer.alloc(width * height * 3);
  const focal = width / 2 / Math.tan((angle * Math.PI) / 360);
  const [ct, st] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const [x, y] = [i - width / 2, height / 2 - j];
      const [up, ahead] = [y * ct + focal * st, focal * ct - y * st];
      const turn = Math.atan2(x, ahead) + ((azimuth - heading) * Math.PI) / 180;
      const rise = Math.atan2(up, Math.hypot(x, ahead));
      const u = Math.floor(((((turn / (2 * Math.PI) + 0.5) % 1) + 1) % 1) * info.width);
      const v = Math.min(info.height - 1, Math.max(0, Math.floor((0.5 - rise / Math.PI) * info.height)));
      data.copy(out, (j * width + i) * 3, (v * info.width + u) * 3, (v * info.width + u) * 3 + 3);
    }
  return sharp(out, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
}

const [COLUMNS, ROWS] = [16, 9];
/** Coarse map of light and tint, and how busy each part is: enough to tell a brick corner from a white slab, too little to judge beauty. */
async function sketch(picture: Buffer) {
  const small = await sharp(picture).resize(COLUMNS, ROWS, { fit: "cover" }).removeAlpha().raw().toBuffer();
  const fine = await sharp(picture)
    .resize(COLUMNS * 10, ROWS * 10, { fit: "cover" })
    .greyscale()
    .raw()
    .toBuffer();
  const light: number[] = [];
  const tint: number[] = [];
  const busy = new Array<number>(COLUMNS * ROWS).fill(0);
  for (let i = 0; i < COLUMNS * ROWS; i++) {
    const [r, g, b] = [small[3 * i], small[3 * i + 1], small[3 * i + 2]];
    light.push(0.3 * r + 0.59 * g + 0.11 * b);
    tint.push(r - b);
  }
  const wide = COLUMNS * 10;
  for (let y = 0; y < ROWS * 10 - 1; y++)
    for (let x = 0; x < wide - 1; x++) {
      const v = fine[y * wide + x];
      busy[Math.floor(y / 10) * COLUMNS + Math.floor(x / 10)] += Math.abs(v - fine[y * wide + x + 1]) + Math.abs(v - fine[(y + 1) * wide + x]);
    }
  return { light, tint, busy };
}
function agreement(a: number[], b: number[]) {
  const mean = (v: number[]) => v.reduce((t, x) => t + x, 0) / v.length;
  const [ma, mb] = [mean(a), mean(b)];
  let [top, va, vb] = [0, 0, 0];
  a.forEach((x, i) => {
    top += (x - ma) * (b[i] - mb);
    va += (x - ma) ** 2;
    vb += (b[i] - mb) ** 2;
  });
  return top / (Math.sqrt(va * vb) || 1);
}
/** From 0 to 100, never a mark for quality: good views stay between 30 and 50. It only tells when a photo cannot be of this spot, or shows an older street. */
export const DOUBTFUL = 15;
export async function likeness(a: Buffer, b: Buffer) {
  const [p, q] = await Promise.all([sketch(a), sketch(b)]);
  const parts = { light: agreement(p.light, q.light), tint: agreement(p.tint, q.tint), busy: agreement(p.busy, q.busy) };
  return { ...parts, score: Math.round(Math.max(0, 100 * (0.4 * parts.light + 0.25 * parts.tint + 0.35 * parts.busy))) };
}
