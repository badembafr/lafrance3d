/*
 * Skies of the project: atmosphere (Rayleigh and Mie scattering, ozone) and volumetric clouds, computed once and for all.
 * gcc -O3 -march=native -ffast-math -fopenmp sky.c -o sky -lm ; ./sky output.f32 width height elevation azimuth coverage seed night [x0 x1 y0 y1]
 * Output: RGBA floats, first row at the horizon; elevation = 90° x v^1.7; alpha = cloud transparency.
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef struct {
  float x, y, z;
} V;
static inline V v(float a, float b, float c) {
  V r = {a, b, c};
  return r;
}
static inline V add(V a, V b) { return v(a.x + b.x, a.y + b.y, a.z + b.z); }
static inline V mul(V a, float k) { return v(a.x * k, a.y * k, a.z * k); }
static inline V mm(V a, V b) { return v(a.x * b.x, a.y * b.y, a.z * b.z); }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V ex(V a) { return v(expf(a.x), expf(a.y), expf(a.z)); }
static inline float cl(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static inline float ss(float a, float b, float x) {
  x = cl((x - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
}
static unsigned char P[512];
static void shuffle(int g) {
  for (int i = 0; i < 256; i++) P[i] = i;
  srand(g);
  for (int i = 255; i > 0; i--) {
    int j = rand() % (i + 1);
    unsigned char t = P[i];
    P[i] = P[j];
    P[j] = t;
  }
  memcpy(P + 256, P, 256);
}
static inline float gr(int h, float x, float y, float z) {
  h &= 15;
  float u = h < 8 ? x : y, w = h < 4 ? y : h == 12 || h == 14 ? x : z;
  return ((h & 1) ? -u : u) + ((h & 2) ? -w : w);
}
static inline float noise(float x, float y, float z) {
  float fx = floorf(x), fy = floorf(y), fz = floorf(z);
  int X = (int)fx & 255, Y = (int)fy & 255, Z = (int)fz & 255;
  x -= fx;
  y -= fy;
  z -= fz;
  float u = x * x * x * (x * (x * 6 - 15) + 10), w = y * y * y * (y * (y * 6 - 15) + 10), t = z * z * z * (z * (z * 6 - 15) + 10);
  int A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
#define L(a, b, k) ((a) + (k) * ((b) - (a)))
  return L(L(L(gr(P[AA], x, y, z), gr(P[BA], x - 1, y, z), u), L(gr(P[AB], x, y - 1, z), gr(P[BB], x - 1, y - 1, z), u), w),
           L(L(gr(P[AA + 1], x, y, z - 1), gr(P[BA + 1], x - 1, y, z - 1), u),
             L(gr(P[AB + 1], x, y - 1, z - 1), gr(P[BB + 1], x - 1, y - 1, z - 1), u), w),
           t);
}
static float fbk(V p, int n, float pe) {
  float s = 0, a = .5f;
  for (int i = 0; i < n; i++) {
    s += a * noise(p.x, p.y, p.z);
    p = v(p.x * 2.03f + 7.1f, p.y * 2.03f + 3.7f, p.z * 2.03f + 11.3f);
    a *= pe;
  }
  return s;
}
static float fbm(V p, int n) {
  float s = 0, a = .5;
  for (int i = 0; i < n; i++) {
    s += a * noise(p.x, p.y, p.z);
    p = v(p.x * 2.03f + 7.1f, p.y * 2.03f + 3.7f, p.z * 2.03f + 11.3f);
    a *= .5f;
  }
  return s;
}

/* Atmosphere, units in km */
#define RT 6360.f
#define RA 6420.f
static V sun;
static float cover;
static int night;
static const V bR = {5.80e-3f, 13.56e-3f, 33.1e-3f}, bO = {.65e-3f, 1.881e-3f, .085e-3f};
static const float bM = 7.5e-3f;
static float out(V o, V d, float R) {
  float b = dot(o, d), c = dot(o, o) - R * R, h = b * b - c;
  return h < 0 ? -1 : -b + sqrtf(h);
}
static V depth(V o, V d, float D, int n) {
  float a = 0, m = 0, oz = 0, h = D / n;
  for (int i = 0; i < n; i++) {
    V p = add(o, mul(d, (i + .5f) * h));
    float H = sqrtf(dot(p, p)) - RT;
    H = H < 0 ? 0 : H;
    a += expf(-H / 8.f) * h;
    m += expf(-H / 1.2f) * h;
    oz += cl(1 - fabsf(H - 25) / 15, 0, 1) * h;
  }
  return add(add(mul(bR, a), mul(v(1, 1, 1), bM * 1.11f * m)), mul(bO, oz));
}
static V trans(V o) {
  if (out(o, sun, RT) > 0 && dot(o, sun) < 0) return v(0, 0, 0);
  return ex(mul(depth(o, sun, out(o, sun, RA), 14), -1));
}
static V atmo(V d, float Dmax) {
  V o = v(0, RT + .06f, 0);
  float D = out(o, d, RA);
  if (D > Dmax) D = Dmax;
  int n = 40;
  float mu = dot(d, sun), pR = .0596831f * (1 + mu * mu), g = .78f,
        pM = .1193662f * ((1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * powf(1 + g * g - 2 * g * mu, 1.5f));
  V s = v(0, 0, 0), t = v(0, 0, 0);
  float av = 0;
  for (int i = 0; i < n; i++) {
    float u = (i + 1.f) / n, b = D * u * u, h = b - av;
    V p = add(o, mul(d, (av + b) * .5f));
    av = b;
    float H = sqrtf(dot(p, p)) - RT;
    float a = expf(-H / 8.f), m = expf(-H / 1.2f), oz = cl(1 - fabsf(H - 25) / 15, 0, 1);
    V de = mul(add(add(mul(bR, a), mul(v(1, 1, 1), bM * 1.11f * m)), mul(bO, oz)), h);
    V T = ex(mul(add(t, mul(de, .5f)), -1));
    t = add(t, de);
    V L0 = trans(p);
    V di = mul(add(mul(bR, a * pR), mul(v(1, 1, 1), bM * m * pM)), h),
      mu2 = mul(add(mul(bR, a), mul(v(1, 1, 1), bM * m * .6f)), h * .020f * cl(sun.y * 2.5f + .30f, 0, 1));
    s = add(s, mm(T, add(mm(L0, di), mm(mu2, v(.95f, 1.f, 1.1f)))));
  }
  return mul(s, 22.f);
}

/* Clouds: cumulus between 1.3 and 3 km, cirrus veil at 8 km */
#define Z0 1.25f
#define Z1 3.0f
static float dens(V p, float h, int end) {
  float c = fbm(v(p.x * .115f + 3, 1.7f, p.z * .115f), 3) * 1.35f + .16f * noise(p.x * .032f, 9.2f, p.z * .032f);
  float f = (h - Z0) / (Z1 - Z0);
  if (f < 0 || f > 1) return end ? -1 : 0;
  float top = .22f + 1.05f * cl(c - (.42f - cover), 0, .55f) / .55f;
  float pr = ss(0, .07f, f) * (1 - ss(top * .55f, top, f));
  float s = fbk(v(p.x * .62f, h * .92f, p.z * .62f), end ? 6 : 3, .60f) * 1.22f + c * .95f - (.33f - cover);
  s = s * pr - (1 - pr) * .12f;
  if (s <= 0) return end ? s : 0;
  if (end) {
    float e = fbm(v(p.x * 3.1f, h * 3.1f, p.z * 3.1f), 5), bo = 1 - ss(0, .36f, s);
    s -= (.5f + e * 1.35f) * .20f * bo;
    if (s > -.02f && s < .16f) {
      float a2 = .5f, e2 = 0;
      V q = v(p.x * 7.5f + 5, h * 7.5f, p.z * 7.5f);
      for (int k = 0; k < 5; k++) {
        e2 += a2 * (1 - 2 * fabsf(noise(q.x, q.y, q.z)));
        q = v(q.x * 2.07f + 3.1f, q.y * 2.07f + 1.7f, q.z * 2.07f + 5.3f);
        a2 *= .56f;
      }
      s -= (1.05f - e2) * .13f * (1 - ss(.02f, .16f, s));
    }
  } /* billows: large lumps, then scallops */
  return s <= 0 ? (end ? s : 0) : cl(s * (end ? 9.f : 3.8f), 0, 1);
}
static float hg(float mu, float g) { return .0795775f * (1 - g * g) / powf(1 + g * g - 2 * g * mu, 1.5f); }
int main(int n, char** a) {
  int W = atoi(a[2]), H = atoi(a[3]);
  float el = atof(a[4]) * .01745329f, az = atof(a[5]) * .01745329f;
  cover = atof(a[6]);
  shuffle(atoi(a[7]));
  night = n > 8 ? atoi(a[8]) : 0;
  sun = v(cosf(el) * sinf(az), sinf(el), cosf(el) * cosf(az));
  float* S = malloc(sizeof(float) * 4 * W * H);
  V so0 = trans(v(0, RT + 2.f, 0));
  fprintf(stderr, "sun at 2 km : %.3f %.3f %.3f\n", so0.x, so0.y, so0.z);
  V amb = mul(add(add(atmo(v(0, 1, 0), 1e5), atmo(v(.7f, .714f, 0), 1e5)),
                  add(atmo(v(-.7f, .714f, 0), 1e5), atmo(v(0, .35f, .94f), 1e5))),
              .25f);
  int I0 = 0, I1 = W, J0 = 0, J1 = H;
  if (n > 12) {
    I0 = atoi(a[9]);
    I1 = atoi(a[10]);
    J0 = H - atoi(a[12]);
    J1 = H - atoi(a[11]);
    memset(S, 0, sizeof(float) * 4 * W * H);
  } /* test window: columns then rows, counted from the top */
#pragma omp parallel for schedule(dynamic, 4)
  for (int j = J0; j < J1; j++)
    for (int i = I0; i < I1; i++) {
      float e = powf((j + .5f) / H, 1.7f) * 1.5707963f, t = (i + .5f) / W * 6.2831853f;
      V d = v(cosf(e) * sinf(t), sinf(e), cosf(e) * cosf(t));
      V sky = atmo(d, 1e5);
      if (night) sky = add(mul(v(.010f, .013f, .030f), .55f + .45f * d.y), mul(v(.085f, .052f, .040f), expf(-d.y * 4.2f)));
      float mu = dot(d, sun), T = 1;
      V C = v(0, 0, 0);
      V o = v(0, RT + .06f, 0);
      float d0 = out(o, d, RT + Z0), d1 = out(o, d, RT + Z1), D = 0, Dp = 0;
      if (d0 < 46) {
        if (d1 > 60) d1 = 60;
        int N = 150;
        float h = (d1 - d0) / N;
        if (h > .22f) h = .22f;
        unsigned g = (unsigned)i * 1973u + (unsigned)j * 9277u;
        g = (g << 13) ^ g;
        float jt = ((g * (g * g * 15731u + 789221u) + 1376312589u) & 0xffffff) / 16777216.f;
        float ph[3];
        for (int k = 0; k < 3; k++) {
          float q = powf(.55f, k);
          ph[k] = .72f * hg(mu, .80f * q) + .28f * hg(mu, -.22f * q);
        }
        for (float s = d0 + jt * h; s < d1 && T > .004f;) {
          V p = add(o, mul(d, s));
          float al = sqrtf(dot(p, p)) - RT, q = dens(p, al, 1);
          if (q <= 0) {
            s += q < -.10f ? h * 1.7f : h * .55f;
            continue;
          }
          float sg = 34.f * q, tl = 0, st = .07f;
          for (int k = 0; k < 6; k++) {
            V u = add(p, mul(sun, st * .6f));
            tl += dens(u, sqrtf(dot(u, u)) - RT, 0) * st;
            st *= 1.75f;
          }
          tl *= 21.f;
          float tu = 0, su = .10f;
          for (int k = 0; k < 3; k++) {
            float hu = al + su * .5f;
            tu += dens(add(p, v(0, su * .5f, 0)), hu, 0) * su;
            su *= 2.1f;
          }
          float ao = .42f + .58f * expf(-tu * 21.f * .085f);
          float f = (al - Z0) / (Z1 - Z0), lu = 0;
          for (int k = 0; k < 3; k++) {
            float w = powf(.62f, k);
            lu += w * ph[k] * expf(-tl * powf(.32f, k));
          }
          float po = 1 - .72f * expf(-sg * .35f);
          V Li = add(add(mul(so0, lu * po * 21.f), mul(amb, (.80f + .66f * f) * ao)),
                     mul(so0, 21.f * sun.y * .045f * (1 - .75f * f))); /* underside lit by the ground */
          if (night) Li = add(mul(v(.115f, .070f, .048f), 1.05f - .8f * f), mul(v(.05f, .06f, .10f), .25f * f + lu * .8f));
          float hh = h * .42f, tr = expf(-sg * hh);
          C = add(C, mul(Li, T * (1 - tr)));
          Dp += s * T * (1 - tr);
          D += T * (1 - tr);
          T *= tr;
          s += hh;
        }
      }
      if (D > 0) {
        float dm = Dp / D, f = 1 - expf(-dm / (night ? 14.f : 26.f));
        V av = night ? sky : atmo(d, dm);
        C = night ? add(mul(C, 1 - f), mul(sky, f * D)) : add(mul(C, expf(-dm * .030f)), mul(av, D));
      }
      float dc = out(o, d, RT + 8.2f);
      V pc = add(o, mul(d, dc));
      float ci = fbm(v(pc.x * .035f + 5, 4.4f + pc.z * .012f, pc.z * .11f + .4f * noise(pc.x * .05f, 1, pc.z * .05f)), 6);
      ci = ss(.02f, .55f, ci + .10f) * .55f * ss(.06f, .30f, d.y);
      V Lc = night ? v(.03f, .024f, .028f) : add(mul(so0, 2.6f * (.55f * hg(mu, .75f) + .10f)), mul(amb, .55f));
      V backdrop = add(mul(sky, 1 - ci), mul(add(mul(Lc, .8f), mul(sky, .35f)), ci));
      float fo = ss(.004f, .075f, d.y);
      T = 1 - (1 - T) * fo;
      V r = add(mul(backdrop, T), mul(C, fo));
      float* q = S + 4 * (j * W + i);
      q[0] = r.x;
      q[1] = r.y;
      q[2] = r.z;
      q[3] = T * (1 - ci * .5f);
    }
  FILE* f = fopen(a[1], "wb");
  fwrite(S, sizeof(float), (size_t)4 * W * H, f);
  fclose(f);
  return 0;
}
