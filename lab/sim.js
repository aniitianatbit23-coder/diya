/* Simulated filming: takes ordinary footage, shines the Diya lamp on it, films it with an imperfect
   camera, compresses it like a phone and a chat app would, and hands the result to the checker. */
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const D = require("../diya-core.js"), F = require("../face-finder.js");
const raw0 = fs.readFileSync(path.join(__dirname, "../facefinder.bin")), findFace = F.load(raw0.buffer.slice(raw0.byteOffset, raw0.byteOffset + raw0.length));

const FOOTAGE = process.env.FOOTAGE || "/tmp/footage/intel";
const TMP = process.env.SIMTMP || "/tmp/sim";
const RELIGHT = process.env.RELIGHT || "/tmp/relight3";
const CLIPS = {
  // name: file, frames per second to film at, how much to speed the original up, where the person is
  woman: { file: "head-pose-face-detection-female.mp4", fps: 30, fast: 2.5, at: [0.5, 0.62, 0.3, 0.5] },
  man: { file: "head-pose-face-detection-male.mp4", fps: 30, fast: 2.5, at: [0.5, 0.62, 0.3, 0.5] },
  both: { file: "head-pose-face-detection-female-and-male.mp4", fps: 30, fast: 2.5, at: [0.5, 0.62, 0.48, 0.5] },
  womanslow: { file: "head-pose-face-detection-female.mp4", fps: 12, fast: 1, at: [0.5, 0.62, 0.3, 0.5] },
  manslow: { file: "head-pose-face-detection-male.mp4", fps: 12, fast: 1, at: [0.5, 0.62, 0.3, 0.5] },
  driver: { file: "driver-action-recognition.mp4", fps: 30, fast: 1, at: [0.35, 0.6, 0.35, 0.6] },
  classroom: { file: "classroom.mp4", fps: 30, fast: 1, at: [0.5, 0.6, 0.6, 0.6] },
};
const sh = (cmd) => execSync(cmd, { shell: "/bin/bash", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] });

/** Where the lamp's light falls: strongest on the person, weak on the wall behind. */
function litMap(W, H, at, near, far) {
  const m = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (x / W - at[0]) / at[2], dy = (y / H - at[1]) / at[3], r = Math.sqrt(dx * dx + dy * dy);
    const s = 1 / (1 + Math.exp((r - 1) * 9));
    m[y * W + x] = far + (near - far) * s;
  }
  return m;
}

const CHAINS = {
  phone: ["-c:v libx264 -preset veryfast -crf 20"],
  chat: ["-c:v libx264 -preset veryfast -crf 20", "-vf scale=640:-2 -c:v libx264 -preset veryfast -b:v 900k -maxrate 1200k -bufsize 2400k"],
  worst: ["-c:v libx264 -preset veryfast -crf 23", "-vf scale=480:-2 -c:v libx264 -preset veryfast -b:v 400k -maxrate 550k -bufsize 1100k"],
};

