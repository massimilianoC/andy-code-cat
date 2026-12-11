/**
 * One collection, three kinds of project (docs/specs/KIOSK_MODE.md §12.4,
 * docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §1).
 *
 * A project with an artifact (site, app, game) has no `kind`. A kiosk is a project of kind
 * `"kiosk"`: its content is a shelf of other projects and its configuration, never generated
 * versions. The account's project is of kind `"account"`, one per user (AH1). The project
 * repository sees only artifact projects (and, for the routes that work on any project's identity,
 * kiosks); the kiosk repository sees only kiosks; the account project repository only account
 * projects. Every artifact use case (generate, publish, export, workspace) therefore cannot reach a
 * kiosk or an account project, and no list of projects can show one, with no check of its own.
 */
export const PROJECTS_COLLECTION = "projects";

export const KIOSK_PROJECT = { kind: "kiosk" } as const;

export const ACCOUNT_PROJECT = { kind: "account" } as const;

export const ARTIFACT_PROJECT = { kind: { $exists: false } } as const;

/**
 * An artifact project or a kiosk: the projects whose identity (brief and style, media, cover,
 * analytics, costs) the kiosk-aware routes read. Never an account project (AH1: its sections are the
 * Account Hub's, on the account routes).
 */
export const ARTIFACT_OR_KIOSK_PROJECT = { kind: { $in: [null, "kiosk"] } } as const;
