/**
 * The Arcade SDK is the `arcade` module of the platform runtime in `@andy-code-cat/contracts`
 * (arcade.ts, andyRuntime.ts), because the API delivers the same bundle to published games and
 * ZIP exports. This module re-exports the message contract for the web app; the shell loads the
 * SDK through `buildPreviewDoc(..., { forceModules: ["arcade"] })`.
 */
export {
    ARCADE_GAME_SOURCE, ARCADE_KEY_CODES, ARCADE_SHELL_SOURCE, ARCADE_SDK_VERSION, parseArcadeGameMessage,
    type ArcadeGameConfig, type ArcadeGameMessage, type ArcadeKeyCode,
} from "@andy-code-cat/contracts";
