/* Adds simulated lamp light to ordinary footage, plus the things real cameras do to it.
   stdin: raw rgb24 frames.  stdout: raw rgb24 frames.
   usage: relight W H lamp.f32 lit.f32 noise denoise awb seed
     lamp.f32  3 floats per frame: lamp light for that frame, divided by the lamp's average
     lit.f32   W*H floats: share of the light at each pixel that comes from the lamp (0..1)
     noise     sensor noise in 8-bit levels
     denoise   0..1, how strongly the camera blends small changes with the previous frame
     awb       0..1, how strongly auto white balance fights slow colour changes
     optional: face.f32 keep   4 floats per frame (centre x, y, radius x, y in pixels). Inside it only
               "keep" (0..1) of the lamp's light remains, like a face drawn by a deepfake tool. */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static unsigned long long rs;
static inline unsigned long long rnd(void) { rs ^= rs << 13; rs ^= rs >> 7; rs ^= rs << 17; return rs; }

int main(int argc, char **argv) {
  if (argc < 9) return 2;
  int W = atoi(argv[1]), H = atoi(argv[2]), N = W * H;
  float noise = atof(argv[5]), den = atof(argv[6]), awb = atof(argv[7]);
  rs = 88172645463325252ULL ^ ((unsigned long long)atoi(argv[8]) * 2654435761ULL);
  FILE *fl = fopen(argv[3], "rb"), *fm = fopen(argv[4], "rb");
  FILE *ff = argc > 10 ? fopen(argv[9], "rb") : 0; float keep = argc > 10 ? atof(argv[10]) : 1, face[4];
  float *lit = malloc(N * sizeof(float));
  if (!fl || !fm || fread(lit, 4, N, fm) != (size_t)N) return 3;
  static float lin[256], gauss[65536]; float *row = malloc(W * sizeof(float)), *val = malloc(W * 3 * sizeof(float));
  for (int i = 0; i < 256; i++) { float x = i / 255.f; lin[i] = x <= 0.04045f ? x / 12.92f : powf((x + 0.055f) / 1.055f, 2.4f); }
  for (int i = 0; i < 65536; i++) {
    float u = (rnd() % 1000000 + 1) / 1000001.f, v = (rnd() % 1000000) / 1000000.f;
    gauss[i] = sqrtf(-2 * logf(u)) * cosf(6.2831853f * v) * noise;
  }
  unsigned char *in = malloc(N * 3), *out = malloc(N * 3); float *prev = malloc(N * 3 * sizeof(float));
  float lamp[3], ref[3] = {0, 0, 0}, wb[3] = {1, 1, 1}; int first = 1;
  static float lut[4097]; for (int i = 0; i <= 4096; i++) { float x = i / 4096.f; lut[i] = 255.f * (x <= 0.0031308f ? 12.92f * x : 1.055f * powf(x, 1 / 2.4f) - 0.055f); }
  while (fread(in, 1, N * 3, stdin) == (size_t)N * 3 && fread(lamp, 4, 3, fl) == 3) {
    double sum[3] = {0, 0, 0};
    int inside = ff && fread(face, 4, 4, ff) == 4 && face[2] > 0;
    const float th = 3 * noise + 3, mixin = 1 - den;
    for (int y = 0; y < H; y++) {
      const float *L = lit + y * W, *G = gauss + (rnd() & 32767); /* a fresh random stretch of noise per row */
      const unsigned char *I = in + y * W * 3; unsigned char *O = out + y * W * 3; float *Q = prev + y * W * 3;
      memcpy(row, L, W * sizeof(float));
      if (inside) for (int x = 0; x < W; x++) {
        float u = (x - face[0]) / face[2], v = (y - face[1]) / face[3], r = u * u + v * v;
        if (r < 1.21f) row[x] *= 1 - (r < 0.81f ? 1 : (1.21f - r) / 0.4f) * (1 - keep);
      }
      float s0 = 0, s1 = 0, s2 = 0;
      for (int x = 0; x < W; x++) {
        float f = row[x], a0 = lin[I[x * 3]] * (1 - f + f * lamp[0]) * wb[0], a1 = lin[I[x * 3 + 1]] * (1 - f + f * lamp[1]) * wb[1], a2 = lin[I[x * 3 + 2]] * (1 - f + f * lamp[2]) * wb[2];
        s0 += a0; s1 += a1; s2 += a2;
        val[x * 3] = lut[(int)(fminf(a0, 1) * 4096)]; val[x * 3 + 1] = lut[(int)(fminf(a1, 1) * 4096)]; val[x * 3 + 2] = lut[(int)(fminf(a2, 1) * 4096)];
      }
      sum[0] += s0; sum[1] += s1; sum[2] += s2;
      for (int i = 0; i < W * 3; i++) {
        float s = val[i] + G[i], d = s - Q[i];
        s = first ? s : Q[i] + (fabsf(d) < th ? mixin : 1.f) * d;
        Q[i] = s; O[i] = (unsigned char)(fminf(fmaxf(s, 0), 254.5f) + 0.5f);
      }
    }
    /* auto white balance: pulls the average colour back to where it started, over about 1.5 s */
    for (int c = 0; c < 3; c++) {
      float mean = sum[c] / N;
      if (first) ref[c] = mean;
      wb[c] += awb * 0.03f * (ref[c] / (mean + 1e-6f) - 1);
    }
    first = 0;
    fwrite(out, 1, N * 3, stdout);
  }
  return 0;
}
