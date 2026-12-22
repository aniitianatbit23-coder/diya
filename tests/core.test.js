/* Run with: node --test
   These build tiny synthetic "videos" (colour averages only), so they need no footage and no ffmpeg. */
const test = require("node:test"), assert = require("node:assert"), crypto = require("node:crypto");
const D = require("../diya-core.js"), F = require("../face-finder.js");
const fs = require("node:fs"), path = require("node:path");

const GW = 24, GH = 14, FPS = 30, T0 = Date.UTC(2026, 11, 22, 14, 12, 15, 400), DAY = 86400e3, KEY = D.makeKey("TEST-CODE-2026");
const RANGE = { from: T0 - 9 * 3600e3, to: T0 + 15 * 3600e3 };
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }, enc = (x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const BOX = { x: 0.5, y: 0.4, size: 0.4 };
let seed = 1; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };

/** A person (centre) in front of a wall, lit by the lamp. o.face: share of the light the face keeps. */
function film(o) {
  const s = Object.assign({ seconds: 25, key: KEY, near: 0.2, far: 0.03, face: 1 }, o), avg = D.lampLinear(0, 0.35), frames = []; seed = 7;
  for (let k = 0; k < s.seconds * FPS; k++) {
    const l = s.key ? D.lampLinear(D.lampValue(s.key, T0 + (k * 1000) / FPS), 0.35).map((v, i) => v / avg[i]) : [1, 1, 1], rgb = new Float32Array(GW * GH * 3);
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const u = (x + 0.5) / GW, v = (y + 0.5) / GH, person = Math.abs(u - 0.5) < 0.2 && v > 0.15, face = Math.hypot((u - BOX.x) / 0.12, (v - BOX.y) / 0.24) < 1;
      const f = (person ? s.near : s.far) * (face ? s.face : 1), base = person ? [170, 125, 100] : [120, 130, 135];
      for (let q = 0; q < 3; q++) rgb[(y * GW + x) * 3 + q] = enc(lin(base[q]) * (1 - f + f * l[q])) + noise() * 1.6;
    }
    frames.push({ t: k / FPS, rgb });
  }
  return frames;
}
const withFace = (frames) => D.addFace(frames, GW, GH, () => BOX, 16 / 9);
const check = (frames, key, o) => D.check(withFace(frames), GW, GH, key || KEY, RANGE, o);
const cut = (frames, at, gone) => frames.filter((f) => f.t < at || f.t >= at + gone).map((f) => ({ t: f.t < at ? f.t : f.t - gone, rgb: f.rgb }));

test("SHA-256 matches Node's own", () => { for (const s of ["", "abc", "x".repeat(55), "x".repeat(56), "y".repeat(300)]) assert.equal(Buffer.from(D.sha256(Buffer.from(s))).toString("hex"), crypto.createHash("sha256").update(s).digest("hex")); });
test("ChaCha20 matches the published example (RFC 8439, 2.3.2)", () => {
  const key = new Uint32Array(Uint8Array.from({ length: 32 }, (_, i) => i).buffer), nonce = new Uint32Array(Uint8Array.of(0, 0, 0, 9, 0, 0, 0, 0x4a, 0, 0, 0, 0).buffer);
  assert.equal(Buffer.from(D.chachaBlock(key, 1, nonce).buffer).toString("hex").slice(0, 32), "10f1e7e4d13b5915500fdd1fa32071c4");
});
test("the lamp changes colour, never brightness, and never more than 2.5 times back and forth a second", () => {
  const Y = (v) => { const l = D.lampLinear(v, D.STRENGTH.strong); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
  assert.ok(Math.abs(Y(-1) - Y(1)) < 1e-9); assert.ok(1000 / D.STEP_MS / 2 <= 2.5);
});
test("the pattern looks random and differs between lamps", () => {
  const other = D.makeKey("OTHER-CODE"); let sum = 0, same = 0; const n = 40000;
  for (let i = 0; i < n; i++) { const a = D.stepAt(KEY, 8.9e9 + i); sum += a; same += a === D.stepAt(other, 8.9e9 + i); }
  assert.ok(Math.abs(sum) < 5 * Math.sqrt(n)); assert.ok(Math.abs(same / n - 0.5) < 0.0125);
});
test("lamp codes ignore dashes, spaces and capitals", () => assert.deepEqual(D.makeKey("test code2026").words, KEY.words));
test("an honest video is real, and the time is right to a quarter of a second", () => { const r = check(film()); assert.equal(r.verdict, "real"); assert.equal(r.person.face, "lit"); assert.ok(Math.abs(r.filmedAt - T0) < 250); });
test("a wrong lamp code and a video without the lamp are not signed", () => { assert.equal(check(film(), D.makeKey("WRONG-CODE")).verdict, "none"); assert.equal(check(film({ key: null })).verdict, "none"); });
test("a cut is found, in the right place, with the right length", () => { const r = check(cut(film({ seconds: 30 }), 12, 4)); assert.equal(r.verdict, "changed"); assert.equal(r.cuts.length, 1); assert.ok(Math.abs(r.cuts[0].missing - 4) < 0.15); assert.ok(Math.abs(r.cuts[0].at - 12) < 1); });
test("a face without the lamp's light is caught, even when the body is honest", () => { const r = check(film({ face: 0 })); assert.equal(r.verdict, "face"); assert.equal(r.person.body, "lit"); });
test("a face lit a bit less than the body is not accused", () => assert.notEqual(check(film({ face: 0.65 })).verdict, "face"));
test("a sped-up video is recognised", () => { const r = check(film({ seconds: 40 }).map((f) => ({ t: f.t / 1.5, rgb: f.rgb })), KEY, { speeds: [1, 0.5, 0.75, 1.25, 1.5, 2] }); assert.equal(r.verdict, "changed"); assert.equal(r.speed, 1.5); });
test("very short videos are refused", () => assert.equal(check(film({ seconds: 4 })).verdict, "short"));
test("face finder: loads its data and sees no face in plain grey or noise", () => {
  const b = fs.readFileSync(path.join(__dirname, "../facefinder.bin")), find = F.load(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), g = new Uint8Array(200 * 112).fill(128);
  assert.equal(find(g, 200, 112), null); seed = 3; for (let i = 0; i < g.length; i++) g[i] = 128 + 200 * noise(); const f = find(g, 200, 112); assert.ok(!f || f.score < 6);
});
