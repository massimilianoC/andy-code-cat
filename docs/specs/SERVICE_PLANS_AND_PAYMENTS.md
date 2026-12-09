# Service Plans, Limits and Payments

**Status:** Proposal (2026-12-09). **SP1 built 2026-12-09** (§2.6 "SP1 as built"); SP2–SP6 are not
built. §1 describes the code as it was before SP1.
**Risk tier:** critical (authentication, account security, payments, secrets, paid provider calls;
AGENTS.md "Proportional Spec-First Delivery").
**Takes over:** the plan and limit enforcement left open in [SUPER_ADMIN_SPEC.md](SUPER_ADMIN_SPEC.md)
(`UserLimits` stored, not enforced; TODO 1) and the "payments, cards, later" part of
[MONTHLY_BILLING_SPEC.md](MONTHLY_BILLING_SPEC.md) (§4 "Later", §5). Those documents keep what they own:
the superadmin surface, and the statements (B1), alerts (B2) and spend modes (B3).
**Merged pending analyses** (AGENTS.md point 6): the ROADMAP legal item (platform terms, terms acceptance
at registration), the critical e-mail tier of [PROJECT_HUB_SPEC.md](PROJECT_HUB_SPEC.md) §6.1 (ready, unused),
the per-user cost cap of [COST_TRANSACTION_LEDGER_SPEC.md](COST_TRANSACTION_LEDGER_SPEC.md) §8, and the
installer's registration policy in [FIRST_INSTALL_SETUP_SPEC.md](FIRST_INSTALL_SETUP_SPEC.md).
**Kept apart, with the reason:** payments *inside published sites* ([BAAS_SERVICES_SPEC.md](BAAS_SERVICES_SPEC.md),
Stripe Connect for site owners) is a different money flow (the site owner's customers pay the site
owner); it may reuse the provider port of §4.1 later, nothing more. Multi-domain publication
([MULTI_DOMAIN_PUBLICATION.md](MULTI_DOMAIN_PUBLICATION.md)) stays postponed: nothing here depends on it.

Placeholders: `<service-domain>` is the hosted service's domain, `<brand-domain>` the brand and
open-source site. Real domains, prices and keys are kept out of this repository.

## 0. Owner decisions (2026-12-09), fixed

1. **One instance, one service domain.** The hosted service is one installation of the app at
   `https://<service-domain>`: the apex serves the home, sign-up, sign-in and the app; client sites are
   served on `{label}.<service-domain>` (subdomain mode, as today). The brand and open-source site lives
   on `<brand-domain>` and links either to the service or to self-hosting instructions.
2. **A module of the open-source app, configured as data.** Plans, limits, usage, subscriptions and
   payments are part of the app: the plan catalogue, prices and limits live in `PlatformConfig`; the
   payment keys live in the environment. The module is **off by default**. A self-hoster can sell their
   own instance with their own payment account, or leave it off and get today's behaviour exactly.
   Nothing in code is specific to the hosted service.
3. **First adopters are charged monthly from the statements** (MONTHLY_BILLING B1), no top-up yet.
   Account blocking exists and is reused (§5.5 explains how a billing hold differs from an abuse block).

## 1. What existed before SP1 (verified in code, develop 2026-12-09)

The account findings below are fixed by SP1 (§2.6); the rest still holds.

**Accounts.** `RegisterUser` creates the account with `emailVerified = AUTH_BYPASS_EMAIL_VERIFICATION`
and answers **409 "Email already in use"** for a known address (an enumeration oracle). No e-mail is sent:
a superadmin verifies new accounts by hand (or the `mongosh` promotion). `LoginUser` answers a uniform
401 for an unknown address or a wrong password, but returns at once for an unknown address (no hash
computed: a timing oracle), then refuses an unverified account with 403. It reads the **environment**
bypass, not `PlatformConfig.emailVerificationRequired`, which is stored and read by nothing.
`ChangePassword` needs the current password and revokes every session. There is **no password reset,
no verification e-mail, no second factor**. Rate limits (`AUTH_RATE_LIMITS`, `authRoutes.ts`): login
failures 10 per e-mail and 50 per IP per 15 min, 10 registrations per IP per hour, in-memory counters.

**Blocking.** `isBlocked` is checked by `authMiddleware` on every request ("Account suspended", 403), by
`RefreshSession`, by the background-run steps, the form and site-data routes and the kiosk read; a
blocked owner's published sites answer 403. `BlockUser` revokes the sessions. `LoginUser` itself does
not check it (tokens are issued, then every call is refused).