let serial = 0;
/** Films a clip under the lamp. Returns the path of the finished video. */
function film(o) {
  const clip = CLIPS[o.clip], id = `${process.pid}_${serial++}`, W = 768, H = 432;
  const fps = clip.fps, dur = o.seconds, frames = Math.round(dur * fps), T0 = o.startMs;
  const st = D.STRENGTH[o.strength || "normal"], avg = D.lampLinear(0, st);
  const lamp = new Float32Array(frames * 3), expo = Math.min(33, 700 / fps);
  for (let k = 0; k < frames; k++) for (let e = 0; e < 5; e++) {
    const v = o.key ? D.lampValue(o.key, T0 + (k * 1000) / fps - (expo * e) / 5) : 0, l = D.lampLinear(v, st);
    for (let c = 0; c < 3; c++) lamp[k * 3 + c] += l[c] / avg[c] / 5;
  }
  const a = `${TMP}/${id}`;
  fs.writeFileSync(a + ".lamp", Buffer.from(lamp.buffer));
  fs.writeFileSync(a + ".lit", Buffer.from(litMap(W, H, clip.at, o.near, o.far ?? o.near * 0.2).buffer));
  let face = "";
  if (o.keep !== undefined) { // follow the real face so the "deepfake" moves with it
    const w = 200, h = Math.round((200 * H) / W), g = sh(`ffmpeg -v error -ss ${o.from || 5} -t ${dur * clip.fast + 1} -i ${FOOTAGE}/${clip.file} -vf "setpts=(PTS-STARTPTS)/${clip.fast},fps=6,scale=${w}:${h},format=gray" -f rawvideo -`), th = [];
    for (let k = 0; (k + 1) * w * h <= g.length; k++) th.push({ t: k / 6, gray: g.subarray(k * w * h, (k + 1) * w * h) });
    const tr = F.follow(findFace, th, w, h), f = new Float32Array(frames * 4);
    for (let k = 0; k < frames; k++) { const b = tr.box(k / fps); if (b) f.set([b.x * W, b.y * H, b.size * H * 0.5, b.size * H * 0.62], k * 4); }
    fs.writeFileSync(a + ".face", Buffer.from(f.buffer)); face = ` ${a}.face ${o.keep}`; o.faceFound = tr.found / tr.of;
  }
  const chain = CHAINS[o.chain || "phone"];
  let out = `${a}_0.mp4`;
  sh(`ffmpeg -v error -ss ${o.from || 5} -t ${dur * clip.fast + 1} -i ${FOOTAGE}/${clip.file} -vf "setpts=(PTS-STARTPTS)/${clip.fast},fps=${fps},scale=${W}:${H}" -frames:v ${frames} -f rawvideo -pix_fmt rgb24 - | ${RELIGHT} ${W} ${H} ${a}.lamp ${a}.lit ${o.noise ?? 2.5} ${o.denoise ?? 0.4} ${o.awb ?? 0.5} ${o.seed || 1}${face} | ffmpeg -v error -y -f rawvideo -pix_fmt rgb24 -s ${W}x${H} -r ${fps} -i - ${chain[0]} -pix_fmt yuv420p ${out}`);
  for (let i = 1; i < chain.length; i++) { const nx = `${a}_${i}.mp4`; sh(`ffmpeg -v error -y -i ${out} ${chain[i]} -pix_fmt yuv420p ${nx}`); fs.unlinkSync(out); out = nx; }
  for (const x of [".lamp", ".lit", ".face"]) fs.rmSync(a + x, { force: true });
  return { file: out, fps };
}

/** Small grey picture for the face finder. */
function small(px, W, H, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (Math.floor(((y + 0.5) * H) / h) * W + Math.floor(((x + 0.5) * W) / w)) * 3; out[y * w + x] = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8; }
  return out;
}

/** Reads a video the way the page does: small frames, average colour of each area. */
function read(file, fps) {
  const W = 320, H = 180, raw = sh(`ffmpeg -v error -i ${file} -vf scale=${W}:${H}:flags=area -f rawvideo -pix_fmt rgb24 -`);
  const size = W * H * 3, [gw, gh] = D.gridFor(W, H), frames = [];
  const tw = 200, th = 112, thumbs = [], every = Math.max(1, Math.round(fps / 5));
  for (let k = 0; (k + 1) * size <= raw.length; k++) {
    const px = raw.subarray(k * size, (k + 1) * size); frames.push({ t: k / fps, rgb: D.gridMeans(px, W, H, gw, gh, 3) });
    if (k % every === 0) thumbs.push({ t: k / fps, gray: small(px, W, H, tw, th) });
  }
  const tr = F.follow(findFace, thumbs, tw, th);
  return { frames: D.addFace(frames, gw, gh, tr.box, W / H) || frames, gw, gh, faceSeen: tr.found / tr.of };
}
module.exports = { D, F, findFace, CLIPS, film, read, litMap, sh, TMP, FOOTAGE };
