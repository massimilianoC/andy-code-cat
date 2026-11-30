# game-input-and-loop

Applies to: `viewportModel: fullscreen_app`, `presetIds: videogame, seriousgame, freerunner`

Use this skill when generating a browser game, mini-game, interactive playable experience, or
fullscreen gamified artifact.

## Goal

The output must feel playable immediately in the sandboxed preview iframe. A game artifact is
not complete if it only renders a scene, title screen, or decorative canvas.

## Required Structure

- Include a visible play area, score/progress state, win/loss or completion condition, and restart path.
- Implement one clear core loop: read input, update state, resolve collisions/interactions, render feedback.
- Use `requestAnimationFrame` or the selected engine's native update loop; avoid timer-only gameplay.
- Update in fixed time steps (see GAME FEEL in the format) so motion stays stable across devices.
- Keep runtime state in memory; never use `localStorage`, IndexedDB, cookies, or browser extension APIs. Progress that must survive a reload goes only through `AndyArcade.save`/`load` (ARCADE SDK).

## Input Rules

- Keyboard first: the playability contract of the format defines the keys.
- Touch controls come from `AndyArcade.configure` (ARCADE SDK): never draw on-screen controls or write touch and gesture handlers yourself. Read pointer events only when aiming or dragging is the game itself, and keep a keyboard path.
- Make the canvas/container focusable when keyboard input is used.
- Start or focus input after a user gesture such as Play, click, tap, or pointerdown.

## Feedback Rules

- Every player action should produce visible feedback: movement, animation, score change, soundless visual cue, particle, shake, or transition.
- Show state labels such as score, lives, level, time, objective, or progress.
- On failure or success, show a clear end state and a restart action.

## Avoid

- Static mockups presented as games.
- Infinite motion with no objective.
- Hidden controls.
- External assets that can fail to load unless explicitly allowed by the preset CDN policy.
- Console-dependent instructions such as "press F12" or "check logs".

## Acceptance Checks

- A first-time user can start playing within 3 seconds.
- The game works with the keyboard, and on touch devices through the controls the SDK draws.
- The game works after iframe reload.
- A visible state changes within the first 5 seconds of interaction.
- The artifact has a restart path without reloading the page.

Sources:

- MDN game anatomy: https://developer.mozilla.org/en-US/docs/Games/Anatomy
- MDN `requestAnimationFrame`: https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame
