# AI Buddy

A small pixel companion who lives on your desktop, reacts to what you do and chats with you. Everything runs on your own PC, with no cloud and no account.

The goal is a general companion app: bring your own sprites, pick a personality and run it all locally. The default character is Buddy, a small round creature with a little antenna and a blue hoodie. They live in a little pixel room whose window follows the real time of day.

![home window](docs/screenshot-home.png)

## What it does now
- Pixel-art companion window with a text box and a menu
- Peeks in from the edges of your screen and reacts to things like you coming back, going idle or clicking them, with expressions, poses and animations
- Pop-up chat box with short-term memory
- Five personalities: cozy, cheerful, shy, sassy and chaotic
- Scenes that follow your PC's clock: dawn, day, sunset, night
- Optional voice through a local text-to-speech server, with volume and mute
- Can use a small local model through llama.cpp, and falls back to scripted lines when no model is running
- No network access beyond your own machine, and no telemetry

## Roadmap
- Load your own sprite sheet
- Write your own personality preset, including the character's name
- One-click Windows installer

Status: built and tested on Linux. Windows testing is next.

## Run it

1. Install **Node.js 20 or newer** (LTS) from nodejs.org.
2. In this folder:
   ```
   npm install
   npm start
   ```
3. Buddy's window opens and a tray icon appears (on Windows it may hide under the `^` arrow on the taskbar). Closing or hiding the window keeps Buddy running in the tray.

`npm test` runs the logic tests (brain, parser, quiet hours, line pool, sprites) without opening any windows. `npm run art` redraws the icons and the images in `docs/`.

## What's in it

- **Home window**: Buddy, their text box and a waffle menu in the top-right corner. Click Buddy to poke them, and drag the window anywhere.
- **Chat box**: the speech bubble in the top-left corner opens a short back-and-forth. Replies come from the local model when one is running, and otherwise from the closest prompt in `data/chat.json`. Asking Buddy to stop or go away always makes them back off.
- **Menu**: pause, hide for 1 hour, hide to tray, personality, place, sound, voice, peek from screen edges, quiet hours, about, quit.
- **Places**: bedroom, hallway and field. Each has a window or open sky that follows the clock: dawn 5 to 8, day 8 to 17, sunset 17 to 20, night otherwise.
- **Sound**: a mute switch plus separate voice and music volumes. Drop a track (mp3, ogg, wav, m4a or flac) into `assets/music/` and the first one by name loops quietly.
- **Desktop mode**: while the home window is closed, Buddy sometimes peeks in from the left, right or bottom edge of the screen in a small transparent window that never takes focus. Clicks pass through everything except Buddy.
- **Tray icon**: show, pause, hide for 1 hour, settings, exit.
- **Personality**: changes what Buddy says, how often they visit and which faces they make. Cozy is calm, cheerful is upbeat, shy is quiet and rare, sassy teases, and chaotic is silly and busy.
- **Quiet hours** (default 23:00 to 08:00): no visits, Buddy sleeps.
- **Away detection**: after 30 minutes with no mouse or keyboard input Buddy stops visiting, and says hello when you come back.

## How the brain works (`src/main/brain.js`)

- It's event-driven and only hears things the app can observe: a timer tick every 30 seconds, app started, clicked (and clicked many times fast), pointer near, shown, hidden, returned after a while, snooze ended and quiet hours ended.
- Visits on their own are rare on purpose. Each personality has a budget: shy visits at most once an hour, cozy twice, and chaotic up to 10 times. Silence is normal.
- Per-action and per-event cooldowns keep things calm, and no line repeats within the last 25.
- Hiding Buddy always makes them retreat, with no pushback.

## Lines (`data/lines.json`, `data/chat.json`)

The scripted lines are plain JSON, grouped by personality. `lines.json` maps each app event (like `clicked` or `returned after Nh`) to a few `[action] line` replies, and `chat.json` maps typed prompts to replies. Edit them to change what Buddy says.

## Using a local model (`src/main/model.js`)

The plug-in point is `LocalModelProvider`. It sends a short system prompt (name, personality, allowed actions, time of day) and an `[event] ...` or typed message to llama.cpp's `llama-server` on `127.0.0.1`, and returns the raw reply. The brain then:

1. parses `[action] line`,
2. checks the action against the allowlist (only chaotic may use `glitch`),
3. rejects lines over 16 words, repeats, or actions on cooldown,
4. falls back to the scripted lines if anything fails or no server is running (3 second timeout).

```
llama-server -m your-model.gguf --host 127.0.0.1 --port 8080
```

Buddy uses it on their own once it's running. The provider refuses any address that isn't this PC, and the app blocks every other network request.

## Voice (`src/main/voice.js`)

Lines can be spoken by Pocket TTS, Kyutai's small text-to-speech model that runs on the CPU (needs Python):

```
pip install pocket-tts
pocket-tts serve
```

That serves on `localhost:8000`. If the server is off, Buddy simply stays silent. The voice menu has:

- **Voice**: one of Pocket TTS's built-in English voices.
- **Custom**: a voice clip (10 to 30 seconds, one clear voice, no music). This needs Pocket TTS's voice cloning weights, which need you to accept Kyutai's terms on Hugging Face first. Only use clips you're allowed to use.
- **Pitch** (-6 to +3 semitones) and **Speed** (0.8 to 1.2), applied when playing.
- **Test voice** speaks a test line with the current settings.

## Art

All art is original and drawn in code in `src/renderer/pixelart.js`. Buddy is a 24x30 pixel grid. Each frame is built in three layers: a body drawn as a left half and mirrored, a face layer for the eyes and mouth, and a pose that moves rows around.

- **Faces:** neutral, blink, closed, happy, curious, sly, sad, startled, wide-eyed, hearts and glitch, with brows, mouths, blush and tears.
- **Poses:** stand, breathe, head tilt, lean in, jump, walk, walk away, wave, hide behind paws, sit, crouch and float.
- **Animations** pair them up (`animFor` in `pixelart.js`), and the personality picks the face: a peek is curious when cozy and sly when sassy, and clicking a cheerful Buddy gets heart eyes.

To use your own art, swap the grids for frames of the same size and everything else keeps working.

![faces and poses](docs/expressions.png)

The places are drawn at 75x110 and scaled up 4x:

![places at dawn, day, sunset and night](docs/scenes.png)

## Still needs testing on Windows

The logic tests pass, and the app starts and renders its windows under Electron on Linux (screenshots in `docs/`). These parts haven't been tried on Windows yet: the transparent overlay (click-through, edge placement, focus), the tray icon, away detection, multiple monitors, fullscreen apps, starting with Windows, and the voice server.

## Built with
Electron and Node.js, with optional llama.cpp and Pocket TTS.

## License
MIT (see `LICENSE`). All art and text are original.
