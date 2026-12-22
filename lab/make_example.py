"""Films the cartoon speaker under a simulated Diya lamp and writes example.mp4."""
import base64, pathlib, struct, subprocess, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
W, H, FPS, SECONDS = 432, 768, 30, 30
CODE, START = "DEMO-DIYA-2026", "Date.UTC(2026, 11, 22, 14, 12, 15, 400)"  # 7:42:15 PM in India
relight = sys.argv[1] if len(sys.argv) > 1 else "/tmp/relight"
n = FPS * SECONDS
tmp = pathlib.Path("/tmp/sim"); tmp.mkdir(exist_ok=True)
(tmp / "ex.lamp").write_bytes(struct.pack("<3f", 1, 1, 1) * n)   # the light is already in the drawing
(tmp / "ex.lit").write_bytes(bytes(4 * W * H))
out = ROOT / "example.mp4"
cmd = (f"ffmpeg -v error -f image2pipe -c:v mjpeg -r {FPS} -i - -f rawvideo -pix_fmt rgb24 - | "
       f"{relight} {W} {H} {tmp}/ex.lamp {tmp}/ex.lit 2.5 0.4 0.4 7 | "
       f"ffmpeg -v error -y -f rawvideo -pix_fmt rgb24 -s {W}x{H} -r {FPS} -i - -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p -movflags +faststart {out}")
enc = subprocess.Popen(["bash", "-c", cmd], stdin=subprocess.PIPE)
JS = """([from, to]) => {
  const D = window.Diya, key = window.k || (window.k = D.makeKey('%s')), T0 = %s, st = D.STRENGTH.normal, avg = D.lampLinear(0, st);
  const c = window.c || (window.c = Object.assign(document.createElement('canvas'), {width: %d, height: %d})), x = c.getContext('2d'), out = [];
  for (let i = from; i < to; i++) {
    const l = [0, 0, 0];
    for (let e = 0; e < 5; e++) D.lampLinear(D.lampValue(key, T0 + i * 1000 / %d - 23 * e / 5), st).forEach((v, q) => l[q] += v / avg[q] / 5);
    const m = (f) => l.map((v) => 1 - f + f * v);
    window.DiyaScene.drawScene(x, %d, %d, i / %d, {wall: m(0.07), body: m(0.26), face: m(0.3)});
    out.push(c.toDataURL('image/jpeg', 0.97).slice(23));
  }
  return out;
}""" % (CODE, START, W, H, FPS, W, H, FPS)
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page()
    page.add_script_tag(path=str(ROOT / "diya-core.js")); page.add_script_tag(path=str(ROOT / "scene.js"))
    for a in range(0, n, 30):
        for s in page.evaluate(JS, [a, min(n, a + 30)]):
            enc.stdin.write(base64.b64decode(s))
    b.close()
enc.stdin.close(); enc.wait()
print(out, out.stat().st_size // 1024, "KB")
