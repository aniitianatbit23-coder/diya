/* An original cartoon speaker, drawn on a canvas and lit by a light we control.
   Used for the picture at the top of the page and for the example clip. */
(function (root) {
  "use strict";
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const enc = (x) => Math.max(0, Math.min(255, 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(Math.min(1, x), 1 / 2.4) - 0.055)));
  /** A colour as it looks under light m = [red, green, blue] (1 = neutral). */
  function under(hex, m) {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${enc(lin(n >> 16) * m[0]).toFixed(1)} ${enc(lin((n >> 8) & 255) * m[1]).toFixed(1)} ${enc(lin(n & 255) * m[2]).toFixed(1)})`;
  }

  /** Draws the scene at time t (seconds). light = {wall, body, face}, each [r, g, b]. */
  function drawScene(ctx, w, h, t, light, other) {
    const S = Math.max(w / 432, h / 768);
    ctx.save();
    ctx.translate(w / 2, h); ctx.scale(S, S); ctx.translate(-216, -768);
    const wall = (c) => under(c, light.wall), body = (c) => under(c, light.body), face = (c) => under(c, light.face);
    const grad = (x0, y0, x1, y1, a, b) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; };
    const P = (d, fill) => { ctx.fillStyle = fill; ctx.fill(new Path2D(d)); };
    const oval = (x, y, a, b, fill, r) => { ctx.beginPath(); ctx.ellipse(x, y, a, b, r || 0, 0, 7); ctx.fillStyle = fill; ctx.fill(); };
    const line = (d, stroke, width) => { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(new Path2D(d)); };

    /* room */
    ctx.fillStyle = grad(0, 0, 0, 768, wall("#1d5560"), wall("#3a8487")); ctx.fillRect(-300, -400, 1040, 1200);
    P("M292 70h122v196H292z", wall("#8b4a2b")); P("M302 80h102v176H302z", grad(0, 80, 0, 256, wall("#1a1b4e"), wall("#453a86")));
    oval(376, 118, 17, 17, wall("#ffe9a8")); oval(369, 113, 15, 15, wall("#24245c"));
    P("M350 80h6v176h-6zM302 164h102v6H302z", wall("#8b4a2b"));
    P("M20 236h132v10H20z", wall("#7a3f24"));
    [["#d9476b", 30, 62, 17], ["#f0a92e", 49, 72, 14], ["#e8e0c8", 65, 56, 18], ["#3f6fd1", 85, 68, 13]].forEach(([c, x, hh, ww]) => P(`M${x} ${236 - hh}h${ww}v${hh}h-${ww}z`, wall(c)));
    P("M112 204h30l-4 32h-22z", wall("#c2572f"));
    ["M127 206C116 182 104 176 98 178C104 190 112 202 127 206", "M127 206C124 176 128 164 134 158C140 172 138 190 127 206", "M127 206C138 184 150 180 157 184C150 196 142 204 127 206"].forEach((d) => P(d, wall("#4fa65a")));
    line("M-20 24C60 66 120 62 190 34S340 20 460 58", wall("#17393f"), 2);
    for (let i = 0; i < 11; i++) { const x = 8 + i * 41, y = 40 + 13 * Math.sin(i * 1.15 + 0.4) + (i % 2) * 4; oval(x, y + 8, 5, 7, wall(["#ffd25e", "#ff8f6b", "#fff0b8"][i % 3])); }

    /* body */
    const sway = 6 * Math.sin(t * 0.7), breathe = 2 * Math.sin(t * 1.6);
    ctx.save(); ctx.translate(sway * 0.35, breathe);
    P("M44 790C46 640 78 566 150 540C176 530 256 530 282 540C354 566 386 640 388 790Z", grad(40, 0, 392, 0, body("#e5316f"), body("#a81452")));
    P("M176 520C178 556 190 584 216 600C242 584 254 556 256 520Z", face("#9c5c38"));
    P("M168 536C178 574 196 602 216 616C236 602 254 574 264 536L276 540C268 588 244 622 216 640C188 622 164 588 156 540Z", body("#ffd04a"));
    line("M216 640V790", body("#ffd04a"), 5);
    for (let i = 0; i < 3; i++) oval(216, 668 + i * 34, 4.5, 4.5, body("#8e0f45"));
    P("M52 700C70 622 98 572 150 542L176 552C120 596 96 668 92 790H46Z", body("#ff9d2e"));
    P("M92 790C96 690 118 612 176 552L164 547C108 594 82 676 78 790Z", body("#e07a12"));
    ctx.restore();

    /* head */
    const tilt = 0.05 * Math.sin(t * 0.9) + 0.02 * Math.sin(t * 2.3 + 1);
    ctx.save(); ctx.translate(216 + sway, 470 + breathe); ctx.rotate(tilt); ctx.translate(-216, -470);
    oval(216, 232, 46, 40, body("#1c1220")); // bun
    [[-34, -8], [-18, -27], [6, -34], [28, -22], [38, -2]].forEach(([x, y], i) => { oval(216 + x, 236 + y, 11, 11, body(i % 2 ? "#ffb21c" : "#ff8a1f")); oval(216 + x, 236 + y, 4, 4, body("#d85c0a")); });
    P("M112 372C104 290 152 244 216 244C280 244 328 290 320 372C318 420 306 452 296 470L136 470C126 452 114 420 112 372Z", body("#1c1220"));
    P("M186 440H246V540C232 556 200 556 186 540Z", face("#9c5c38")); // neck
    oval(124, 382, 14, 22, face("#a5653f")); oval(308, 382, 14, 22, face("#a5653f"));
    [124, 308].forEach((x, i) => { const s = 0.18 * Math.sin(t * 2.1 + i); ctx.save(); ctx.translate(x, 402); ctx.rotate(s); oval(0, 3, 5, 5, body("#ffcf4d")); P("M-11 24C-11 10 11 10 11 24Z", body("#ffcf4d")); oval(0, 28, 3, 3, body("#e59a14")); ctx.restore(); });
    const skin = grad(130, 470, 310, 280, face("#d18b5c"), face("#a9663f"));
    P("M128 356C128 292 166 268 216 268C266 268 304 292 304 356C304 424 268 480 216 480C164 480 128 424 128 356Z", skin);
    P("M128 356C128 424 164 480 216 480C232 480 247 474 260 465C204 462 156 420 148 330C134 336 128 344 128 356Z", face("#e3a172")); // light from the screen, lower left
    P("M122 352C120 286 160 256 216 256C272 256 312 286 310 352C296 322 268 304 230 290C196 316 150 322 122 352Z", body("#241729")); // front hair
    oval(216, 316, 5.5, 5.5, face("#c4163f"));

    const blink = (t % 3.4) < 0.13 || (t % 7.9) < 0.12, lift = 3 * Math.max(0, Math.sin(t * 1.3)) + (other ? 5 : 0);
    line(`M160 ${338 - lift}C170 ${329 - lift} 184 ${329 - lift} 194 ${336 - lift}`, body("#241729"), 6);
    line(`M238 ${336 - lift}C248 ${329 - lift} 262 ${329 - lift} 272 ${338 - lift}`, body("#241729"), 6);
    for (const x of [178, 254]) {
      if (blink && !other) { line(`M${x - 14} 362C${x - 6} 368 ${x + 6} 368 ${x + 14} 362`, body("#241729"), 4); continue; }
      oval(x, 361, 15, 11, face("#fff8ef")); const g = 2.5 * Math.sin(t * 0.8);
      oval(x + g, 362, 8, 8.5, face("#2c1810")); oval(x + g + 2.5, 359, 2.4, 2.4, face("#ffffff"));
      line(`M${x - 16} 357C${x - 8} 347 ${x + 8} 347 ${x + 16} 357`, body("#241729"), 4.5);
    }
    line("M218 372C216 390 206 402 210 407C214 411 221 411 226 408", face("#8c4f2f"), 4);
    oval(203, 405, 2.6, 2.6, body("#ffe08a"));
    const talk = Math.pow(Math.abs(Math.sin(t * 7.3) * Math.sin(t * 2.9 + 0.4)), 0.7) * (Math.sin(t * 0.55) > -0.86 ? 1 : 0), o = other ? 5 + 13 * Math.abs(Math.sin(t * 4.1)) : 2 + 15 * talk;
    P(`M188 434C200 ${428 - o * 0.15} 232 ${428 - o * 0.15} 244 434C238 ${442 + o} 194 ${442 + o} 188 434Z`, face("#7a1f2b"));
    if (o > 6) P("M196 434.500C206 431 226 431 236 434.500C230 440 202 440 196 434.500Z", face("#fff4ea"));
    line("M188 434C200 427 210 428 216 431C222 428 232 427 244 434", face("#b53a4b"), 5);
    line(`M194 ${440 + o * 0.72}C206 ${446 + o * 0.9} 226 ${446 + o * 0.9} 238 ${440 + o * 0.72}`, face("#c14a58"), 5);
    ctx.restore();

    /* hand */
    const up = 24 * Math.sin(t * 1.15) + 9 * Math.sin(t * 3.1), wave = 0.16 * Math.sin(t * 2.4);
    ctx.save(); ctx.translate(334 + 8 * Math.sin(t * 0.9), 676 + up); ctx.rotate(-0.12 + wave);
    P("M-34 34C-30 18 30 18 34 34L46 140H-50Z", body("#c41c5c")); P("M-35 34C-30 20 30 20 35 34L37 50H-37Z", body("#ffd04a"));
    P("M-24 26C-34 -2 -32 -28 -22 -38C-14 -44 22 -44 28 -36C36 -22 32 8 24 28C12 36 -12 36 -24 26Z", body("#bd7649"));
    [[-20, -40, -24, -78], [-5, -44, -6, -88], [10, -44, 13, -82], [24, -38, 31, -66]].forEach(([a, b, c, d]) => line(`M${a} ${b}L${c} ${d}`, body("#bd7649"), 14.5));
    line("M-26 -8L-50 -34", body("#bd7649"), 14.5); line("M-14 -6C-4 2 10 2 20 -6", body("#96582f"), 3);
    ctx.restore();
    ctx.restore();
  }
  const api = { drawScene, under };
  if (typeof module === "object" && module.exports) module.exports = api; else root.DiyaScene = api;
})(typeof self !== "undefined" ? self : this);
