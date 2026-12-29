/** What one sees through the window of a shop, by the words of OpenStreetMap; 0: nothing in particular. The order is the one of `shop` below. */
const TRADES: [RegExp, number][] = [
  [/convenience|supermarket|grocer|frozen|deli|butcher|alcohol|wine|tobacco|kiosk|variety|chemist|pharmacy/, 1],
  [/bakery|pastry|confectionery/, 2],
  [/restaurant|fast_food|cafe|bar|pub/, 3],
  [/hairdresser|beauty|massage|nails|tattoo/, 4],
  [/bank|estate|insurance|travel|office|optician|copy|post|computer|mobile|telecom|funeral|clinic|doctors|dentist/, 5],
  [/clothes|shoes|fashion|boutique|jewel|bag|gift|textile/, 6],
  [/laundry|dry_clean/, 7],
];
export const tradeOf = (kind: string) => TRADES.find(([words]) => words.test(kind))?.[1] ?? 0;
/** Share of the byte that tells the trade to the shader, in the place of a roller shutter that a shop window has not. */
export const TRADE = 0.1;

/**
 * Rooms of shops, traced like the others behind their pane, but cut along the street and not pane by pane: two windows side by side show the same room.
 * `o`: along the street, above the floor, behind the pane. Needs `GLSL_VOLUMES` and `h1`.
 */
