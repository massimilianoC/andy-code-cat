import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * Type-scale tokens defined in tailwind.config `theme.extend.fontSize`. tailwind-merge does not
 * read the config, so without this it treats `text-caption`, `text-body`, … as text colours and
 * drops them when a `text-<colour>` follows. Keep in sync with tailwind.config.
 */
export const TYPE_SCALE_TOKENS = ["caption", "label", "body", "title-sm", "title", "hero"] as const;

const twMerge = extendTailwindMerge({
    extend: {
        classGroups: {
            "font-size": [{ text: [...TYPE_SCALE_TOKENS] }],
        },
    },
});

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}
