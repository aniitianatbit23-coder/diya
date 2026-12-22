/* Finds and follows a face, so Diya can ask "is the light on the face?".
   JavaScript port of the pico v6 runtime (https://github.com/nenadmarkus/pico).
   pico and its trained data (facefinder.bin): Copyright (c) 2013 Nenad Markus, MIT License.
   Method: N. Markus et al., "Object Detection with Pixel Intensity Comparisons Organized in
   Decision Trees", arXiv:1305.4537. */
(function (root, make) {
  const api = make();
  api.source = make.toString();
  if (typeof module === "object" && module.exports) module.exports = api; else root.DiyaFace = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const TREE = 448, NODES = 64, NEVER = -536870912;

  /** data: ArrayBuffer of facefinder.bin. Returns find(gray, w, h, options). */
  function load(data) {
    const dv = new DataView(data), trees = dv.getInt32(12, true), scale = dv.getInt32(16, true);
    if (dv.getInt32(0, true) !== 6) throw new Error("wrong face data");
    const code = new Int8Array(trees * NODES * 4), tau = new Int8Array(trees * NODES), lut = new Int16Array(trees * NODES), thr = new Int32Array(trees);
    for (let t = 0; t < trees; t++) {
      const o = 24 + t * TREE;
      for (let i = 0; i < 252; i++) code[t * NODES * 4 + 4 + i] = dv.getInt8(o + i);
      for (let i = 0; i < 64; i++) { tau[t * NODES + i] = dv.getInt8(o + 252 + i); lut[t * NODES + i] = dv.getInt16(o + 316 + i * 2, true); }
      thr[t] = dv.getInt32(o + 444, true);
    }
    const last = thr[trees - 1]; let stage = -1073741824;
    for (let t = trees - 1; t >= 0; t--) { if (thr[t] > NEVER) stage = thr[t]; if (stage > thr[t]) thr[t] = stage; }

    /** Best face in a small grey picture, or null. Tries upright and tilted heads. */
    return function find(gray, w, h, opt) {
      const o = Object.assign({ min: 0.2, max: 0.95, step: 0.09, grow: 1.15, tilts: [0, -24, 24] }, opt);
      const short = Math.min(w, h), hits = [], off = new Int32Array(trees * NODES * 2);
      for (const deg of o.tilts) {
        const co = Math.cos((deg * Math.PI) / 180), si = Math.sin((deg * Math.PI) / 180);
        for (let s = Math.max(20, short * o.min); s <= short * o.max; s *= o.grow) {
          const reach = Math.ceil(s * (deg ? 0.71 : 0.5)) + 1, step = Math.max(1, s * o.step); let ready = 0;
          for (let r = reach; r < h - reach; r += step) for (let c = reach; c < w - reach; c += step) {
            const at = (r | 0) * w + (c | 0); let sum = 0, t = 0;
            for (; t < trees; t++) {
              const b = t * NODES;
              if (t >= ready) { // pixel offsets for this size and tilt, worked out once
                for (let i = 1; i < NODES; i++) for (let k = 0; k < 2; k++) {
                  const y = code[(b + i) * 4 + k * 2] * s / 256, x = code[(b + i) * 4 + k * 2 + 1] * s / 256;
                  off[(b + i) * 2 + k] = Math.floor(co * y - si * x) * w + Math.floor(si * y + co * x);
                }
                ready = t + 1;
              }
              let i = 1;
              for (let d = 0; d < 6; d++) i = 2 * i + (gray[at + off[(b + i) * 2]] - gray[at + off[(b + i) * 2 + 1]] <= tau[b + i] ? 1 : 0);
              sum += lut[b + i - 64]; if (sum <= thr[t]) break;
            }
            if (t === trees) hits.push([c, r, s, (sum - last) / scale]);
          }
        }
      }
      if (!hits.length) return null;
      hits.sort((a, b) => b[3] - a[3]); let x = 0, y = 0, s = 0, q = 0; const top = hits[0];
      for (const d of hits) if (Math.hypot(d[0] - top[0], d[1] - top[1]) < 0.3 * top[2] && Math.abs(Math.log(d[2] / top[2])) < 0.4) { x += d[0] * d[3]; y += d[1] * d[3]; s += d[2] * d[3]; q += d[3]; }
      return { x: x / q / w, y: y / q / h, size: s / q / h, score: q }; // centre and height, as shares of the picture
    };
  }

  /**
   * thumbs: [{t, gray}] a few times a second. Returns box(t) = {x, y, size} or null when no face was found.
   */
  function follow(find, thumbs, w, h, opt) {
    const o = Object.assign({ score: 6, share: 0.2 }, opt), seen = [];
    for (const th of thumbs) { const f = find(th.gray, w, h, o); if (f && f.score > o.score) seen.push(Object.assign({ t: th.t }, f)); }
    if (seen.length < Math.max(3, thumbs.length * o.share)) return { box: () => null, found: seen.length, of: thumbs.length };
    // throw out jumps: keep faces close to the usual size and place
    const mid = (k) => seen.map((f) => f[k]).sort((a, b) => a - b)[seen.length >> 1], ms = mid("size"), mx = mid("x"), my = mid("y");
    const ok = seen.filter((f) => Math.abs(Math.log(f.size / ms)) < 0.45 && Math.abs(f.y - my) < 1.2 * ms && Math.abs(f.x - mx) < 1.6 * ms * h / w);
    const box = (t) => {
      let i = 0; while (i < ok.length - 1 && ok[i + 1].t <= t) i++;
      const a = ok[i], b = ok[Math.min(ok.length - 1, i + 1)], u = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, size: ms };
    };
    return { box: ok.length >= 3 ? box : () => null, found: ok.length, of: thumbs.length, size: ms, x: mx, y: my };
  }
  return { load, follow };
});
