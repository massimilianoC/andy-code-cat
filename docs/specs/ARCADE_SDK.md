# Arcade SDK (`window.AndyArcade` v5)

**Status:** implemented, in production since release 2026.11.28.3 (v4 in 2026.11.30.9); delivered as the `arcade` module of the platform runtime ([ANDY_RUNTIME.md](ANDY_RUNTIME.md))
**Source:** `packages/contracts/src/arcade.ts` (runtime, message contract, helpers)
**Related:** [ARCADE_MODE_MVP.md](ARCADE_MODE_MVP.md), [PLATFORM_CAPABILITY_RUNTIME.md](../architecture/PLATFORM_CAPABILITY_RUNTIME.md)

A generated game should not decide how a phone is held, how a joystick feels or how audio is
unlocked. Every game would solve these differently, most would solve them badly, and the tokens
spent on them are tokens not spent on the game. The platform therefore owns them in one script,
the Arcade SDK, and the model is told to call it instead of writing its own touch, viewport or
audio code.

## 1. Where the SDK runs

The SDK is the `arcade` module of the platform runtime ([ANDY_RUNTIME.md](ANDY_RUNTIME.md)): one
bundle, loaded by one tag right after `<head>`, before any game code, wherever a game runs.
`Andy.arcade === AndyArcade`.

| Place | When | Delivered by |
|---|---|---|
| Arcade shell (`/arcade`) | always, for every game | `buildPreviewDoc(…, { forceModules: ["arcade"] })` in `apps/web/app/arcade/page.tsx` |
| Workspace preview, admin version preview | when the HTML or JS references `AndyArcade` | `buildPreviewDoc()` |
| Published site | when the HTML or JS references `AndyArcade` | `PublishProject` (publish and republish), file `pf-runtime.<hash12>.js` |
| ZIP export | when the HTML or JS references `AndyArcade` | `ExportLayer1Zip`, the same file as publish |

A site published before the runtime bundle keeps the inline SDK it was published with until it is
republished.

