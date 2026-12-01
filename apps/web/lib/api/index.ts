/**
 * Public barrel re-export.
 * Consumers use `import { ... } from '@/lib/api'` unchanged.
 */
export * from "./auth";
export * from "./projects";
export * from "./assets";
export * from "./conversations";
export * from "./llm";
export * from "./snapshots";
export * from "./exports";
export * from "./wysiwyg";
export * from "./logs";
export * from "./health";
export * from "./publish";
export * from "./user";
export * from "./pipelines";
export * from "./notifications";
// ApiError is part of the public surface
export { ApiError } from "./call";
export * from "./admin";
export * from "./cost";
export * from "./vibecore";
export * from "./datasets";
export * from "./brand";
export * from "./preferences";
export * from "./didactic";
export * from "./forms";
export * from "./workSessions";
export * from "./backgroundRuns";
export * from "./projectData";
export * from "./projectRecords";
export * from "./siteData";