**Limits.** `UserLimits { maxProjects, maxMonthlyTokensK, maxStorageMb, maxPublishedSites, plan, planExpiresAt }`
with `plan ∈ free | pro | enterprise | unlimited`, all `-1` by default. Stored, editable by the superadmin
(`PATCH /v1/admin/users/:userId/limits`), shown as "Not enforced", **not copied to new accounts and not
checked anywhere**. There is no monthly cost cap field (`maxMonthlyCostEur` exists only in the ledger
spec §8 and in MONTHLY_BILLING §3.6). What *is* enforced today: per project 50 files and a byte quota
(`UploadProjectAsset`), background runs per user and a per-run cost cap (`PlatformConfig.backgroundRuns`),
the kiosk guests' monthly count and spending cap (KIOSK_MODE §11).

**Money.** The ledger (`cost_transactions`) is the single source of every figure; B1 closes one
immutable statement per account and month (Europe/Rome, closed on day 3) with `chargeCents` and a
`contentHash`. No spend mode, no threshold, no payment.

**E-mail.** `email_outbox` with a daily cap and three priorities; the `critical` tier (verification,
codes, reset, account security) is reserved and has no kind yet. A final failure keeps its body
14 days for a manual retry.

**Public pages.** `apps/web/app/(public)`: the home (logo, tagline, "Accedi" / "Registrati"), `/login`,
`/register`. No pricing, no terms. New root segments must join `RESERVED_ROOT_SEGMENTS`
(`packages/contracts/src/publish.ts`), because a published site may be addressed as `/{slug}/`.

## 2. Account basics for a public service (phase SP1, SP2)

Everything here applies whether the plans module is on or off: a self-hoster with open registration
needs it too. The e-mails are new kinds in `EMAIL_TYPES`, all `critical`.

### 2.1 Tokens

One collection `auth_tokens { userId, purpose, tokenHash, emailHash, expiresAt, usedAt?, attempts, createdAt }`,
TTL index on `expiresAt`. Purposes: `verify_email` (24 h), `password_reset` (30 min), `login_otp`
(10 min). A link token is 32 random bytes (base64url), stored as sha256; an OTP is 6 digits stored as
HMAC-SHA256 with a server key (a plain hash of 6 digits is reversible by enumeration). Single use; a new
token of the same purpose voids the older ones.

**Links carry the token in the fragment** (`https://<service-domain>/register/verify#t=…`): the page
reads it and POSTs it. A fragment never reaches access logs, proxies or `Referer`. Pages live under the
existing `/register` and `/login` segments, so no new reserved root segment is needed.

**Mail hygiene for secrets.** A critical mail that carries a token or code: its body is removed as soon
as it is handed to the transport *and* on final failure (no manual retry; the user asks for a new one);
the drainer marks it `expired` instead of sending it once its token has expired (a mail deferred by the
daily cap to the next day would otherwise deliver a dead link). The log never holds the token.

### 2.2 Verification e-mail at sign-up