Inside the Arcade the game runs in an iframe sandboxed with `allow-scripts allow-pointer-lock`
(opaque origin, no access to the app's storage or tokens) and talks to the shell by `postMessage`.
On a published site there is no parent: messages to the shell are not sent, and `vibrate()` calls
the browser directly.

## 2. API for the game

Every call is guarded (`if (window.AndyArcade) { … }`): a game must stay playable with the
keyboard when the SDK is absent.

| Call | Effect |
|---|---|
| `configure({ touch, buttons, orientation, lockPage })` | Once at startup. On touch devices only, draws the controls for `touch` and turns them into the keys of the playability contract. Locks the page (no scroll, rubber-banding, selection, long-press menu) unless `lockPage: false`. Reports the configuration to the shell. |
| `fit(canvas, width, height)` | Fixed internal resolution, letterboxed to the viewport, kept fitted on resize and rotation. Inside the shell (v5) the player may switch it to **expand**: the canvas is stretched over the whole frame (see "Fit mode" in §4). |
| `on(name, fn)` / `off(name, fn)` | `pause`, `resume` (from the console's menu) and `gesture` (`{ type: "swipe", dir }` or `{ type: "tap" }`, in swipe and tap layouts). |
| `submitScore(n)` | Integer ≥ 0, capped at 1e9; the shell asks the player's initials and stores it. |
| `vibrate(ms)` | Haptic pulse, capped at 200 ms; ignored where vibration does not exist. |
| `menu()` / `exit()` | Open the console's pause menu / go back to the shelf. |
| `save(key, value)` / `load(key)` / `remove(key)` | The player's saves for this game (see "Saves"). Promises; `load` resolves `null` when nothing is saved, `remove` resolves `false` when there was nothing to remove. |
| `isTouch`, `inShell`, `version` | Read-only facts for the game's legend and layout. |

### Touch layouts

| `touch` | Controls | Keys pressed | Genres |
|---|---|---|---|
| `dpad` | d-pad bottom-left, face buttons bottom-right | arrows, Space/Shift/K/P | platformers, mazes, grids, puzzles |
| `joystick` | analog-style stick bottom-left, face buttons bottom-right | arrows (8 directions, dead zone, stable diagonals) | top-down, shooters, racers, arenas |
| `swipe` | none drawn: swipes and taps anywhere | swipe → tap of the arrow key, tap → Space | lanes, runners, snake, falling blocks |
| `tap` | none drawn: touching the screen | Space held while touching | one-button games |
| `pointer` | none: the game reads pointer events itself | — | aiming and dragging games |
| `none` | none | — | keyboard or gamepad only |

`buttons` picks the face buttons (`a` = Space, `b` = Shift, `x` = K, `y` = P), at most four; the
first one is drawn larger. Multi-touch works: each control captures its own pointer.

The SDK holds no library: the joystick, d-pad and gesture recogniser are about 200 lines of ES5
written for this contract, so a game never depends on a CDN for its controls. Hammer.js
(unmaintained since 2016) and ZingTouch were considered and rejected; nipplejs is a good joystick
but would be a second script to load inside every sandboxed frame. The direction and gesture logic
is mirrored by `arcadeStickDirections()` and `classifyArcadeGesture()`, and a contract test keeps
the two in step.

### Audio

Every `AudioContext` the game creates is recorded and resumed on the first real tap or key press
inside the game. If audio is still suspended 400 ms after load, a "TAP TO PLAY / PRESS ANY KEY"
splash is shown; the tap that dismisses it is the user activation the browser needs. Keys
synthesised from a gamepad are not user activations, so a gamepad-only player still needs one tap
or key press.

### Saves (v3, PROJECT_DATA_STORE.md phase D2)

A game keeps small JSON values — progress, unlocked levels, upgrades, settings — under its own keys
for the player who is playing. The game never talks to the network: the SDK posts the request to
the shell, the shell calls the API with the player's session
(`/v1/projects/:projectId/arcade/saves[/:key]`, `arcadeSaveRoutes.ts`) and posts the answer back.

- **Keys:** `^[a-z0-9][a-z0-9_-]{0,31}$`; at most 20 per player and game (`STATE_KEY_LIMIT`).
- **Values:** JSON, at most 64 KB serialized (`STATE_VALUE_TOO_LARGE`, checked in the SDK and again
  by the server). Stored as JSON text in `project_state` (instance `arcade`), never as Mongo fields.
- **Revisions:** every write names the revision it read; the shell's `ArcadeSaveBridge`
  (`apps/web/lib/arcade/arcadeSaveBridge.ts`) learns them from the key list at game start and from
  every load and save, and runs requests one at a time. A write over a newer save (another tab) is
  refused with `STATE_REVISION_STALE`, never retried over it; the game can `load` and save again.
- **Outside the shell** (workspace preview, published site) every call rejects with
  `STATE_UNAVAILABLE` and the game plays on without saves. Saves go through the runtime's `state`
  transport (ANDY_RUNTIME.md §3); the platform one is the shell bridge. Saves on published sites
  need per-visitor identity (phase D4, `visitor_own`).
- **ZIP export:** the `kit` transport. With the kit's `server/server.mjs` running, saves work per
  browser with the same limits and revision rules, stored in `data/arcade_saves.json`; opened from
  disk or a static host they reject `STATE_UNAVAILABLE` (EXPORT_AND_PUBLISH_SPEC §B1.7).
- **Errors** reject with an `Error` whose `code` is one of `ARCADE_STATE_ERROR_CODES` (any other
  code becomes `STATE_UNAVAILABLE`); a request without an answer in 15 s rejects with
  `STATE_UNAVAILABLE`. Every rejection also emits `andy:refused` on `document` with
  `{ capability: "state", op, code }` (ANDY_RUNTIME.md §4).
- **Owner:** the data panel lists saves as "Arcade saves" (one group per key, one record per player),
  exports, deletes and clears them; project deletion purges them through the registry.

### Exit, hangs and errors (v4)

- **Exit always available:** an ✕ button next to ⏸ leaves the game at once (the pause menu, gamepad
  SELECT and double Escape still open the menu).
- **Hang watchdog:** inside the shell the SDK posts `alive` every second
  (`ARCADE_ALIVE_EVERY_MS`). A v4 game silent for 5 s (`ARCADE_HANG_AFTER_MS`) while the page is
  visible gets the "Il gioco non risponde" screen: Riavvia (START / Enter), Esci (SELECT / Esc),
  Aspetta. Games below v4 send no heartbeat and are not watched.
- **Errors reach the shell:** uncaught errors and rejected promises, links (`<a href>` other than
  `#…`) and `window.open` — blocked in the Arcade frame, which cannot navigate or open windows — are
  posted as `error` (`kind: "script" | "blocked"`, message ≤ 300 chars, at most 20 per session) and
  shown behind a ⚠ chip; nothing is lost in a console nobody sees.
- **Prompt:** a game is one full screen and nothing else — no website, scrolling page, chat, text
  field, form, link or iframe around or before it; every screen works with the playability keys.

## 3. Messages

Game → shell (validated by `parseArcadeGameMessage()`; anything else is dropped):

| `type` | Payload |
|---|---|
| `ready` | `version` |
| `score` | `score` (integer 0–1e9) |
| `config` | `{ touch, buttons, orientation }` |
| `haptic` | `ms` (1–200) |
| `menu` | — (also sent on a real double Escape) |
| `exit` | — |
| `save` | `id` (`s<n>`), `key`, `value` (JSON ≤ 64 KB) |
| `load`, `remove` | `id`, `key` |
| `alive` | — (every second, v4) |
| `error` | `kind` (`script`, `blocked`), `message`, `line?` (v4) |
| `fitted` | — (once, the first time the game calls `fit()`, v5) |

Shell → game (accepted only from `window.parent`): `key` (`code` from `ARCADE_KEY_CODES`, `down`),
`pause`, `resume`, `saveResult` (`id`, `ok`, `value` or `code`), `fitMode` (`mode`: `fit` | `expand`, v5; every canvas sized by `fit()` is resized at once; an older SDK ignores it). On `pause`/`resume` the SDK releases held keys and calls the game's listeners;
a game without listeners gets a P press instead, as the playability contract requires every game
to pause on P.

## 4. The shell around the game

- **Pause menu** (⏸ button, gamepad SELECT, double Escape, `AndyArcade.menu()`): resume, restart,
  leaderboard, full screen, fit mode (only for a game that said `fitted`), back to the shelf.
- **Orientation:** a game configured for `landscape` or `portrait` is covered by a "turn your
  phone" hint while a phone or tablet (main pointer coarse, short side ≤ 1024 CSS px) is held the
  other way; never for `any`, never on a desktop, laptop or totem screen. The game is paused under
  the hint with the SDK's `pause` and resumed with `resume` when the device is turned or the player
  chooses "Gioca comunque" (once per game); the pause menu, the score entry and the sheets take
  precedence over it. In full screen `/arcade` also tries `screen.orientation.lock()` (Android).
  Both players (`/arcade` and the kiosk player `/k/{slug}`) share the decision and the overlay
  (`apps/web/lib/arcade/viewport.ts`, `ArcadeRotateHint` in `components/arcade/ArcadeSheets.tsx`).
- **Fit mode (v5):** the pause menu item "Riempi lo schermo" / "Mantieni le proporzioni" switches a
  `fit()` canvas between letterboxed (`fit`, the default) and stretched over the frame (`expand`).
  The choice is kept per device in localStorage (`andy-arcade:fit-mode:v1`) and sent to every game
  that says `fitted`. Games that size themselves without `fit()` already fill the frame and do not
  get the item. A site published before v5 keeps its SDK until it is republished, so in a kiosk
  such a game does not offer the item.
- **Full screen** on touch devices when a game starts (not available on iPhone Safari).
- **Score entry:** recent players on the device, three letter wheels (drag or ▲/▼), a simplified
  keypad on touch screens, the keyboard and the gamepad. As on a cabinet, only **START** (Enter)
  saves; **A** (Space) moves to the next letter and **B** to the previous one, **SELECT** (Escape)
  skips. Input in the first 700 ms after the screen or a following sheet opens is ignored, and
  held keys do not repeat, so the button a game is played with never saves or skips by accident
  (`apps/web/lib/arcade/scoreEntry.ts`).
- **Shelf:** recently played first, a NEW badge for three days, the best score on each cartridge
  (`GET /v1/leaderboards/summary`, one request for the whole shelf), the leaderboard from the 🏆
  chip, a long-press or the gamepad X button.

## 5. Prompt contract

`ARCADE_PLAYABILITY_MODULE` (`apps/api/src/domain/entities/ProjectPreset.ts`) has an ARCADE SDK
section: never write touch controls or gesture code, call `configure` with the layout of the genre,
keep the HUD at the top when on-screen controls are drawn, use `fit`, listen to `pause`/`resume`,
use `vibrate`, keep progress with `load`/`save` (each ending in `.catch`), and let Space also start the game (a phone has no Enter). The Arcade's new-game
wheels write the right `configure` call for the chosen genre into the prompt
(`ARCADE_GENRES[].touch`). **Reseed presets** on every deployment that takes this change
(`docs/runbooks/PRESET_RESEED.md`).

Games generated before this change do not call `configure`: they keep their own touch controls,
if any, and the SDK draws nothing over them.

## 6. Extending

A new capability is one more method on `AndyArcade`, one more message type validated in
`parseArcadeGameMessage()`, a shell handler, and — when it stores data — an API capability with a
full `{ ownerUserId, projectId, … }` scope, as the leaderboard does. The model learns it from one
line in the prompt module; it never talks to the network itself.
