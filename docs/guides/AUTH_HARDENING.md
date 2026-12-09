# Auth Hardening Guide

## Scope

This repository now applies a compatibility-first hardening layer to authentication and session management.

Goals:

- keep existing users able to sign in without forced data migration;
- prevent refresh-token replay by rotating tokens on each refresh;
- require stronger passwords for all new credentials;
- prepare email verification for production rollout without enabling a fragile flow too early.

## What Changed

### JWT and Session Model

- Access tokens remain short-lived JWTs.
- Refresh tokens now carry a session token identifier (`sid`).
- The API stores only the hashed refresh token value in MongoDB.
- Each successful refresh rotates both the refresh token hash and the `sid`.
- Replaying an older refresh token after a successful rotation must fail.

### Legacy Refresh Compatibility

- Older refresh tokens without `sid` are still accepted during the transition.
- On the first successful refresh, the session is upgraded to the new `sid`-based model.

### Password Policy

- New passwords must be at least 12 characters long.
- New passwords must include uppercase, lowercase, number, and symbol characters.
- New accounts are stored with the current password policy version.
- Older accounts without the current password policy version are treated as legacy accounts.

### Legacy Password Upgrade Flow

- Legacy users can still sign in.
- Login responses include `requiresPasswordChange`.
- The web app opens a mandatory password change dialog for those users.
- After a successful password change, all sessions are revoked and the user must sign in again.

## Email Verification and Password Reset (SP1)

Built as phase SP1 of [SERVICE_PLANS_AND_PAYMENTS.md](../specs/SERVICE_PLANS_AND_PAYMENTS.md) §2
("SP1 as built" lists every endpoint, limit and code).

- `PlatformConfig.emailVerificationRequired` is the switch read by login and refresh (default on for
  a new installation). `AUTH_BYPASS_EMAIL_VERIFICATION=true` is a development override only.
- Sign-up sends a verification link; `/register/verify` posts it when the person presses "Conferma"; the sign-in page offers "Invia di
  nuovo" to an unverified account. "Password dimenticata?" leads to `/login/forgot` and the e-mailed
  link to `/login/reset`.
- The e-mails are `critical` under the daily cap (PROJECT_HUB_SPEC.md §6.1) and need
  `MAIL_TRANSPORT=smtp`; without it the superadmin verifies accounts by hand in `/admin/users`.
- A password reset, a password change, a superadmin password reset and a block revoke every session
  and every access and refresh token issued before them: they raise `User.tokenVersion` (the `tv`
  claim, checked by `authMiddleware` and `RefreshSession`) before the password changes.
- Verification and reset links are bound to the address they were mailed to and die when it changes;
  issuing one is atomic per account and purpose.

## API Contract Summary

### Login

`POST /v1/auth/login`

Response includes:

- `accessToken`
- `refreshToken`
- `projects` (may be empty: a new account owns no project until it starts one from Vibe or a template)
- `requiresPasswordChange`
- `emailVerificationRequired`

Refusals after a correct password: 403 `ACCOUNT_SUSPENDED` (blocked, no tokens) and 403
`EMAIL_NOT_VERIFIED` (while verification is required). An unknown address and a wrong password get
the same 401, in the same time.

A login is not bound to a project. Project-scoped requests carry `x-project-id`, verified by the
sandbox middleware on every call.

### Refresh

`POST /v1/auth/refresh`

Response includes:

- rotated `accessToken`
- rotated `refreshToken`
- `requiresPasswordChange`

### Change Password

`POST /v1/auth/change-password`

Requires bearer authentication.

Request:

```json
{
  "currentPassword": "current-secret",
  "newPassword": "NewSecret#2026"
}
```

Response:

```json
{
  "reauthRequired": true,
  "requiresPasswordChange": false
}
```

## Environment Notes

Keep these values aligned with the current model:

- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `JWT_ACCESS_TTL`
- `JWT_REFRESH_TTL`
- `AUTH_BYPASS_EMAIL_VERIFICATION`

Use strong secrets and never reuse low-entropy placeholder values in shared or production environments.