- `POST /v1/auth/register` **always answers 202** "Controlla la tua casella" with the same body. A new
  address gets the account and a `account_verify_email` mail; a known address gets a
  `account_signup_existing` mail ("someone tried to register with this address: sign in, or reset the
  password") instead, at most once per 24 h per address. The 409 goes.
- `POST /v1/auth/verify-email { token }` → marks the account verified; 400 `TOKEN_INVALID` for any
  bad, used or expired token (one code, no detail).
- `POST /v1/auth/verify-email/resend { email }` → always 202.
- `PlatformConfig.emailVerificationRequired` becomes **the** switch read by `LoginUser`;
  `AUTH_BYPASS_EMAIL_VERIFICATION` stays a development override. The superadmin's manual "verified"
  action stays (operator support, mail outages).
- The sign-in page for an unverified account (403 after a correct password, as today) offers "Invia di
  nuovo".

### 2.3 Password reset

- `POST /v1/auth/password-reset/request { email }` → always 202; a mail only for an existing, not
  blocked account.
- `POST /v1/auth/password-reset/confirm { token, newPassword }` → sets the password with the current
  policy version, revokes every session (as `ChangePassword`), voids the account's other reset tokens,
  marks the e-mail verified (the link proved the mailbox), sends `account_password_changed`.
- The 2FA state is unchanged by a reset: an account with 2FA still needs the code at the next sign-in.

### 2.4 Two-factor by e-mail code (SP2)

- **Opt-in** from the account's security settings (the row that opens `PasswordChangeDialog` today):
  enabling or disabling asks for the password and a code sent at that moment. Stored on the user as
  `twoFactor { method: "email_otp", enabledAt }`.
- **Sign-in:** after a correct password, an account with 2FA gets no tokens but
  `200 { challenge: { id, method: "email_otp" } }` and a `account_login_code` mail;
  `POST /v1/auth/login/otp { challengeId, code }` issues the session as `LoginUser` does today.
  5 wrong codes void the challenge; "send again" at most 3 times per challenge, 60 s apart.
- **Policy** `PlatformConfig.auth.twoFactor = "optional" | "required_superadmin" | "required"`
  (default `optional`). Under `required`, an account without 2FA is walked through enabling it at its
  next sign-in.
- **Recovery** when the mailbox is lost: the superadmin disables 2FA on the account (audited, the user is
  notified at the account address). No recovery codes in the first version.
- **Cost of the policy:** every sign-in with 2FA spends one critical mail. With the default daily cap
  (90, 20 reserved to critical) `required` for every user does not scale; the cap must be sized first
  (§9 decision 7).

### 2.5 Rate limits and answers that reveal nothing

Through the existing `authLimiter`: verification resend and reset request 3/h per address and 10/h per
IP; OTP check 10 per 15 min per IP besides the 5 per challenge; registration as today. Every
address-based endpoint answers the same body and status whether or not the account exists; `LoginUser`
computes a dummy hash for an unknown address so the timing matches; `LoginUser` refuses a blocked account
before issuing tokens. A honeypot field on the register form (as the form and kiosk routes do);
a challenge provider (captcha) only as an adapter, off by default, if abuse appears. Known limit, as
elsewhere: in-memory counters assume one API instance.

### 2.6 SP1 as built (2026-12-09)

**Endpoints** (`presentation/http/routes/authRoutes.ts`; schemas in `packages/contracts/src/auth.ts`):

| Endpoint | Answer | Limits (`AUTH_RATE_LIMITS`) |
|---|---|---|
| `POST /v1/auth/register` | always **202** `{ accepted: true }` (was 201 `{ user }` / 409); 403 while `registrationOpen` is false | 10 per IP per hour (unchanged) |
| `POST /v1/auth/verify-email { token }` | 200 `{ verified: true }`; 400 `TOKEN_INVALID` | `tokenChecksPerIp` 30 per 15 min |
| `POST /v1/auth/verify-email/resend { email }` | always 202 `{ accepted: true }`, answered before the lookup (the work runs after the answer) | `accountMailsPerEmail` 3 and `accountMailsPerIp` 10 per hour, own counters |
| `POST /v1/auth/password-reset/request { email }` | always 202 `{ accepted: true }`, answered before the lookup | 3 per address and 10 per IP per hour, own counters |
| `POST /v1/auth/password-reset/confirm { token, newPassword }` | 200 `{ reauthRequired: true }`; 400 `TOKEN_INVALID`; 400 `VALIDATION_ERROR` for a weak password (the link stays usable) | 30 per IP per 15 min |
| `POST /v1/auth/login` | as before; 403 `ACCOUNT_SUSPENDED` for a blocked account (no tokens, no session); 403 `EMAIL_NOT_VERIFIED` with an Italian `userMessage` | as before |
| `POST /v1/auth/refresh` | 403 `ACCOUNT_SUSPENDED` / `EMAIL_NOT_VERIFIED` (codes added); 401 `SESSION_REVOKED` for a token older than the account's last revocation | as before |

**Tokens.** `auth_tokens` (`MongoAuthTokenRepository`, indexes ensured at boot: unique `tokenHash`,
`userId+purpose`, unique partial `slot`, TTL on `expiresAt`) with purposes `verify_email` (24 h) and
`password_reset` (30 min) (`AUTH_TOKEN_TTL_MS`); `login_otp` comes with SP2. `AuthTokens`
(application/auth) issues 32 random bytes in base64url and stores the sha256 only. Issuing is atomic:
the account's one unused token of a purpose holds the `slot` `<userId>:<purpose>` (unique), and a new
issue is one upsert on it, so concurrent issues leave exactly one usable token; using a token removes
its slot. Consuming is atomic too (`findOneAndUpdate` on unused and unexpired: two concurrent uses, one
wins). Each token stores `emailHash`, the hash of the address it was mailed to, and is refused when the
account's address differs at use; a superadmin address change (`UpdateUserProfile`) also deletes the
account's unused tokens.

**E-mails** (`application/auth/AccountEmails.ts`, Italian text, all `critical` in
`EMAIL_TYPE_PRIORITY`): `account_verify_email`, `account_signup_existing` (at most one per address per
24 h, counted on the outbox), `account_password_reset`, `account_password_changed`. Links go to the
web app origin: the first https origin of `CORS_ORIGIN`, else its first http origin, else
`PUBLIC_API_BASE_URL` (`accountAppOrigin`, `composition/composeAccount.ts`); pages `/register/verify`,
`/login/forgot`, `/login/reset` (`ACCOUNT_LINK_PATHS`). The outbox idempotency key names the token
record, never the token. Without `MAIL_TRANSPORT=smtp` no token is issued and nothing is queued: the
superadmin's manual verification (`PATCH /v1/admin/users/:userId/profile { emailVerified }`) is the way
in, as before.

**Mail hygiene.** Outbox items carrying a token store `secretExpiresAt`. The body is removed when the
item is handed over (as every item) and on final failure (`markFailed` with no retry; `requeueFailed`
then refuses it). The drainer turns every queued item past its `secretExpiresAt` into the new status
**`expired`** (body removed, no daily-cap slot taken) at each tick and when it claims one; the
superadmin's e-mail log filters and labels it. Nothing logs a token (asserted over the end-to-end test run).

**Enumeration and timing.** Registration hashes the password before looking the address up, on every
path, and a honeypot field (`hp`, hidden on the form) answers 202 and creates nothing. A concurrent
registration that loses the unique index answers like a known address. The account mails asked by
address (registration, resend, reset request) are queued after the answer is written
(`AfterAnswer`, `application/auth/AfterAnswer.ts`: next event-loop turn, failures logged without the
address); the resend and the reset request answer before even looking the address up. Sign-in compares the password
against `DUMMY_PASSWORD_HASH` (same bcrypt cost) for an unknown address; an unknown address and a
wrong password get the same 401 body.

**Sessions.** `User.tokenVersion` (absent = 0) is carried in every access and refresh token as the
`tv` claim. Every revocation raises it atomically (`$inc`): the reset confirm, `ChangePassword`, the
superadmin's password reset and a block. Each of them revokes first (raise the version, delete every
session) and only then sets the password, so no old token outlives the new password. `authMiddleware`
and `RefreshSession` refuse a token whose `tv` differs (401 `SESSION_REVOKED`), so a stolen access
token does not outlive a reset by up to its TTL. A refresh racing a revocation signs its new pair with
the version it checked the presented token against, never a fresher one: whatever it mints carries the
old version and is refused. The reset confirm also marks the address verified, voids the other reset
links and sends `account_password_changed`.

