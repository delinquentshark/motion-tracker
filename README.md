# Motion Tracker

**Video editing anyone can pick up, right in the browser.**

**[Open it](https://delinquentshark.github.io/motion-tracker/)**. It's free, with no account and no upload.

## Why this exists

Online video editors tend to be convoluted. Blurring one face or pinning a label to a moving car shouldn't take a tutorial, a subscription and a wall of panels.

This site aims to make every common editing job easy:

- **The tools people use most, in one place.** Not a replacement for After Effects or Premiere, and not trying to be. If a job needs frame-perfect professional control, use those. For nearly everything else, it should be quicker here.
- **Easy enough for anyone.** Every tool works the same way: pause where you want something, place it, press Track it. If a 14-year-old can't work it out without help, it isn't finished.
- **It should feel like a premium app.** Fast, calm and consistent, with nothing that looks broken or half-done.
- **Your files stay yours.** Everything happens on your own device.

### What it does today

| Tool | What it's for |
| --- | --- |
| **Text** | Labels that follow what they point at. 19 fonts, ready-made styles, outlines, shadows, glow. |
| **Picture** | Your own images, arrows, circles, boxes and emoji, still or following something. |
| **Hide** | Pixelate, blur or block out anything that moves. Cover every face in one click, or hide everything *except* one thing. |
| **Zoom** | Move in on something and stay with it. |
| **Mute** | Silence or bleep part of the sound. |
| **Captions** | Type them and time them on the timeline. |
| **Shape** | Crop to 9:16, 4:5, 1:1 or 16:9, and keep your subject in the frame. |

You can also trim, split, copy, rotate, and fade things in and out. Videos save as MP4 with the sound kept.

### Where it's going

Image editing is next, with the same look and the same way of working, so that moving between a photo and a video never means learning a new app.

### How to use it

1. Open a video and pause where you want something to begin.
2. Pick a tool, then click or draw a box on the video.
3. Press **Track it**. It follows along on its own.
4. Move to where it should stop and press **End here**, next to the playhead.
5. Press **Save video**.

Hiding something private? Use **Block** or a high strength, then watch the saved video through before you share it. Tracking and face finding can miss things.

---

# Technical docs

## Run it on your computer

Double-click `start.bat`. It opens http://localhost:8123 in your browser. Close the black window to stop it.

Or from a terminal in this folder: `node server.js` or `python server.py` (either one, nothing to install).

Use a current version of Chrome or Edge. Other browsers haven't been tested. Opening `index.html` directly won't work properly; the app needs localhost.

## Host your own copy

The app is plain files with no build step, so any web host works. On GitHub: Settings, Pages, "Deploy from a branch", `main` and `/ (root)`.

## Keys

| Key | Does |
| --- | --- |
| Space | Play or pause |
| I / O | Start or end the selected object at the playhead |
| T | Track |
| S | Split at the playhead |
| Ctrl+D | Make a copy |
| Ctrl+Z / Ctrl+Y | Undo or redo |
| Delete | Delete the selected object |
| Esc | Cancel or deselect |

## Files

- `index.html`: page layout and styles
- `app.js`: the app: preview, timeline, objects, sound, captions, saving
- `tracker.js`: follows an object from frame to frame, and finds it again after a scene cut
- `faces.js`: finds faces, in a background worker
- `lib/`: reads and writes video files, and the face model
- `fonts/`: the fonts, with their licenses
- `sample.mp4`: the clip it opens with
- `server.js`, `server.py`, `start.bat`: run it on localhost

## Privacy

Everything runs in your browser. Videos are never uploaded, and the page is set so the browser blocks it from contacting any other site. The last video you opened is kept in your own browser so you can carry on later.

## Built with

- [Mediabunny](https://mediabunny.dev) 1.66.7 (MPL-2.0): video files
- YuNet (BSD 3-Clause): face detection

Full license texts are in `lib/` and `fonts/`.