export const GLSL_SHOP = /* glsl */ `
  const float WIDE = 7.2;
  /** Packets side by side on shelves. */
  vec3 packets(vec2 f, float s) {
    float row = floor(f.y / .40), v = fract(f.y / .40), face = floor(f.x / .52 + h1(row + s * 3.)), pr = h1(face * 7.3 + row * 13. + s * 5.),
          wide = .085 + .1 * h1(pr * 23.), k = fract(f.x / wide), top = .46 + .42 * h1(pr * 17.);
    vec3 pack = pr < .17 ? vec3(.52, .07, .05) : pr < .36 ? vec3(.70, .66, .58) : pr < .49 ? vec3(.74, .53, .10) : pr < .62 ? vec3(.10, .20, .42)
              : pr < .74 ? vec3(.16, .34, .15) : pr < .87 ? vec3(.32, .19, .11) : vec3(.68, .29, .08);
    pack *= .72 + .4 * h1(pr * 71.);
    pack = mix(pack, vec3(.72, .71, .68), step(abs(v - top * .55), top * .16) * step(abs(k - .5), .34)) * (.72 + .28 * smoothstep(0., .16, k));
    return mix(mix(vec3(.26, .26, .25), pack, step(v, top)), vec3(.66, .65, .62), step(v, .07));
  }
  vec3 fruits(vec2 f, float s) {
    vec2 crate = floor(f / vec2(.42, .34)), g = fract(f / vec2(.42, .34));
    float k = h1(crate.x * 3.7 + crate.y * 11. + s * 5.);
    vec3 hue = k < .2 ? vec3(.80, .30, .03) : k < .38 ? vec3(.62, .05, .03) : k < .58 ? vec3(.26, .46, .07) : k < .74 ? vec3(.82, .62, .08) : k < .88 ? vec3(.24, .05, .17) : vec3(.50, .33, .16);
    vec2 a = fract(f / .078 + vec2(0., .5 * step(.5, fract(f.x / .156)))) - .5;
    vec3 c = hue * (1.15 - 2.2 * dot(a, a));
    return mix(vec3(.45, .32, .19), c, step(.06, g.x) * step(g.x, .94) * step(.07, g.y) * step(g.y, .93));
  }
  vec3 breads(vec2 f, float s) {
    float row = floor(f.y / .40), n = floor(f.x / .24), g = h1(n * 3.1 + row * 7. + s * 9.), v = fract(f.y / .40);
    vec2 a = vec2(fract(f.x / .24) - .5, v - .21);
    vec3 c = mix(vec3(.42, .28, .17), mix(vec3(.72, .45, .18), vec3(.52, .28, .10), g) * (1.12 - 1.1 * a.x * a.x), step(length(a * vec2(1., 3.1)), .44 - .10 * g));
    return mix(c, vec3(.55, .39, .23), step(v, .07));
  }
  /** Returns what the daylight and the lamps show; \`lit\`: what shines at night. */
  vec3 shop(vec3 o, vec3 d, float tr, vec3 board, out vec3 lit) {
    float cell = floor(o.x / WIDE), s = h1(cell * 1.37 + tr * 5.1), deep = 5.2 + 1.8 * s, high = 3.05;
    vec3 ro = vec3(o.x - cell * WIDE, o.y, 0.);
    d = vec3(abs(d.x) < 1e-3 ? 1e-3 : d.x, abs(d.y) < 1e-3 ? 1e-3 : d.y, d.z);
    vec3 far = vec3((d.x > 0. ? WIDE - ro.x : -ro.x) / d.x, (d.y > 0. ? high - ro.y : -ro.y) / d.y, deep / d.z);
    float t = min(far.x, min(far.y, far.z));
    bool warm = tr > 1.5 && tr < 3.5;
    vec3 p = ro + d * t, c, n = vec3(0., 0., -1.), glow = vec3(0.);
    vec2 f = t == far.z ? p.xy : p.zy;
    vec3 paint = tr < 1.5 ? vec3(.66, .66, .62) : tr < 2.5 ? vec3(.62, .50, .36) : tr < 3.5 ? mix(vec3(.34, .13, .09), vec3(.10, .22, .20), step(.5, s))
               : tr < 4.5 ? vec3(.68, .64, .62) : tr < 5.5 ? vec3(.62, .64, .65) : tr < 6.5 ? vec3(.70, .69, .66) : vec3(.52, .62, .68);
    if (t == far.y) {
      if (d.y > 0.) {
        c = warm ? paint * .5 : vec3(.70);
        vec2 g = abs(fract(p.xz / vec2(1.8, 1.7)) - .5);
        if (!warm) glow = vec3(1.5) * step(g.x, .30) * step(g.y, .09);
      } else {
        vec2 g = fract(p.xz / .45);
        c = warm ? vec3(.30, .19, .11) * (.8 + .4 * step(.5, fract(p.x * 4.))) : vec3(.46, .45, .43) * (.82 + .18 * step(.02, min(g.x, g.y)));
      }
    } else {
      c = paint;
      if (tr < 1.5) {
        if (t == far.z && p.y < 2.1) {
          // Cold drinks behind glass doors, each with its strip of light.
          float k = fract(p.x / .74);
          c = mix(packets(vec2(p.x * 1.4, p.y), s + 3.) * 1.1, vec3(.10, .11, .12), step(k, .05) + step(.95, k) + step(p.y, .16));
          glow = c * .30 + vec3(.55, .62, .70) * step(abs(k - .085), .022) * step(.2, p.y);
        } else if (p.y < 2.05) c = packets(f, s);
      } else if (tr < 2.5) {
        if (t == far.z && p.y > .8 && p.y < 2.4) c = breads(f, s);
        else if (t != far.z) {
          // Paneling, and a slate with the prices.
          c *= .8 + .2 * step(.03, fract(f.x / .32));
          vec2 g = vec2(fract(f.x / 1.6) - .5, p.y - 1.62);
          if (abs(g.x) < .36 && abs(g.y) < .46)
            c = mix(vec3(.045, .05, .048), vec3(.55), step(abs(g.x), .29) * step(abs(g.y), .40) * step(.62, fract(g.y * 11.)) * step(.3, h1(floor(g.x * 26.) + floor(g.y * 11.) * 7.)));
        }
      } else if (tr < 3.5) {
        if (t == far.z) {
          if (p.y < 1.12) c = vec3(.17, .10, .06) * (.8 + .3 * step(.5, fract(p.x * 1.6)));
          else if (p.y < 2.1) {
            float b = floor(p.x / .085), g = h1(b * 3.3 + floor(p.y / .33) * 7.), v = fract(p.y / .33);
            vec3 bottle = mix(vec3(.05, .16, .07), mix(vec3(.42, .20, .05), vec3(.45, .46, .44), step(.7, g)), step(.4, g));
            c = mix(vec3(.30, .20, .12), bottle, step(abs(fract(p.x / .085) - .5), v < .55 ? .36 : .13) * step(v, .55 + .3 * g));
            glow = c * .35 + vec3(.40, .22, .08) * smoothstep(.85, 1., v);
          }
        } else if (abs(p.y - 1.55) < .3 && fract(f.x / 1.7) < .42) c = mix(vec3(.55, .50, .42), .5 + .4 * cos(6.283 * (h1(floor(f.x / 1.7) + s) + vec3(0., .3, .6))), .45) * .7;
      } else if (tr < 4.5) {
        float k = fract(f.x / 1.45), g = abs(k - .5) * 1.45;
        if (p.y > .95 && p.y < 2. && g < .36) {
          c = mix(vec3(.55, .58, .60), vec3(.30, .31, .33), smoothstep(1., 1.9, p.y));
          glow = vec3(1., .82, .62) * step(.31, g) * .9;
        } else if (p.y > .82 && p.y < .88 && g < .5) c = vec3(.12);
        else if (p.y > .88 && p.y < 1.08 && g > .38 && g < .5) c = .3 + .3 * cos(6.283 * (h1(floor(f.x * 22.)) + vec3(0., .3, .6)));
      } else if (tr < 5.5) {
        if (t == far.z) {
          c = mix(paint, board * .8 + .04, step(p.x / WIDE, .38));
          if (abs(p.y - 1.6) < .32 && fract(p.x / 1.3) < .5 && p.x / WIDE > .38) c = mix(vec3(.75), .45 + .35 * cos(6.283 * (h1(floor(p.x / 1.3)) + vec3(0., .3, .6))), step(abs(p.y - 1.66), .2));
        }
      } else if (tr < 6.5) {
        float m = floor(f.x / .10), g = h1(m * 5.7 + s * 11.), rail = step(.18, fract(f.x / 2.1));
        vec3 cloth = mix(mix(vec3(.10, .11, .14), vec3(.46, .42, .37), step(.4, g)), mix(vec3(.42, .11, .10), vec3(.12, .22, .38), step(.85, g)), step(.68, g));
        c = mix(c, cloth * (.65 + .35 * abs(sin(f.x * 31.4))), rail * step(.72 + .2 * h1(m * 2.3), p.y) * step(p.y, 1.62));
        c = mix(c, vec3(.08), rail * step(abs(p.y - 1.68), .012));
      } else if (p.y < 1.75) {
        // Two rows of washing machines with their portholes.
        vec2 g = vec2(fract(f.x / .68) - .5, fract(p.y / .86) - .46) * vec2(.68, .86);
        float r = length(g);
        c = mix(vec3(.68, .69, .70), vec3(.30), step(.40, abs(g.y)) + step(.325, abs(g.x)));
        c = mix(c, vec3(.42), step(r, .235));
        c = mix(c, mix(vec3(.05, .06, .07), .3 + .25 * cos(6.283 * (h1(floor(f.x / .68) + floor(p.y / .86) * 5.) + vec3(0., .3, .6))), step(g.y, -.03 + .05 * sin(g.x * 20.))), step(r, .185));
      }
    }
    // What stands in the room.
    float u = t, mid = WIDE * .5;
    vec3 m;
    if (tr < 1.5) {
      for (int i = 0; i < 2; i++) {
        float z = 2.5 + 1.5 * float(i);
        u = bte(ro, d, vec3(mid, .74, z), vec3(2.2, .74, .34), n, t);
        if (u < t) {
          t = u;
          p = ro + d * t;
          c = n.y > .5 ? vec3(.58) : packets(vec2(abs(n.x) > .5 ? p.z : p.x, p.y), s + z);
          glow = vec3(0.);
        }
      }
      u = bte(ro, d, vec3(mid + (s - .5) * 2.4, .40, .74), vec3(1.45, .40, .38), n, t);
      if (u < t) {
        t = u;
        p = ro + d * t;
        c = n.y > .5 ? fruits(p.xz, s) : vec3(.40, .28, .16) * (.7 + .5 * step(.12, fract(p.y / .2)));
        glow = vec3(0.);
      }
    } else if (tr < 2.5) {
      u = bte(ro, d, vec3(mid, .64, 1.75), vec3(2.9, .64, .34), n, t);
      if (u < t) {
        t = u;
        p = ro + d * t;
        bool pane = p.y > .52 && p.y < 1.22 && n.z < -.5;
        c = pane ? mix(breads(vec2(p.x * 1.5, p.y * 1.25), s + 2.), vec3(.60, .16, .14), step(.72, h1(floor(p.x * 6.) + s))) * 1.15 : vec3(.36, .22, .13);
        glow = pane ? c * .5 + vec3(.5, .34, .16) * step(1.18, p.y) : vec3(0.);
      }
    } else if (tr < 3.5) {
      for (int i = 0; i < 3; i++) {
        vec3 a = vec3(WIDE * (float(i) + .5) / 3. + (s - .5), 0., 1.15 + .9 * h1(float(i) + s * 7.));
        vec3 hue = vec3(.42, .27, .15);
        float w = bte(ro, d, a + vec3(0., .74, 0.), vec3(.36, .022, .36), n, t);
        w = bte(ro, d, a + vec3(0., .37, 0.), vec3(.03, .37, .03), n, w);
        float k = bte(ro, d, a + vec3(.62, .66, 0.), vec3(.02, .24, .19), n, w);
        k = bte(ro, d, a + vec3(-.62, .66, 0.), vec3(.02, .24, .19), n, k);
        k = bte(ro, d, a + vec3(.48, .45, 0.), vec3(.18, .02, .19), n, k);
        k = bte(ro, d, a + vec3(-.48, .45, 0.), vec3(.18, .02, .19), n, k);
        if (k < w) hue = vec3(.09, .07, .06);
        if (k < t) {
          t = k;
          c = hue * (n.y > .5 ? 1.3 : .8);
          glow = vec3(0.);
        }
        // A lamp hangs above each table.
        vec3 la = a + vec3(0., 1.95, 0.);
        float at = dot(la - ro, d), off = length(ro + d * max(at, 0.) - la);
        if (at < t) glow += vec3(1.9, 1.15, .52) * (1. - smoothstep(.09, .12, off)) + vec3(.10, .055, .02) * exp(-off * 3.);
      }
    } else if (tr < 4.5) {
      for (int i = 0; i < 3; i++) {
        vec3 a = vec3(WIDE * (float(i) + .5) / 3., 0., 1.9);
        float k = bte(ro, d, a + vec3(0., .52, 0.), vec3(.27, .09, .27), n, t);
        k = bte(ro, d, a + vec3(0., .86, -.24), vec3(.25, .27, .05), n, k);
        k = bte(ro, d, a + vec3(0., .22, 0.), vec3(.04, .22, .04), n, k);
        if (k < t) {
          t = k;
          c = vec3(.05, .05, .055) * (n.y > .5 ? 2.2 : 1.2);
          glow = vec3(0.);
        }
      }
    } else if (tr < 5.5) {
      u = bte(ro, d, vec3(mid - .9, .38, 2.4), vec3(.95, .37, .38), n, t);
      if (u < t) {
        t = u;
        c = n.y > .5 ? vec3(.62, .55, .46) : vec3(.60);
        glow = vec3(0.);
      }
      u = bte(ro, d, vec3(mid - .7, 1.0, 2.45), vec3(.28, .18, .02), n, t);
      if (u < t) {
        t = u;
        c = vec3(.05);
        glow = vec3(0.);
      }
      u = eli(ro, d, vec3(mid + 2.3, .95, .9), vec3(.30, .52, .30), n, t);
      if (u < t) {
        t = u;
        p = ro + d * t;
        c = vec3(.09, .20, .06) * (.5 + h1(floor(p.x * 34.) + floor(p.y * 30.) * 7. + floor(p.z * 34.) * 3.));
        glow = vec3(0.);
      }
      u = bte(ro, d, vec3(mid + 2.3, .22, .9), vec3(.17, .22, .17), n, t);
      if (u < t) {
        t = u;
        c = vec3(.55);
        glow = vec3(0.);
      }
    } else if (tr < 6.5) {
      for (int i = 0; i < 2; i++) {
        vec3 a = vec3(mid + (float(i) - .5) * 3.1 + (s - .5), 0., .95), cloth = garment(h1(float(i) * 3. + s * 17.)) * 1.7;
        u = eli(ro, d, a + vec3(0., 1.28, 0.), vec3(.20, .33, .12), n, t);
        if (u < t) { t = u; c = cloth * (.6 + .5 * n.y - .3 * n.z); glow = vec3(0.); }
        u = eli(ro, d, a + vec3(0., .68, 0.), vec3(.17, .50, .12), n, t);
        if (u < t) { t = u; c = garment(h1(float(i) * 5. + s * 29.)) * (1.1 - .3 * n.z); glow = vec3(0.); }
        u = eli(ro, d, a + vec3(0., 1.72, 0.), vec3(.085, .12, .095), n, t);
        if (u < t) { t = u; c = vec3(.62) * (.6 + .3 * n.y - .3 * n.z); glow = vec3(0.); }
      }
    }
    p = ro + d * t;
    lit = c * (warm ? vec3(.85, .62, .40) : vec3(.80, .82, .84)) + glow;
    return c * (.24 * exp(-p.z * .6) + (warm ? vec3(.15, .115, .08) : vec3(.165, .17, .175))) + glow * .5;
  }
`;
