/**
 * One collection, two kinds of project (docs/specs/KIOSK_MODE.md §12.4).
 *
 * A project with an artifact (site, app, game) has no `kind`. A kiosk is a project of kind
 * `"kiosk"`: its content is a shelf of other projects and its configuration, never generated
 * versions. The project repository sees only artifact projects; the kiosk repository sees only
 * kiosks. Every artifact use case (generate, publish, export, workspace) therefore cannot reach a
 * kiosk, with no check of its own.
 */
export const PROJECTS_COLLECTION = "projects";

export const KIOSK_PROJECT = { kind: "kiosk" } as const;

export const ARTIFACT_PROJECT = { kind: { $exists: false } } as const;
