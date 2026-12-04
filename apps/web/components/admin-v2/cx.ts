import { clsx, type ClassValue } from "clsx";

/**
 * Joins classes without tailwind-merge. `cn` (twMerge) does not know the type-scale tokens
 * (`text-caption`, `text-label`, `text-body`, `text-title…`) and drops them as if they were colours
 * when a `text-<colour>` follows; for our own class lists, where nothing needs overriding, a plain
 * join keeps both.
 */
export function cx(...inputs: ClassValue[]): string {
    return clsx(inputs);
}
