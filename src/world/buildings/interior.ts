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
