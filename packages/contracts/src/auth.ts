import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 12;
export const CURRENT_PASSWORD_POLICY_VERSION = 2;
export const passwordPolicyDescription = "Use at least 12 characters with uppercase, lowercase, number, and symbol.";

export const strongPasswordSchema = z.string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`)
  .max(128)
  .regex(/[a-z]/, "Password must include at least one lowercase letter")
  .regex(/[A-Z]/, "Password must include at least one uppercase letter")
  .regex(/[0-9]/, "Password must include at least one number")
  .regex(/[^A-Za-z0-9]/, "Password must include at least one symbol");

export const registerSchema = z.object({
  email: z.string().email(),
  password: strongPasswordSchema,
  firstName: z.string().min(1).max(80).optional(),
  lastName: z.string().min(1).max(80).optional(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(128),
  newPassword: strongPasswordSchema,
}).refine((input) => input.currentPassword !== input.newPassword, {
  message: "New password must be different from the current password",
  path: ["newPassword"],
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

// ── Account basics (SERVICE_PLANS_AND_PAYMENTS.md §2, phase SP1) ───────────────────────────────────

/**
 * Lifetimes of the single-use account tokens. A link token is 32 random bytes (base64url), stored
 * as its sha256 only; a new token of the same purpose voids the older ones.
 */
export const AUTH_TOKEN_TTL_MS = {
  verify_email: 24 * 60 * 60 * 1000,
  password_reset: 30 * 60 * 1000,
} as const;
export type AuthTokenPurpose = keyof typeof AUTH_TOKEN_TTL_MS;

/** A link token as it travels in a URL fragment and in a request body (43 base64url characters). */
export const accountLinkTokenSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{32,128}$/, "Invalid token");

/** A version label of the platform terms or privacy notice, as the operator sets it (e.g. "2026-12-11"). */
export const platformTermsVersionSchema = z.string().trim().min(1).max(64);

/**
 * Registration also carries `hp`, a honeypot field the form hides from people: a bot that fills it
 * gets the same answer as everyone and nothing is created. `termsVersion` and `privacyVersion` are
 * the versions of the terms and privacy notice the form showed and the person accepted; they are
 * required only while the installation enforces acceptance (SERVICE_PLANS_AND_PAYMENTS.md §2.7).
 */
export const registerRequestSchema = registerSchema.extend({
  hp: z.string().max(200).optional(),
  termsVersion: platformTermsVersionSchema.optional(),
  privacyVersion: platformTermsVersionSchema.optional(),
});

/** Verification resend and password-reset request: one address, always answered 202. */
export const accountEmailRequestSchema = z.object({
  email: z.string().trim().email().max(254),
});

export const verifyEmailSchema = z.object({
  token: accountLinkTokenSchema,
});

export const passwordResetConfirmSchema = z.object({
  token: accountLinkTokenSchema,
  newPassword: strongPasswordSchema,
});

export type RegisterRequestInput = z.infer<typeof registerRequestSchema>;
export type AccountEmailRequestInput = z.infer<typeof accountEmailRequestSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type PasswordResetConfirmInput = z.infer<typeof passwordResetConfirmSchema>;

/**
 * The one answer of every address-based account endpoint (register, verification resend, reset
 * request): same status (202) and same body whether or not the address has an account.
 */
export interface AccountRequestAcceptedDto {
  accepted: true;
}

/** Error codes of the account endpoints the web app reacts to. */
export const ACCOUNT_ERROR_CODES = {
  /** Correct password, address not verified while verification is required (403). */
  emailNotVerified: "EMAIL_NOT_VERIFIED",
  /** Correct password, account blocked by the superadmin (403); no tokens are issued. */
  accountSuspended: "ACCOUNT_SUSPENDED",
  /** A verification or reset token that is unknown, used or expired (400); one code, no detail. */
  tokenInvalid: "TOKEN_INVALID",
  /** Registration without accepting the current terms and privacy notice, while enforced (400). */
  termsNotAccepted: "TERMS_NOT_ACCEPTED",
} as const;

/**
 * Platform terms acceptance at registration (SERVICE_PLANS_AND_PAYMENTS.md §2.7, §5.2). Stored in
 * `PlatformConfig.terms`; enforced only when `required` is true and every other field is set.
 */
export interface PlatformTermsSettings {
  required: boolean;
  termsVersion: string;
  termsUrl: string;
  privacyVersion: string;
  privacyUrl: string;
}

/** Web paths of the account pages; a link's token travels in the fragment (`#t=…`), never in the query. */
export const ACCOUNT_LINK_PATHS = {
  verifyEmail: "/register/verify",
  passwordReset: "/login/reset",
  forgotPassword: "/login/forgot",
  login: "/login",
} as const;
