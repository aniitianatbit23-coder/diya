/* Runs the experiments behind the numbers in the README.  node lab/run.js <experiment> [out.jsonl] */
const fs = require("fs");
const { D, film, read, sh, TMP, FOOTAGE } = require("./sim.js");
const which = process.argv[2], out = process.argv[3] || `/tmp/sim/${which}.jsonl`;
const DAY = 86400e3;
let seed = 1; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const between = (a, b) => a + (b - a) * rnd(), pick = (a) => a[Math.floor(rnd() * a.length)];
const code = () => D.newLampCode(Uint8Array.from({ length: 40 }, () => Math.floor(rnd() * 256)));
const when = () => Date.UTC(2026, 11, 22) + Math.floor(rnd() * 5 * DAY);
const log = (r) => { fs.appendFileSync(out, JSON.stringify(r) + "\n"); console.log(JSON.stringify(r)); };
const test = (file, fps, key, T0, o) => {
  const r = read(file, fps);
  const from = T0 - Math.floor(rnd() * DAY);
  return D.check(r.frames, r.gw, r.gh, key, { from, to: from + DAY }, o);
};
const dump = (tag, r) => { if (process.env.DUMP && r.map) fs.appendFileSync(process.env.DUMP, JSON.stringify({ tag, gw: r.gw, gh: r.gh, depth: [...r.map.depth], z: [...r.map.z], err: [...r.map.err], usable: [...r.measured.usable], light: [...r.measured.light] }) + "\n"); };
const brief = (r) => ({ verdict: r.verdict, z: +(r.z || 0).toFixed(2), luck: r.luck, cuts: r.cuts, holes: (r.holes || []).map((h) => h.cells.length), parts: (r.parts || []).map((p) => [+p.from.toFixed(1), +p.to.toFixed(1), p.signed]), speed: r.speed });
const rm = (...f) => f.forEach((x) => { try { fs.unlinkSync(x); } catch {} });
fs.writeFileSync(out, "");

