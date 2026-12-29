/** Interiors traced behind the panes: a ray against a few simple volumes (seats, dashboard, faceless silhouettes). */
export const GLSL_VOLUMES = /* glsl */ `
  float eli(vec3 o, vec3 d, vec3 c, vec3 r, inout vec3 n, float tm) {
    vec3 a = (o - c) / r, e = d / r;
    float A = dot(e, e), B = dot(a, e), k = B * B - A * (dot(a, a) - 1.);
    if (k < 0.) return tm;
    float t = (-B - sqrt(k)) / A;
    if (t < 0. || t > tm) return tm;
    n = normalize((a + e * t) / r);
    return t;
  }
  float bte(vec3 o, vec3 d, vec3 c, vec3 h, inout vec3 n, float tm) {
    vec3 m = 1. / d, q = m * (o - c), k = abs(m) * h, a = -q - k, b = -q + k;
    float t = max(max(a.x, a.y), a.z), u = min(min(b.x, b.y), b.z);
    if (t > u || t < 0. || t > tm) return tm;
    n = -sign(d) * step(a.yzx, a.xyz) * step(a.zxy, a.xyz);
    return t;
  }
  vec3 garment(float g) {
    return g < .22   ? vec3(.020, .024, .034)
           : g < .40 ? vec3(.30, .28, .25)
           : g < .55 ? vec3(.12, .025, .03)
           : g < .70 ? vec3(.05, .09, .15)
           : g < .85 ? vec3(.10, .10, .11)
                     : vec3(.10, .13, .07);
  }
  vec3 skinG(float g) { return g < .35 ? vec3(.46, .27, .19) : g < .65 ? vec3(.26, .14, .09) : vec3(.10, .052, .034); }
`;
/** Needs `GLSL_VOLUMES`. */
export const GLSL_PASSENGERS = /* glsl */ `
  float hg(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  /** Passengers sitting (two rows) and standing in the aisle, between both ends of room: volumetric silhouettes, drawn at random for each seat. */
  void passengers(vec3 ro, vec3 rd, float mo, vec2 room, inout float t, inout vec3 c, inout vec3 n, inout bool yes) {
    float iz = 1. / (abs(rd.z) < 1e-3 ? 1e-3 : rd.z), t1;
    for (int i = 0; i < 2; i++) {
      float z = i == 0 ? .64 : -.62, tt = (z - ro.z) * iz;
      if (tt < 0.) continue;
      float x = ro.x + rd.x * tt, k = floor(x / .86), g = hg(vec2(k + mo * 17., float(i) * 5. + 2.));
      if (g < .46 || x < room.x || x > room.y) continue;
      float s = mod(k, 2.) * 2. - 1.;
      vec3 b = vec3((k + .5) * .86 - s * .02, .88, z);
      float g2 = fract(g * 13.7), g3 = fract(g * 41.3);
      t1 = eli(ro, rd, b + vec3(-s * .02, .33, 0.), vec3(.135, .31, .20), n, t);
      if (t1 < t) {
        t = t1;
        c = garment(g2);
        yes = true;
      }
      t1 = eli(ro, rd, b + vec3(s * .20, .06, 0.), vec3(.24, .085, .15), n, t);
      if (t1 < t) {
        t = t1;
        c = vec3(.030, .036, .055);
        yes = true;
      }
      t1 = eli(ro, rd, b + vec3(s * .035, .73, 0.), vec3(.092, .122, .076), n, t);
      if (t1 < t) {
        t = t1;
        c = skinG(g3);
        yes = true;
      }
      t1 = eli(ro, rd, b + vec3(s * .002, .755, 0.), vec3(.097, .114, .086), n, t);
      if (t1 < t) {
        t = t1;
        c = vec3(.020, .015, .012);
        yes = true;
      }
    }
    {
      float tt = -ro.z * iz;
      if (tt > 0.) {
        float x = ro.x + rd.x * tt, k = floor(x / .78), g = hg(vec2(k + mo * 23., 9.));
        if (g > .62 && x > room.x && x < room.y) {
          float g2 = fract(g * 13.7), g3 = fract(g * 41.3), s = g2 > .5 ? 1. : -1.;
          vec3 b = vec3((k + .5) * .78, .38, (g3 - .5) * .24);
          t1 = eli(ro, rd, b + vec3(0., 1.17, 0.), vec3(.14, .34, .21), n, t);
          if (t1 < t) {
            t = t1;
            c = garment(g2);
            yes = true;
          }
          t1 = eli(ro, rd, b + vec3(0., .45, 0.), vec3(.13, .47, .17), n, t);
          if (t1 < t) {
            t = t1;
            c = vec3(.028, .032, .046);
            yes = true;
          }
          t1 = eli(ro, rd, b + vec3(s * .03, 1.61, 0.), vec3(.092, .122, .076), n, t);
          if (t1 < t) {
            t = t1;
            c = skinG(g3);
            yes = true;
          }
          t1 = eli(ro, rd, b + vec3(0., 1.635, 0.), vec3(.097, .114, .086), n, t);
          if (t1 < t) {
            t = t1;
            c = vec3(.022, .017, .013);
            yes = true;
          }
        }
      }
    }
  }
`;