**The verification switch.** `PlatformConfig.emailVerificationRequired` is read by `LoginUser` and
`RefreshSession` (`platformEmailVerificationPolicy`); absent (no document) it is **true**, and a new
config document is created with true. `AUTH_BYPASS_EMAIL_VERIFICATION` defaults to `false` and, set to
`true`, overrides the switch (development only; production logs an insecure-setting warning; new
accounts are then created verified). **Existing installations:** before SP1 the stored value was read
by nothing. At its first boot with SP1 the api adopts, once, the behaviour the installation had into
the stored value (`emailVerificationRequired = AUTH_BYPASS_EMAIL_VERIFICATION !== "true"`, unset
counting as the old default `"true"`) and marks the document (`emailVerificationSwitchSince`); from
then on only the stored value (the admin toggle) decides. An installation without a config document
gets the default (on). Existing unverified accounts stay unable to sign in while the switch is on, and
can now verify themselves from the sign-in page ("Invia di nuovo") when mail is configured.

**Web.** `/login` shows the "verify your e-mail" state with "Invia di nuovo" on
`EMAIL_NOT_VERIFIED`, a suspended notice on `ACCOUNT_SUSPENDED`, a "Password dimenticata?" link and,
after sign-up, the same notice for a new and a known address, with the address prefilled from the
tab's sessionStorage (an address never travels in a URL). Pages `/register/verify`, `/login/forgot`,
`/login/reset` read the token from the fragment and remove it from the address bar; `/register/verify`
posts it only when the person presses "Conferma" (a mail scanner opening the link spends nothing).
Built from `components/account/` (`AccountPageCard`, `AccountNotice`, `AccountEmailRequestForm`,
governed by the UI rules test) and the public layout; no new reserved root segment.

**Not in SP1:** 2FA (SP2), captcha adapter (§2.5, only if abuse appears), terms acceptance (SP5).

## 3. Plan catalogue and limits (phase SP3)

### 3.1 The catalogue is data