const E = {
  /* How little light is enough? */
  light() {
    for (const chain of ["phone", "chat", "worst"]) for (const near of [0.03, 0.05, 0.08, 0.12, 0.2, 0.3]) for (const clip of ["woman", "man", "womanslow", "driver", "classroom"]) {
      seed = Math.round(near * 1000) + clip.length * 77 + chain.length * 991; const key = D.makeKey(code()), T0 = when();
      const v = film({ clip, seconds: 20, startMs: T0, key, near, chain, from: clip === "classroom" ? between(1, 10) : between(3, 60), seed: Math.floor(rnd() * 1e6) });
      const r = test(v.file, v.fps, key, T0);
      log({ chain, near, clip, ...brief(r), timeError: r.filmedAt ? (r.filmedAt - T0) / 1000 : null }); rm(v.file);
    }
  },
  /* How long must the clip be? */
  length() {
    for (const seconds of [8, 10, 12, 15, 20, 30]) for (const clip of ["woman", "man", "womanslow", "manslow", "driver"]) for (const near of [0.1, 0.25]) {
      seed = seconds * 100 + clip.length * 7 + near * 1000; const key = D.makeKey(code()), T0 = when();
      const v = film({ clip, seconds, startMs: T0, key, near, chain: "chat", from: between(3, 40), seed: Math.floor(rnd() * 1e6) });
      const r = test(v.file, v.fps, key, T0);
      log({ seconds, clip, near, ...brief(r), timeError: r.filmedAt ? (r.filmedAt - T0) / 1000 : null }); rm(v.file);
    }
  },
  /* Ordinary videos and wrong codes must never be called signed. */
  ordinary() {
    const files = fs.readdirSync(FOOTAGE).filter((f) => f.endsWith(".mp4"));
    for (const f of files) {
      const dur = +sh(`ffprobe -v error -show_entries format=duration -of csv=p=0 ${FOOTAGE}/${f}`).toString();
      for (let k = 0; k < 6; k++) {
        seed = k * 31 + f.length * 1009; const ss = between(0, dur - 26), tmp = `${TMP}/ord_${process.pid}.mp4`;
        sh(`ffmpeg -v error -y -ss ${ss.toFixed(2)} -t 25 -i ${FOOTAGE}/${f} -vf fps=30,scale=640:-2 -c:v libx264 -preset veryfast -crf 26 -an ${tmp}`);
        const r = read(tmp, 30);
        for (let j = 0; j < 4; j++) { const key = D.makeKey(code()), from = when(); const c = D.check(r.frames, r.gw, r.gh, key, { from, to: from + DAY }); log({ kind: "ordinary", f, ...brief(c) }); }
        rm(tmp);
      }
    }
    for (const clip of ["woman", "man", "driver"]) for (let k = 0; k < 4; k++) {
      seed = 5000 + k * 17 + clip.length; const key = D.makeKey(code()), T0 = when();
      const v = film({ clip, seconds: 25, startMs: T0, key, near: 0.25, chain: "phone", from: between(3, 60) }), r = read(v.file, v.fps); rm(v.file);
      for (let j = 0; j < 4; j++) { const wrong = D.makeKey(code()), from = T0 - between(0, DAY); const c = D.check(r.frames, r.gw, r.gh, wrong, { from, to: from + DAY }); log({ kind: "wrong code", clip, ...brief(c) }); }
    }
  },
  /* Cut a piece out, or leave it alone. */
  cuts() {
    for (let k = 0; k < 48; k++) {
      seed = 900 + k * 101; const clip = pick(["woman", "man", "womanslow", "driver"]), near = pick([0.1, 0.18, 0.28]), key = D.makeKey(code()), T0 = when();
      const total = 34, missing = k % 4 === 3 ? 0 : between(0.4, 9), at = between(6, total - 9 - missing - 6);
      const v = film({ clip, seconds: total, startMs: T0, key, near, chain: "phone", from: between(3, 25), seed: k + 1 }), tmp = v.file + ".cut.mp4";
      const sel = missing ? `select='lt(t,${at})+gte(t,${at + missing})',setpts=N/${v.fps}/TB,` : "";
      sh(`ffmpeg -v error -y -i ${v.file} -vf "${sel}scale=640:-2" -r ${v.fps} -c:v libx264 -preset veryfast -b:v 900k -maxrate 1200k -bufsize 2400k ${tmp}`);
      const r = test(tmp, v.fps, key, T0);
      log({ clip, near, at: +at.toFixed(2), missing: +missing.toFixed(2), ...brief(r) }); rm(v.file, tmp);
    }
  },
  /* Honest videos: must never be called changed. Includes a car in changing daylight. */
  honest() {
    for (const clip of ["woman", "man", "both", "womanslow", "manslow", "driver"]) for (let k = 0; k < 6; k++) {
      seed = 40000 + k * 613 + clip.length * 37; const near = [0.1, 0.18, 0.28][k % 3], key = D.makeKey(code()), T0 = when();
      const v = film({ clip, seconds: 30, startMs: T0, key, near, chain: k < 3 ? "phone" : "chat", from: between(2, clip === "driver" ? 160 : clip.endsWith("slow") ? 95 : 50), seed: 500 + k }), r = test(v.file, v.fps, key, T0);
      log({ clip, near, person: r.person, ...brief(r) }); rm(v.file);
    }
  },
  /* Put in a piece filmed without the lamp. */
  insert() {
    for (let k = 0; k < 16; k++) {
      seed = 300 + k * 57; const clip = pick(["woman", "man", "driver"]), near = pick([0.12, 0.25]), key = D.makeKey(code()), T0 = when(), len = between(3, 8), at = between(8, 14);
      const a = film({ clip, seconds: 26, startMs: T0, key, near, chain: "phone", from: between(3, 20), seed: k + 1 }), b = film({ clip, seconds: 9, startMs: T0, key: null, near, chain: "phone", from: between(30, 45), seed: k + 9 }), tmp = a.file + ".ins.mp4";
      sh(`ffmpeg -v error -y -i ${a.file} -i ${b.file} -filter_complex "[0]split[x][y];[x]trim=0:${at},setpts=PTS-STARTPTS[p];[1]trim=0:${len},setpts=PTS-STARTPTS[q];[y]trim=start=${at},setpts=PTS-STARTPTS[r];[p][q][r]concat=n=3,scale=640:-2" -r ${a.fps} -c:v libx264 -preset veryfast -b:v 900k -maxrate 1200k -bufsize 2400k ${tmp}`);
      const r = test(tmp, a.fps, key, T0); log({ clip, near, at: +at.toFixed(1), len: +len.toFixed(1), ...brief(r) }); rm(a.file, b.file, tmp);
    }
  },
  /* A deepfaked face that keeps none, some or all of the lamp's light. It moves with the real head. */
  face() {
    for (const keep of [0, 0.2, 0.4, 0.6, 1]) for (const near of [0.1, 0.25]) for (const clip of ["woman", "man", "manslow"]) for (const chain of ["phone", "chat"]) for (let k = 0; k < 2; k++) {
      seed = 71 * k + near * 1000 + clip.length * 13 + keep * 99 + chain.length; const key = D.makeKey(code()), T0 = when(), o = { clip, seconds: 22, startMs: T0, key, near, chain, keep, from: between(3, clip === "manslow" ? 90 : 60), seed: k + 1 };
      const a = film(o), r0 = read(a.file, a.fps), from = T0 - Math.floor(rnd() * DAY), r = D.check(r0.frames, r0.gw, r0.gh, key, { from, to: from + DAY });
      dump({ keep, near, clip, chain }, r); log({ keep, near, clip, chain, faceSeen: +r0.faceSeen.toFixed(2), person: r.person, ...brief(r) }); rm(a.file);
    }
  },
  /* Slow it down or speed it up. */
  speed() {
    for (const s of [0.5, 0.75, 1.25, 1.5, 2, 0.9]) for (const clip of ["woman", "man"]) {
      seed = s * 1000 + clip.length; const key = D.makeKey(code()), T0 = when(), a = film({ clip, seconds: 40, startMs: T0, key, near: 0.2, chain: "phone", from: between(3, 15) }), tmp = a.file + ".sp.mp4";
      sh(`ffmpeg -v error -y -i ${a.file} -vf "setpts=PTS/${s},fps=30,scale=640:-2" -c:v libx264 -preset veryfast -b:v 900k ${tmp}`);
      const r = test(tmp, 30, key, T0, { speeds: [1, 0.5, 0.75, 1.25, 1.5, 2] }); log({ s, clip, ...brief(r) }); rm(a.file, tmp);
    }
  },
};
E[which]();
