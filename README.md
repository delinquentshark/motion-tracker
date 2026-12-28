# Motion Tracker

Pin text to something moving in a video, or hide it.

**Use it now: https://delinquentshark.github.io/motion-tracker/**

- **Objects:** text, plus pixelate, blur and solid block covers. Add as many as you like.
- **Movement:** follow something automatically, drag by hand while the video plays, or set points.
- **Covers:** strength from 1 to 10, oval or box, and they resize with what they follow.
- **Saving:** makes an MP4 with everything drawn in and the sound kept.

To hide something private, use a high strength or a block, and play the saved video through before you share it.

## How to use it

1. Open a video and pick a tool: Text, Pixelate, Blur or Block.
2. Click or draw a box on the video to place it.
3. Press **Track it**. When it's done, press **Track another** for the next one.
4. Click any object to change it. Drag its round arrow to rotate it, its corner to resize it, or use the bin to delete it.
5. Press **Save video**.

## Run it

Double-click `start.bat`. It opens http://localhost:8123 in your browser. Close the black window to stop it.

Or from a terminal in this folder: `node server.js` or `python server.py` (either one, nothing to install).

Use a current version of Chrome or Edge. Opening `index.html` directly won't work properly; the app needs localhost.

## Host your own copy

The app is plain files with no build step, so any web host works. On GitHub: Settings, Pages, "Deploy from a branch", `main` and `/ (root)`.

Visitors' videos stay on their own devices. The `server` files and `start.bat` are only for running it on your computer.

## Files

- `index.html`: page layout and styles
- `app.js`: the app: preview, timeline, objects, covers, movement, saving
- `tracker.js`: follows an object from frame to frame
- `lib/`: Mediabunny 1.66.7 (MPL-2.0), which reads and writes video files
- `sample.mp4`: the clip it opens with
- `server.js`, `server.py`, `start.bat`: run it on localhost

Videos are never uploaded. The last one you opened is kept in your browser so you can carry on later.
Only the fonts come from the internet (Google Fonts); offline, the text uses a system font instead.