```ts
// PlatformConfig.plans — absent or enabled:false = module off (today's behaviour, nothing enforced)
interface PlansConfig {
    enabled: boolean;
    defaultPlanId: string;           // given at sign-up and when a plan lapses
    graceDays: number;               // failed payment → suspension (§4.6), default 14
    currency: "EUR";
    pricesIncludeVat: boolean;       // how the pricing page states prices (§9 decision 5)
    plans: PlanDefinition[];
}
interface PlanDefinition {
    id: string;                      // slug: "first-adopter", "free", "pro"…
    name: string;
    description: string;
    status: "active" | "retired";    // retired: kept by who has it, never offered
    public: boolean;                 // shown on the pricing page
    selfServe: boolean;              // can be bought by the user; else assigned by the superadmin
    sortOrder: number;
    limits: {
        maxProjects: number;         // -1 = unlimited, as UserLimits
        maxPublishedSites: number;
        maxStorageMb: number;
        maxMonthlyTokensK: number;
        maxMonthlyCostEur: number;   // the B2 threshold
        onCostCap: "alert" | "block";
    };
    price: {
        fixedMonthlyCents: number;   // 0 = no subscription fee
        usage: "statement" | "none"; // "statement": the closed statement is charged (§4.3)
    };
    providerPriceRef?: string;       // the provider's price id for the fixed fee; not a secret
}
```

Validated by a zod schema in `packages/contracts` and saved through the existing `PATCH /v1/admin/config`
(per-section merge, as the other sections). `defaultUserLimits` is retired in favour of `defaultPlanId`.

### 3.2 The user's plan and overrides

`User.limits` keeps its shape and gains `planId` (string, replacing the `plan` enum) and
`maxMonthlyCostEur`. A field the superadmin sets on the user is an **override**; absent fields come from
the plan. One pure resolver, `resolveEffectiveLimits(user, plansConfig, now)`:

- module off → every limit `-1` (nothing enforced, as today);
- `planExpiresAt` passed → the `defaultPlanId` plan (for plans the superadmin gives for a time, e.g. a
  trial; paid plans follow the subscription instead, §4.4);
- per field: user override, else plan, else `-1`.

`RegisterUser` sets `planId = defaultPlanId` (closing SUPER_ADMIN TODO 1). The superadmin assigns any
plan, retired and non-public ones included, and sets overrides from the user panel (the existing
"Not enforced" notice goes when the module is on). Writes record `updatedByUserId`.

### 3.3 Enforcement points

One application service `PlanLimits` (`assertWithin(userId, limit)`) reads the resolver and a usage
probe; the use cases below call it before doing anything. No prompt code changes: the checks sit at the
entry points, before any builder or dispatch (PP-024–PP-029); when the single prompt pipeline exists,
the paid-call check moves into its one dispatch.

