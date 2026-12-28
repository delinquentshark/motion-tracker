# Motion Tracker

**Everyday video editing, right in the browser.**

**[Open Motion Tracker](https://delinquentshark.github.io/motion-tracker/)**. Free, no account, nothing to install.

## Why it exists

Simple edits have become hard to do. Hiding a face, labeling a moving car or trimming a clip usually means learning a complicated editor first.

Motion Tracker takes the edits people make most and gives each one a short, obvious path.

- **One way of working.** Pause, click, track. Learn one tool and you know them all.
- **Only what earns its place.** Everyday editing, done well. Film-grade control belongs in professional software.
- **Private from the start.** Videos stay on your device. Nothing is uploaded.

## Tools

| Tool | What it's for |
| --- | --- |
| **Text** | Labels that follow what they point at. 19 fonts, ready-made styles, outlines, shadows, glow. |
| **Picture** | Your own images, arrows, circles, boxes and emoji, still or following something. |
| **Hide** | Pixelate, blur or block out anything that moves. Cover every face in one click, one bar per person, or hide everything *except* one thing. |
| **Zoom** | Move in on something and stay with it. |
| **Clip** | Add more videos and photos, and put them in any order. |
| **Sound** | Set the volume, or slide it while the video plays to record the changes. Mute or bleep a part. Split the sound from the video. Add your own music or recording. |
| **Captions** | Turn speech into captions in 19 languages, or type them. |
| **Crop** | Crop, resize, straighten, turn and mirror right on the video. 9:16, 4:5, 1:1, 16:9 or free. Apply a crop and go on from there, as often as you like. Do it to the whole video or to just one part. Effects stay where they belong. |

The timeline is a stack of rows:

- **Video**: your clips, each in its own color, with the text, pictures, covers and zooms on them right underneath. They belong to their clip and go where it goes. Captions run along the whole video.
- **Audio**: a clip's sound follows the clip until you split it off or pick it up. It keeps the clip's color, so you can always see where it came from. Mutes, bleeps and volume changes hang from the sound they change.

Every file has a short name that's the same everywhere: V1, V2 for videos and photos, A1, A2 for sounds.

**Pick things up.** Hold any clip or sound and it comes loose, like a puzzle piece. A slot shows where it will land. Drop it on any row, at any moment, or between two rows to give it a row of its own. Pieces on one row never overlap: where there's no room, the piece gets its own row right next to it, at the spot where you let go.

**Leave space.** Drag a clip as far to the right as you want; the timeline keeps going. Where nothing plays, the video is black, and the timeline shows it in stripes. Fill it with a clip or a photo, put text on it, or slide the ends back together to close it.

**Use as many rows as you like.** Clips on different rows can play at the same time. The higher row is in front, and every sound is heard. Drag a row by its name to move it, or drop it on another row to put them together. Double-click a name to change it.

Your own audio can play together with the video's sound, lower it, or replace it for as long as it plays. Zoom in for precise edits.

Everything snaps. Drag the end of anything and it catches on the playhead, on scene changes and on the ends of other pieces, always to the exact frame. Small marks above the video show where the scenes change. Click an end once to bring it straight to the playhead.

Videos save as MP4 with the sound kept.

## What's next

Picture-in-picture, and photo editing, built on the same tools and the same way of working.

## Getting started

1. Open a video and pause where you want something to begin.
2. Click the thing you want to work on, or draw a box around it. Resize or turn the frame to fit.
3. Choose what goes on it, **on it** or **near it**.
4. Place as many things as you like, then press **Track all**. They're tracked together in one go, each in its own color.
5. Move to where it should stop and press **End here**, next to the playhead.
6. To change its angle, size or style partway, pause there and adjust it.
7. If something goes out of sight, that part of its bar is striped and you're taken to it. Click where the thing is and press **Track it here**, or leave it off. A part marked **Guess** is still on, but there was no clear view: click it to check it, track it from there or turn it off.
8. If a tracker is ever off target, pause there, drag it back and press **Track from here**.
9. Drag a bar onto another row to put both on one row, in one color.
10. To cut, move the playhead and press the **scissors**. They split everything there, or only the rows you tick on the left, or only what's selected. Click a piece of video to trim, move or delete it.
11. To join two neighbors on a row, click one and press **Merge**. A space between them is filled in.
12. To cover just one scene, select the cover and press **Fit it to this scene**.
13. To build a compilation, press the **+** next to Video and pick more videos or photos. Hold a clip to pick it up and move it.
14. To delete several effects at once, press the **dashed square** by the undo button, draw a box around them and press **Delete all highlighted**. Everything on the timeline also has its own trash icon.
15. To frame one part differently, split the video, open **Crop**, choose **This part** and move the line onto it.
16. Press **Save video**.

Not sure what a button does? Rest the mouse on it, or hold it with a finger.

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
| I / O | Start or end what's selected, or the video, at the playhead |
| T | Track |
| S | Split at the playhead: everything, the ticked rows, or the selected effect |
| M | Merge two neighbors on a row into one |
| Shift and click a bar | Highlight it, to delete several at once |
| Shift and drag | Highlight everything in the box |
| Alt while dragging | No snapping, still whole frames |
| + / - | Zoom the timeline (or Ctrl and scroll) |
| Ctrl+D | Make a copy |
| Ctrl+Z / Ctrl+Y | Undo or redo |
| Delete | Delete what's selected |
| Esc | Cancel or deselect |

## Files

- `index.html`: page layout and styles
- `app.js`: the app: preview, timeline, objects, sound, captions, saving
- `player.js`: plays several clips as one video
- `tracker.js`: follows an object from frame to frame, and finds it again after a scene cut
- `faces.js`: finds faces, in a background worker
- `people.js`: works out which faces are the same person, and finds a face again after it's lost
- `speech/`: turns speech into text, in a background worker (about 90 MB, loaded only when captions are used)
- `lib/`: reads and writes video files, and the face model
- `fonts/`: the fonts, with their licenses
- `sample.mp4`: the clip it opens with
- `server.js`, `server.py`, `start.bat`: run it on localhost

## Privacy

Everything runs in your browser. Videos are never uploaded, and the page is set so the browser blocks it from contacting any other site. The last video you opened is kept in your own browser so you can carry on later.

## Built with

- [Mediabunny](https://mediabunny.dev) 1.66.7 (MPL-2.0): video files
- YuNet (BSD 3-Clause): face detection
- [Transformers.js](https://github.com/huggingface/transformers.js) 4.3.2 (Apache-2.0), ONNX Runtime Web (MIT) and OpenAI's Whisper base model: captions

Full license texts are in `lib/`, `speech/` and `fonts/`.
