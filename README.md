# Monster House

Monster House is a mixed-reality game for Meta Quest. It uses hand tracking only. No controllers.

The game scans your real room. Then cartoon monsters jump out of your furniture. You fight them with your hands:

- **Slap or punch:** move any hand fast into a monster.
- **Grab and throw:** close your hand near a monster to grab it. Open your hand to throw it at another monster or at a wall.
- **Finger gun:** make a pistol shape with your thumb and index finger. It shoots a small fireball. You start with 5 shots. You get 1 more shot for each monster you beat. The maximum is 8.

You also lose a heart when a monster hits you. Beat all the monsters to win.

## Try it without a headset

Open the preview link on your phone or computer:

https://monster-house-evkagx-preview.freebuff.site/

Tap **Preview Room** to play in a flat 3D room. In the preview:

- Tap a monster to slap it.
- Press and drag a monster, then let go to throw it.
- Tap **FIREBALL** (or press **F** on a keyboard) to shoot.

## Run it on your computer

You need Node.js and npm.

```bash
npm install
npm run dev
```

Open the local link that the terminal shows. For the Meta Quest headset, open the site in the Quest browser and press the VR button. The headset must support hand tracking and mixed reality.

Other commands:

```bash
npm run typecheck   # check the TypeScript types
npm test            # run the unit tests
npm run build       # make the files for the web server (in dist/)
npm run preview     # serve the built files
```

## Test the headset mode in a desktop browser (optional)

Add `?xr=emu` to the dev link to load an XR emulator. It is for development only. It is not in the built game.

## Project layout

- `src/main.ts`: page, buttons and input.
- `src/game/MonsterHouseGame.ts`: main game loop and combat.
- `src/game/gesture.ts`: hand pose and slap detection.
- `src/game/xrHands.ts`: hand tracking for Meta Quest.
- `src/game/monsters.ts`: monster behavior.
- `src/game/room.ts`, `src/game/xrRoom.ts`: preview room and scanned room.
- `src/game/fx.ts`, `src/game/audio.ts`, `src/game/sprites.ts`: effects, sound and art.
- `src/game/config.ts`: game tuning values.

## Tech

Vite, TypeScript, Three.js and WebXR.