| Limit | Checked in | Measured as | Notes |
|---|---|---|---|
| `maxProjects` | `ManageProject` create, `DuplicateProject`, the Vibe draft creation (`vibecoreRoutes`), `StartVibeBackgroundRun` when it creates the project, `LaunchGuidedProject` | non-deleted projects of the account | kiosk guest drafts count (they are the owner's projects); a guest sees only `KIOSK_GUEST_UNAVAILABLE` |
| `maxPublishedSites` | `PublishProject` when the project has no live deployment | live deployments of the account | republishing a live site is always allowed |
| `maxStorageMb` | `UploadProjectAsset`, brand asset and brand document uploads, `DownloadExternalImageAsProjectAsset` | sum of the account's stored assets | generated images are counted, never refused mid-run (the cost cap bounds them); the per-project quota stays |
| `maxMonthlyCostEur` | the **paid-call gate** (below) | ledger `totalEur` of the account, current Europe/Rome month | the same figure as the statement draft; kiosk guest rows included |
| `maxMonthlyTokensK` | the paid-call gate | ledger tokens, same month | kept for compatibility; §9 decision 4 |
| `planExpiresAt` | the resolver | — | |

**The paid-call gate** is MONTHLY_BILLING B3's single check, `AccountSpendGate.assertMaySpend(userId)`,
called where a user starts paid work: background run start, workspace turn start, image generation and
regeneration, chat, didactic questions, prompt optimisation, enrichment, the kiosk guest start (for the
kiosk owner). It refuses when the account is suspended for billing (§4.6), in spend mode `blocked`, or
over a cost or token limit whose plan says `block`. Like the kiosk cap it is **soft**: work already
running finishes, so a month may close a little over the cap. `onCostCap: "alert"` only feeds the B2
alerts (50/80/100 %).

**Over limit after a downgrade:** nothing is deleted or unpublished; new creations of that kind are
refused until the account is back under the limit, and "Il tuo piano" says so.

### 3.4 Refusals

One shape through `HttpError`: **402** `PLAN_LIMIT_REACHED` with `details { limit, used, max, planId }`,
or **402** `ACCOUNT_BILLING_SUSPENDED`; Italian `userMessage` with what to do, for example:

- "Hai raggiunto il limite di 3 progetti del piano Free. Elimina un progetto o cambia piano."
- "Hai raggiunto la spesa mensile di 20 € prevista dal tuo piano: le generazioni riprendono il 1° del
  mese, o subito cambiando piano."
- "Il pagamento di novembre non è andato a buon fine. Aggiorna il metodo di pagamento per riprendere."

The web shows them with the existing error toast plus a "Vedi il tuo piano" link. Kiosk guests never see
the owner's plan (`KIOSK_GUEST_UNAVAILABLE`).

### 3.5 "Il tuo piano" in Consumi

A section at the top of the Consumi tab (`UsageDashboard`), built from the existing KPI and usage
components: plan name; each limit as used / max with a bar; the month's spend against the cap (the
statement draft's figure); billing status (attivo · pagamento non riuscito, paga entro il … · sospeso);
buttons **Cambia piano** (pricing, then checkout) and **Gestisci pagamento** (the provider's portal);
"Report mensili" gains a payment column (pagato · da pagare · non riuscito · condonato). Served by
`GET /v1/users/me/plan` (`{ plan, effectiveLimits, overrides, usage, billing }`). Hidden when the module
is off.

## 4. Payments (phase SP4)

### 4.1 One provider port, Stripe first

Domain port `PaymentProvider`; first adapter `StripePaymentProvider` in `infra/payments/`:

| Port method | Stripe |
|---|---|
| `ensureCustomer(account)` | Customer (e-mail, name; `metadata.accountId`) |
| `startCheckout(account, plan)` | Checkout Session: `subscription` mode for a fixed fee, `setup` mode to save a card for usage only |
| `openPortal(customerRef)` | Customer Portal session (card, invoices, cancellation) |
| `chargeStatement(customerRef, charge)` | an invoice with one line (the statement amount), `charge_automatically`, idempotency key `stmt:{accountId}:{period}:v{version}` |
| `parseWebhook(rawBody, headers)` | signature check, then the normalised event |

Configuration: `PAYMENTS_PROVIDER=stripe|disabled` (default `disabled`), `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET` in a dedicated env file loaded by the api only (as `.env.mail`), never in
`PlatformConfig`, never in the repository. Plans store only the provider's price ids. **Andy never
sees card data**: cards are entered on the provider's hosted pages.

### 4.2 Billing data (reusing what exists)

- On the user: `billing { provider, customerRef?, subscriptionRef?, status: "none" | "active" |
  "past_due" | "suspended" | "canceled", graceUntil?, exempt?: boolean }`. The billing account is the
  user account (MONTHLY_BILLING §7.1).
- `billing_charges { accountId, period, statementVersion, contentHash, amountCents, provider,
  providerRef, status: "pending" | "paid" | "failed" | "waived" | "void", updatedAt }`, unique on
  (accountId, period, statementVersion). Closed statements stay untouched (their hash covers the
  content only); the charge points to them.
- `payment_events { provider, eventId, type, receivedAt, processedAt?, outcome }`, unique on
  (provider, eventId), TTL one year.

### 4.3 Charging the statements

When the worker closes a statement (B1, day 3) and the account has a plan with `usage: "statement"`, a
saved payment method, `chargeCents > 0` and is not `exempt`, it writes the `billing_charges` row
(`pending`) and calls `chargeStatement`. A retry with the same key never charges twice; a statement
version > 1 (a superadmin correction) charges or credits only the difference. Accounts without a card
(today's first adopters) keep being charged by the operator outside Andy from the statement, as now; the
superadmin marks the charge `paid` or `waived` by hand.

### 4.4 Plan changes

Checkout starts from the pricing page or "Cambia piano"; the plan changes **only on the webhook**, never
on the browser's return. Upgrade: immediate, the provider prorates the fixed fee. Downgrade and
cancellation: at the end of the paid period (`customer.subscription.updated/deleted`), then the account
falls to `defaultPlanId`. The superadmin can assign a plan without the provider (first adopters,
partners); such an account has no subscription to sync.

### 4.5 Webhooks

`POST /v1/payments/webhook/:provider`, mounted before `express.json` with a raw body (1 MB cap), no auth:

1. verify the signature with the webhook secret and the provider's timestamp tolerance; a bad signature
   → 400 and a log line without the body;
2. insert into `payment_events`; a duplicate `eventId` → 200, nothing done (idempotent);
3. re-read the object from the provider's API (events may arrive out of order; the provider's current
   state wins) and apply it in one update;
4. answer 2xx quickly; anything slow goes to the worker.

Events used: `checkout.session.completed`, `customer.subscription.created/updated/deleted`,
`invoice.paid`, `invoice.payment_failed`, `charge.dispute.created` (superadmin notice, no automatic
action). Others are stored and ignored.

### 4.6 Failed payments → grace → suspension

- `invoice.payment_failed` → `billing.status = past_due`, `graceUntil = now + graceDays`; bell and a
  `billing_payment_failed` mail (transactional) with the portal link; the provider keeps retrying. Everything
  works during grace; the app shows a banner.
- `invoice.paid` → `active`, `graceUntil` cleared, at any time.
- The worker (hourly, like the statement close) moves `past_due` accounts past `graceUntil` to
  `suspended`: the paid-call gate refuses with `ACCOUNT_BILLING_SUSPENDED`, new publications are
  refused, **sign-in, Consumi, statements, exports and the portal keep working** so the user can pay, and
  the published sites stay online.
- The superadmin can extend the grace, waive a charge, mark it paid, or set `exempt`.
- **Nothing is ever deleted automatically.** Taking sites offline or closing an account after a long
  suspension is a superadmin action, using the existing block (§5.5).

### 4.7 Fiscal invoicing stays outside Andy

The provider's invoice is the collection and receipt mechanism; the fiscal invoice (in Italy the
electronic invoice through the exchange system) is issued by the operator's own invoicing tool from the
statement and the payment. Andy stores the provider's references, not fiscal documents. Billing details
the fiscal invoice needs (tax id, recipient code or certified mailbox) are collected in the provider's
checkout (tax id collection, custom fields) and read by the operator from there (§9 decision 5).

## 5. Public pages, terms and abuse (phase SP5, SP6)

### 5.1 Home and pricing from the catalogue

With the module on, the home of `(public)` adds a plans section and `/pricing` renders every plan with
`public: true` and `status: "active"` from `GET /v1/public/plans` (catalogue fields only, cached one
minute): name, description, price as stated by `pricesIncludeVat`, limits in words, the CTA (Registrati
for self-serve plans with the plan preselected: after verification the user lands on checkout; "Contattaci"
for the others). With the module off the home is as today. `<brand-domain>` links to
`https://<service-domain>/` and `/pricing`; the app holds no brand-site content.

### 5.2 Terms of service and acceptable use

- `PlatformConfig.legal.platform { termsVersion, termsUrl, aupUrl, privacyUrl, abuseEmail }`, data
  like the rest; the texts are the operator's (served from `/legal/*` pages backed by configured
  Markdown, or external URLs). The repository ships no legal text for a hosted service.
