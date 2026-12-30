import * as THREE from "three";
import { shared } from "./lighting.ts";

export interface Air {
  /** Strength of the sunbeams visible in the air. */ veil: number;
  haze: THREE.Vector3;
  sun: THREE.Vector3;
  dir: THREE.Vector3;
  density: number;
  cap: number;
  ground: number;
  exposure: number;
  halo: number;
  view: number;
  sky: THREE.Texture | null;
  rays: number;
  glares: THREE.Vector3;
  key: number;
  gain: number;
  contrast: number;
  satur: number;
  local: number /** Limits of the built world: x min, z min, x max, z max. */;
  zone: THREE.Vector4 /** Width of the fade toward the haze, in meters. */;
  standoff: number;
  edge: THREE.Vector3;
}
const VERTEX = "varying vec2 uv0; void main(){ uv0 = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }";
const TRI = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
class Pass {
  readonly m: THREE.ShaderMaterial;
  private s = new THREE.Scene();
  private c = new THREE.OrthographicCamera();
  constructor(u: Record<string, unknown>, f: string, vertex = VERTEX) {
    const un: Record<string, THREE.IUniform> = {};
    for (const k in u) un[k] = u[k] && typeof u[k] === "object" && "value" in (u[k] as object) ? (u[k] as THREE.IUniform) : { value: u[k] };
    this.m = new THREE.ShaderMaterial({
      uniforms: un,
      vertexShader: vertex,
      fragmentShader: `varying vec2 uv0;\n${f}`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(TRI, this.m);
    mesh.frustumCulled = false;
    this.s.add(mesh);
  }
  goTo(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null, v: Record<string, unknown> = {}) {
    for (const k in v) this.m.uniforms[k].value = v[k];
    renderer.setRenderTarget(target);
    renderer.render(this.s, this.c);
  }
}
const DEPTH = `
  uniform sampler2D depth;
  uniform vec4 proj;
  uniform vec2 pn;
  float zv(float d) { return (pn.x * pn.y) / ((pn.y - pn.x) * d - pn.y); }
  vec3 pv(vec2 u) {
    float z = zv(texture2D(depth, u).r);
    return vec3((u * 2. - 1. + proj.zw) * proj.xy * -z, z);
  }
`;

/** Screen-space ambient occlusion (horizons, half resolution): corners, undersides of cars, window recesses. */
const OCC = `
  ${DEPTH}
  uniform vec2 px;
  uniform float n, co;
  uniform vec3 sv;
  float ig(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
  // Position read at the exact center of a depth pixel: otherwise a ground seen at an angle shades itself, in bands
  vec2 cen(vec2 u) { return (floor(u / px * 2. - .25) + .5) * px * .5; }
  vec3 ps(vec2 u) { return pv(cen(u)); }
  /** Contact shadow: a few steps toward the sun in the depth of the image, for what the shadow map is too coarse to ground (feet, tires, bollards, leaves). */
  float contact(vec3 P, vec3 N, float no) {
    float nl = dot(N, sv), z = -P.z;
    if (co < .5 || nl <= .02 || z > 90.) return 1.;
    float L = clamp(z * .05, .16, 1.1), ep = .10 + z * .012;
    vec3 Q = P + N * (.003 + z * .0016);
    for (int i = 0; i < 12; i++) {
      float t = (float(i) + no + .3) / 12.;
      t = t * (.35 + .65 * t);
      vec3 S = Q + sv * L * t;
      if (S.z > -.08) break;
      vec2 u = (S.xy / (proj.xy * -S.z) - proj.zw + 1.) * .5;
      if (u.x < 0. || u.y < 0. || u.x > 1. || u.y > 1.) break;
      float dz = ps(u).z - S.z;
      if (dz > .004 + z * .0018 && dz < ep) return clamp(t * .9 - .15, 0., 1.) * smoothstep(60., 90., z);
    }
    return 1.;
  }
  void main() {
    float d0 = texture2D(depth, cen(uv0)).r;
    if (d0 >= .99999) {
      gl_FragColor = vec4(1., 9999., 1., 1.);
      return;
    }
    vec3 P = ps(uv0), dx1 = ps(uv0 + vec2(px.x, 0.)) - P, dx2 = P - ps(uv0 - vec2(px.x, 0.)), dy1 = ps(uv0 + vec2(0., px.y)) - P,
         dy2 = P - ps(uv0 - vec2(0., px.y));
    vec3 N = normalize(cross(abs(dx1.z) < abs(dx2.z) ? dx1 : dx2, abs(dy1.z) < abs(dy2.z) ? dy1 : dy2)), V = normalize(-P);
    float R = min(1.7, -P.z * .28), rp = R / (-P.z * proj.y * 2.), no = ig(gl_FragCoord.xy + n * 5.588),
          no2 = ig(gl_FragCoord.yx + n * 3.17 + 17.);
    rp = min(rp, .22);
    float vis = 0.;
    for (int s = 0; s < 2; s++) {
      float a = (float(s) + no) * 1.5708;
      vec2 di = vec2(cos(a), sin(a));
      vec3 D = vec3(di, 0.), O = D - dot(D, V) * V, A = normalize(cross(D, V)), pN = N - A * dot(N, A);
      float lN = length(pN), sg = sign(dot(O, pN)), cN = clamp(dot(pN, V) / max(lN, 1e-4), 0., 1.), g = sg * acos(cN);
      vec2 h = vec2(-1.);
      for (int c = 0; c < 2; c++) {
        float si = c == 0 ? -1. : 1., m = cos(g + si * 1.5708);
        for (int k = 0; k < 5; k++) {
          float t = (float(k) + no2 + .15) / 5.;
          t *= t;
          vec2 u = uv0 + si * di * vec2(rp * px.x / px.y, rp) * t;
          vec3 q = ps(u) - P;
          float l = length(q), f = clamp(1. - l / R, 0., 1.) * step(1e-3, l), co = dot(q / max(l, 1e-4), V) - .02;
          m = max(m, mix(cos(g + si * 1.5708), co, f * step(u.x, 1.) * step(0., u.x)));
        }
        h[c] = m;
      }
      float h0 = -acos(clamp(h.x, -1., 1.)), h1 = acos(clamp(h.y, -1., 1.));
      h0 = g + clamp(h0 - g, -1.5708, 1.5708);
      h1 = g + clamp(h1 - g, -1.5708, 1.5708);
      vis += lN * .25 * (-cos(2. * h0 - g) + cN + 2. * h0 * sin(g) - cos(2. * h1 - g) + cN + 2. * h1 * sin(g));
    }
    gl_FragColor = vec4(clamp(vis * .5, 0., 1.), -P.z, contact(P, N, no2), 1.);
  }
`;
const OCCF = `
  uniform sampler2D t;
  uniform vec2 px, axis;
  void main() {
    vec4 c = texture2D(t, uv0);
    float s = c.r, w = 1., q0 = c.b, w1 = 1.;
    for (int i = -3; i <= 3; i++) {
      if (i == 0) continue;
      vec4 q = texture2D(t, uv0 + axis * px * float(i));
      float d = max(0., 1. - abs(q.g - c.g) / (.03 * c.g + .02)), k = exp(-float(i * i) * .14) * d,
            k1 = exp(-float(i * i) * .55) * d;
      s += q.r * k;
      w += k;
      q0 += q.b * k1;
      w1 += k1;
    }
    float a = s / w;
    gl_FragColor = vec4(mix(a, a * a, .35), c.g, q0 / w1, 1.);
  }
`;
/** Air: haze denser near the ground, the color of the sky behind it; the share of the sun is cut by shadows. */
const AIR = `
  ${DEPTH}
  uniform sampler2D t, sky;
  uniform mat4 mc;
  uniform vec3 haze, ground, dir;
  uniform vec4 pa, zone;
  uniform vec3 edge;
  uniform float rain, fo, standoff;
  uniform sampler2D vol;
  uniform vec4 vk;
  uniform vec2 pxv;
  float hb(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float vb(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(hb(i), hb(i + vec2(1., 0.)), f.x), mix(hb(i + vec2(0., 1.)), hb(i + vec2(1., 1.)), f.x), f.y);
  }
  float sheet(vec2 p) { return vb(p) * .55 + vb(p * 2.3 + 17.) * .28 + vb(p * 5.1 + 41.) * .17; }
  /** Lit share of the air between the eye and the object, sampled at half resolution and fitted back to silhouettes. */
  float day(float z) {
    vec2 q = uv0 / pxv - .5, i = floor(q), f = q - i;
    float s = 0., w = 0.;
    for (int k = 0; k < 4; k++) {
      vec2 o = vec2(float(k & 1), float(k >> 1));
      vec2 v = texture2D(vol, (i + o + .5) * pxv).rg;
      float b = mix(1. - f.x, f.x, o.x) * mix(1. - f.y, f.y, o.y) + .02;
      b *= 1. / (.02 + abs(v.g - z) / max(z, 1.));
      s += v.r * b;
      w += b;
    }
    return s / w;
  }
  void main() {
    vec4 c = texture2D(t, uv0);
    c.rgb = c.r + c.g + c.b < 1e5 && c.r + c.g + c.b >= 0. ? c.rgb : vec3(0.);
    float d0 = texture2D(depth, uv0).r;
    vec3 P = pv(uv0);
    vec3 rd = normalize(mat3(mc) * normalize(P));
    float d = d0 >= .99999 ? 6000. : length(P), y = mc[3].y - pa.z, H = pa.y, k = rd.y / H;
    float o = pa.x * exp(-max(y, 0.) / H) * (abs(k * d) < 1e-3 ? d : (1. - exp(-clamp(k * d, -20., 20.))) / k);
    if (d0 >= .99999) o *= .12;
    float f = 1. - exp(-max(o, 0.)), mu = max(dot(rd, dir), 0.), lim = 0.;
    if (d0 < .99999) {
      vec2 lp = mc[3].xz + rd.xz * d, lz = max(zone.xy - lp, lp - zone.zw);
      lim = smoothstep(-standoff, 4., max(lz.x, lz.y));
    }
    vec3 e = textureLod(sky, vec2(atan(rd.x, rd.z) / 6.2831853, .16), 5. + log2(float(textureSize(sky, 0).x) / 3072.)).rgb;
    e *= e;
    vec3 hz = min(1.2 * e / max(1. - e, .02), vec3(6.)), b = haze * hz;
    float V = vk.x > 0. ? day(min(d, 900.)) : 1., Vl = mix(1., V, clamp(vk.y / max(d, 1.), 0., 1.));
    b += ground * (pow(mu, 5.) * .35 + pow(mu, 28.) * .8) * Vl;
    float ph = (1. - .52) / pow(1. + .5184 - 1.44 * mu, 1.5) * .20;
    vec3 rai = vk.x > 0. ? ground * ph * V * vk.x * (1. - exp(-min(d, vk.y) * vk.z)) * exp(-max(y, 0.) / 40.) : vec3(0.);
    float az = atan(rd.x, rd.z), top = smoothstep(8., 60., mc[3].y - pa.z);
    vec3 e1 = textureLod(sky, vec2(az / 6.2831853, .05), 4. + log2(float(textureSize(sky, 0).x) / 3072.)).rgb;
    e1 *= e1;
    vec3 ras = min(1.2 * e1 / max(1. - e1, .02), vec3(6.)) * fo;
    ras = mix(vec3(dot(ras, vec3(.3, .6, .1))), ras, .85);
    // Distance: a barely visible line of roofs in the haze, assumed, so that the horizon does not look like the sea
    if (d0 >= .99999 && rd.y > -.004 && rd.y < .05) {
      float a = az * 57.29578, h = .003 + .011 * pow(hb(vec2(floor(a / 1.9), 3.)) * .55 + hb(vec2(floor(a / .71), 7.)) * .45, 1.6) +
                                   .013 * step(.94, hb(vec2(floor(a / 1.05), 11.))) + .0035 * vb(vec2(a * 2.2, 5.));
      c.rgb = mix(c.rgb, ras * vec3(.80, .84, .90), .5 * smoothstep(h + .0012, h - .0012, rd.y));
    }
    float bottom = d0 >= .99999 ? max(exp(-max(rd.y, 0.) * 34.) * top * .8, exp(-max(rd.y, 0.) * 70.)) : lim;
    vec3 B = edge;
    if (bottom > .004) {
      B = mix(edge, ras * mix(vec3(.90, .92, .95), vec3(1.), smoothstep(-.10, .0, rd.y)), smoothstep(-.46, -.03, rd.y));
      float t = (mc[3].y - pa.z - 3.) / max(-rd.y, .012);
      if (rd.y < -.012 && mc[3].y - pa.z > 9.) {
        vec2 q = mc[3].xz + rd.xz * t;
        float n = sheet(q * .0085), n2 = sheet(q * .0085 + dir.xz * .2), k = exp(-t * .0032);
        B *= 1. + ((n - .5) * .30 + (n - n2) * .55) * k * smoothstep(9., 40., mc[3].y - pa.z);
      }
    }
    gl_FragColor = vec4(mix(mix(c.rgb, b, f * pa.w), B + ground * pow(mu, 5.) * .35, bottom) + rai, c.a);
  }
`;
/** Sunbeams: sky light spread from the sun, cut by trees and facades. */
const RAYS = `
  uniform sampler2D t, depth;
  uniform vec2 so;
  uniform float stride, un, ratio;
  void main() {
    vec2 d = (so - uv0) * stride;
    vec3 s = vec3(0.);
    float w = 0.;
    for (int i = 0; i < 12; i++) {
      vec2 u = uv0 + d * (float(i) + .5) / 12.;
      vec3 c;
      if (un > .5) {
        float z = texture2D(depth, u).r;
        vec2 q = (u - so) * vec2(ratio, 1.);
        c = z >= .99999 ? min(texture2D(t, u).rgb, vec3(12.)) * exp(-dot(q, q) * 9.) : vec3(0.);
      } else
        c = texture2D(t, u).rgb;
      float k = 1. - float(i) / 16.;
      s += c * k;
      w += k;
    }
    gl_FragColor = vec4(s / w, 1.);
  }
`;
/** Speed of each point on screen: camera motion for the scenery, and motion of the vehicle or pedestrian for what moves, found by its box. xy: displacement; z: distance in the previous frame; w: 1 for the scenery. */
const SPEED = `
  ${DEPTH}
  uniform sampler2D t;
  uniform highp sampler2D isMobile;
  uniform mat4 mr, mc, vpo;
  uniform int nm;
  uniform vec2 jp;
  vec4 li(int o, int k) { return texelFetch(isMobile, ivec2(k, o), 0); }
  void main() {
    float z = zv(min(texture2D(depth, uv0).r, .99998));
    vec4 P = vec4((uv0 * 2. - 1. + proj.zw) * proj.xy * -z, z, 1.), p = mr * P;
    float f = texture2D(t, uv0).a;
    if (f < .5 && nm > 0) {
      vec4 W = mc * P;
      for (int i = 0; i < nm; i++) {
        vec4 a = li(i, 0), b = li(i, 1), c = li(i, 2);
        vec3 l = vec3(dot(a, W), dot(b, W), dot(c, W));
        if (all(lessThan(abs(l - li(i, 6).xyz), li(i, 7).xyz))) {
          p = vpo * vec4(dot(li(i, 3), W), dot(li(i, 4), W), dot(li(i, 5), W), 1.);
          break;
        }
      }
    }
    gl_FragColor = vec4(uv0 + jp - (p.xy / p.w * .5 + .5), p.w, f);
  }
`;
/** Light in the air: share of the eye ray reached by the sun, read in the shadow map. */
const VOLUME = `
  ${DEPTH}
  uniform highp sampler2D ob;
  uniform mat4 mc, mS[2];
  uniform vec4 cS[2];
  uniform vec3 pa;
  uniform float n;
  float ig(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
  void main() {
    float d0 = texture2D(depth, uv0).r;
    vec3 P = pv(uv0);
    float D = d0 >= .99999 ? 900. : length(P), T = min(D, pa.x);
    vec3 rv = normalize(P), C = mc[3].xyz, rd = mat3(mc) * rv;
    float no = ig(gl_FragCoord.xy + n * 5.588), s = 0., w = 0.;
    for (int i = 0; i < 16; i++) {
      float a = (float(i) + no) / 16., t = T * a * (.25 + .75 * a);
      vec3 W = C + rd * t;
      float vd = -rv.z * t, k = exp(-max(W.y - pa.y, 0.) / pa.z) * (.25 + 1.5 * a);
      int j = vd < cS[0].y ? 0 : 1;
      float l = 1.;
      if (vd < cS[1].y) {
        vec3 c = (mS[j] * vec4(W, 1.)).xyz;
        if (c.x > 0. && c.y > 0. && c.x < 1. && c.y < 1.) l = step(c.z - .0004, textureLod(ob, c.xy, 0.).r);
      }
      s += l * k;
      w += k;
    }
    gl_FragColor = vec4(s / max(w, 1e-4), D, 0., 1.);
  }
`;
/** Shadow map copied in plain values, half the size: distance of obstacles for the penumbra and the air. */
const COPY = `
  uniform highp sampler2D t;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy) * 2;
    float a = texelFetch(t, p, 0).r, b = texelFetch(t, p + ivec2(1, 0), 0).r, c = texelFetch(t, p + ivec2(0, 1), 0).r,
          d = texelFetch(t, p + ivec2(1, 1), 0).r;
    gl_FragColor = vec4(min(min(a, b), min(c, d)), 0., 0., 1.);
  }
`;
/** Temporal accumulation into an image larger than the render: each frame, shifted by a fraction of a pixel, brings new points. History follows the speed of each point and is only kept if it remains plausible. */
const TAA = `
  uniform sampler2D t, av, vel, depth;
  uniform vec2 px, pxo, jit;
  uniform float ok, ec;
  vec3 y(vec3 c) { return vec3(dot(c, vec3(.25, .5, .25)), dot(c, vec3(.5, 0., -.5)), dot(c, vec3(-.25, .5, -.25))); }
  vec3 r(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
  vec3 cp(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b))); }
  vec3 dc(vec3 c) { return c / max(1. - max(c.r, max(c.g, c.b)), 1e-3); }
  vec3 hist(vec2 u) {
    vec2 s = 1. / pxo, p = u * s, a = floor(p - .5) + .5, f = p - a, w0 = f * (-.5 + f * (1. - .5 * f)),
         w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w12 = w1 + w2,
         o = w2 / w12;
    vec2 t0 = (a - 1.) * pxo, t3 = (a + 2.) * pxo, t12 = (a + o) * pxo;
    vec4 q = vec4(0.);
    q += vec4(texture2D(av, vec2(t12.x, t0.y)).rgb, 1.) * w12.x * w0.y;
    q += vec4(texture2D(av, vec2(t0.x, t12.y)).rgb, 1.) * w0.x * w12.y;
    q += vec4(texture2D(av, t12).rgb, 1.) * w12.x * w12.y;
    q += vec4(texture2D(av, vec2(t3.x, t12.y)).rgb, 1.) * w3.x * w12.y;
    q += vec4(texture2D(av, vec2(t12.x, t3.y)).rgb, 1.) * w12.x * w3.y;
    return max(q.rgb / q.a, 0.);
  }
  void main() {
    vec2 p = uv0 / px - jit, i0 = floor(p);
    vec3 m1 = vec3(0.), m2 = vec3(0.), s = vec3(0.);
    float w = 0., cf = 0., dm = 2.;
    vec2 um = uv0;
    float mb = 1.;
    for (int i = 0; i < 9; i++) {
      vec2 o = vec2(float(i % 3) - 1., float(i / 3) - 1.), c0 = i0 + .5 + o, u = c0 * px, e = c0 - p;
      vec4 q4 = texture2D(t, u);
      vec3 q = y(cp(q4.rgb));
      m1 += q;
      m2 += q * q;
      float d2 = dot(e, e), k = exp(-2.29 * d2), k2 = exp(-2.29 * d2 * ec * ec);
      s += q * k;
      w += k;
      cf = max(cf, k2);
      float d = texture2D(depth, u).r;
      if (d < dm) {
        dm = d;
        um = u;
      }
    }
    vec3 c = s / w;
    m1 /= 9.;
    vec3 sg = sqrt(max(m2 / 9. - m1 * m1, 0.));
    vec4 v4 = texture2D(vel, um);
    vec2 v = v4.xy, u = uv0 - v;
    float mv = length(v / pxo);
    mb = v4.w;
    vec4 h4 = texture2D(av, u);
    vec3 h = y(cp(hist(u)));
    float g = mix(1.25, .85, clamp(mv * .08, 0., 1.));
    vec3 a = m1 - sg * g, b = m1 + sg * g, ce = (a + b) * .5, ex = (b - a) * .5 + 1e-4, dv = h - ce, wv = abs(dv / ex);
    float mx = max(wv.x, max(wv.y, wv.z));
    if (mx > 1.) h = ce + dv / mx;
    float dech = smoothstep(.06, .22, (v4.z - h4.a) / max(v4.z, .5)), off = u.x < 0. || u.y < 0. || u.x > 1. || u.y > 1. ? 1. : 0.;
    float k = mix(.035, .115, cf) * mix(1., 1.7, clamp(mv * .06, 0., 1.));
    k = mix(k, .55, dech);
    if (mb < .5) k = max(k, .16);
    if (ok < .5 || off > .5) k = 1.;
    float lc = 1. / (1. + c.x), lh = 1. / (1. + h.x);
    k = k * lc / (k * lc + (1. - k) * lh);
    gl_FragColor = vec4(dc(r(mix(h, c, k))), v4.z);
  }
`;
/** Highest speed per tile, then among its neighbors: a fast object blurs beyond its outline. */
const TILE = `
  uniform sampler2D t;
  uniform vec2 px;
  void main() {
    vec2 m = vec2(0.);
    float l = 0.;
    for (int i = 0; i < 64; i++) {
      vec2 u = uv0 + (vec2(float(i & 7), float(i >> 3)) - 3.5) * px * 2.;
      vec2 v = texture2D(t, u).xy;
      float q = dot(v, v);
      if (q > l) {
        l = q;
        m = v;
      }
    }
    gl_FragColor = vec4(m, 0., 1.);
  }
`;
const NEIGHBOR = `
  uniform sampler2D t;
  uniform vec2 px;
  void main() {
    vec2 m = vec2(0.);
    float l = 0.;
    for (int i = 0; i < 9; i++) {
      vec2 v = texture2D(t, uv0 + vec2(float(i % 3) - 1., float(i / 3) - 1.) * px).xy;
      float q = dot(v, v);
      if (q > l) {
        l = q;
        m = v;
      }
    }
    gl_FragColor = vec4(m, 0., 1.);
  }
`;
/** Motion blur by the speed of each point: the blur of a fast object goes in front of the background, the background does not bleed on what stays sharp. */
const BLUR = `
  uniform sampler2D t, vel, roofTile;
  uniform vec2 px;
  uniform float k, n;
  float so(float a, float b) { return clamp(1. - (a - b) / (.04 * min(a, b) + .02), 0., 1.); }
  float ig(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
  void main() {
    vec3 c = texture2D(t, uv0).rgb;
    float no = ig(gl_FragCoord.xy + n * 5.588);
    vec2 vm = texture2D(roofTile, uv0 + (vec2(no, ig(gl_FragCoord.yx + n * 3.1)) - .5) * px * 14.).xy * k;
    float lm = length(vm / px);
    if (lm < .75 || lm > 1400.) {
      gl_FragColor = vec4(c, 1.);
      return;
    }
    vm *= min(1., 54. / lm);
    lm = min(lm, 54.);
    vec4 v0 = texture2D(vel, uv0);
    float l0 = max(length(v0.xy * k / px), .5), z0 = v0.z, w = 1.4 / l0, wt = w;
    vec3 s = min(c, vec3(30.)) * w;
    for (int i = 0; i < 13; i++) {
      float a = mix(-.5, .5, (float(i) + no) / 13.);
      vec2 u = uv0 + vm * a;
      if (u.x < 0. || u.y < 0. || u.x > 1. || u.y > 1.) continue;
      float d = abs(a) * lm;
      vec4 v = texture2D(vel, u);
      float l = max(length(v.xy * k / px) * .5, .25), av = so(z0, v.z), ar = so(v.z, z0),
            q = ar * clamp(1. - d / (l0 * .5), 0., 1.) + av * clamp(1. - d / l, 0., 1.) +
                (1. - smoothstep(.95 * l, 1.05 * l + .01, d)) * (1. - smoothstep(.475 * l0, .525 * l0 + .01, d)) * 2.;
      s += min(texture2D(t, u).rgb, vec3(30.)) * q;
      wt += q;
    }
    gl_FragColor = vec4(s / wt, 1.);
  }
`;
const BOTTOM = `
  uniform sampler2D t;
  uniform vec2 px;
  uniform float un;
  vec3 l(vec2 o) { return min(texture2D(t, uv0 + o * px).rgb, vec3(400.)); }
  vec4 b(vec3 a, vec3 e, vec3 f, vec3 g, float w) {
    vec3 c = (a + e + f + g) * .25;
    w /= un > .5 ? 1. + dot(c, vec3(.3, .6, .1)) * .12 : 1.;
    return vec4(c * w, w);
  }
  void main() {
    vec3 o = l(vec2(0.)), n = l(vec2(0., 2.)), s = l(vec2(0., -2.)), e = l(vec2(2., 0.)), w = l(vec2(-2., 0.));
    vec4 q = b(l(vec2(-1.)), l(vec2(1.)), l(vec2(-1., 1.)), l(vec2(1., -1.)), .5) + b(o, n, e, l(vec2(2.)), .125) +
             b(o, n, w, l(vec2(-2., 2.)), .125) + b(o, s, e, l(vec2(2., -2.)), .125) + b(o, s, w, l(vec2(-2.)), .125);
    gl_FragColor = vec4(q.rgb / q.a, 1.);
  }
`;
const TOP = `
  uniform sampler2D t, g;
  uniform vec2 px;
  uniform float k;
  void main() {
    vec3 s = texture2D(t, uv0).rgb * 4.;
    s += (texture2D(t, uv0 + px * vec2(1., 0.)).rgb + texture2D(t, uv0 - px * vec2(1., 0.)).rgb +
          texture2D(t, uv0 + px * vec2(0., 1.)).rgb + texture2D(t, uv0 - px * vec2(0., 1.)).rgb) *
         2.;
    s += texture2D(t, uv0 + px).rgb + texture2D(t, uv0 - px).rgb + texture2D(t, uv0 + px * vec2(1., -1.)).rgb +
         texture2D(t, uv0 + px * vec2(-1., 1.)).rgb;
    gl_FragColor = vec4(mix(texture2D(g, uv0).rgb, s / 16., k), 1.);
  }
`;
const EYE = `
  uniform sampler2D t, av, depth;
  uniform float k;
  void main() {
    float s = 0., pp = 0.;
    for (int i = 0; i < 48; i++) {
      vec2 u = (vec2(float(i % 8), float(i / 8)) + .5) / vec2(8., 6.);
      float w = (1. - .5 * length(u - .5)) * mix(1.25, .6, smoothstep(.55, .85, u.y));
      if (texture2D(depth, u).r > .9999) w *= .22;
      s += log(clamp(dot(texture2D(t, u).rgb, vec3(.2126, .7152, .0722)), 1e-3, 6.)) * w;
      pp += w;
    }
    float l = exp(s / pp), p = texture2D(av, vec2(.5)).r;
    gl_FragColor = vec4(p > 0. ? mix(p, l, k) : l, 0., 0., 1.);
  }
`;
/** Development: eye exposure, bloom, sunbeams, glare, AgX curve, grading, sharpening, vignette, grain. */
const END_V = `
  varying vec2 uv0;
  varying float vis;
  uniform sampler2D depth;
  uniform vec3 so;
  uniform float ratio;
  void main() {
    uv0 = position.xy * .5 + .5;
    gl_Position = vec4(position.xy, 0., 1.);
    float s = 0.;
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 2.4, r = .004 * sqrt(float(i));
      vec2 u = so.xy + vec2(cos(a) / ratio, sin(a)) * r;
      s += u.x > 0. && u.y > 0. && u.x < 1. && u.y < 1. ? step(.99999, texture2D(depth, u).r) : 0.;
    }
    vis = s / 16. * so.z;
  }
`;
const END = `
  uniform sampler2D t, g, eye, ray, flo, depth;
  uniform vec2 pn;
  uniform float loc;
  uniform vec2 px;
  uniform vec3 so, glare;
  uniform float sharp, exposure, halo, night, tps, gmax, key, kr, ratio, con, sat;
  varying float vis;
  vec3 agx(vec3 v) {
    const mat3 a = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336,
                        .0792237451477643, .0791661274605434, .879142973793104);
    v = a * v;
    v = clamp(log2(max(v, 1e-10)), -12.47393, 4.026069);
    v = (v + 12.47393) / 16.5;
    vec3 hc = max(v - .606, 0.);
    v = min(v + hc * hc * 1.05, 1.);
    vec3 x2 = v * v, x4 = x2 * x2;
    v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + .4298 * x2 + .1191 * v - .00232;
    v = max(v, 0.);
    // Contrast, channel by channel, drains the weak ones: red bricks in the shade turned to blood. The stronger the color, the more it keeps its proportions.
    float top = max(v.r, max(v.g, v.b)), vivid = 1. - min(v.r, min(v.g, v.b)) / max(top, 1e-4);
    v = mix(pow(v, vec3(con)), v * pow(top, con - 1.), smoothstep(.3, .7, vivid) * .85);
    float l = dot(v, vec3(.2126, .7152, .0722));
    v = l + sat * (v - l);
    const mat3 b = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417,
                        -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
    v = b * v;
    return pow(max(v, 0.), vec3(2.2));
  }
  float h(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  vec3 cq(vec3 c) { return c / (1. + dot(c, vec3(.25, .5, .25))); }
  /** Sharpening bounded by the neighbors: no halo, no amplified noise. */
  vec3 sharpen(vec3 c0) {
    vec3 c = cq(c0), a = cq(texture2D(t, uv0 + vec2(0., px.y)).rgb), b = cq(texture2D(t, uv0 - vec2(px.x, 0.)).rgb),
         d = cq(texture2D(t, uv0 + vec2(px.x, 0.)).rgb), e = cq(texture2D(t, uv0 - vec2(0., px.y)).rgb),
         mi = min(min(a, b), min(d, e)), ma = max(max(a, b), max(d, e));
    vec3 lo = min(mi, c) / max(4. * ma, 1e-4), hi = (1. - max(ma, c)) / min(4. * mi - 4., -1e-4);
    vec3 l3 = max(-lo, hi);
    float l = max(-.1875, min(max(l3.r, max(l3.g, l3.b)), 0.)) * sharp;
    float lu = dot(c, vec3(.25, .5, .25)),
          br = abs(.25 * dot(a + b + d + e, vec3(.25, .5, .25)) - lu) /
               max(max(dot(ma, vec3(.25, .5, .25)), lu) - min(dot(mi, vec3(.25, .5, .25)), lu), 1e-3);
    l *= 1. - .5 * clamp(br, 0., 1.);
    vec3 r = max((l * (a + b + d + e) + c) / (4. * l + 1.), 0.);
    return r / max(1. - dot(r, vec3(.25, .5, .25)), .02);
  }
  void main() {
    vec2 d = uv0 - .5;
    float r = dot(d, d);
    vec3 c = sharpen(texture2D(t, uv0).rgb);
    c = mix(c, texture2D(g, uv0).rgb, halo);
    if (kr > .001) {
      float zr = (pn.x * pn.y) / ((pn.y - pn.x) * texture2D(depth, uv0).r - pn.y);
      c += texture2D(ray, uv0).rgb * kr * clamp(-zr / 42., .06, 1.);
    }
    if (vis > .01) {
      vec2 q = (uv0 - so.xy) * vec2(ratio, 1.);
      float l = length(q), a = atan(q.y, q.x);
      float et = pow(abs(cos(a * 4. + .35)), 90.) * .8 + pow(abs(cos(a * 3. - .6)), 140.) * .5;
      c += glare * vis * (et * exp(-l * 11.) * .9 + exp(-l * 3.2) * .055 + exp(-l * 16.) * .5);
      vec2 ax = (.5 - so.xy);
      for (int i = 0; i < 3; i++) {
        float k = .55 + float(i) * .42, ra = .035 + .03 * float(i);
        vec2 gq = (uv0 - so.xy - ax * k * 2.) * vec2(ratio, 1.);
        c += glare * vis * vec3(.9, .55 + .2 * float(i), .3 + .25 * float(i)) * .010 * smoothstep(ra, ra * .55, length(gq));
      }
    }
    float l = texture2D(eye, vec2(.5)).r, lo = dot(texture2D(flo, uv0).rgb, vec3(.2126, .7152, .0722)),
          li = dot(c, vec3(.2126, .7152, .0722));
    lo = mix(lo, li, .35);
    c *= exposure * clamp(key / max(l, 1e-3), .5, gmax) * pow(clamp(l / max(lo, 1e-4), .12, 9.), loc);
    c *= 1. - r * mix(.42, .55, night);
    c = agx(c);
    c = mix(1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, c * 12.92, vec3(lessThan(c, vec3(.0031308))));
    float lu = dot(c, vec3(.3, .59, .11));
    c += vec3(-.006, .0, .008) * (1. - lu) * (1. - lu) + vec3(.007, .002, -.006) * lu;
    float gr =
        h(gl_FragCoord.xy + fract(tps * 7.31) * vec2(311., 173.)) + h(gl_FragCoord.xy + fract(tps * 3.77) * vec2(97., 251.)) - 1.;
    c += gr * mix(.014, .026, night) * (1. - lu * .6);
    gl_FragColor = vec4(c, 1.);
  }
`;

const target = (l: number, h: number, o: THREE.RenderTargetOptions = {}) =>
  new THREE.WebGLRenderTarget(Math.max(1, Math.round(l)), Math.max(1, Math.round(h)), {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearFilter,
    ...o,
  });
export interface Level {
  occ: boolean;
  taa: boolean;
  msaa: number;
  effects?: boolean;
  /** Leaves out the light in the air, which costs much and shows little. */
  quick?: boolean /** Motion blur; on unless refused. */;
  blur?: boolean;
}
/** Layer of what is being prepared: no image shows it, but the sun shines there too. */
export const BACKSTAGE = 5;
/** Moving object: its box (center and half-sizes, in its frame) serves to find its pixels and their speed. */
export interface Mobile {
  o: THREE.Object3D;
  c: THREE.Vector3;
  h: THREE.Vector3;
}
const NM = 48;
const NEAR = { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter } as const;
const V2 = () => new THREE.Vector2();
const V4 = () => new THREE.Vector4();
const M4 = () => new THREE.Matrix4();
/** Image pipeline: scene, occlusion and contact shadows, speeds, light in the air, upscaling accumulation, motion blur, bloom, development. */
export class ImagePipeline {
  private scn!: THREE.WebGLRenderTarget;
  private oc!: THREE.WebGLRenderTarget[];
  private vi!: THREE.WebGLRenderTarget;
  private vo!: THREE.WebGLRenderTarget;
  private air!: THREE.WebGLRenderTarget;
  private hist!: THREE.WebGLRenderTarget[];
  private blur!: THREE.WebGLRenderTarget;
  private tu!: THREE.WebGLRenderTarget[];
  private ra!: THREE.WebGLRenderTarget[];
  private bl!: THREE.WebGLRenderTarget[];
  private ha!: THREE.WebGLRenderTarget[];
  private ob: THREE.WebGLRenderTarget | null = null;
  private oe = [target(1, 1), target(1, 1)];
  private n = 0;
  private brandNew = true;
  private VP = M4();
  private VPo = M4();
  private L = 1;
  private H = 1;
  private Ls = 1;
  private Hs = 1;
  private v3 = new THREE.Vector3();
  level: Level = { occ: true, taa: true, msaa: 4 };
  /** Rescue: direct rendering, without image passes, for a machine that refuses them. */
  direct = false;
  /** Sun, to read its shadow map again; moving objects. */
  sun: THREE.Light | null = null;
  movers: Mobile[] = [];
  private previous = new WeakMap<THREE.Object3D, THREE.Matrix4>();
  private isMobile = new THREE.DataTexture(new Float32Array(8 * NM * 4), 8, NM, THREE.RGBAFormat, THREE.FloatType);
  private nm = 0;
  private base = () => ({ depth: null, proj: V4(), pn: V2() });
  private pO = new Pass({ ...this.base(), px: V2(), n: 0, co: 1, sv: new THREE.Vector3() }, OCC);
  private pF = new Pass({ t: null, px: V2(), axis: V2() }, OCCF);
  private pV = new Pass({ ...this.base(), t: null, isMobile: this.isMobile, mr: M4(), mc: M4(), vpo: M4(), nm: 0, jp: V2() }, SPEED);
  private pC = new Pass({ t: null }, COPY);
  private pL = new Pass({ ...this.base(), ob: null, mc: M4(), mS: [M4(), M4()], cS: [V4(), V4()], pa: new THREE.Vector3(), n: 0 }, VOLUME);
  private pA = new Pass(
    {
      ...this.base(),
      t: null,
      sky: null,
      mc: M4(),
      haze: null,
      ground: null,
      dir: null,
      pa: V4(),
      zone: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6),
      standoff: 26,
      edge: new THREE.Vector3(),
      rain: shared.wet,
      fo: shared.skyStrength,
      vol: null,
      vk: V4(),
      pxv: V2(),
    },
    AIR,
  );
  private pT = new Pass({ depth: null, t: null, av: null, vel: null, px: V2(), pxo: V2(), jit: V2(), ok: 0, ec: 1 }, TAA);
  private pK = new Pass({ t: null, px: V2() }, TILE);
  private pN = new Pass({ t: null, px: V2() }, NEIGHBOR);
  private pM = new Pass({ t: null, vel: null, roofTile: null, px: V2(), k: 0, n: 0 }, BLUR);
  private pR = new Pass({ t: null, depth: null, so: V2(), stride: 1, un: 1, ratio: 1 }, RAYS);
  private pB = new Pass({ t: null, px: V2(), un: 0 }, BOTTOM);
  private pH = new Pass({ t: null, g: null, px: V2(), k: 0.6 }, TOP);
  private pE = new Pass({ t: null, av: null, depth: null, k: 0.05 }, EYE);
  private pZ = new Pass(
    {
      t: null,
      g: null,
      eye: null,
      ray: null,
      flo: null,
      loc: 0.3,
      depth: null,
      pn: V2(),
      so: new THREE.Vector3(),
      glare: new THREE.Vector3(),
      kr: 0,
      ratio: 1,
      con: 1.42,
      sat: 1.34,
      px: V2(),
      exposure: 1,
      halo: 0.05,
      sharp: 1,
      night: shared.night,
      tps: shared.time,
      key: 0.26,
      gmax: 4,
    },
    END,
    END_V,
  );
  constructor(
    private r: THREE.WebGLRenderer,
    private s: THREE.Scene,
    private cam: THREE.PerspectiveCamera,
  ) {
    this.size(4, 4);
  }
  /** `l`, `h`: render resolution; `ls`, `hs`: resolution of the final image, larger when accumulation upscales. */
  size(l: number, h: number, ls = l, hs = h) {
    const L = Math.max(4, Math.round(l));
    const H = Math.max(4, Math.round(h));
    this.free();
    this.L = L;
    this.H = H;
    const S = this.level.taa ? [Math.max(L, Math.round(ls)), Math.max(H, Math.round(hs))] : [L, H];
    [this.Ls, this.Hs] = S;
    shared.skew.value = this.level.taa ? Math.log2(L / S[0]) - 0.35 : 0;
    const pr = new THREE.DepthTexture(L, H, THREE.UnsignedIntType);
    this.scn = target(L, H, { depthBuffer: true, samples: this.level.msaa });
    this.scn.depthTexture = pr;
    this.oc = [target(L / 2, H / 2, NEAR), target(L / 2, H / 2)];
    this.vi = target(L, H, NEAR);
    this.vo = target(L / 2, H / 2, { ...NEAR, format: THREE.RGFormat });
    this.air = target(L, H);
    this.tu = [target(L / 16, H / 16, { ...NEAR, format: THREE.RGFormat }), target(L / 16, H / 16, { ...NEAR, format: THREE.RGFormat })];
    this.ra = [target(L / 4, H / 4), target(L / 4, H / 4)];
    this.hist = [target(S[0], S[1]), target(S[0], S[1])];
    this.blur = target(S[0], S[1]);
    this.bl = [];
    this.ha = [];
    for (let k = 1; k < 9 && Math.min(S[0], S[1]) / 2 ** k > 5; k++) {
      this.bl.push(target(S[0] / 2 ** k, S[1] / 2 ** k));
      this.ha.push(target(S[0] / 2 ** k, S[1] / 2 ** k));
    }
    this.brandNew = true;
  }
  isSized(l: number, h: number) {
    return this.L === l && this.H === h;
  }
  /** Forgets the previous frame (cut between two shots). */
  cut() {
    this.brandNew = true;
    this.previous = new WeakMap();
  }
  private readonly backstage = new THREE.PerspectiveCamera();
  private small: THREE.WebGLRenderTarget | null = null;
  /** Asks the graphics card for all the programs of the scene at once. They depend on where one draws: asked for the screen, none of them would ever serve. */
  compile(): Promise<unknown> {
    const { r: renderer } = this;
    this.small ??= target(8, 8, { depthBuffer: true, samples: this.level.msaa });
    const { toneMapping } = renderer;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(this.small);
    const ready = renderer.compileAsync(this.s, this.cam);
    renderer.setRenderTarget(null);
    renderer.toneMapping = toneMapping;
    return ready;
  }
  /** Hands new objects of the scene to the graphics card without showing them: drawn once on a few pixels, with the programs of the real image. */
  rehearse(objects: THREE.Object3D[]) {
    const { r: renderer, backstage: camera } = this;
    this.small ??= target(8, 8, { depthBuffer: true, samples: this.level.msaa });
    const before = objects.map((o) => ({ o, mask: o.layers.mask, culled: o.frustumCulled }));
    for (const o of objects) {
      o.layers.set(BACKSTAGE);
      o.frustumCulled = false;
    }
    camera.copy(this.cam);
    camera.layers.set(BACKSTAGE);
    const { toneMapping } = renderer;
    const { autoUpdate } = renderer.shadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.small);
    renderer.render(this.s, camera);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = autoUpdate;
    renderer.toneMapping = toneMapping;
    for (const { o, mask, culled } of before) {
      o.layers.mask = mask;
      o.frustumCulled = culled;
    }
  }
  /** Photo mode: shift of the lens inside its aperture and focus distance; accumulation happens elsewhere. */
  lens: { dx: number; dy: number; D: number } | null = null;
  output: THREE.WebGLRenderTarget | null = null;
  private skewed() {
    const o = this.lens;
    const camera = this.cam;
    if (!o) return;
    const e = camera.projectionMatrix.elements;
    e[8] -= (e[0] * o.dx) / o.D;
    e[9] -= (e[5] * o.dy) / o.D;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  /** Distance in meters of the first object under a point of the image (0 to 1, origin at the bottom left). */
  distance(u: number, v: number) {
    const target = this.oc[1];
    const b = new Uint16Array(4);
    if (!this.level.occ) return 20;
    this.r.readRenderTargetPixels(
      target,
      Math.floor(Math.max(0, Math.min(0.999, u)) * target.width),
      Math.floor(Math.max(0, Math.min(0.999, v)) * target.height),
      1,
      1,
      b,
    );
    const d = THREE.DataUtils.fromHalfFloat(b[1]);
    return d > 0 && d < 3000 ? d : 1000;
  }
  /** Copies the shadow map into a readable texture: the original can only compare. */
  private readShadow() {
    const l = this.sun as (THREE.Light & { shadow: THREE.LightShadow }) | null;
    const sh = l?.shadow as unknown as
      | { map: THREE.WebGLRenderTarget | null; getMatrix(i: number): THREE.Matrix4; _cascadeData: THREE.Vector4[] }
      | undefined;
    const d = sh?.map?.depthTexture;
    if (!l || !sh || !d || l.intensity < 0.5) return false;
    const renderer = this.r;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const tx = (renderer.properties.get(d) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!tx) return false;
    const W = sh.map!.width >> 1;
    const H = sh.map!.height >> 1;
    if (this.ob?.width !== W || this.ob.height !== H) {
      this.ob?.dispose();
      this.ob = target(W, H, { ...NEAR, format: THREE.RedFormat, type: THREE.FloatType });
    }
    const mode = (read: boolean) => {
      renderer.state.bindTexture(gl.TEXTURE_2D, tx);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, read ? gl.NONE : gl.COMPARE_REF_TO_TEXTURE);
      const f = read || d.minFilter === THREE.NearestFilter ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    };
    mode(true);
    this.pC.goTo(renderer, this.ob, { t: d });
    mode(false);
    shared.shadowB.value = this.ob.texture;
    for (let k = 0; k < 2; k++) {
      shared.shadowM.value[k].copy(sh.getMatrix(k));
      shared.shadowC.value[k].copy(sh._cascadeData[k]);
    }
    return true;
  }
  /** Stores the moving objects nearby: from the world to their frame, and from the world to their previous place. */
  private range() {
    const d = this.isMobile.image.data as Float32Array;
    const c = this.cam.position;
    const matrix = M4();
    const matrix2 = M4();
    const p = new THREE.Vector3();
    let n = 0;
    const l = this.movers.map((m) => ({ m, d: p.setFromMatrixPosition(m.o.matrixWorld).distanceTo(c) })).sort((a, b) => a.d - b.d);
    for (const { m, d: di } of l) {
      const matrix3 = m.o.matrixWorld;
      const a = this.previous.get(m.o);
      if (m.o.visible && di < 110 && n < NM) {
        matrix.copy(matrix3).invert();
        matrix2.multiplyMatrices(a ?? matrix3, matrix);
        for (const [q, X] of [
          [0, matrix],
          [3, matrix2],
        ] as const)
          for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) d[(n * 8 + q + i) * 4 + j] = X.elements[j * 4 + i];
        m.c.toArray(d, (n * 8 + 6) * 4);
        m.h.toArray(d, (n * 8 + 7) * 4);
        n++;
      }
      if (a) a.copy(matrix3);
      else this.previous.set(m.o, matrix3.clone());
    }
    this.nm = n;
    this.isMobile.needsUpdate = true;
  }
  render(a: Air, dt: number) {
    if (this.direct) {
      shared.withOcc.value = 0;
      this.cam.clearViewOffset();
      this.r.toneMappingExposure = 0.8;
      this.r.setRenderTarget(null);
      this.r.render(this.s, this.cam);
      return;
    }
    const { r: renderer, cam, L, H, Ls, Hs, level: N } = this;
    const photo = !!this.lens;
    cam.clearViewOffset();
    cam.updateMatrixWorld();
    if (photo) {
      cam.updateProjectionMatrix();
      this.skewed();
    }
    const matrix = M4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const ha = (i: number, b: number) => {
      let f = 1;
      let q = 0;
      while (i > 0) {
        f /= b;
        q += f * (i % b);
        i = Math.floor(i / b);
      }
      return q;
    };
    const ec = Ls / L;
    const i = (this.n % (photo ? 64 : Math.min(32, Math.ceil(8 * ec * ec)))) + 1;
    const jx = N.taa ? ha(i, 2) - 0.5 : 0;
    const jy = N.taa ? ha(i, 3) - 0.5 : 0;
    if (N.taa) cam.setViewOffset(L, H, jx, jy, L, H);
    this.skewed();
    this.n++;
    shared.noiseT.value = N.taa ? (this.n % 32) * 5.588238 + 0.01 : 0;
    shared.matOcc.value.multiplyMatrices(this.VPo, cam.matrixWorld);
    shared.withOcc.value = N.occ && !this.brandNew ? 1 : 0;
    shared.occ.value = this.oc[1].texture;
    shared.pass.value = this.air.texture;
    const tm = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(this.scn);
    renderer.clear();
    renderer.render(this.s, cam);
    shared.withOcc.value = 0;
    const e = cam.projectionMatrix.elements;
    const proj = new THREE.Vector4(1 / e[0], 1 / e[5], e[8], e[9]);
    const pn = new THREE.Vector2(cam.near, cam.far);
    const depth = this.scn.depthTexture;
    const au = renderer.autoClear;
    const view = { depth, proj, pn };
    renderer.autoClear = false;
    const shadow = N.occ && this.readShadow();
    shared.withPcss.value = shadow && !photo ? 1 : 0;
    if (N.occ) {
      const q = new THREE.Vector2(2 / L, 2 / H);
      this.pO.goTo(renderer, this.oc[0], {
        ...view,
        px: q,
        n: this.n % 8,
        co: shadow ? 1 : 0,
        sv: this.v3.copy(a.dir).transformDirection(cam.matrixWorldInverse),
      });
      this.pF.goTo(renderer, this.oc[1], { t: this.oc[0].texture, px: q, axis: new THREE.Vector2(1, 0) });
      this.pF.goTo(renderer, this.oc[0], { t: this.oc[1].texture, px: q, axis: new THREE.Vector2(0, 1) });
      this.oc.reverse();
      this.VPo.copy(matrix);
    }
    const vol = shadow && !!N.effects && !N.quick && a.veil > 0;
    if (vol)
      this.pL.goTo(renderer, this.vo, {
        ...view,
        ob: this.ob!.texture,
        mc: cam.matrixWorld,
        mS: shared.shadowM.value,
        cS: shared.shadowC.value,
        pa: new THREE.Vector3(Math.min(110, shared.shadowC.value[1].y), a.ground, a.cap),
        n: this.n % 16,
      });
    this.pA.goTo(renderer, this.air, {
      ...view,
      t: this.scn.texture,
      sky: a.sky,
      mc: cam.matrixWorld,
      haze: a.haze,
      ground: a.sun,
      dir: a.dir,
      pa: new THREE.Vector4(a.density, a.cap, a.ground, a.view),
      zone: a.zone,
      standoff: a.standoff,
      edge: a.edge,
      vol: this.vo.texture,
      vk: new THREE.Vector4(vol ? a.veil : 0, 110, 0.0085, 0),
      pxv: new THREE.Vector2(1 / this.vo.width, 1 / this.vo.height),
    });
    let target = this.air;
    const progress = N.taa && !photo;
    if (progress) {
      this.range();
      const jit = new THREE.Vector2(jx, -jy);
      this.pV.goTo(renderer, this.vi, {
        ...view,
        t: this.scn.texture,
        mr: M4().multiplyMatrices(this.VP, cam.matrixWorld),
        mc: cam.matrixWorld,
        vpo: this.VP,
        nm: this.brandNew ? 0 : this.nm,
        jp: new THREE.Vector2(jx / L, -jy / H),
      });
      const target2 = this.hist[this.n & 1];
      const target3 = this.hist[(this.n + 1) & 1];
      this.pT.goTo(renderer, target2, {
        depth,
        t: this.air.texture,
        av: target3.texture,
        vel: this.vi.texture,
        px: new THREE.Vector2(1 / L, 1 / H),
        pxo: new THREE.Vector2(1 / Ls, 1 / Hs),
        jit,
        ok: this.brandNew ? 0 : 1,
        ec,
      });
      target = target2;
      if (N.effects && N.blur !== false && !this.brandNew && dt > 0) {
        const pt = new THREE.Vector2(1 / L, 1 / H);
        const tu = new THREE.Vector2(1 / this.tu[0].width, 1 / this.tu[0].height);
        this.pK.goTo(renderer, this.tu[0], { t: this.vi.texture, px: pt });
        this.pN.goTo(renderer, this.tu[1], { t: this.tu[0].texture, px: tu });
        this.pM.goTo(renderer, this.blur, {
          t: target.texture,
          vel: this.vi.texture,
          roofTile: this.tu[1].texture,
          px: new THREE.Vector2(1 / Ls, 1 / Hs),
          k: Math.min(1.4, 0.5 / 60 / Math.max(dt, 1 / 240)),
          n: this.n % 16,
        });
        target = this.blur;
      }
    }
    this.VP.copy(matrix);
    // Sun on screen: sunbeams and glare only if it is in front of the camera.
    const sv = this.v3.copy(a.dir).transformDirection(cam.matrixWorldInverse);
    const dev = -sv.z;
    const so = new THREE.Vector3(0.5 + (0.5 * sv.x * e[0]) / Math.max(dev, 1e-3), 0.5 + (0.5 * sv.y * e[5]) / Math.max(dev, 1e-3), 0);
    const edge = Math.max(Math.abs(so.x - 0.5), Math.abs(so.y - 0.5));
    so.z = dev > 0.05 ? THREE.MathUtils.smoothstep(0.62 - edge, 0, 0.12) : 0;
    const kr = N.effects && a.rays > 0 && dev > 0.05 ? a.rays * THREE.MathUtils.smoothstep(1.3 - edge, 0, 0.8) : 0;
    const ratio = L / H;
    if (kr > 0.001) {
      const s2 = new THREE.Vector2(so.x, so.y);
      this.pR.goTo(renderer, this.ra[0], { t: this.air.texture, depth, so: s2, stride: 0.9, un: 1, ratio });
      this.pR.goTo(renderer, this.ra[1], { t: this.ra[0].texture, depth, so: s2, stride: 0.12, un: 0, ratio });
    }
    let src = target;
    this.bl.forEach((target, k) => {
      this.pB.goTo(renderer, target, { t: src.texture, px: new THREE.Vector2(1 / src.width, 1 / src.height), un: k ? 0 : 1 });
      src = target;
    });
    for (let k = this.bl.length - 2; k >= 0; k--) {
      const target = k === this.bl.length - 2 ? this.bl[k + 1] : this.ha[k + 1];
      this.pH.goTo(renderer, this.ha[k], {
        t: target.texture,
        g: this.bl[k].texture,
        px: new THREE.Vector2(1 / target.width, 1 / target.height),
        k: 0.62,
      });
    }
    this.pE.goTo(renderer, this.oe[1], {
      t: this.bl[Math.min(5, this.bl.length - 1)].texture,
      av: this.oe[0].texture,
      depth,
      k: this.brandNew ? 1 : 1 - Math.exp(-dt * 1.6),
    });
    this.oe.reverse();
    renderer.toneMapping = tm;
    this.pZ.goTo(renderer, this.output, {
      t: target.texture,
      g: (this.ha[0] ?? this.bl[0]).texture,
      eye: this.oe[0].texture,
      px: new THREE.Vector2(1 / target.width, 1 / target.height),
      sharp: photo ? 0.4 : progress ? 0.85 : 0.5,
      exposure: a.exposure,
      halo: a.halo,
      ray: this.ra[1].texture,
      flo: this.ha[Math.min(4, this.ha.length - 1)].texture,
      loc: a.local,
      depth,
      pn,
      so,
      glare: a.glares,
      kr,
      ratio,
      key: a.key,
      gmax: a.gain,
      con: a.contrast,
      sat: a.satur,
    });
    renderer.autoClear = au;
    this.brandNew = false;
    cam.clearViewOffset();
  }
  free() {
    for (const target of [
      this.scn,
      ...(this.oc ?? []),
      this.vi,
      this.vo,
      this.air,
      this.blur,
      ...(this.tu ?? []),
      ...(this.ra ?? []),
      ...(this.hist ?? []),
      ...(this.bl ?? []),
      ...(this.ha ?? []),
    ]) {
      target?.depthTexture?.dispose();
      target?.dispose();
    }
  }
}

