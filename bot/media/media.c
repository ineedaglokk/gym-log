/* Photo collages and time-lapse frames for the bot, compiled to media.wasm (see build.sh).
   One canvas at a time: canvas() → photo()/label() → jpeg() for a picture, or enc_open() → enc_frame() for a video.
   The result of jpeg()/enc_frame() lies at out_ptr(), its length is the return value (0 — failed). */
#include <stdlib.h>
#include <string.h>
#include <math.h>

#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_JPEG
#define STBI_NO_STDIO
#define STBI_NO_LINEAR
#define STBI_NO_THREAD_LOCALS
#define STBI_ASSERT(x) ((void)0)
#define STBI_MAX_DIMENSIONS 4096
#include "stb_image.h"

#define STB_IMAGE_WRITE_IMPLEMENTATION
#define STBI_WRITE_NO_STDIO
#define STBIW_ASSERT(x) ((void)0)
#include "stb_image_write.h"

#define STB_TRUETYPE_IMPLEMENTATION
#define STBTT_assert(x) ((void)0)
#include "stb_truetype.h"

#define H264E_MAX_THREADS 0
#define H264E_SVC_API 0
#define H264E_ENABLE_SSE2 0
#define H264E_ENABLE_NEON 0
#define H264E_ENABLE_PLAIN_C 1
#define H264E_ENABLE_DENOISE 0
#define MINIH264_IMPLEMENTATION
#include "minih264e.h"

#include "font.h"   /* font_ttf[]: made by build.sh */

#define API(name) __attribute__((export_name(#name)))
typedef unsigned char u8;

static u8 *cv; static int W, H;
static u8 *out; static int outLen, outCap;

API(mem) void *mem(int n) { return malloc(n); }
API(done) void done(void *p) { free(p); }
API(out_ptr) u8 *out_ptr(void) { return out; }

static void put(void *ctx, void *data, int n) {
  (void)ctx;
  if (outLen < 0) return;
  if (outLen + n > outCap) {
    int cap = (outLen + n) * 2;
    u8 *p = realloc(out, cap);
    if (!p) { outLen = -1; return; }
    out = p; outCap = cap;
  }
  memcpy(out + outLen, data, n); outLen += n;
}

API(canvas) int canvas(int w, int h) {
  if (w != W || h != H) { free(cv); cv = malloc(w * h * 3); W = w; H = h; }
  if (!cv) { W = H = 0; return 0; }
  memset(cv, 18, w * h * 3);
  return 1;
}

/* halves the picture in place while it is at least twice as large as needed: no shimmer after bilinear */
static void half(u8 *p, int *w, int *h) {
  int nw = *w / 2, nh = *h / 2, sw = *w * 3;
  for (int y = 0; y < nh; y++) for (int x = 0; x < nw; x++) for (int c = 0; c < 3; c++) {
    u8 *s = p + 2 * y * sw + 6 * x + c;
    p[(y * nw + x) * 3 + c] = (s[0] + s[3] + s[sw] + s[sw + 3] + 2) >> 2;
  }
  *w = nw; *h = nh;
}

/* draws a JPEG into the box: fills it, cropping the edges; if more than a quarter would be cropped, fits it whole */
API(photo) int photo(const u8 *jpg, int len, int bx, int by, int bw, int bh) {
  int w, h, n;
  if (bx < 0 || by < 0 || bx + bw > W || by + bh > H) return 0;
  u8 *p = stbi_load_from_memory(jpg, len, &w, &h, &n, 3);
  if (!p) return 0;
  double cover = fmax((double)bw / w, (double)bh / h), fit = fmin((double)bw / w, (double)bh / h);
  double k = fit / cover < 0.75 ? fit : cover;
  while (k <= 0.5) { half(p, &w, &h); k *= 2; }
  int dw = (int)fmin(bw, ceil(w * k)), dh = (int)fmin(bh, ceil(h * k));
  int ox = bx + (bw - dw) / 2, oy = by + (bh - dh) / 2;
  double sx0 = (w - dw / k) / 2, sy0 = (h - dh / k) / 2;
  for (int y = 0; y < dh; y++) {
    double sy = fmin(fmax(sy0 + (y + .5) / k - .5, 0), h - 1);
    int y0 = (int)sy, y1 = y0 + 1 < h ? y0 + 1 : y0, fy = (int)((sy - y0) * 256);
    u8 *a = p + y0 * w * 3, *b = p + y1 * w * 3, *d = cv + ((oy + y) * W + ox) * 3;
    int fx16 = (int)(sx0 * 65536 + 32768 / k - 32768), step = (int)(65536 / k);
    for (int x = 0; x < dw; x++, fx16 += step, d += 3) {
      int q = fx16 < 0 ? 0 : fx16, x0 = q >> 16, fx = (q >> 8) & 255;
      if (x0 >= w - 1) { x0 = w - 1; fx = 0; }
      int i = x0 * 3, j = fx ? i + 3 : i;
      for (int c = 0; c < 3; c++) {
        int t = a[i + c] * (256 - fx) + a[j + c] * fx, u = b[i + c] * (256 - fx) + b[j + c] * fx;
        d[c] = (t * (256 - fy) + u * fy + 32768) >> 16;
      }
    }
  }
  stbi_image_free(p);
  return 1;
}

