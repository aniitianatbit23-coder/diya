/* Diya core: hides a secret pattern in light, and finds it again in a video.
   Plain JavaScript with no dependencies. The page and the tests run this same file.

   The idea in five lines:
   1. A lamp code plus the clock gives a secret stream of +1 / -1 steps, 5 per second.
   2. The screen turns slightly bluer for +1 and slightly yellower for -1. Brightness stays the same.
   3. Anything lit by the screen is tinted by the same tiny amount, so every camera records the pattern.
   4. To check a video, measure the blue-yellow tint of each area over time and look for the pattern.
   5. The pattern is different at every moment, so the place where it fits is the time of filming. */
(function (root, make) {
  const api = make();
  api.source = make.toString(); // lets the page run this file in a background worker
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Diya = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STEP_MS = 200; // length of one light step
  const FS = 20; // measurements per second used for checking
  const PER_STEP = (FS * STEP_MS) / 1000; // 4 measurements in each step
  const FADE = 0.3; // each step fades in over the first 30% of its length
  const SLOW = 9 * PER_STEP; // changes slower than 1.8 s are removed (auto white balance, clouds)

  /* ---------- 1. The secret pattern ---------- */

  const K = new Uint32Array(64);
  const H0 = new Uint32Array(8);
  (function primes() {
    let n = 2, i = 0;
    const frac = (x) => ((x - Math.floor(x)) * 4294967296) >>> 0;
    while (i < 64) {
      let prime = true;
      for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
      if (prime) { if (i < 8) H0[i] = frac(Math.sqrt(n)); K[i++] = frac(Math.cbrt(n)); }
      n++;
    }
  })();

  /** Standard SHA-256. Written out here because browsers only offer an async one. */
  function sha256(bytes) {
    const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(total);
    m.set(bytes); m[len] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(total - 8, Math.floor(len / 536870912)); dv.setUint32(total - 4, (len << 3) >>> 0);
    const h = Uint32Array.from(H0), w = new Uint32Array(64);
    const r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], b = w[i - 2];
        w[i] = w[i - 16] + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + w[i - 7] + (r(b, 17) ^ r(b, 19) ^ (b >>> 10));
      }
      let [a, b, c, d, e, f, g, q] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (q + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        q = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += q;
    }
    const out = new Uint8Array(32), ov = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]);
    return out;
  }

  /** ChaCha20 block: turns a key and a counter into 512 random-looking bits. */
  function chachaBlock(key, counter, nonce) {
    const s = new Uint32Array(16);
    s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
    s.set(key, 4); s[12] = counter; s.set(nonce, 13);
    const x = Uint32Array.from(s);
    const rot = (v, n) => (v << n) | (v >>> (32 - n));
    const q = (a, b, c, d) => {
      x[a] += x[b]; x[d] = rot(x[d] ^ x[a], 16);
      x[c] += x[d]; x[b] = rot(x[b] ^ x[c], 12);
      x[a] += x[b]; x[d] = rot(x[d] ^ x[a], 8);
      x[c] += x[d]; x[b] = rot(x[b] ^ x[c], 7);
    };
    for (let i = 0; i < 10; i++) {
      q(0, 4, 8, 12); q(1, 5, 9, 13); q(2, 6, 10, 14); q(3, 7, 11, 15);
      q(0, 5, 10, 15); q(1, 6, 11, 12); q(2, 7, 8, 13); q(3, 4, 9, 14);
    }
    for (let i = 0; i < 16; i++) x[i] += s[i];
    return x;
  }

  const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"; // no 0/O, 1/I/L, or U
  /** A new lamp code such as K7QM-3XVD-R9TA (about 59 bits of randomness). */
  function newLampCode(randomBytes) {
    let out = "";
    for (let i = 0; out.length < 12 && i < randomBytes.length; i++) if (randomBytes[i] < 240) out += ALPHABET[randomBytes[i] % 30];
    return out.replace(/(.{4})(.{4})(.{4})/, "$1-$2-$3");
  }
  const cleanCode = (code) => String(code).toUpperCase().replace(/[^A-Z0-9]/g, "");

  /** Lamp code -> key. Hashed 2,000 times so that guessing codes is slow. */
  function makeKey(code) {
    const text = "diya-1:" + cleanCode(code);
    let h = sha256(Uint8Array.from(text, (c) => c.charCodeAt(0)));
    for (let i = 0; i < 2000; i++) h = sha256(h);
    const dv = new DataView(h.buffer), words = new Uint32Array(8);
    for (let i = 0; i < 8; i++) words[i] = dv.getUint32(i * 4, true);
    return { words, cache: new Map() };
  }

  const NONCE = Uint32Array.of(0x79696420, 0x20202061, 1);
  /** The secret +1/-1 step number n (n = time in ms / 200). */
  function stepAt(key, n) {
    const block = Math.floor(n / 512), bit = n - block * 512;
    let b = key.cache.get(block);
    if (!b) {
      b = chachaBlock(key.words, block >>> 0, NONCE);
      if (key.cache.size > 4000) key.cache.clear();
      key.cache.set(block, b);
    }
    return (b[bit >> 5] >>> (bit & 31)) & 1 ? 1 : -1;
  }
  function stepsFrom(key, n0, count) {
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) out[i] = stepAt(key, n0 + i);
    return out;
  }

  const fadeIn = (p) => { if (p >= FADE) return 1; const u = p / FADE; return u * u * (3 - 2 * u); };
  /** Lamp position between -1 (yellower) and +1 (bluer) at a moment in time. */
  function lampValue(key, ms) {
    const n = Math.floor(ms / STEP_MS), p = ms / STEP_MS - n;
    const a = stepAt(key, n - 1), b = stepAt(key, n);
    return a + (b - a) * fadeIn(p);
  }

  /* ---------- 2. The lamp ---------- */

  const STRENGTH = { soft: 0.2, normal: 0.35, strong: 0.55 };
  const LAMP = [0.92, 0.86, 0.62]; // warm white, in linear light
  const toSRGB = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
  /** Light the lamp gives out (linear red, green, blue). Red and green dip so brightness holds steady. */
  function lampLinear(v, strength) {
    const db = LAMP[2] * strength * v, fix = (0.0722 * db) / (0.2126 + 0.7152);
    return [LAMP[0] - fix, LAMP[1] - fix, LAMP[2] + db];
  }
  const lampRGB = (v, strength) => lampLinear(v, strength).map((x) => Math.round(255 * toSRGB(Math.min(1, x))));

  /* ---------- 3. Measuring a video ---------- */

  /** Average red, green and blue of each area of a frame. */
  function gridMeans(rgba, w, h, gw, gh, stride) {
    const px = stride || 4, out = new Float32Array(gw * gh * 3), count = new Float32Array(gw * gh);
    const col = new Uint16Array(w);
    for (let x = 0; x < w; x++) col[x] = Math.min(gw - 1, Math.floor((x * gw) / w));
    for (let y = 0; y < h; y++) {
      const row = Math.min(gh - 1, Math.floor((y * gh) / h)) * gw;
      let i = y * w * px;
      for (let x = 0; x < w; x++, i += px) {
        const c = row + col[x], o = c * 3;
        out[o] += rgba[i]; out[o + 1] += rgba[i + 1]; out[o + 2] += rgba[i + 2]; count[c]++;
      }
    }
    for (let c = 0; c < count.length; c++) for (let k = 0; k < 3; k++) out[c * 3 + k] /= count[c];
    return out;
  }

  /** Grid that keeps areas roughly square whatever the video shape. */
  function gridFor(w, h) {
    const long = 24, a = w / h;
    return a >= 1 ? [long, Math.max(8, Math.round(long / a))] : [Math.max(8, Math.round(long * a)), long];
  }

  /**
   * Adds two extra "areas" that move with the person: the face, and the neck and chest below it.
   * box(t) gives the face as {x, y, size} (centre and height, as shares of the picture) or null.
   */
  function addFace(frames, gw, gh, box, shape) { // shape = picture width / height
    if (!frames.length || !box(frames[0].t)) return null;
    const blend = (rgb, x0, x1, y0, y1) => {
      const a = Math.max(0, x0 * gw), b = Math.min(gw, x1 * gw), c = Math.max(0, y0 * gh), d = Math.min(gh, y1 * gh); let w = 0; const o = [0, 0, 0];
      for (let y = Math.floor(c); y < d; y++) for (let x = Math.floor(a); x < b; x++) {
        const k = (Math.min(b, x + 1) - Math.max(a, x)) * (Math.min(d, y + 1) - Math.max(c, y)); if (k <= 0) continue;
        w += k; for (let q = 0; q < 3; q++) o[q] += k * rgb[(y * gw + x) * 3 + q];
      }
      return w > 0.8 ? o.map((v) => v / w) : [0, 0, 0];
    };
    return frames.map((f) => {
      const b = box(f.t), hx = b.size / shape, rgb = new Float32Array(gw * gh * 3 + 6); rgb.set(f.rgb.subarray(0, gw * gh * 3));
      rgb.set(blend(f.rgb, b.x - 0.36 * hx, b.x + 0.36 * hx, b.y - 0.36 * b.size, b.y + 0.42 * b.size), gw * gh * 3);
      rgb.set(blend(f.rgb, b.x - 0.6 * hx, b.x + 0.6 * hx, b.y + 0.72 * b.size, b.y + 1.6 * b.size), gw * gh * 3 + 3);
      return { t: f.t, rgb };
    });
  }

  const median = (arr) => {
    const a = Float32Array.from(arr).sort(), m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };

  function removeSlow(x) {
    const n = x.length, sum = new Float64Array(n + 1), out = new Float32Array(n), half = SLOW / 2;
    for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + x[i];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - half), b = Math.min(n, i + half + 1);
      out[i] = x[i] - (sum[b] - sum[a]) / (b - a);
    }
    return out;
  }

  /**
   * frames: [{t: seconds, rgb: Float32Array from gridMeans}] in time order.
   * Returns the blue-yellow tint of every area, 20 times a second, with slow drift removed.
   */
  function measure(frames, gw, gh, speed) {
    const sp = speed || 1, cells = frames[0].rgb.length / 3; // grid areas, plus face and body if known
    const t0 = frames[0].t, span = (frames[frames.length - 1].t - t0) * sp;
    const n = Math.floor(span * FS);
    const at = new Int32Array(n), mix = new Float32Array(n);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const t = t0 + i / FS / sp;
      while (k < frames.length - 2 && frames[k + 1].t <= t) k++;
      at[i] = k;
      mix[i] = Math.min(1, Math.max(0, (t - frames[k].t) / Math.max(1e-6, frames[k + 1].t - frames[k].t)));
    }
    // Where frames arrive faster than 20 a second, average the ones around each moment.
    const tint = frames.map((f) => {
      const s = new Float32Array(cells);
      for (let c = 0; c < cells; c++) {
        const o = c * 3;
        s[c] = Math.log(f.rgb[o + 2] + 2) - 0.5 * (Math.log(f.rgb[o] + 2) + Math.log(f.rgb[o + 1] + 2));
      }
      return s;
    });
    const gap = (frames[frames.length - 1].t - t0) * sp / (frames.length - 1);
    const reach = gap < 0.75 / FS ? 0.5 / FS / sp : 0;
    const area = [], usable = new Uint8Array(cells), noise = new Float32Array(cells), light = new Float32Array(cells);
    for (let c = 0; c < cells; c++) {
      let r = 0, g = 0, b = 0;
      for (const f of frames) { r += f.rgb[c * 3]; g += f.rgb[c * 3 + 1]; b += f.rgb[c * 3 + 2]; }
      r /= frames.length; g /= frames.length; b /= frames.length;
      light[c] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      usable[c] = light[c] > 14 && b > 6 && b < 251 ? 1 : 0;
      const x = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const j = at[i];
        if (reach) {
          const t = t0 + i / FS / sp; let s = 0, m = 0;
          for (let q = Math.max(0, j - 3); q < frames.length && frames[q].t <= t + reach; q++)
            if (frames[q].t >= t - reach) { s += tint[q][c]; m++; }
          x[i] = m ? s / m : tint[j][c] * (1 - mix[i]) + tint[j + 1][c] * mix[i];
        } else x[i] = tint[j][c] * (1 - mix[i]) + tint[j + 1][c] * mix[i];
      }
      const y = removeSlow(x);
      const abs = y.map(Math.abs), sd = Math.max(1e-5, 1.4826 * median(abs));
      for (let i = 0; i < n; i++) y[i] = Math.max(-3 * sd, Math.min(3 * sd, y[i]));
      let e = 0; for (let i = 0; i < n; i++) e += y[i] * y[i];
      noise[c] = Math.sqrt(e / Math.max(1, n)) || 1e-5;
      area.push(y);
    }
    return { gw, gh, n, t0, speed: sp, area, usable, noise, light, seconds: n / FS };
  }

  const unit = (x) => {
    let e = 0; for (const v of x) e += v * v;
    e = Math.sqrt(e / x.length) || 1; return x.map((v) => v / e);
  };

  /** A few ways of adding all areas into one signal. None of them looks at the secret pattern. */
  function mixes(m) {
    const { n, area, usable, noise } = m, use = [];
    for (let c = 0; c < area.length; c++) if (usable[c]) use.push(c);
    if (!use.length || n < 8) return [];
    const all = new Float32Array(n);
    for (const c of use) for (let i = 0; i < n; i++) all[i] += area[c][i] / noise[c];
    const list = [{ name: "all", x: unit(all), sign: 1 }];
    // Strongest shared rhythms (principal components): picks out the lit areas by itself.
    const found = [];
    for (let p = 0; p < 2; p++) {
      let v = Float32Array.from(all, (a, i) => a + 0.3 * Math.sin(i * (p + 1.7)));
      for (let it = 0; it < 14; it++) {
        const next = new Float32Array(n);
        for (const c of use) {
          let d = 0; const a = area[c], s = 1 / noise[c];
          for (let i = 0; i < n; i++) d += a[i] * v[i];
          d *= s * s; for (let i = 0; i < n; i++) next[i] += a[i] * d;
        }
        for (const q of found) { let d = 0; for (let i = 0; i < n; i++) d += next[i] * q[i]; d /= n; for (let i = 0; i < n; i++) next[i] -= d * q[i]; }
        v = unit(next);
      }
      found.push(v);
      let best = v;
      if (p === 0) for (let r = 0; r < 4; r++) { // lean harder on the areas that follow the rhythm best
        const next = new Float32Array(n);
        for (const c of use) {
          let d = 0; const a = area[c]; for (let i = 0; i < n; i++) d += a[i] * best[i];
          d /= n * noise[c]; const w = d / (1.1 - Math.min(0.98, d * d)) / noise[c];
          for (let i = 0; i < n; i++) next[i] += a[i] * w;
        }
        best = unit(next);
      }
      list.push({ name: "pc" + (p + 1), x: best, sign: 0 });
    }
    return list;
  }

  /* ---------- 4. Finding the pattern ---------- */

  const PULSE = (function () { // how one step spreads over the measurements around it
    const out = [];
    for (let i = 0; i < PER_STEP + 2; i++) {
      let s = 0;
      for (let k = 0; k < 10; k++) {
        const p = (i + (k + 0.5) / 10) / PER_STEP;
        s += p < 1 ? fadeIn(p) : 1 - fadeIn(p - 1);
      }
      out.push(s / 10);
    }
    return out;
  })();

  /** Chance that a random pattern scores z or better in one place (upper bound, any video at all). */
  function tail(z) {
    if (z < 0) return 1;
    const t = 1 / (1 + 0.3275911 * (z / Math.SQRT2));
    const erfc = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp((-z * z) / 2);
    return Math.min(1, 3.18 * 0.5 * erfc);
  }

  /** One number per light step: how blue (+) or yellow (-) the video looked during that step. */
  function stepSums(x, phase) {
    const n = x.length, count = Math.ceil((n + phase) / PER_STEP), a = new Float32Array(count);
    for (let j = 0; j < count; j++) for (let q = 0; q < PULSE.length; q++) { const i = j * PER_STEP - phase + q; if (i >= 0 && i < n) a[j] += x[i] * PULSE[q]; }
    return a;
  }

  /**
   * Looks for the pattern everywhere between two times.
   * Returns the best place, its score z, and the chance that this is luck.
   *
   * z is a sum of step values times secret +1/-1 signs, divided by its natural size. If the video has
   * nothing to do with this lamp, the signs are coin flips, so the chance of a high z is known exactly
   * for any video. That is what makes a false "signed" so unlikely.
   */
  function search(m, key, fromMs, toMs, onProgress, quickOnly) {
    const list = mixes(m), n = m.n, best = { z: 0, luck: 1, startMs: 0, tries: 0 };
    if (!list.length) return best;
    const total = Math.ceil(n / PER_STEP), main = Math.min(total, 200), windows = []; // windows are ranges of steps
    // Parts to try on their own, in case the video was cut: pairs split at five points, or 20 s pieces.
    if (total > 55 && !quickOnly) {
      if (total <= 225) for (const cut of [0.2, 0.35, 0.5, 0.65, 0.8]) { const c = Math.round(total * cut); windows.push({ a: 0, b: c, pair: cut }, { a: c, b: total, pair: cut }); }
      else { const hops = Math.min(9, Math.ceil(total / 100)); for (let k = 0; k < hops; k++) { const a = Math.round(((total - 100) * k) / (hops - 1)); windows.push({ a, b: a + 100, pair: "any" }); } }
    }
    const quick = [], slow = [];
    for (const mix of list) for (let p = 0; p < PER_STEP; p++) {
      const arr = stepSums(mix.x, p), job = (wins, to, len) => {
        const w = wins.map((v) => { let e = 0; for (let j = v.a; j < Math.min(v.b, len); j++) e += arr[j] * arr[j]; return { a: v.a, b: Math.min(v.b, len), pair: v.pair, norm: Math.sqrt(e) || 1 }; });
        const marks = [...new Set([0, len, ...w.flatMap((v) => [v.a, v.b])])].sort((x, y) => x - y);
        for (const v of w) { v.ia = marks.indexOf(v.a); v.ib = marks.indexOf(v.b); }
        to.push({ mix, p, arr, wins: w, marks });
      };
      if (mix.name !== "pc2") job([{ a: 0, b: main }], quick, main); else if (!quickOnly) job([{ a: 0, b: main }], slow, main);
      if (windows.length && mix.name !== "pc2") job(windows, slow, arr.length);
    }
    const n0 = Math.floor(fromMs / STEP_MS), places = Math.max(1, Math.ceil(toMs / STEP_MS) - n0), CHUNK = 60000, PROMISING = 4.5, maybe = [];
    const count = quick.length + slow.reduce((k, j) => k + j.wins.length, 0);
    best.tries = places * count * 1.6; // 1.6: the "either sign" mixes count twice
    const place = (i, p) => i * STEP_MS + p * (1000 / FS); // time at the first measurement
    const range = (v, p) => [Math.max(0, v.a * PER_STEP - p), Math.min(n, v.b * PER_STEP - p)];
    const pass = (jobs, from, share) => {
      for (let base = 0; base < places; base += CHUNK) {
        const span = Math.min(CHUNK, places - base), c = stepsFrom(key, n0 + base, span + total + 4);
        for (const { mix, p, arr, wins, marks } of jobs) {
          const sums = new Float64Array(marks.length), either = mix.sign === 0;
          for (let i = 0; i < span; i++) {
            let d = 0; // running total, noted at each window edge, so ten windows cost the same as one
            for (let k = 1; k < marks.length; k++) { for (let j = marks[k - 1]; j < marks[k]; j++) d += arr[j] * c[i + j]; sums[k] = d; }
            for (let w = 0; w < wins.length; w++) {
              const v = wins[w], raw = (sums[v.ib] - sums[v.ia]) / v.norm, z = either && raw < 0 ? -raw : raw;
              if (z > best.z) Object.assign(best, { z, mix: mix.name, sign: raw < 0 ? -1 : 1, window: range(v, p), startMs: place(n0 + base + i, p) });
              if (z > PROMISING && v.pair !== undefined && maybe.length < 4000) maybe.push({ mix, p, v, i: n0 + base + i, z, sign: raw < 0 ? -1 : 1 });
            }
          }
        }
        if (onProgress) onProgress(from + share * Math.min(1, (base + span) / places));
      }
      best.luck = Math.min(1, tail(best.z) * best.tries);
    };
    pass(quick, 0, slow.length ? 0.3 : 1);
    if (best.luck < 1e-9 || !slow.length) return best;
    pass(slow, 0.3, 0.7);
    if (best.luck > 1e-9) joinParts();
    return best;

    /* A cut splits the pattern in two. Each part may be too short to be sure about on its own, but two
       parts whose times lie within three minutes of each other, scored together, can be. */
    function joinParts() {
      const near = 900, wave = new Map(), tries = best.tries * 2 * near * PER_STEP * (total > 225 ? 5 : 1);
      maybe.sort((x, y) => y.z - x.z);
      for (const one of maybe.slice(0, 1200)) for (const job of slow) {
        if (job.mix !== one.mix) continue;
        for (const v of job.wins) {
          if (v.pair !== one.v.pair || !(v.b <= one.v.a || v.a >= one.v.b)) continue;
          const from = one.i - near; let c = wave.get(from);
          if (!c) { if (wave.size > 60) wave.clear(); wave.set(from, (c = stepsFrom(key, from, 2 * near + total + 4))); }
          let top = 0, at = -1;
          for (let i = 0; i < 2 * near; i++) { let d = 0; for (let j = v.a; j < v.b; j++) d += job.arr[j] * c[i + j]; if (d * one.sign > top) { top = d * one.sign; at = i; } }
          const z = (one.z * one.v.norm + top) / Math.hypot(one.v.norm, v.norm), luck = Math.min(1, tail(z) * tries);
          if (luck < best.luck) {
            const first = one.z >= top / v.norm; // anchor on the clearer of the two parts
            Object.assign(best, { z, luck, tries, joined: true, mix: one.mix.name, sign: one.sign, window: first ? range(one.v, one.p) : range(v, job.p), startMs: first ? place(one.i, one.p) : place(from + at, job.p) });
          }
        }
      }
    }
  }

  /** The pattern as the camera would measure it, starting at a given time. */
  function pattern(key, startMs, n) {
    const x = new Float32Array(n), dt = 1000 / FS;
    for (let i = 0; i < n; i++) {
      const t = startMs + i * dt;
      x[i] = (lampValue(key, t) + lampValue(key, t + dt / 2) + lampValue(key, t - dt / 2)) / 3;
    }
    return x;
  }

  const SIGNED_AT = 1e-6; // accept only if luck would do this less than once in a million checks

  /**
   * The full check. frames as in measure(); range = {from, to} in ms (when it may have been filmed).
   */
  function check(frames, gw, gh, key, range, opts) {
    const o = opts || {};
    const seconds = frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : 0;
    if (seconds < 6 || frames.length < 40) return { verdict: "short", seconds };
    let m, hit, speed = 1;
    const speeds = o.speeds || [1];
    speeds.forEach((s, i) => { // normal speed first; other speeds only if that fails
      if (hit && hit.luck < SIGNED_AT / speeds.length) return;
      const mm = measure(frames, gw, gh, s), h = search(mm, key, range.from, range.to, o.onProgress, i > 0);
      if (!hit || h.luck < hit.luck) { m = mm; hit = h; speed = s; }
    });
    hit.luck = Math.min(1, hit.luck * speeds.length);
    const base = { seconds, z: hit.z, luck: hit.luck, tries: hit.tries, speed };
    if (!(hit.luck < SIGNED_AT)) return Object.assign(base, { verdict: "none", light: lightHint(m) });
    const parts = follow(m, key, hit, o.reachMs || 20 * 60000);
    const map = lightMap(m, key, parts);
    const first = parts.find((p) => p.signed);
    const cuts = []; let before = null, gap = 0;
    for (const p of parts) { // lamp time jumped between two signed parts, with at most a short unclear bit between them
      if (!p.signed) { gap += p.to - p.from; continue; }
      const jump = before ? (p.startMs - before.startMs) / 1000 : 0;
      if (before && Math.abs(jump) > 0.16 && gap <= 2.5) cuts.push({ at: (p.from - gap / 2) / speed, missing: jump });
      before = p; gap = 0;
    }
    const holes = findHoles(m, map), person = askFace(m, map);
    const edited = cuts.length > 0 || parts.some((p) => !p.signed && p.to - p.from > 2.5) || speed !== 1;
    return Object.assign(base, {
      // "area": the timeline is intact, but one area does not carry the light its surroundings carry
      // "face": the body carries the light and the face does not
      verdict: edited ? "changed" : person && person.face === "missing" ? "face" : holes.length ? "area" : "real", person,
      steps: compareSteps(m, key, hit, parts), light: brightestShare(map, o.strength || STRENGTH.normal), filmedAt: first ? first.startMs + first.from * 1000 : hit.startMs,
      parts: parts.map((p) => ({ from: p.from / speed, to: p.to / speed, signed: p.signed, filmedAt: p.signed ? p.startMs + p.from * 1000 : null })),
      cuts, map, holes, gw, gh, measured: m,
    });
  }

  function lightHint(m) { let s = 0, k = 0; for (let c = 0; c < m.light.length; c++) { s += m.light[c]; k++; } return s / k; }

  /** Fast look while filming, when the time is already known to within a second or two. */
  function quickLook(frames, gw, gh, key, startMs, strength) {
    const m = measure(frames, gw, gh), hit = search(m, key, startMs - 1500, startMs + 1500, null, true);
    if (hit.z < 4) return { z: hit.z, light: 0 };
    const map = lightMap(m, key, [{ signed: true, from: 0, to: m.n / FS, startMs: hit.startMs }]);
    return { z: hit.z, light: brightestShare(map, strength) };
  }

  /** Step by step: what the lamp sent, and what the video shows. For drawing the two rows side by side. */
  function compareSteps(m, key, hit, parts) {
    const mix = mixes(m).find((l) => l.name === hit.mix), at = [], sent = [], seen = [], dt = 1000 / FS;
    for (const p of parts) {
      const a = p.from * FS, b = Math.min(m.n, p.to * FS);
      if (!p.signed) { for (let i = a; i + PER_STEP <= b; i += PER_STEP) { at.push(i / FS / m.speed); sent.push(0); seen.push(0); } continue; }
      for (let n = Math.ceil((p.startMs + a * dt) / STEP_MS); ; n++) {
        const i0 = Math.round((n * STEP_MS - p.startMs) / dt);
        if (i0 + PER_STEP > b) break;
        let v = 0; for (let q = 0; q < PULSE.length && i0 + q < m.n; q++) v += mix.x[i0 + q] * PULSE[q];
        at.push(i0 / FS / m.speed); sent.push(stepAt(key, n)); seen.push((v * hit.sign) / PER_STEP);
      }
    }
    return { at, sent, seen };
  }

  /** Roughly how much of the light on the best-lit areas came from the lamp (0..1). */
  function brightestShare(map, strength) {
    const d = []; for (let c = 0; c < map.z.length; c++) if (map.z[c] > 4) d.push(map.depth[c]);
    if (!d.length) return 0;
    d.sort((x, y) => y - x);
    return Math.min(1, (d[Math.floor(d.length * 0.1)] * 2.2) / (1.047 * strength));
  }

  /** Follows the pattern through the video. A jump in time means something was cut out or added. */
  function follow(m, key, hit, reachMs) {
    const list = mixes(m), mix = list.find((l) => l.name === hit.mix) || list[0];
    const n = m.n, dt = 1000 / FS, x = mix.x.map((v) => v * hit.sign);
    const HOP = 2, steps = Math.floor(n / HOP);
    const R = Math.min(Math.round(reachMs / dt), Math.floor(3e7 / steps)), S = 2 * R + 1;
    const wave = unit(removeSlow(pattern(key, hit.startMs - R * dt, n + S)));
    // how closely the best stretch follows the pattern
    let d = 0, e = 0; const [wa, wb] = hit.window;
    for (let i = wa; i < wb; i++) { d += x[i] * wave[R + i]; e += x[i] * x[i]; }
    const rho = Math.max(0.3, Math.min(0.93, d / Math.sqrt(e * (wb - wa)) || 0.3));
    const v0 = 1 - rho * rho, gain = 1 / PER_STEP;
    const jump = Math.log(S) + 7, toNone = 6, slip = 3;
    // Viterbi: best explanation of the whole video with as few jumps as possible.
    let score = new Float32Array(S), none = -jump / 2, next = new Float32Array(S);
    const cameFrom = [], enterFrom = new Int32Array(steps), noneFrom = new Int32Array(steps);
    for (let k = 0; k < steps; k++) {
      let top = -Infinity, topAt = 0;
      for (let s = 0; s < S; s++) if (score[s] > top) { top = score[s]; topAt = s; }
      const from = new Uint8Array(S); // 0 stayed, 1 slipped back, 2 slipped forward, 3 jumped
      const enter = Math.max(top - jump, none - toNone), enterAt = top - jump >= none - toNone ? topAt : -1;
      enterFrom[k] = enterAt;
      for (let s = 0; s < S; s++) {
        let b = score[s], w = 0;
        if (s > 0 && score[s - 1] - slip > b) { b = score[s - 1] - slip; w = 1; }
        if (s < S - 1 && score[s + 1] - slip > b) { b = score[s + 1] - slip; w = 2; }
        if (enter > b) { b = enter; w = 3; }
        let l = 0;
        for (let q = 0; q < HOP; q++) {
          const i = k * HOP + q, xv = x[i], c = wave[s + i];
          l += -0.5 * Math.log(v0) - ((xv - rho * c) * (xv - rho * c)) / (2 * v0) + (xv * xv) / 2;
        }
        next[s] = b + l * gain; from[s] = w;
      }
      const leave = top - toNone; noneFrom[k] = leave > none ? topAt : -1; none = Math.max(none, leave);
      cameFrom.push(from); [score, next] = [next, score];
    }
    let top = -Infinity, state = -1;
    for (let s = 0; s < S; s++) if (score[s] > top) { top = score[s]; state = s; }
    if (none > top) state = -1;
    const path = new Int32Array(steps);
    for (let k = steps - 1; k >= 0; k--) { path[k] = state;
      if (state < 0) state = noneFrom[k];
      else { const w = cameFrom[k][state]; state = w === 0 ? state : w === 1 ? state - 1 : w === 2 ? state + 1 : enterFrom[k]; }
    }
    // turn the path into parts
    let parts = [];
    for (let k = 0; k < steps; k++) {
      const s = path[k], last = parts[parts.length - 1];
      if (last && ((s < 0) === !last.signed) && (s < 0 || Math.abs(s - last.s) <= 3)) { last.to = ((k + 1) * HOP) / FS; if (s >= 0) last.s = s; }
      else parts.push({ from: (k * HOP) / FS, to: ((k + 1) * HOP) / FS, signed: s >= 0, s });
    }
    parts = parts.filter((p) => p.to - p.from >= 1.2 || parts.length === 1);
    const out = [];
    for (const p of parts) {
      const last = out[out.length - 1];
      if (last && last.signed === p.signed && (!p.signed || Math.abs(last.s - p.s) <= 3)) last.to = p.to;
      else out.push(p);
    }
    if (out.length) { out[0].from = 0; out[out.length - 1].to = n / FS; for (let i = 1; i < out.length; i++) out[i].from = out[i - 1].to = (out[i - 1].to + out[i].from) / 2; }
    return certain(out, x, wave, R).map((p) => (p.signed ? Object.assign(p, { startMs: hit.startMs + (p.s - R) * dt }) : p));
  }

  /**
   * Never accuse an honest video. In poor light the pattern can fade for a few seconds, and noise can then
   * look like a jump. So a break counts only if the pattern would certainly have shown there, and a jump
   * to another time counts only if that time fits clearly better than luck.
   */
  function certain(parts, x, wave, R) {
    const fit = (p, s) => { // correlation between this stretch of video and the pattern at offset s
      let d = 0, e = 0, f = 0; for (let i = Math.round(p.from * FS), b = Math.min(x.length, Math.round(p.to * FS)); i < b; i++) { const w = wave[s + i]; d += x[i] * w; e += x[i] * x[i]; f += w * w; }
      return d / (Math.sqrt(e * f) || 1);
    };
    const steps = (p) => ((p.to - p.from) * FS) / PER_STEP, z = (p, s) => fit(p, s) * Math.sqrt(steps(p));
    const signed = parts.filter((p) => p.signed); if (!signed.length) return parts;
    const main = signed.reduce((a, b) => (z(b, b.s) > z(a, a.s) ? b : a)), rho = Math.min(0.95, Math.max(0.2, fit(main, main.s)));
    const at = parts.indexOf(main), done = new Set([main]);
    for (const [from, dir] of [[at - 1, -1], [at + 1, 1]]) { // walk outwards from the clearest part
      let near = main.s;
      for (let i = from; i >= 0 && i < parts.length; i += dir) {
        const p = parts[i], expected = rho * Math.sqrt(steps(p)), broken = (expected - z(p, near)) / Math.sqrt(1.05 - rho * rho) > 5;
        if (!broken) { p.signed = true; p.s = near; }
        else if (p.signed) { const odds = tail(z(p, p.s)) * (2 * Math.abs(p.s - near) + 1); if (odds < 0.01) near = p.s; else p.signed = false; }
        done.add(p);
      }
    }
    const out = [];
    for (const p of parts) { const q = out[out.length - 1]; if (q && q.signed === p.signed && (!p.signed || Math.abs(q.s - p.s) <= 3)) q.to = p.to; else out.push(p); }
    return out;
  }

  /** How strongly each area carries the lamp's light. depth is in tint units, z is how sure we are. */
  function lightMap(m, key, parts, fromS, toS) {
    const n = m.n, dt = 1000 / FS, w = new Float32Array(n), on = new Uint8Array(n);
    for (const p of parts) {
      if (!p.signed) continue;
      const a = Math.round(p.from * FS), b = Math.min(n, Math.round(p.to * FS));
      const x = removeSlow(pattern(key, p.startMs + a * dt, b - a));
      for (let i = a; i < b; i++) { w[i] = x[i - a]; on[i] = 1; }
    }
    if (fromS !== undefined) for (let i = 0; i < n; i++) if (i < fromS * FS || i >= toS * FS) on[i] = 0;
    let ww = 0, used = 0; for (let i = 0; i < n; i++) if (on[i]) { ww += w[i] * w[i]; used++; }
    const cells = m.area.length, depth = new Float32Array(cells), z = new Float32Array(cells), err = new Float32Array(cells);
    for (let c = 0; c < cells; c++) {
      const a = m.area[c]; let d = 0;
      for (let i = 0; i < n; i++) if (on[i]) d += a[i] * w[i];
      depth[c] = d / (ww || 1);
      let r = 0; for (let i = 0; i < n; i++) if (on[i]) { const q = a[i] - depth[c] * w[i]; r += q * q; }
      err[c] = Math.sqrt((r / Math.max(1, used)) * PER_STEP / (ww || 1)) || 1e-6;
      z[c] = m.usable[c] ? depth[c] / err[c] : 0;
    }
    return { depth, z, err };
  }

  /** Does the followed face carry the light its own body carries? Needs addFace() first. */
  function askFace(m, map) {
    const f = m.gw * m.gh, b = f + 1; if (m.area.length <= f) return null;
    const lit = []; for (let c = 0; c < f; c++) if (map.z[c] > 6) lit.push(map.depth[c]);
    const body = map.z[b] > 5 ? "lit" : "unsure", around = lit.length > 5 ? median(lit) : 0;
    const expect = body === "lit" ? map.depth[b] : around; // compare with the body, or with everything lit
    if (!m.usable[f] || !(expect > 0)) return { face: "unsure", body };
    const d = map.depth[f], e = map.err[f];
    // A face can honestly get less light than the chest (lamp low, laptop on the lap). So "missing" means:
    // no light found, although even 45% of the body's light would certainly have shown up here.
    const none = d / e < 3 && (0.45 * expect) / e > 4, face = none || d + 2.5 * e < 0.3 * expect ? "missing" : d + 2.5 * e < 0.5 * expect ? "weak" : d / e > 4 ? "lit" : "unsure";
    return { face, body, share: d / expect, z: map.z[f] };
  }

  /**
   * Areas that should carry the light, because everything around them does, but do not.
   * That is what something pasted in looks like. Deliberately strict: walls and windows behind a person
   * honestly get little light, so an area counts only if it has none at all, is large, and is enclosed.
   */
  function findHoles(m, map, tune) {
    const T = Object.assign({ size: 0.04, near: 0.45, strong: 0.4, none: 0.2, dirs: 7, dim: 32 }, tune);
    const { gw, gh, usable, light } = m, cells = gw * gh, depth = new Float32Array(cells), err = new Float32Array(cells);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { // average each area with its neighbours
      let w = 0, d = 0;
      for (let v = Math.max(0, y - 1); v <= Math.min(gh - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(gw - 1, x + 1); u++) {
        const k = v * gw + u; if (!usable[k]) continue;
        const q = 1 / (map.err[k] * map.err[k]); w += q; d += q * map.depth[k];
      }
      const c = y * gw + x; depth[c] = w ? d / w : 0; err[c] = w ? 1 / Math.sqrt(w) : 1;
    }
    const litDepths = []; for (let c = 0; c < cells; c++) if (usable[c] && map.z[c] > 4) litDepths.push(map.depth[c]);
    if (litDepths.length < 12) return [];
    litDepths.sort((p, q) => p - q);
    const top = litDepths[Math.floor(litDepths.length * 0.9)], dark = new Uint8Array(cells);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const c = y * gw + x;
      if (!usable[c] || light[c] < T.dim) continue;
      const seen = []; // nearest lit area in each of 8 directions
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        for (let k = 1; k <= Math.max(gw, gh) * 0.5; k++) {
          const u = x + dx * k, v = y + dy * k;
          if (u < 0 || v < 0 || u >= gw || v >= gh) break;
          const q = v * gw + u; if (map.z[q] > 4 && map.depth[q] > T.strong * top) { seen.push(map.depth[q]); break; }
        }
      }
      if (seen.length < T.dirs) continue;
      const expect = median(seen);
      if (expect > T.near * top && depth[c] / err[c] < 2.5 && depth[c] + 2.5 * err[c] < T.none * expect) dark[c] = 1;
    }
    const done = new Uint8Array(cells), holes = [];
    for (let c = 0; c < cells; c++) {
      if (!dark[c] || done[c]) continue;
      const stack = [c], list = []; done[c] = 1;
      while (stack.length) {
        const q = stack.pop(); list.push(q);
        const x = q % gw, y = (q / gw) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const u = x + dx, v = y + dy, k = v * gw + u;
          if (u >= 0 && v >= 0 && u < gw && v < gh && dark[k] && !done[k]) { done[k] = 1; stack.push(k); }
        }
      }
      if (list.length >= Math.max(5, T.size * cells)) holes.push({ cells: list, share: list.length / cells });
    }
    return holes.sort((p, q) => q.cells.length - p.cells.length);
  }

  const api = {
    STEP_MS, FS, PER_STEP, STRENGTH, SIGNED_AT, sha256, chachaBlock, newLampCode, cleanCode, makeKey, stepAt, lampValue, lampLinear, lampRGB,
    gridMeans, gridFor, addFace, askFace, measure, mixes, search, pattern, check, quickLook, follow, lightMap, findHoles, brightestShare, tail,
  };
  return api;
});
