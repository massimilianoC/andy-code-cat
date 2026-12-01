import { z } from "zod";

/**
 * Where the owner hears about new data collected by a project (docs/specs/PROJECT_HUB_SPEC.md §5):
 * in the app's notification panel and, once form e-mail is live, by e-mail.
 */
export const projectNotificationChannelsSchema = z.object({
    inApp: z.boolean(),
    email: z.boolean(),
}).strict();

export const projectNotificationSettingsSchema = z.object({
    formSubmissions: projectNotificationChannelsSchema,
}).strict();

export type ProjectNotificationChannelsDto = z.infer<typeof projectNotificationChannelsSchema>;
export type ProjectNotificationSettingsDto = z.infer<typeof projectNotificationSettingsSchema>;

/** What applies until the owner changes it. */
export const DEFAULT_PROJECT_NOTIFICATION_SETTINGS: ProjectNotificationSettingsDto = {
    formSubmissions: { inApp: true, email: true },
};