/* darkens the bottom strip of a box so that white text reads on any photo */
API(shade) void shade(int x, int y, int w, int h) {
  if (x < 0 || y < 0 || x + w > W || y + h > H) return;
  for (int j = 0; j < h; j++) {
    int k = 256 - 165 * j / h;
    u8 *d = cv + ((y + j) * W + x) * 3;
    for (int i = 0; i < w * 3; i++) d[i] = d[i] * k >> 8;
  }
}

/* white text (UTF-8) with its baseline at y; align: 0 — starts at x, 1 — ends at x */
API(label) int label(const u8 *s, int len, int x, int y, int px, int align) {
  static stbtt_fontinfo f; static int ready;
  if (!ready) { if (!stbtt_InitFont(&f, font_ttf, 0)) return 0; ready = 1; }
  int cps[64], n = 0;
  for (int i = 0; i < len && n < 64;) {
    int c = s[i];
    if (c < 0x80) i += 1;
    else if (c < 0xE0) { c = (c & 31) << 6 | (s[i + 1] & 63); i += 2; }
    else { c = (c & 15) << 12 | (s[i + 1] & 63) << 6 | (s[i + 2] & 63); i += 3; }
    cps[n++] = c;
  }
  float k = stbtt_ScaleForPixelHeight(&f, px), pen = x;
  int adv, lsb;
  if (align) for (int i = 0; i < n; i++) { stbtt_GetCodepointHMetrics(&f, cps[i], &adv, &lsb); pen -= adv * k; }
  for (int i = 0; i < n; i++) {
    int gw, gh, gx, gy;
    float fl = floorf(pen);
    stbtt_GetCodepointHMetrics(&f, cps[i], &adv, &lsb);
    u8 *g = stbtt_GetCodepointBitmapSubpixel(&f, k, k, pen - fl, 0, cps[i], &gw, &gh, &gx, &gy);
    for (int j = 0; g && j < gh; j++) for (int q = 0; q < gw; q++) {
      int cx = (int)fl + gx + q, cy = y + gy + j, a = g[j * gw + q];
      if (!a || cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
      u8 *d = cv + (cy * W + cx) * 3;
      for (int c = 0; c < 3; c++) d[c] += (255 - d[c]) * a / 255;
    }
    stbtt_FreeBitmap(g, 0);
    pen += adv * k;
  }
  return 1;
}

API(jpeg) int jpeg(int quality) {
  outLen = 0;
  if (!cv || !stbi_write_jpg_to_func(put, 0, W, H, 3, cv, quality)) return 0;
  return outLen > 0 ? outLen : 0;
}

/* ---------- video: H.264 baseline, one access unit per call, Annex B ---------- */
static H264E_persist_t *enc; static H264E_scratch_t *scr;
static u8 *yuv; static int eW, eH;

/* the encoder wants 64-byte aligned memory */
static void *al64(int n) { return aligned_alloc(64, (n + 127) & ~63); }

API(enc_open) int enc_open(int w, int h) {
  H264E_create_param_t p; int a, b;
  if (w % 16 || h % 16) return 0;
  memset(&p, 0, sizeof p);
  p.width = w; p.height = h; p.gop = 0; p.const_input_flag = 1;
  if (H264E_sizeof(&p, &a, &b)) return 0;
  free(enc); free(scr); free(yuv);
  enc = al64(a); scr = al64(b); yuv = al64(w * h * 3 / 2);
  eW = w; eH = h;
  return enc && scr && yuv && !H264E_init(enc, &p);
}

/* BT.709, limited range (the MP4 says so in its colr box) */
static void toYuv(void) {
  u8 *Y = yuv, *U = yuv + W * H, *V = U + W * H / 4;
  for (int y = 0; y < H; y += 2) {
    u8 *a = cv + y * W * 3, *b = a + W * 3;
    for (int x = 0; x < W; x += 2, a += 6, b += 6) {
#define LUMA(p) ((p[0] * 11966 + p[1] * 40254 + p[2] * 4064 + 1081344) >> 16)
      u8 *a2 = a + 3, *b2 = b + 3;
      Y[y * W + x] = LUMA(a); Y[y * W + x + 1] = LUMA(a2);
      Y[(y + 1) * W + x] = LUMA(b); Y[(y + 1) * W + x + 1] = LUMA(b2);
      int r = a[0] + a2[0] + b[0] + b2[0], g = a[1] + a2[1] + b[1] + b2[1], c = a[2] + a2[2] + b[2] + b2[2];
      *U++ = (r * -6596 + g * -22189 + c * 28784 + 33554432 + 131072) >> 18;
      *V++ = (r * 28784 + g * -26145 + c * -2639 + 33554432 + 131072) >> 18;
    }
  }
}

API(enc_frame) int enc_frame(int key, int qp) {
  H264E_run_param_t r; H264E_io_yuv_t io; u8 *data; int n;
  if (!enc || W != eW || H != eH) return 0;
  toYuv();
  memset(&r, 0, sizeof r);
  r.encode_speed = 5; r.frame_type = key ? H264E_FRAME_TYPE_KEY : H264E_FRAME_TYPE_P;
  r.qp_min = r.qp_max = qp;
  io.yuv[0] = yuv; io.yuv[1] = yuv + W * H; io.yuv[2] = io.yuv[1] + W * H / 4;
  io.stride[0] = W; io.stride[1] = io.stride[2] = W / 2;
  if (H264E_encode(enc, scr, &r, &io, &data, &n)) return 0;
  outLen = 0; put(0, data, n);
  return outLen > 0 ? outLen : 0;
}