/** Reflection probe: the street around the eye, captured as a cube, one face per frame. Panes, car bodies and puddles read there what the screen does not show. */
export class Probe {
  private rt: THREE.WebGLCubeRenderTarget[];
  private cc: THREE.CubeCamera[];
  private n = 0;
  private k = 0;
  private c = new THREE.Vector3();
  private ready = false;
  constructor(side: number) {
    this.rt = [0, 1].map(
      () =>
        new THREE.WebGLCubeRenderTarget(side, {
          type: THREE.HalfFloatType,
          generateMipmaps: true,
          minFilter: THREE.LinearMipmapLinearFilter,
          magFilter: THREE.LinearFilter,
        }),
    );
    this.cc = this.rt.map((target) => {
      const c = new THREE.CubeCamera(0.3, 90, target);
      for (const object of c.children) object.layers.enable(1);
      return c;
    });
  }
  forget() {
    this.ready = false;
    shared.cubeP.value.w = 0;
    this.n = 0;
  }
  private ground = 33;
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.Vector3, caches: THREE.Object3D[], faces = 1, ground = 33) {
    const jump = this.ready && this.c.distanceTo(eye) > 25;
    if (jump) this.forget();
    if (!this.ready) faces = 6;
    const cc = this.cc[this.k];
    const target = this.rt[this.k];
    const p = shared.cubeP.value;
    const w = p.w;
    if (this.n === 0) {
      this.ground = ground;
      this.c.copy(eye);
      cc.position.copy(eye);
      if (cc.coordinateSystem !== renderer.coordinateSystem) {
        cc.coordinateSystem = renderer.coordinateSystem;
        cc.updateCoordinateSystem();
      }
      cc.updateMatrixWorld(true);
    }
    const vis = caches.map((object) => object.visible);
    const tm = renderer.toneMapping;
    const sm = renderer.shadowMap.autoUpdate;
    const target2 = renderer.getRenderTarget();
    const cf = renderer.getActiveCubeFace();
    const color = new THREE.Color();
    const al = renderer.getClearAlpha();
    const au = renderer.autoClear;
    renderer.getClearColor(color);
    caches.forEach((object) => {
      object.visible = false;
    });
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = true;
    renderer.setClearColor(0, 0);
    p.w = 0;
    const av = shared.withOcc.value;
    shared.withOcc.value = 0;
    for (let i = 0; i < faces && this.n < 6; i++, this.n++) {
      target.texture.generateMipmaps = this.n === 5;
      renderer.setRenderTarget(target, this.n);
      renderer.render(scene, cc.children[this.n] as THREE.PerspectiveCamera);
    }
    p.w = w;
    if (this.n >= 6) {
      this.n = 0;
      shared.cubeL.value = target.texture;
      shared.groundC.value = this.ground;
      p.set(this.c.x, this.c.y, this.c.z, 1);
      this.ready = true;
      this.k ^= 1;
    }
    shared.withOcc.value = av;
    renderer.setClearColor(color, al);
    renderer.setRenderTarget(target2, cf);
    renderer.toneMapping = tm;
    renderer.shadowMap.autoUpdate = sm;
    renderer.autoClear = au;
    caches.forEach((object, i) => {
      object.visible = vis[i];
    });
  }
}
