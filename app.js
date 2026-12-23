/* The page: lamp, camera, video reading, results. All the maths is in diya-core.js. */
(() => {
  "use strict";
  const D = window.Diya, F = window.DiyaFace, $ = (id) => document.getElementById(id);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const zero = Date.now() - performance.now(), clock = () => zero + performance.now(); // one steady clock for lamp and camera
  const DAY = 86400e3, TEST_SECONDS = 30, MAX_SECONDS = 90;
  const save = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } } };
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

  /* ---------- Lamp code ---------- */
  let code = save.get("diya.code") || D.newLampCode(crypto.getRandomValues(new Uint8Array(40)));
  let key = D.makeKey(code);
  const showCode = () => { $("code").textContent = code; $("codeIn").value = code; save.set("diya.code", code); };
  showCode();
  $("copyCode").onclick = async () => { try { await navigator.clipboard.writeText(code); $("copyCode").textContent = "Copied"; } catch { $("copyCode").textContent = "Select and copy it"; } setTimeout(() => ($("copyCode").textContent = "Copy"), 1800); };
  let sure = 0;
  $("newCode").onclick = () => {
    if (Date.now() - sure > 6000) { sure = Date.now(); $("newCode").textContent = "Press again to replace it"; $("codeNote").textContent = `Videos filmed under ${code} will still need that old code. Write it down first.`; setTimeout(() => ($("newCode").textContent = "Make a new one"), 6000); return; }
    sure = 0; code = D.newLampCode(crypto.getRandomValues(new Uint8Array(40))); key = D.makeKey(code); showCode(); $("newCode").textContent = "Make a new one"; $("codeNote").textContent = "New code saved on this device. Keep it secret and write it down.";
  };
  const strength = () => D.STRENGTH[$("strength").value];
  if (save.get("diya.strength")) $("strength").value = save.get("diya.strength");
  $("strength").onchange = () => save.set("diya.strength", $("strength").value);

  /* ---------- Picture at the top ---------- */
  const DEMO = [1, -1, -1, 1, 1, -1, 1, -1, -1, 1, -1, 1, 1, 1, -1, -1, 1, -1, 1, 1, -1, -1, 1, -1], HOLD = 0.45, GAP = [10, 15];
  const scene = { kind: "real", at: 0, last: 0, on: true, ctx: $("scene").getContext("2d") };
  const block = (v, i, kind) => `<i class="${kind || (v > 0 ? "b" : "")}" data-i="${i}"></i>`;
  function sceneRows() {
    const k = scene.kind, inGap = (i) => k === "cut" && i >= GAP[0] && i < GAP[1];
    $("rowLamp").innerHTML = DEMO.map((v, i) => block(v, i)).join("");
    $("rowA").innerHTML = DEMO.map((v, i) => block(v, i, inGap(i) ? "x" : "")).join("");
    $("rowB").innerHTML = DEMO.map((v, i) => block(v, i, "n")).join("");
    $("rowB").hidden = $("rowBName").hidden = k !== "face"; $("rowAName").textContent = k === "face" ? "Body shows" : "Video shows";
    $("sceneSays").textContent = { real: "Every step matches. This video is real.", cut: "Steps are missing. Someone cut a piece out here.", face: "The body carries the light, but the face does not. The face was changed." }[k];
    $("sceneTag").textContent = k === "face" ? "Face pasted in from another video" : "Light shown much stronger than real";
    document.querySelectorAll("[data-case]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.case === k));
  }
  function drawHero(now) {
    if (scene.on) {
      const dt = Math.min(0.1, (now - scene.last) / 1000 || 0); scene.at += calm ? 0 : dt;
      const list = DEMO.map((_, i) => i).filter((i) => !(scene.kind === "cut" && i >= GAP[0] && i < GAP[1]));
      const u = scene.at / HOLD, j = Math.floor(u) % list.length, i = list[j], p = u - Math.floor(u);
      const prev = DEMO[list[(j + list.length - 1) % list.length]], e = Math.min(1, p / 0.35), v = calm ? 1 : prev + (DEMO[i] - prev) * e * e * (3 - 2 * e);
      const m = (a) => [1 - 0.05 * a * v, 1 - 0.02 * a * v, 1 + 0.5 * a * v], c = scene.ctx;
      const t = i * HOLD + p * HOLD + Math.floor(u / list.length) * DEMO.length * HOLD;
      c.setTransform(1, 0, 0, 1, 0, 0); c.save(); c.translate(0, 0);
      window.DiyaScene.drawScene(c, 432, 600, t, { wall: m(0.22), body: m(1), face: scene.kind === "face" ? [1, 1, 1] : m(1) }, scene.kind === "face"); c.restore();
      $("sceneTime").textContent = mmss(i * HOLD);
      if (scene.mark !== i) { scene.mark = i; document.querySelectorAll("#proof .steps i").forEach((n) => n.classList.toggle("on", +n.dataset.i === i)); }
    }
    scene.last = now; if (!calm) requestAnimationFrame(drawHero);
  }
  document.querySelectorAll("[data-case]").forEach((b) => (b.onclick = () => { scene.kind = b.dataset.case; scene.at = scene.kind === "cut" ? HOLD * 7 : 0; scene.mark = -1; sceneRows(); if (calm) drawHero(0); }));
  sceneRows(); requestAnimationFrame(drawHero);
  const eye = new IntersectionObserver((e) => (scene.on = e.some((x) => x.isIntersecting) || calm)); eye.observe($("scene"));

  /* ---------- Heavy maths runs in a background worker ---------- */
  const jobs = new Map(); let nextJob = 1, worker = null;
  /** One request. kinds: track (find the face), live (quick look while filming), check (the full check). */
  function answer(Diya, Face, mem, d, post) {
    if (d.kind === "track") {
      if (!mem.find && d.data) { const raw = atob(d.data), u = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i); mem.find = Face.load(u.buffer); }
      if (!mem.find || !d.thumbs.length) return null;
      const tr = Face.follow(mem.find, d.thumbs, d.tw, d.th); return tr.box(0) ? d.thumbs.map((x) => Object.assign({ t: x.t }, tr.box(x.t))) : null;
    }
    let k = mem.keys.get(d.code); if (!k) mem.keys.set(d.code, (k = Diya.makeKey(d.code)));
    if (d.kind === "live") return Diya.quickLook(d.frames, d.gw, d.gh, k, d.startMs, d.strength);
    let frames = d.frames;
    if (d.boxes) {
      const B = d.boxes; let i = 0;
      const box = (t) => { while (i > 0 && B[i].t > t) i--; while (i < B.length - 2 && B[i + 1].t <= t) i++; const p = B[i], q = B[Math.min(B.length - 1, i + 1)], u = q.t > p.t ? Math.min(1, Math.max(0, (t - p.t) / (q.t - p.t))) : 0; return { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, size: p.size }; };
      frames = Diya.addFace(frames, d.gw, d.gh, box, d.shape) || frames;
    }
    const r = Diya.check(frames, d.gw, d.gh, k, d.range, Object.assign({}, d.opts, { onProgress: post }));
    if (r.measured) { const m = r.measured, n = d.gw * d.gh, a = new Float32Array(n * m.n); for (let i = 0; i < n; i++) a.set(m.area[i], i * m.n); r.area = a; r.n = m.n; delete r.measured; }
    return r;
  }
  try {
    const src = `const Diya=(${D.source})(),Face=(${F.source})(),mem={keys:new Map()},answer=${answer.toString()};onmessage=(e)=>{const d=e.data;try{postMessage({id:d.id,r:answer(Diya,Face,mem,d,(p)=>postMessage({id:d.id,p}))})}catch(x){postMessage({id:d.id,error:String(x)})}}`;
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
    worker.onmessage = (e) => { const j = jobs.get(e.data.id); if (!j) return; if ("p" in e.data) return j.onProgress && j.onProgress(e.data.p); jobs.delete(e.data.id); if (e.data.error) j.no(new Error(e.data.error)); else j.ok(e.data.r); };
    worker.onerror = () => { worker = null; for (const j of jobs.values()) j.no(new Error("worker")); jobs.clear(); };
  } catch { worker = null; }
  const mainMem = { keys: new Map() };
  function ask(d, onProgress) {
    if (!worker) return wait(30).then(() => answer(D, F, mainMem, d, null));
    return new Promise((ok, no) => { const id = nextJob++; jobs.set(id, { ok, no, onProgress }); worker.postMessage(Object.assign({ id }, d)); });
  }

  /* ---------- Collecting frames ---------- */
  class Clip {
    constructor(w, h) {
      const k = 400 / Math.max(w, h); this.w = Math.round(w * k); this.h = Math.round(h * k); [this.gw, this.gh] = D.gridFor(w, h);
      this.frames = []; this.pics = []; this.thumbs = []; this.boxes = null; this.tw = Math.floor(this.w / 2); this.th = Math.floor(this.h / 2); this.canvas = document.createElement("canvas"); this.canvas.width = this.w; this.canvas.height = this.h; this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    }
    add(source, t) {
      const last = this.frames[this.frames.length - 1]; if (last && t <= last.t) return;
      this.ctx.drawImage(source, 0, 0, this.w, this.h);
      const px = this.ctx.getImageData(0, 0, this.w, this.h).data, W = this.w;
      this.frames.push({ t, rgb: D.gridMeans(px, this.w, this.h, this.gw, this.gh, 4) });
      const s = this.thumbs[this.thumbs.length - 1], p = this.pics[this.pics.length - 1];
      if (!s || t - s.t >= 0.2) { // small grey picture, 5 a second, for finding the face
        const g = new Uint8Array(this.tw * this.th);
        for (let y = 0; y < this.th; y++) for (let x = 0; x < this.tw; x++) { const i = (y * 2 * W + x * 2) * 4, j = i + W * 4 + 4; g[y * this.tw + x] = ((px[i] + px[j]) * 77 + (px[i + 1] + px[j + 1]) * 150 + (px[i + 2] + px[j + 2]) * 29) >> 9; }
        this.thumbs.push({ t, gray: g });
      }
      if (!p || t - p.t >= 1 / 13) { const img = { blob: null }; this.pics.push({ t, img }); this.canvas.toBlob((b) => (img.blob = b), "image/jpeg", 0.8); }
    }
    get seconds() { const f = this.frames; return f.length ? f[f.length - 1].t - f[0].t : 0; }
  }
  const eachFrame = (v, fn) => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(fn) : requestAnimationFrame((n) => fn(n, null)));

  /* ---------- The lamp ---------- */
  const lamp = { on: false };
  async function lampOn() {
    lamp.on = true; $("lamp").hidden = false; document.body.style.overflow = "hidden"; $("lampOff").focus({ preventScroll: true });
    try { await document.documentElement.requestFullscreen(); } catch { /* not allowed here */ }
    try { lamp.awake = await navigator.wakeLock.request("screen"); } catch { /* not allowed here */ }
  }
  function lampLoop() {
    if (!lamp.on) return;
    const now = clock(), c = D.lampRGB(D.lampValue(key, now), strength()).join(" ");
    if (c !== lamp.colour) $("lamp").style.backgroundColor = `rgb(${(lamp.colour = c)})`;
    if (lamp.tick) lamp.tick(now);
    requestAnimationFrame(lampLoop);
  }
  function lampOff() {
    lamp.on = false; lamp.tick = null; $("lamp").hidden = true; document.body.style.overflow = "";
    if (lamp.stream) lamp.stream.getTracks().forEach((t) => t.stop()); lamp.stream = null; $("cam").srcObject = null;
    if (lamp.awake) lamp.awake.release().catch(() => {}); lamp.awake = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  $("lampOff").onclick = () => { lamp.stopped = true; lampOff(); };
  addEventListener("keydown", (e) => { if (e.key === "Escape" && lamp.on) { lamp.stopped = true; lampOff(); } });
  $("lampOnly").onclick = () => {
    $("eye").hidden = $("meter").hidden = true; $("lampSays").textContent = "The lamp is on. Film now.";
    $("lampSmall").textContent = "Film your face for 30 seconds or more, close to this screen. Diya should later read back the time shown here.";
    lamp.tick = (now) => { const s = new Date(now).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true }).replace(/ [ap]m/i, ""); if (s !== lamp.shown) $("lampBig").textContent = lamp.shown = s; };
    lampOn(); lampLoop();
  };

  /* ---------- 20-second test on yourself ---------- */
  const NO_CAMERA = "The camera cannot be used in this window. Open this page in Chrome, or use “Film with another phone”.";
  const tryNote = (t) => { $("tryNote").hidden = !t; $("tryNote").textContent = t || ""; };
  try { if (Date.now() - (+sessionStorage.getItem("diya.asked") || 0) < 45000) tryNote("If you just allowed the camera, press Start again."); } catch { /* no storage */ }
  let recorded = null;
  $("start").onclick = async () => {
    tryNote("");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return tryNote(NO_CAMERA);
    try { sessionStorage.setItem("diya.asked", Date.now()); } catch { /* no storage */ }
    $("start").disabled = true; let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false }); }
    catch (e) { tryNote(e.name === "NotFoundError" ? "No camera was found on this device. Use “Film with another phone”." : e.name === "NotReadableError" ? "Another app is using the camera. Close it and try again." : NO_CAMERA); return; }
    finally { $("start").disabled = false; }
    try { sessionStorage.removeItem("diya.asked"); } catch { /* no storage */ }
    lamp.stream = stream; lamp.stopped = false; lamp.tick = null;
    const v = $("cam"); v.srcObject = stream; await v.play().catch(() => {});
    $("eye").hidden = false; $("meter").hidden = true; $("lampSays").textContent = "Get ready"; $("lampSmall").textContent = "Come close and look here. Talk and move normally."; $("lampBig").textContent = "3";
    await lampOn(); lampLoop();
    for (const n of [3, 2, 1]) { $("lampBig").textContent = n; await wait(900); if (lamp.stopped) return; }
    // film
    const clip = new Clip(v.videoWidth || 640, v.videoHeight || 480), start = clock(); let film = null, busy = false, lastLook = 0; const chunks = [];
    try {
      const type = ["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
      film = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 }); film.ondataavailable = (e) => e.data.size && chunks.push(e.data); film.start(1000);
    } catch { film = null; }
    $("meter").hidden = false; $("lampSays").textContent = "Looking for the light on you…";
    await new Promise((done) => {
      const step = (now, meta) => {
        if (!lamp.on) return done();
        const at = zero + ((meta && meta.captureTime) || now), t = (at - start) / 1000;
        if (t >= 0) clip.add(v, t);
        $("lampBig").textContent = Math.max(0, Math.ceil(TEST_SECONDS - t));
        if (t >= TEST_SECONDS) return done();
        if (t > 5 && t - lastLook > 1.5 && !busy) {
          busy = true; lastLook = t;
          ask({ kind: "live", frames: clip.frames.slice(), gw: clip.gw, gh: clip.gh, code, startMs: start + clip.frames[0].t * 1000, strength: strength() }).then((r) => {
            busy = false; const good = Math.min(1, Math.max(0, (r.z - 2) / 6)); $("meter").firstElementChild.style.width = `${good * 100}%`;
            $("lampSays").textContent = r.z > 6 ? "Found the light on you" : r.z > 4 ? "I can see it. Stay close." : t > 9 ? "Very faint. Come closer or dim the room." : "Looking for the light on you…";
          }, () => (busy = false));
        }
        eachFrame(v, step);
      };
      eachFrame(v, step);
    });
    if (film && film.state !== "inactive") await new Promise((ok) => { film.onstop = ok; film.stop(); });
    const stopped = lamp.stopped; lampOff();
    if (stopped && clip.seconds < 15) return tryNote("Stopped early. The test needs about 20 seconds.");
    recorded = chunks.length ? new Blob(chunks, { type: chunks[0].type || "video/webm" }) : null;
    let film2 = clip;
    if (recorded && clip.frames.length < 12 * clip.seconds) { // too few live pictures: read them from the recording instead
      const url = URL.createObjectURL(recorded); open(); progress("Reading the recording…", 0);
      try { film2 = await readVideo(url); } catch { film2 = clip; } URL.revokeObjectURL(url);
    }
    await judge(film2, { code, kind: "try", range: { from: clock() - DAY, to: clock() } });
  };

  /* ---------- Checking a file ---------- */
  let file = null;
  const pick = (f) => { file = f || null; $("fileName").textContent = f ? f.name : "Choose or drop a video"; $("checkBtn").disabled = !f; $("fileNote").hidden = true; };
  $("file").onchange = () => pick($("file").files[0]);
  $("drop").ondragover = (e) => { e.preventDefault(); $("drop").classList.add("over"); }; $("drop").ondragleave = () => $("drop").classList.remove("over");
  $("drop").ondrop = (e) => { e.preventDefault(); $("drop").classList.remove("over"); if (e.dataTransfer.files[0]) pick(e.dataTransfer.files[0]); };
  const fileNote = (t) => { $("fileNote").hidden = false; $("fileNote").textContent = t; };

  /** Browsers show fewer pictures when a window is hidden or busy. Diya needs at least 12 a second. */
  const enough = (clip, seconds) => clip.seconds > 0.9 * seconds - 0.5 && clip.frames.length >= 12 * clip.seconds;
  /** Slow but sure: jumps to every moment of the video and waits for its picture. */
  async function stepThrough(v, end) {
    v.pause(); const clip = new Clip(v.videoWidth, v.videoHeight), big = $("replay"); size(clip);
    for (let t = 0.01; t < end - 0.03; t += 1 / 16) {
      await new Promise((ok) => { const late = setTimeout(ok, 1500); v.onseeked = () => { clearTimeout(late); ok(); }; v.currentTime = t; });
      clip.add(v, v.currentTime); big.getContext("2d").drawImage(clip.canvas, 0, 0, big.width, big.height); progress("Reading the video slowly and carefully…", t / end);
    }
    v.onseeked = null; return clip;
  }

  async function readVideo(url) {
    const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    v.style.cssText = "position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none"; document.body.append(v);
    try {
      await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error("format")); setTimeout(() => no(new Error("slow")), 25000); });
      if (!isFinite(v.duration)) { v.currentTime = 1e7; await Promise.race([new Promise((ok) => (v.ondurationchange = () => isFinite(v.duration) && ok())), wait(3000)]); v.currentTime = 0; await wait(150); } // recordings straight from the camera
      const len = isFinite(v.duration) ? v.duration : MAX_SECONDS, end = Math.min(len, MAX_SECONDS), clip = new Clip(v.videoWidth, v.videoHeight), big = $("replay");
      size(clip); let alive = performance.now(), over = false;
      await new Promise((done, no) => {
        const step = (now, meta) => {
          if (over) return; alive = performance.now(); const t = meta ? meta.mediaTime : v.currentTime; clip.add(v, t);
          big.getContext("2d").drawImage(clip.canvas, 0, 0, big.width, big.height); progress("Reading the video…", t / end);
          if (t >= end - 0.02 || v.ended) return done(); eachFrame(v, step);
        };
        const dog = setInterval(() => { if (performance.now() - alive > 6000 || (v.currentTime > 4 && clip.frames.length < 5 * v.currentTime)) { clearInterval(dog); done(); } }, 1000);
        v.onended = () => { clearInterval(dog); done(); }; v.playbackRate = 2; eachFrame(v, step); v.play().catch(no);
      });
      over = true; const good = enough(clip, end) ? clip : await stepThrough(v, end);
      good.partOf = len > MAX_SECONDS + 1 ? len : 0; return good;
    } finally { v.pause(); v.remove(); v.removeAttribute("src"); v.load(); }
  }
  async function checkUrl(url, ctx, note) {
    open(); progress("Opening the video…", 0);
    try { const clip = await readVideo(url); await judge(clip, ctx); }
    catch (e) { $("result").hidden = true; note(e.message === "format" ? "This browser cannot read this video. Try another browser, or set your camera to H.264 (“most compatible”) and film again." : "The video could not be read. Keep this tab open and in front while it plays, then try again."); }
  }
  $("checkBtn").onclick = async () => {
    if (!file) return; if (D.cleanCode($("codeIn").value).length < 6) return fileNote("Type the lamp code this video was filmed with.");
    recorded = null; const url = URL.createObjectURL(file), days = +$("range").value; $("checkBtn").disabled = true;
    await checkUrl(url, { code: $("codeIn").value, kind: "file", range: { from: clock() - days * DAY, to: clock() + 60e3 } }, fileNote); URL.revokeObjectURL(url); $("checkBtn").disabled = false;
  };
  const EXAMPLE = { code: "DEMO-DIYA-2026", day: Date.UTC(2026, 11, 21, 18, 30) }; // 22 December 2026, midnight to midnight in India
  $("exampleTop").onclick = async () => {
    $("exampleTop").disabled = true; recorded = null;
    try { const r = await fetch("example.mp4"); if (!r.ok) throw 0; const url = URL.createObjectURL(await r.blob()); await checkUrl(url, { code: EXAMPLE.code, kind: "example", range: { from: EXAMPLE.day, to: EXAMPLE.day + DAY } }, (t) => alertBox(t)); URL.revokeObjectURL(url); }
    catch { alertBox("The example needs the online version of this page."); }
    $("exampleTop").disabled = false;
  };
  const alertBox = (t) => { $("exampleTop").textContent = t; setTimeout(() => ($("exampleTop").textContent = "Check the example"), 6000); };

  /* ---------- Results ---------- */
  const view = { clip: null, res: null, mode: "light", t: 0, pics: [], cache: [], swap: null, clock: 0, pink: new Set() };
  const progress = (text, p) => { $("busy").hidden = false; $("busyText").textContent = text; $("busyBar").value = p || 0; };
  function size(clip) { const c = $("replay"), k = 560 / Math.max(clip.w, clip.h); c.width = Math.round(clip.w * k); c.height = Math.round(clip.h * k); }
  function open() { $("result").hidden = false; view.res = null; for (const id of ["verdict", "when", "why", "facts", "foolNote"]) $(id).textContent = ""; $("fool").hidden = $("strip").hidden = $("facts").hidden = $("probe").hidden = $("soundNote").hidden = document.querySelector(".see").hidden = true; $("result").scrollIntoView({ block: "start" }); }

  async function judge(clip, ctx, trick) {
    if (!trick) {
      open(); size(clip); view.original = clip; view.ctx = ctx; progress("Finding the face…", 0);
      clip.boxes = await ask({ kind: "track", thumbs: clip.thumbs, tw: clip.tw, th: clip.th, data: window.DIYA_FACE_DATA || "" }).catch(() => null); clip.thumbs = [];
    }
    const c = trick ? trick.clip : clip, days = Math.round((ctx.range.to - ctx.range.from) / DAY);
    const places = Math.round((ctx.range.to - ctx.range.from) / D.STEP_MS).toLocaleString("en-IN");
    const words = `Trying all ${places} moments of ${days > 1 ? `the last ${days} days` : "one whole day"}…`; progress(words, 0);
    let res;
    try { res = await ask({ kind: "check", frames: c.frames, boxes: c.boxes, shape: c.w / c.h, gw: c.gw, gh: c.gh, code: (trick && trick.code) || ctx.code, range: ctx.range, opts: { strength: ctx.kind === "try" ? strength() : D.STRENGTH.normal, speeds: ctx.kind === "try" && !(trick && trick.speed) ? [1] : [1, 0.5, 0.75, 1.25, 1.5, 2] } }, (p) => progress(words, p)); }
    catch { $("busy").hidden = true; $("verdict").textContent = "Something went wrong while checking"; $("why").textContent = "Reload the page and try again."; return; }
    if (!trick) view.first = res;
    show(c, res, places, trick);
  }
  function show(clip, res, places, trick) {
    Object.assign(view, { clip, res, pics: clip.pics, swap: trick && trick.swap, t: 0, places });
    report(res, view.ctx, trick); paintMap(); $("busy").hidden = true;
  }

  const oddsWords = (p) => (p < 1e-12 ? "under 1 in a trillion" : p < 1e-9 ? "under 1 in a billion" : "under 1 in a million");
  const dateWords = (ms) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
  function report(r, ctx, trick) {
    const v = $("verdict"), why = [], signed = ["real", "area", "face", "changed"].includes(r.verdict); v.className = "";
    const say = (t, cls) => { v.textContent = t; v.className = cls || ""; };
    $("when").textContent = signed ? `Filmed ${dateWords(r.filmedAt)}` : "";
    const who = r.person, faceOk = who && who.face === "lit";
    if (r.verdict === "real") {
      say(faceOk ? "Real. No cuts, no changed face." : who && who.face === "weak" ? "Real light, but look at the face" : "Real light, and no cuts", who && who.face === "weak" ? "" : "good");
      why.push(`Diya was not told this time. It tried all ${view.places} moments, and the flicker in this video fits only this one.`);
      if (!who) why.push("It could not follow a face here, so it checked the timeline and the picture, not the face.");
      else if (who.face === "weak") why.push("The face carries less light than the body. That happens when the lamp sits low, or when a face was partly changed. Look closely.");
      else if (!faceOk) why.push("It could not tell for sure whether the light is on the face. Film closer to the lamp for a clear answer.");
    }
    if (r.verdict === "face") { say("The face was changed", "bad"); why.push("The body carries the lamp's light, but the face does not. That is what a pasted or AI-made face looks like."); }
    if (r.verdict === "area") { say("Real light, but check the pink area", "bad"); why.push("Everything around the pink area carries the lamp's light, but the pink area does not. Something may have been pasted there. A dark or fast-moving object can sometimes cause it too."); }
    if (r.verdict === "changed") {
      say("This video was changed", "bad");
      for (const c of r.cuts) why.push(c.missing > 0 ? `${c.missing.toFixed(1)} seconds are missing at ${mmss(c.at)}.` : `At ${mmss(c.at)} the video jumps back ${Math.abs(c.missing).toFixed(1)} seconds.`);
      for (const p of r.parts) if (!p.signed && p.to - p.from > 2.5) why.push(`From ${mmss(p.from)} to ${mmss(p.to)} it does not carry your lamp's light, so that part came from somewhere else.`);
      if (r.speed !== 1) why.push(`It plays at ${r.speed} times its real speed.`);
      if (who && who.face === "missing") why.push("The face does not carry the light that the body carries.");
      else if (r.holes.length) why.push("The pink area does not carry the light its surroundings carry.");
    }
    if (r.verdict === "none") {
      say("No light from this lamp found");
      why.push(trick && trick.code ? "A different lamp code makes a completely different flicker, so nobody can pass off their lamp as yours." : ctx.kind === "try" ? "The lamp was too weak on you. Dim the room, turn the screen brightness to full, come closer, or choose “Strong”, and try again." : "Either it was not filmed under this lamp, the light was too weak, or the lamp code or date range is wrong. This does not prove the video is fake.");
    }
    if (r.verdict === "none" && !(trick && trick.code) && r.seconds < 19) why.push(`This clip is only ${Math.round(r.seconds)} seconds long. Diya usually needs 20 seconds or more to be sure.`);
    if (r.verdict === "short" && r.seconds > 15) { say("The browser skipped too much"); why.push("Too few pictures came through. Keep this window open and in front, close heavy apps, and try again."); }
    else if (r.verdict === "short") { say("Too short to check"); why.push("Diya usually needs 20 seconds or more to be sure. 30 is best."); }
    if (view.original.partOf && !trick) why.push(`Only the first ${MAX_SECONDS} seconds were checked.`);
    const box = $("why"); box.textContent = "";
    if (why.length === 1) box.append(Object.assign(document.createElement("p"), { textContent: why[0] }));
    else { const ul = document.createElement("ul"); why.forEach((t) => ul.append(Object.assign(document.createElement("li"), { textContent: t }))); box.append(ul); }
    $("facts").hidden = $("strip").hidden = !signed; $("facts").textContent = "";
    if (signed) {
      const st = r.steps; let ok = 0, all = 0; st.sent.forEach((s, i) => { if (s) { all++; if (Math.sign(st.seen[i]) === s) ok++; } });
      for (const [a, b] of [["Light steps that match", `${ok} of ${all}`], ["Chance that this is luck", oddsWords(r.luck)], ["Light that came from the lamp", `about ${Math.max(1, Math.round(r.light * 100))}%`], ...(who ? [["Lamp's light on the face", { lit: "Yes", missing: "No", weak: "Weak", unsure: "Not sure" }[who.face]]] : [])]) {
        const d = document.createElement("div"); d.append(Object.assign(document.createElement("dt"), { textContent: a }), Object.assign(document.createElement("dd"), { textContent: b })); $("facts").append(d);
      }
    }
    document.querySelector(".see").hidden = !signed; $("probe").hidden = !signed; $("probe").textContent = "Tap any spot on the picture to ask if the lamp's light is there.";
    $("soundNote").hidden = !signed;
    const canFool = trick || signed; $("fool").hidden = !canFool; $("foolNote").textContent = trick ? trick.note : "";
    document.querySelectorAll("[data-fool]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.fool === (trick ? trick.name : "none")));
    $("save").hidden = !(recorded && ctx.kind === "try");
  }

  /* ---------- Tricks to fool it ---------- */
  const copy = (c, frames, pics, boxes) => Object.assign(Object.create(Clip.prototype), { w: c.w, h: c.h, gw: c.gw, gh: c.gh, frames, pics, boxes });
  const at = (list, t) => { let lo = 0, hi = list.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (list[m].t <= t) lo = m; else hi = m - 1; } return lo; };
  function trickClip(name) {
    const c = view.original, len = c.seconds, t0 = c.frames[0].t, map = (l, fn) => l && l.map((x) => Object.assign({}, x, { t: fn(x.t) }));
    if (name === "cut") {
      const gone = len > 14 ? 4 : 2, a = t0 + len * 0.42, cut = (l) => l && map(l.filter((f) => f.t < a || f.t >= a + gone), (t) => (t < a ? t : t - gone));
      return { name, clip: copy(c, cut(c.frames), cut(c.pics), cut(c.boxes)), note: `I removed ${gone} seconds, starting at ${mmss(a - t0)}.` };
    }
    if (name === "speed") { const f = (l) => map(l, (t) => t0 + (t - t0) / 1.5); return { name, speed: true, clip: copy(c, f(c.frames), f(c.pics), f(c.boxes)), note: "I sped the clip up by 1.5 times." }; }
    if (name === "code") { const other = D.newLampCode(crypto.getRandomValues(new Uint8Array(40))); return { name, clip: c, code: other, note: `I checked the original clip with a different lamp code, ${other}.` }; }
    // paste the same person's face from another moment over the face, moving with the head
    const { gw, gh } = c, shape = c.w / c.h, boxes = c.boxes || [Object.assign({ t: t0 }, bestLit(c)), Object.assign({ t: t0 + len }, bestLit(c))], shift = len * 0.37;
    const later = (t) => t0 + ((t - t0 + shift) % len), box = (t) => boxes[at(boxes, t)];
    const frames = c.frames.map((f) => {
      const k = c.frames[at(c.frames, later(f.t))], b = box(f.t), o = box(k.t), rgb = Float32Array.from(f.rgb), rx = (0.52 * b.size) / shape, ry = 0.64 * b.size;
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        const u = (x + 0.5) / gw - b.x, v = (y + 0.5) / gh - b.y; if ((u / rx) ** 2 + (v / ry) ** 2 > 1) continue;
        const sx = Math.max(0, Math.min(gw - 1.001, (o.x + u) * gw - 0.5)), sy = Math.max(0, Math.min(gh - 1.001, (o.y + v) * gh - 0.5)), x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
        for (let q = 0; q < 3; q++) { const g = (X, Y) => k.rgb[(Math.min(gh - 1, Y) * gw + Math.min(gw - 1, X)) * 3 + q]; rgb[(y * gw + x) * 3 + q] = (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy; }
      }
      return { t: f.t, rgb };
    });
    return { name, clip: copy(c, frames, c.pics, c.boxes), swap: { boxes, later }, note: "I pasted the face from another moment of this clip over the face." };
  }
  /** No face found: guess the best-lit spot instead. */
  function bestLit(c) {
    const r = view.first, { gw, gh } = c; let x = 0, y = 0, w = 0; if (r.map) for (let i = 0; i < gw * gh; i++) if (r.map.z[i] > 6) { const k = r.map.depth[i] ** 2; x += ((i % gw) + 0.5) * k; y += (Math.floor(i / gw) + 0.5) * k; w += k; }
    return { x: w ? x / w / gw : 0.5, y: w ? Math.min(0.6, y / w / gh) : 0.45, size: 0.3 };
  }
  document.querySelectorAll("[data-fool]").forEach((b) => (b.onclick = async () => {
    const name = b.dataset.fool; if (!view.original || !$("busy").hidden) return;
    if (name === "none") return show(view.original, view.first, view.places, null);
    await judge(view.original, view.ctx, trickClip(name));
  }));
  $("save").onclick = async () => {
    if (!recorded) return; const name = `diya-${new Date().toISOString().slice(0, 10)}.${/mp4/.test(recorded.type) ? "mp4" : "webm"}`;
    try { const d = window.claude && window.claude.use ? await window.claude.use("downloads") : null; if (d) await d.save({ filename: name, data: recorded }); else { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(recorded), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); } $("foolNote").textContent = "Send it to yourself on WhatsApp, save it again, and check it above. The time should still be there."; }
    catch { $("foolNote").textContent = "The clip was not saved."; }
  };

  /* ---------- Replay with the light made visible ---------- */
  const mapCanvas = document.createElement("canvas"), small = document.createElement("canvas");
  function paintMap() {
    const r = view.res, c = view.clip; if (!r || !r.map) return;
    for (const k of [mapCanvas, small]) { k.width = c.gw; k.height = c.gh; }
    const img = new ImageData(c.gw, c.gh), pink = new Set(r.holes.flatMap((h) => h.cells)), cells = c.gw * c.gh; let top = 1e-6;
    for (let i = 0; i < cells; i++) if (r.map.z[i] > 4) top = Math.max(top, r.map.depth[i]);
    for (let i = 0; i < cells; i++) {
      const lit = r.map.z[i] > 3.5 ? Math.min(1, r.map.depth[i] / top) : 0, p = pink.has(i);
      img.data.set(p ? [255, 0, 110, 190] : [255, 196, 30, Math.round(40 * (lit > 0) + 150 * lit)], i * 4);
    }
    mapCanvas.getContext("2d").putImageData(img, 0, 0); view.pink = pink;
    let s = 0, k = 0; for (let i = 0; i < cells; i++) if (r.map.z[i] > 4) { s += r.map.depth[i]; k++; } view.scale = k ? s / k : 0.01;
  }
  document.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => { view.mode = b.dataset.view; document.querySelectorAll("[data-view]").forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
  function bitmap(pic) { // decoded pictures, kept while they are needed
    const m = pic && pic.img; if (!m || !m.blob) return null; m.used = ++view.clock; if (m.bmp) return m.bmp;
    if (!m.wait) { m.wait = true; createImageBitmap(m.blob).then((b) => { m.bmp = b; m.wait = false; view.cache.push(m); if (view.cache.length > 48) { view.cache.sort((p, q) => q.used - p.used); const old = view.cache.pop(); old.bmp.close(); old.bmp = null; } }, () => (m.wait = false)); }
    return null;
  }
  const canvas = $("replay"), g = canvas.getContext("2d");
  function drawFrame() {
    const p = view.pics, a = p[0].t, t = a + view.t, i = at(p, t), W = canvas.width, H = canvas.height, sw = view.swap, r = view.res, c = view.clip;
    for (let k = 1; k < 5; k++) bitmap(p[(i + k) % p.length]);
    const b = bitmap(p[i]), j = sw ? at(p, sw.later(p[i].t)) : 0, b2 = sw ? bitmap(p[j]) : null; if (sw) for (let k = 1; k < 4; k++) bitmap(p[(j + k) % p.length]);
    if (!b || (sw && !b2)) return;
    g.drawImage(b, 0, 0, W, H); const ring = (x, s) => { g.beginPath(); g.ellipse(x.x * W, x.y * H, 0.52 * s * H, 0.64 * s * H, 0, 0, 7); };
    if (sw) { const x = sw.boxes[at(sw.boxes, p[i].t)], y = sw.boxes[at(sw.boxes, p[j].t)]; g.save(); ring(x, x.size); g.clip(); g.drawImage(b2, (x.x - y.x) * W, (x.y - y.y) * H, W, H); g.restore(); }
    if (r.map && view.mode === "light") {
      g.imageSmoothingEnabled = true; g.drawImage(mapCanvas, 0, 0, W, H);
      if (c.boxes && r.person && r.person.face !== "unsure") { const x = c.boxes[at(c.boxes, p[i].t)], bad = r.person.face === "missing"; ring(x, x.size); g.lineWidth = 4; g.strokeStyle = bad ? "#ff1f7a" : r.person.face === "weak" ? "#ffffff" : "#ffd23c"; g.stroke(); if (bad) { g.fillStyle = "#ff1f7a55"; g.fill(); } }
    }
    if (r.area && view.mode === "hidden") {
      const n = r.n, k = Math.min(n - 1, Math.floor(view.t * r.speed * D.FS)), { gw, gh } = c, img = new ImageData(gw, gh), pink = view.pink;
      for (let q = 0; q < gw * gh; q++) { const v = r.map.z[q] > 3 || pink.has(q) ? r.area[q * n + k] / view.scale : 0; img.data.set(v > 0 ? [60, 100, 255, Math.min(190, v * 130)] : [255, 225, 40, Math.min(190, -v * 130)], q * 4); }
      small.getContext("2d").putImageData(img, 0, 0); g.drawImage(small, 0, 0, W, H);
    }
  }
  function replay(now) {
    requestAnimationFrame(replay);
    const dt = Math.min(0.1, (now - (view.last || now)) / 1000); view.last = now;
    if (!view.res || view.pics.length < 3 || !$("busy").hidden || document.hidden) return;
    const p = view.pics; view.t = (view.t + dt) % (p[p.length - 1].t - p[0].t); drawFrame(); if (view.res.steps) strip();
  }
  requestAnimationFrame(replay);

  function strip() {
    const c = $("strip"), dpr = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight; if (!W) return;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const x = c.getContext("2d"), s = view.res.steps, span = Math.min(8, Math.max(4, W / 70)), px = W / span, w = (D.STEP_MS / 1000 / view.res.speed) * px;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
    const typical = view.typical && view.typical.of === s ? view.typical.v : (() => { const a = s.seen.map(Math.abs).sort((p, q) => p - q), v = a[Math.floor(a.length / 2)] || 1; view.typical = { of: s, v }; return v; })();
    for (let i = 0; i < s.at.length; i++) {
      const left = W / 2 + (s.at[i] - view.t) * px; if (left < -w || left > W) continue;
      x.fillStyle = s.sent[i] > 0 ? "#4f74ff" : s.sent[i] < 0 ? "#ffe45c" : "#75607c"; x.fillRect(left + 1, 24, w - 2, 18);
      const v = s.seen[i] / typical; x.globalAlpha = s.sent[i] ? 0.35 + 0.65 * Math.min(1, Math.abs(v)) : 1;
      x.fillStyle = !s.sent[i] ? "#75607c" : v > 0 ? "#4f74ff" : "#ffe45c"; x.fillRect(left + 1, 66, w - 2, 18); x.globalAlpha = 1;
    }
    for (const q of view.res.cuts) { const left = W / 2 + (q.at - view.t) * px; if (left > -60 && left < W + 60) { x.fillStyle = "#ff6aa5"; x.fillRect(left - 2, 20, 4, 68); } }
    x.fillStyle = "#fff"; x.fillRect(W / 2 - 1, 20, 2, 68); x.font = "600 14px Mukta, sans-serif"; x.fillText("Lamp sent", 8, 16); x.fillText("Video shows", 8, 58);
  }
  canvas.onclick = (e) => {
    const r = view.res; if (!r || !r.map) return; const b = canvas.getBoundingClientRect(), { gw, gh } = view.clip;
    const cx = Math.floor(((e.clientX - b.left) / b.width) * gw), cy = Math.floor(((e.clientY - b.top) / b.height) * gh); let z = 0, n = 0;
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) if (x >= 0 && y >= 0 && x < gw && y < gh) { z += r.map.z[y * gw + x]; n++; }
    z /= n; $("probe").textContent = z > 4 ? "Yes. The lamp's light is on this spot." : z > 2.3 ? "Not sure. There is a faint trace of the light here." : "No. This spot does not carry the lamp's light.";
  };

  /* ---------- Test results ---------- */
  const LAB = window.DIYA_LAB || [];
  $("lab").innerHTML = LAB.map(([big, text, part]) => `<div><b>${big}</b><div class="bar" aria-hidden="true"><i style="width:${part}%"></i></div><p>${text}</p></div>`).join("");
})();
