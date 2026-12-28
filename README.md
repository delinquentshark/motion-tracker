# Motion Tracker

Pin text or pictures to something moving in a video, or hide it.

**Use it now: https://delinquentshark.github.io/motion-tracker/**

- **Text:** 19 fonts, any size, bold, italic, outlines, shadows, glow and ready-made styles.
- **Pictures and stickers:** your own files, shapes or emoji.
- **Covers:** pixelate, blur or a solid block, with strength from 1 to 10.
- **Faces:** find and cover every face in one click.
- **Movement:** track something automatically, drag by hand while the video plays, or set points.
- **Saving:** trim the ends and make an MP4 with the sound kept.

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

## Files

- `index.html`: page layout and styles
- `app.js`: the app: preview, timeline, objects, covers, movement, saving
- `tracker.js`: follows an object from frame to frame
- `faces.js`: finds faces, in a background worker
- `lib/`: Mediabunny 1.66.7 (MPL-2.0), which reads and writes video files, and the YuNet face model (BSD 3-Clause)
- `fonts/`: the fonts, with their licenses
- `sample.mp4`: the clip it opens with
- `server.js`, `server.py`, `start.bat`: run it on localhost

## Privacy

Everything runs in your browser. Videos are never uploaded, and the page is set so the browser blocks it from contacting any other site. The last video you opened is kept in your own browser so you can carry on later.