- Registration requires accepting the current terms: `User.termsAccepted { version, at }`. When the
  operator raises `termsVersion`, the next sign-in shows a blocking acceptance dialog (reusing the
  password-change dialog's pattern).
- The acceptable-use policy names what is refused (illegal content, phishing and impersonation, malware,
  spam, sites that collect credentials or payments under false pretences) and the consequences.

### 5.3 Abuse handling (reusing the takedown tools)

- `abuseEmail` (for example `abuse@<service-domain>`) in the footer of the public pages and in the
  default legal page of published sites.
- `/legal/abuse`: a report form (URL, category, description, optional contact) posted to
  `POST /v1/public/abuse-reports` with the anonymous form-submit hardening stack
  (`publishedFormSubmitRoutes.ts`: per-IP limits, Origin check, body cap, honeypot, hashed IP). It
  stores an `abuse_reports` record, rings the superadmin bell and mails the operator (transactional).
- **Takedown reuses what exists:** suspend the site (`PATCH /v1/admin/deployments/:publishId/block`,
  reversible), pause the kiosk, block the account (`PATCH /v1/admin/users/:userId/block`). Additions:
  a required reason on these actions, a notice to the owner with the reason, and the report closed
  with the action taken.

### 5.4 Reserved segments

Two new root segments, `pricing` and `legal`, join `RESERVED_ROOT_SEGMENTS`; verification, reset and
code pages live under `/register` and `/login`. Before shipping, a check lists any deployment whose slug
is `pricing` or `legal` (the operator renames it).

### 5.5 Billing hold vs abuse block

`isBlocked` is the abuse and operator block: no session, sites answer 403. A billing suspension is
**not** `isBlocked`: it stops paid calls and new publications only (§4.6). The superadmin can still
block a suspended account by hand; the two states are shown side by side in the user panel.

## 6. Migration

- The module ships off: no behaviour changes on any installation until the operator turns it on.
- A catalogue seed (written only when `plans` is absent) holds one plan, `first-adopter`: every limit
  `-1`, `onCostCap: "alert"`, `price { fixedMonthlyCents: 0, usage: "statement" }`, `public: false`,
  `selfServe: false`.
- Script `apps/api/src/scripts/assign-first-adopter-plan.ts` (dry run by default, idempotent): every
  existing account without `planId` gets `first-adopter`; any value it already has in `UserLimits` is
  kept as an override and listed in the dry run. No account loses anything; nothing is deleted.
- `UserLimits.plan` values (`free`/`pro`/`enterprise`/`unlimited`) are read as `planId` until the script
  runs; `defaultUserLimits` is read as the default plan's limits until the catalogue exists.
- Today's first adopters keep the statement as now; they add a card when the operator asks, from
  "Gestisci pagamento".

## 7. Phases and estimates

| Phase | Content | Estimate |
|---|---|---|
| **SP1** | Account basics: tokens, verification e-mail, password reset, enumeration-safe register, login timing and blocked check, critical-mail hygiene, `emailVerificationRequired` read | 3–4 d |
| **SP2** | E-mail 2FA opt-in, policy, superadmin recovery | 2–3 d |
| **SP3** | Plan catalogue, resolver, enforcement points and paid-call gate (= MONTHLY_BILLING B3), "Il tuo piano", admin plan editor and user plan section, migration script | 5–6 d |
| **SP4** | Payment port, Stripe adapter, checkout, portal, webhooks, statement charges, grace and suspension | 6–8 d |
| **SP5** | Terms acceptance and versions, legal pages, abuse reports and takedown reasons | 2–3 d |
| **SP6** | Home and `/pricing` from the catalogue | 1–2 d |

About 19–26 working days in all. Order: SP1 and SP5 before registration is opened to the public; SP3
before SP4 (payments sell plans); MONTHLY_BILLING B2 (alerts) alongside SP3; SP2 any time after SP1;
SP6 last.

**Observable acceptance (summary).** SP1: a new address and a known one get the same 202 and the same
timing; the verification link works once; a reset revokes every session; no token in any log or stored
body. SP2: no tokens before the code; 5 wrong codes void the challenge. SP3: with the module off every
existing test passes unchanged; each limit refuses at its entry point with the stated code; republish is
never refused. SP4: a replayed or unsigned webhook changes nothing; a closed statement is charged once
whatever the retries; a failed payment leads to suspension after `graceDays` and a payment lifts it;
no card data in any Andy record. Negative and security tests as critical tier requires (forged
signature, duplicate event, out-of-order events, race on the last project slot).

## 8. Not in scope

Prepaid wallet and top-up; organisations and seats; coupons and referral; fiscal invoice generation;
payments inside published sites (BAAS); per-domain editions (MULTI_DOMAIN M4); a second payment adapter
(the port allows it).

## 9. Open owner decisions, with recommendations

1. **Free plan.** Offer one? *Recommended:* yes, small and with a hard cost cap (`onCostCap: "block"`,
   a few euros a month), because AI calls cost real money; first adopters stay on `first-adopter`.
2. **Cost cap of paying plans: alert or block?** *Recommended:* alert only (postpaid, as B3's default)
   for paying plans; block for the free plan.
3. **Price model.** *Recommended:* first adopters usage-only from the statement; later plans a fixed
   monthly fee plus usage from the statement (no included allowance in the first version: simpler to
   explain and to check against the statement).
4. **`maxMonthlyTokensK`.** *Recommended:* keep the field, leave it `-1` in every plan and limit on euros
   from the ledger; remove it later if nobody uses it.
5. **VAT and fiscal data.** How prices are stated (VAT included for consumers, excluded for businesses?)
   and which fiscal data checkout collects. *Recommended:* decide with the accountant before SP4;
   collect tax id and recipient code in checkout; no automatic tax calculation in the first version.
6. **Grace and suspension.** *Recommended:* 14 days of grace; suspension stops paid calls and new
   publications only; sites stay online; any further step is a superadmin decision.
7. **E-mail daily cap.** Public sign-ups, resets and codes need more than today's 90/day (20 reserved to
   critical). *Recommended:* raise the mailbox allowance and the cap before opening registration; keep
   2FA optional until then.
8. **2FA policy.** *Recommended:* optional for users, required for superadmins from SP2.
9. **Registration.** *Recommended:* open with verification, honeypot and rate limits; a captcha adapter
   only if abuse appears; `registrationOpen` stays the switch for invite-only periods.
10. **Terms and policies.** *Recommended:* texts written or reviewed by a lawyer before public sign-up;
    SP5 ships the mechanism, not the text.
