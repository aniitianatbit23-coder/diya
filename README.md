# Diya दीया

**A light that catches fake videos.** Your screen becomes a lamp with a secret flicker. Your eyes barely notice it, but every camera filming you records it on your face. Later, Diya looks for that flicker in the video:

- **Real video:** the flicker is complete, and it even gives away the second the video was filmed.
- **Part cut out:** the flicker jumps, so Diya knows where the cut is and how many seconds are missing.
- **Face changed:** the body carries the light and the face does not.

No app, no hardware, no account. Everything runs in the browser and the video never leaves your device.

Most deepfake tools study a video and guess whether it looks fake, and they fall behind each time AI improves. Diya does the opposite: it marks the real moment with physics, so the real video can prove itself. The person being filmed is protected no matter whose camera is used.

## Try it

**Live app:** https://aniitianatbit23-coder.github.io/diya/

Or run it yourself through any web server (cameras need `https://` or `localhost`):

```
python3 -m http.server 8000      # then open http://localhost:8000
```

1. **Film yourself now:** dim the room, sit about one arm from the screen, press Start, talk for 30 seconds.
2. **Now try to fool it:** cut the clip, paste over the face, speed it up, or use a wrong lamp code.
3. **Harder:** film with another phone, send the video through WhatsApp, and check that copy.

No camera? Press **Check the example**.

## How it works

1. **Secret pattern.** Lamp code + clock → ChaCha20 → a stream of +1/−1 steps, five a second. It never repeats, and nobody can predict it without the code.
2. **Lamp.** +1 makes the screen slightly bluer and −1 slightly yellower. Red and green move the other way, so brightness stays constant.
3. **Measuring.** The video is divided into about 340 areas. For each one, Diya tracks `ln(blue) − ½(ln red + ln green)`, which ignores brightness and shadows, and removes slow drift such as auto white balance.
4. **Finding.** The combined signal is compared with the pattern at every moment of the chosen period (4,32,000 per day). It can only fit where the video was really filmed.
5. **Being sure.** For any video that has nothing to do with the lamp, the ±1 steps are coin flips, so the chance of a lucky match has a known upper limit whatever the video shows. "Signed" needs a chance below 1 in a million.
6. **Cuts.** A dynamic-programming pass (Viterbi) follows the pattern through the video. A jump in lamp time is a cut.
7. **Face.** A small face finder follows the head, and Diya asks if the face carries the light that the body below it carries.

It is the same kind of problem as detecting a fall from motion sensors: finding a known pattern in a noisy time series, and knowing how sure you are.

## Results

All numbers come from the engine in this repository (`results/`).

| Test | Result |
|---|---|
| Ordinary videos (240 checks) and wrong lamp codes (48 checks) falsely called signed | **0 of 288** |
| Cuts found in indoor videos, right place and right length (0.7 to 8.9 s removed) | **26 of 26**, length off by at most 0.07 s |
| Unlit clips of 3 to 8 s put into indoor videos | **12 of 12** found |
| Changed face, none of the lamp's light left | **24 of 24** caught |
| Changed face, 20% of the light left | 23 of 24 caught |
| Changed face, 40% of the light left | 1 of 24 caught, most others marked "weak" |
| Changed face, 60% of the light left | 0 of 24 caught |
| Honest indoor videos wrongly called changed | **0 of 147** where the light was found |
| Error of the filming time | 0.06 s at most |
| Slowed or sped up by 0.5, 0.75, 1.25, 1.5 or 2 | 10 of 10 caught. Other speeds, such as 0.9, are not recognised |

**What it needs:** 20 seconds of video (at 15 seconds only half were found, at 12 none), and about 5 to 8% of the light on the person coming from the lamp.

**Weak spot, daylight:** in a moving car only 1 of 10 cuts was found, and 1 of 15 honest car videos where the light was found was wrongly called changed.

**Read this before quoting the numbers.** The lamp was simulated: its light was added to real footage of people, followed by sensor noise, noise reduction, auto white balance and one or two rounds of H.264 compression (`lab/`). The "changed faces" are the same faces with part or all of the lamp's light removed, not the output of a real face-swap tool. **Real rooms, real cameras, real WhatsApp and real deepfake tools have not been measured yet.**

### Real-room tests

None yet. To add one, film with the app and note: device, distance, room light, lamp strength, verdict, and "light that came from the lamp".

## What it cannot do

- It only knows videos filmed under your lamp. "No light found" does not mean fake.
- It checks the picture, not the sound. A changed voice over an untouched picture is not noticed.
- It needs to be indoors and close to the screen. Changing daylight drowns the lamp.
- Someone with your original video who knows this trick can copy the light onto a fake.
- A face-swap tool that keeps much of the original lighting can pass (see the table).
- It follows one face, the clearest one.
- Whoever has the lamp code can check videos, and can also make the light. A public service would keep codes on a server and answer only yes or no.
- It is not evidence for a court.

## Code

| File | What it does |
|---|---|
| `diya-core.js` | All the maths: pattern, lamp, measuring, search, cuts, face check |
| `face-finder.js`, `facefinder.bin`, `face-data.js` | Finds and follows the face |
| `app.js`, `index.html`, `scene.js` | The page |
| `streamlit_app.py` | Opens the page on Streamlit |
| `tests/` | `node --test tests/core.test.js` (no footage needed) |
| `lab/` | The experiments. They need ffmpeg, gcc and the footage below |

## Credits

- **Idea:** hiding a code in light comes from Cornell University's *Noise-Coded Illumination for Forensic and Photometric Video* (SIGGRAPH 2025). Diya is written from scratch, uses only a screen, and adds the time read-out, cut length and face check described here.
- **Face finder:** [pico](https://github.com/nenadmarkus/pico) by Nenad Markus and others, MIT License ([paper](https://arxiv.org/abs/1305.4537)). `face-finder.js` is a JavaScript port.
- **Test footage:** [Intel IoT DevKit sample videos](https://github.com/intel-iot-devkit/sample-videos), CC BY 4.0. Not included here.
- Built by Adarsh Raj with AI assistance (Claude wrote most of the code).

MIT License.
