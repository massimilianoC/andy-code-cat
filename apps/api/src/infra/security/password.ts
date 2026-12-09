import bcrypt from "bcryptjs";

const SALT_ROUNDS = 12;

/**
 * A bcrypt hash with the same cost as real ones, of a random value nobody knows. Comparing a
 * password against it costs what a real comparison costs, so a sign-in for an unknown address
 * takes as long as one with a wrong password (SERVICE_PLANS_AND_PAYMENTS.md §2.5). Not a secret.
 */
export const DUMMY_PASSWORD_HASH = "$2a$12$o4BlXzrOnUZSPf6cYfDZxu6hTyyrIjN89HvL0IIYWbo8NSyjcHnJ6";

export async function hashPassword(rawPassword: string): Promise<string> {
    return bcrypt.hash(rawPassword, SALT_ROUNDS);
}

export async function verifyPassword(rawPassword: string, hash: string): Promise<boolean> {
    return bcrypt.compare(rawPassword, hash);
}

/** Spends one real comparison and always answers false: the unknown-address path of a sign-in. */
export async function verifyPasswordForUnknownAccount(rawPassword: string): Promise<false> {
    await bcrypt.compare(rawPassword, DUMMY_PASSWORD_HASH);
    return false;
}
