/**
 * UserPreferences — persistent account-level user settings.
 * Stored in a separate collection (1:1 with User, created on demand).
 * Separated from UserStyleProfile (style/aesthetic) and BrandAsset (brand assets).
 * Does NOT modify the User entity to preserve backward compatibility.
 */

export interface UserPreferences {
    id: string;
    userId: string;

    /**
     * The interface language the user chose (BCP-47; the web app applies "it" and "en"). Absent
     * until the user picks one: the browser's language is used meanwhile
     * (ACCOUNT_HUB_AND_PROJECT_TREE.md §9, AH0 "saved language"). Read by no prompt.
     */
    preferredLanguage?: string;

    /** Default LLM model identifier (e.g. "deepseek-v3"). Optional. */
    preferredModel?: string;

    /** Default LLM provider key (e.g. "siliconflow"). Optional. */
    preferredProvider?: string;

    createdAt: Date;
    updatedAt: Date;
}

export type CreateUserPreferencesInput = Pick<UserPreferences, "userId"> &
    Partial<Pick<UserPreferences, "preferredLanguage" | "preferredModel" | "preferredProvider">>;

export type UpdateUserPreferencesInput = Partial<
    Omit<UserPreferences, "id" | "userId" | "createdAt" | "updatedAt">
>;
