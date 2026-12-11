# Service Plans, Limits and Payments

**Status:** Proposal (2026-12-09), revised the same day: **prepaid credit is the target model**, with
subscriptions that include credit as a later option (§0 points 4–6, §4.0, market and fee analysis in §10);
**the credit is a prepaid service credit, not resold AI cost** (§0 points 7–9, owner, 2026-12-09).
**SP1 built 2026-12-09** (§2.6 "SP1 as built"); SP2–SP6 are not built. §1 describes the code as it was
before SP1.
**Built so far (2026-12-10):** C1 minimal of the architecture (§9 there): spend modes
`unlimited | prepaid | blocked`, the wallet as credit movements granted by the superadmin, the rate
card, and the gate refusing with `CREDIT_EXHAUSTED` (balance ≤ 0, no reservation yet) or
`SPEND_BLOCKED`. No decision of this document changes.
**B4a (2026-12-11):** terms acceptance at registration as a mechanism, off by default (§2.7, §5.2);
`UserLimits` re-verified as not enforced (§2.7 point 4).

**Superseded in part (owner, 2026-12-09, final):** wallet, credits, top-ups and the rate card are
built **inside Andy**, local first, following
[ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md](../architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md) (phases
C0–C5). The shared payments service planned with the sibling products is shelved; its lessons are a
private shared skill. §3.1 (`CreditConfig`, packs, auto top-up), §3.3–§3.4 (p90 reservation and the
`CREDIT_INSUFFICIENT` refusal), §4.0 and §4.2 (`billing.customerRef`, `billing_charges`,
`payment_events`) are superseded where they disagree with the architecture: the estimate never
refuses, packs are 5/10/20/50/100 € at 100 credits per euro, Stripe identifiers stay inside the
top-up connector. SP1–SP3, SP5, SP6 stand.
**Superseded in part (owner, 2026-12-10):** payments are delegated to the WooCommerce store, its
plugins and the TassoPay plugin; the open-source app ships only the **store connector** (phase C3).
The Stripe adapter inside Andy (SP4b top-up, SP4c auto-recharge, SP4d subscriptions and statement
charges: §4.1, §4.3–§4.6 and the Stripe columns of §7) is **not built**; those sections remain as the
market and fee analysis and as the description of what the store side has to cover. Decisions D4–D11
are taken: §10.9. Refunds, subscriptions and auto-recharge are not built.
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

**Added 2026-12-09 (owner, fixed):**

4. **A free plan as marketing**, like Lovable's free tier: a spend allowance of **€1–2** per account.
   No automated sign-up may burn money: **e-mail verification** (and 2FA by e-mail code), plus a
   **blocklist** of disposable e-mail domains and of abusive IPs/ASNs (§10.8.6).
5. **Today (super beta):** no self-serve allowance. A **DEMO allowance of €1** is unlocked by the owner
   by hand after a direct e-mail; for events the owner raises the free allowance by hand for a few days.
   Paying users receive an **invoice** for now (from the statements, point 3). **A cap is always
   present** on every account.
6. **Target model: prepaid credit.** Each user has a verified budget funded by a single payment
   transaction (Stripe, PayPal, Satispay or similar): top-up packs of €5/€10/€20/€50 (VAT included) give
   **service credits** to consume (point 8; the ladder replaces the earlier €2/€5/€10 idea). Prepaid credit **replaces
   the subscription** as the target; the payment adapter does **top-ups first** (§4.0), and statement
   charging and subscriptions (§4.3–§4.4) become later and optional. How the fees are applied in the
   price, given the Italian ban on payment surcharges, is in §10.8.1.

**Added 2026-12-09 (owner, 2026-12-09, fixed; valid for Andy and for a sibling product of the same owner):**

7. **Shared credit-ledger component: yes.** Built in-house as a TypeScript package shared with the
   sibling product: integer micro-units (micro-euros for money), append-only, idempotency keys, credit lots
   by type with priority and expiry, reserve / settle / release per call. **Stripe** is the payment
   provider; Italian SdI e-invoices go through an **invoicing API** (Fatture in Cloud or Aruba, to be
   chosen). This resolves the "platform" decision of §10.9 (D12, §10.10).
8. **Positioning: "we sell the service, not the markup."** Andy does not resell AI credits: it sells the
   site-generation service, with prepaid **service credits** included in a top-up or a subscription.
   - Customer-facing prices and packs are for the service.
   - Credits are service credits, never presented as "AI cost + markup".
   - Self-service customers never see provider cost, USD, infrastructure share or markup.
   - An internal, versioned **rate card** converts provider cost (from the cost ledger) into service
     credits and is where the margin is managed (§4.0, §10.8.1). The markup decision (old D2) is therefore
     replaced by setting the rate card; the owner sets the values later.
   - Wording in terms and invoices: "servizio di generazione siti, credito prepagato di servizio".
   - Consequence for the existing UI: places that show customers AI cost figures (dashboard "Spesa AI",
     Consumi, the kiosk Costi section) must show service credits instead (listed in SP3 and SP4a, §7).
     Superadmin views keep the full cost breakdown.
9. **Free credit stays as already fixed (§0.4–0.5):** €1 one-time after verification, granted by hand
   today. (The sibling product gives the equivalent of €2 for 30 days.)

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

### 2.7 Beta hardening B4a (2026-12-11): acceptance list

Phase B4a of the beta-hardening plan makes the existing system safe enough to give accounts to
beta users. It takes the mechanism part of §5.2 forward and settles what `UserLimits` does today.
Done when:

1. **Dependencies.** Every critical and high advisory that closes without a breaking major upgrade
   is closed; each one left open is listed with its reason in
   [KNOWN_ISSUES.md](../project/KNOWN_ISSUES.md) ("Dependencies"); `npm audit --omit=dev` is
   recorded before and after.
2. **No protected page paints for an anonymous visitor.** Every page and layout under
   `apps/web/app` is public (sign-in and sign-up pages, kiosks `/k/*`, the forms privacy notice),
   under the admin layout's gate, or wrapped in the shared `AuthGate`; a test fails on an
   unclassified page. The two cost-report pages render nothing before the session check, and the
   other account's report needs the superadmin role in the browser too (the API already refuses it).
3. **Terms acceptance, mechanism only, off by default.** No platform terms of service and no
   platform privacy notice exist yet (only the forms notice for site visitors, `/privacy/moduli`),
   and the texts are the owner's to supply (§9 decision 10). So B4a ships:
   - `PlatformConfig.terms { required, termsVersion, termsUrl, privacyVersion, privacyUrl }`, read
     through `resolvePlatformTerms`: acceptance is **enforced only when `required` is true and the
     four other fields are set**, so a half-filled section never blocks sign-up. Absent: off.
   - `POST /v1/auth/register` takes `termsVersion` and `privacyVersion`, the versions the form showed.
     While enforced, a missing or different version answers **400 `TERMS_NOT_ACCEPTED`** with an
     Italian `userMessage`, before the address is looked up: nothing is created, nothing is sent, and
     the answer is the same for a new and a known address. While not enforced the fields are ignored.
   - A new account stores `termsVersion`, `termsAcceptedAt`, `privacyVersion`, `privacyAcceptedAt`
     (the registration instant), only while enforced.
   - **Existing accounts are not blocked:** the fields are absent, which records that no acceptance
     exists; sign-in, refresh and every route behave as before.
   - Left to the owner (TODO): the texts and where they are served (`/legal/*` or external URLs),
     the required checkbox on `/register` with links to them (it reads the settings through a public
     endpoint, as `/v1/platform/indexing`), the switch in `/admin/config`, and the blocking
     re-acceptance dialog at sign-in when a version rises (§5.2). **Do not set `terms.required`
     before the checkbox exists:** the form would not send the versions and every sign-up would be
     refused.
4. **`UserLimits` says what it is.** Verified in code: `user.limits` and
   `PlatformConfig.defaultUserLimits` are read only by the superadmin's user list, user detail, limit
   editor and config page; `RegisterUser` does not copy them; no use case checks them. They are not
   enforced. The two admin notices (`/admin/config` and the user panel) now also say what does bound
   an account today: the spend mode and service credits behind the spend gate, the background-run
   limits (runs per user, cost cap per run), the per-project asset quota (50 files, 100 MB) and the
   kiosk caps. Nothing stored is deleted; enforcement stays with SP3 (§3.2–§3.3).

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
        includedMicroCredit?: number; // subscription option (§10.8.2): credit lot granted each paid period
        usage: "prepaid" | "statement" | "none";
        // "prepaid": spends the wallet (§4.0), the target model (§0.6)
        // "statement": the closed statement is invoiced (today's paying users, §0.5) or charged (§4.3)
    };
    providerPriceRef?: string;       // the provider's price id for the fixed fee; not a secret
}
// PlansConfig.credit — the prepaid wallet of service credits (§4.0); absent = no wallet, no top-up
// Amounts named *MicroCredit are integer micro-credits (1 service credit = 1,000,000), the wallet's unit.
interface CreditConfig {
    rateCard: RateCard;                    // internal, never sent to customers (§4.0)
    packs: CreditPack[];
    paidCreditValidityMonths: number;      // 0 = never expires (§10.9 decision)
    signupGrant: {
        amountMicroCredit: number;            // 0 = no free allowance (today: grants by hand only, §0.5)
        validityDays: number;
        modelScope: "default" | "all";     // "default": premium models locked while spending a grant
    };
    grantWindows: { from: string; to: string; amountMicroCredit: number; label: string }[]; // events
    minReservationMicroCredit: number;        // floor of the start reservation (§3.3)
    autoTopUp: { enabled: boolean; maxPerMonthMicroCredit: number }; // §4.0, off at launch
    salesCountries: string[];              // ISO codes where top-ups are sold (EU at launch, §10.5)
}
interface CreditPack {
    id: string;
    priceCents: number;                    // charged, VAT included (consumer price)
    creditMicroCredit: number;                // service credits granted, set by the rate card (§10.8.1)
    status: "active" | "retired";
    providerPriceRef?: string;
}
// Internal and versioned: only the superadmin reads it; every ledger row and lot records the version used.
interface RateCard {
    version: number;
    effectiveFrom: string;
    // service credits charged per euro of provider cost, with a default and per-model overrides;
    // this is the only place where the margin lives (infrastructure share, buffer and margin included)
    creditsPerProviderEur: { default: number; byModel?: Record<string, number> };
    // credits granted by a pack are decided from the pack's net price after fees and a margin target,
    // and stored on the pack (CreditPack.creditMicroCredit)
}
```

Validated by a zod schema in `packages/contracts` and saved through the existing `PATCH /v1/admin/config`
(per-section merge, as the other sections). `defaultUserLimits` is retired in favour of `defaultPlanId`.

**Free plan (§0.4–0.5).** A plan `free` with `usage: "prepaid"`, no fixed fee, `onCostCap: "block"` and
the sign-up grant of `CreditConfig.signupGrant`. While the grant is 0 (super beta) a new account has no
spendable credit until the owner grants the DEMO allowance by hand (§4.0); event windows raise the
sign-up grant for their dates.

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

**In spend mode `prepaid`** the gate also refuses (**402** `CREDIT_INSUFFICIENT`) when the **available**
balance (balance minus the holds of work in progress) is below the operation's **reservation**: the p90
cost of that operation with the chosen model (§10.8.4), converted to service credits by the rate card,
at least `minReservationMicroCredit`, at most the
per-run cap (`PlatformConfig.backgroundRuns`). The reservation is **held** while the work runs and
released when its ledger rows are written or it fails (reserve / settle / release, §4.0), so two runs
started together cannot spend the same euro. A run never starts without cover; the overshoot of a run
that costs more than its p90 is bounded by the per-run cap and at worst leaves a small negative balance,
taken from the next top-up. While an account spends a grant with
`modelScope: "default"`, premium models are refused (`PLAN_LIMIT_REACHED`, `limit: "model"`).
**A cap is always present** (§0.5): the balance for `prepaid`, `maxMonthlyCostEur` with `block` for
`postpaid` (the superadmin cannot save a `postpaid` account without one), the grant for `free`.

**Over limit after a downgrade:** nothing is deleted or unpublished; new creations of that kind are
refused until the account is back under the limit, and "Il tuo piano" says so.

### 3.4 Refusals

One shape through `HttpError`: **402** `PLAN_LIMIT_REACHED` with `details { limit, used, max, planId }`,
or **402** `ACCOUNT_BILLING_SUSPENDED`; Italian `userMessage` with what to do, for example:

- "Hai raggiunto il limite di 3 progetti del piano Free. Elimina un progetto o cambia piano."
- "Hai raggiunto il consumo mensile previsto dal tuo piano: le generazioni riprendono il 1° del
  mese, o subito cambiando piano."
- "Il pagamento di novembre non è andato a buon fine. Aggiorna il metodo di pagamento per riprendere."
- "Crediti insufficienti: questa generazione può costare fino a 25 crediti e ne hai 12. Ricarica per
  continuare." (`CREDIT_INSUFFICIENT`, `details { balance, reservation, model }`)

The web shows them with the existing error toast plus a "Vedi il tuo piano" link. Kiosk guests never see
the owner's plan (`KIOSK_GUEST_UNAVAILABLE`).

### 3.5 "Il tuo piano" in Consumi

(Since 2026-12-11 the Consumi tab is the Account Hub's Costi, and the plan's home is the Hub's
"Piano e crediti", AH4: ACCOUNT_HUB_AND_PROJECT_TREE.md §9.2.) A section at the top of the Consumi tab (`UsageDashboard`), built from the existing KPI and usage
components: plan name; each limit as used / max with a bar; the month's spend against the cap (the
statement draft's figure); billing status (attivo · pagamento non riuscito, paga entro il … · sospeso);
buttons **Cambia piano** (pricing, then checkout) and **Gestisci pagamento** (the provider's portal);
"Report mensili" gains a payment column (pagato · da pagare · non riuscito · condonato). With a wallet the
section leads with the **credit**: balance, the lots with their expiry (grant, top-up), the packs with
**Ricarica**, the last movements, and the auto-recharge switch when offered (§4.0). Served by
`GET /v1/users/me/plan` (`{ plan, effectiveLimits, overrides, usage, billing, credit? }`). Hidden when the
module is off.

**Service credits, not cost, in every customer view (owner, 2026-12-09; SP3 and SP4a).** The customer sees
usage as service credits, converted by the rate card: this applies to "Il tuo piano", the dashboard "Spesa
AI" (renamed to a credits figure), Consumi, the model picker and the kiosk Costi section. Provider cost,
USD, the infrastructure share and the markup are never in a customer-facing response: the API returns
credits to non-superadmin callers, and the superadmin views (Report costi, user panel, statement drafts)
keep the full cost breakdown. `maxMonthlyCostEur` stays an internal cap in cost euros, set by the
superadmin; the customer sees it as a monthly consumption limit in credits.

## 4. Payments (phases SP4a–SP4d)

Order changed on 2026-12-09 (§0.6): **the wallet and the one-off top-up come first** (SP4a, SP4b);
auto-recharge (SP4c) and subscriptions / statement charging (SP4d) follow, and are optional. The provider
analysis and the choice of a billing platform are in §10.4 and §10.10.

**Superseded (owner, 2026-12-10):** SP4b, SP4c and SP4d as written here (a `PaymentProvider` port with
a Stripe adapter inside Andy) are replaced by the **store connector** (C3 in
[ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md](../architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md)):
WooCommerce, its plugins and the TassoPay plugin take the payment, Andy receives signed grants. No
refunds, subscriptions or auto-recharge are built. SP4a (wallet) stands.

### 4.0 Prepaid credit and top-ups (SP4a wallet, SP4b top-up, SP4c auto-recharge)

- **Wallet = funding lots + the ledger.** `credit_lots { lotId, accountId, source: "topup" | "grant" |
  "subscription" | "adjustment", amountMicroCredit, expiresAt?, paymentRef?, grantedByUserId?, reason?,
  createdAt }`, append-only; reversals (refund, chargeback, expiry, correction) are new negative lots that
  point to the lot they reverse. **Consumption is not copied**: it is the account's ledger rows
  (`cost_transactions.totalEur`, not voided) from the wallet's start, so the ledger stays the single
  source (MONTHLY_BILLING §3.1). Balance = Σ lots − Σ consumption; consumption is allocated to the lot
  that expires first (grants before paid credit), which is what expiry and the accounts (§10.6) need. A
  cached balance per account serves the gate; it is rebuilt from lots and ledger by a check and is never
  the source. Amounts in integer micro-euros, as the statements (MONTHLY_BILLING §8); every write carries
  an idempotency key (provider event id, run id).
- **Holds:** `credit_holds { accountId, runId, amountMicroCredit, expiresAt }` for the reservations of §3.3;
  available = balance − holds; a hold is released when the run's ledger rows are written or the run fails,
  and a sweeper drops expired ones. This is the reserve / settle / release design of the **shared
  credit-ledger package** built in-house with the sibling product (§0.7); Andy's `credit_lots` and
  `credit_holds` are that package's collections, with Andy's gate and ledger reads around it.
- **Credit unit: the service credit** (§0.8). The cost ledger keeps recording provider cost; the internal
  **rate card** (versioned, superadmin-only) converts it into credits, `credits = providerCostEur ×
  creditsPerProviderEur`, and says how many credits each pack grants (§10.8.1). The credits charged are
  written on the ledger row with the rate-card version, so a later change of the card never rewrites
  history. Customers see credits only; the cost breakdown stays in the superadmin views.
- **Grants:** superadmin **Concedi credito** (amount, expiry, reason; audited, notified to the user): this
  is today's DEMO €1 by hand (§0.5). With `signupGrant` > 0, the grant is created at the first verified
  sign-in, once per normalised mailbox, subject to the abuse checks of §10.8.6; `grantWindows` raise it
  for an event's dates.
- **Top-up (SP4b):** a pack chosen in "Il tuo piano" → `startTopUp` → the provider's hosted page (Stripe
  Checkout, `mode: "payment"`, the pack's price, `client_reference_id = accountId`, pack id in metadata)
  → the lot is created **only on the webhook** (`checkout.session.completed` with `payment_status:
  "paid"`, or `checkout.session.async_payment_succeeded`), unique on the provider's payment id; the
  browser's return only shows "in elaborazione". Card country or billing country outside
  `salesCountries` is refused (§10.5).
- **Refund:** a negative lot of at most the unused part of that lot; a refund of credit already spent
  leaves a negative balance that the next top-up covers. **Dispute:** the wallet is frozen (the gate
  refuses `ACCOUNT_BILLING_SUSPENDED`) and the superadmin is notified; won → unfrozen; lost → negative lot.
- **Auto-recharge (SP4c, off at launch):** opt-in, with threshold (default €2), pack (at least €10) and a
  monthly maximum (`autoTopUp.maxPerMonthMicroCredit`); at most one recharge in flight, idempotency key per
  account and window. The first top-up is customer-initiated with SCA and saves the card for off-session
  use; later recharges are merchant-initiated (§10.4.3). Dunning is Andy's own: on failure an e-mail and
  one retry after 24 h, then auto-recharge off, the gate's normal stop at zero, and a "aggiorna la carta"
  banner. A refund never triggers a recharge.
- **Spend modes** (MONTHLY_BILLING B3): `prepaid` (wallet; the default for new accounts when the module is
  on), `postpaid` (invoiced from the statement: first adopters and today's paying users, always with a
  `block` cap, §3.3), `blocked`.
- **Kiosk guests** spend from the kiosk owner's wallet, within the kiosk cap.
- **Not money:** credit is usable only on the service, not transferable, not redeemable for cash except
  for refunds the law requires (§10.7).
- **Report for the accounts (§10.6):** per month, top-ups received, consumption, expired, refunded and the
  unused balance at month end, from lots and ledger, in Report costi (superadmin).

### 4.1 One provider port, Stripe first (superseded 2026-12-10: not built, see the note above)

Domain port `PaymentProvider`; first adapter `StripePaymentProvider` in `infra/payments/`. The methods
are built in the phase order of §4.0: top-up first, subscription and statement methods last.

| Port method | Stripe | Phase |
|---|---|---|
| `ensureCustomer(account)` | Customer (e-mail, name; `metadata.accountId`) | SP4b |
| `startTopUp(account, pack)` | Checkout Session, `mode: "payment"`, the pack's price; with auto-recharge opted in, `payment_intent_data.setup_future_usage: "off_session"` | SP4b |
| `refund(paymentRef, amountCents)` | Refund on the PaymentIntent | SP4b |
| `chargeSavedMethod(customerRef, pack)` | off-session PaymentIntent (merchant-initiated), idempotency key `auto:{accountId}:{lotSeq}` | SP4c |
| `startCheckout(account, plan)` | Checkout Session: `subscription` mode for a fixed fee, `setup` mode to save a card for usage only | SP4d |
| `openPortal(customerRef)` | Customer Portal session (card, invoices, cancellation) | SP4c |
| `chargeStatement(customerRef, charge)` | an invoice with one line (the statement amount), `charge_automatically`, idempotency key `stmt:{accountId}:{period}:v{version}` | SP4d |
| `parseWebhook(rawBody, headers)` | signature check, then the normalised event | SP4b |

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

With the wallet: `credit_lots` (§4.0) and `credit_topups { accountId, packId, priceCents, creditMicroCredit,
provider, paymentRef, status: "pending" | "paid" | "failed" | "refunded" | "disputed", initiatedBy:
"customer" | "auto", createdAt }`, unique on (provider, paymentRef).

### 4.3 Charging the statements (SP4d, postpaid accounts only; superseded 2026-12-10, not built)

When the worker closes a statement (B1, day 3) and the account has a plan with `usage: "statement"`, a
saved payment method, `chargeCents > 0` and is not `exempt`, it writes the `billing_charges` row
(`pending`) and calls `chargeStatement`. A retry with the same key never charges twice; a statement
version > 1 (a superadmin correction) charges or credits only the difference. Accounts without a card
(today's first adopters) keep being charged by the operator outside Andy from the statement, as now; the
superadmin marks the charge `paid` or `waived` by hand.

### 4.4 Plan changes (SP4d, when subscriptions are offered; not built, subscriptions are not at launch)

A subscription plan with `includedMicroCredit` creates a `subscription` lot on each `invoice.paid`
(expiry per §10.8.2); top-ups add to it. Checkout starts from the pricing page or "Cambia piano"; the plan changes **only on the webhook**, never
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

Events used: `checkout.session.completed`, `checkout.session.async_payment_succeeded/failed` (top-ups),
`payment_intent.succeeded/payment_failed` (auto-recharge), `charge.refunded`,
`customer.subscription.created/updated/deleted`, `invoice.paid`, `invoice.payment_failed`,
`charge.dispute.created/closed` (wallet frozen and superadmin notice for a top-up, §4.0; notice only for a
statement charge). Others are stored and ignored.

### 4.6 Failed payments → grace → suspension

A one-off top-up has no failed state to manage: no credit is created until it is paid. A failed
auto-recharge only turns auto-recharge off (§4.0). The rest of this section is the dunning of
subscriptions and statement charges (SP4d).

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
electronic invoice through the exchange system, SdI) is issued through an **invoicing API** (Fatture in
Cloud or Aruba, to be chosen; owner, 2026-12-09) from the statement and the payment. Invoice lines read
"servizio di generazione siti, credito prepagato di servizio", never AI cost or markup. Andy stores the provider's references, not fiscal documents. Billing details
the fiscal invoice needs (tax id, recipient code or certified mailbox) are collected in the provider's
checkout (tax id collection, custom fields) and read by the operator from there (§9 decision 5). For
credit packs sold to consumers the Italian rules differ (no receipt required for B2C electronic services,
invoice on request) and a merchant of record would change them altogether: see §10.5, to be confirmed
with the accountant before SP4b.

## 5. Public pages, terms and abuse (phase SP5, SP6)

### 5.1 Home and pricing from the catalogue

With the module on, the home of `(public)` adds a plans section and `/pricing` renders every plan with
`public: true` and `status: "active"` from `GET /v1/public/plans` (catalogue fields only, cached one
minute): name, description, price as stated by `pricesIncludeVat`, limits in words, the CTA (Registrati
for self-serve plans with the plan preselected: after verification the user lands on checkout; "Contattaci"
for the others). With the module off the home is as today. `<brand-domain>` links to
`https://<service-domain>/` and `/pricing`; the app holds no brand-site content.

### 5.2 Terms of service and acceptable use

**Mechanism built in B4a (§2.7 point 3):** the settings live in `PlatformConfig.terms`, not
`legal.platform`, and the user fields are flat (`termsVersion`, `termsAcceptedAt`, `privacyVersion`,
`privacyAcceptedAt`); off by default, no text, no checkbox yet.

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
- Today's first adopters keep the statement as now (`postpaid`, with the cap the script asks the operator
  to set for each account, §0.5); they move to prepaid credit or add a card when the operator asks.
- The wallet starts empty for every existing account; no free grant is given retroactively.

## 7. Phases and estimates

| Phase | Content | Estimate |
|---|---|---|
| **SP1** | Account basics: tokens, verification e-mail, password reset, enumeration-safe register, login timing and blocked check, critical-mail hygiene, `emailVerificationRequired` read | 3–4 d |
| **SP2** | E-mail 2FA opt-in, policy, superadmin recovery | 2–3 d |
| **SP3** | Plan catalogue, resolver, enforcement points and paid-call gate (= MONTHLY_BILLING B3), "Il tuo piano", admin plan editor and user plan section, migration script; customer views show service credits instead of cost (dashboard "Spesa AI", Consumi, kiosk Costi; superadmin views unchanged, §3.5) | 5–7 d |
| **SP4a** | Wallet: `credit_lots`, balance from lots and ledger, reservation in the gate, per-model cost estimates (§10.8.4), superadmin "Concedi credito" (today's DEMO €1), sign-up grant with abuse checks and event windows, credit view in "Il tuo piano", monthly credit-movements report, internal versioned rate card with superadmin editor, shared credit-ledger package wired in (§0.7) | 5–6 d |
| **SP4b** | *(superseded by C3, the store connector, 2026-12-10)* Payment port, Stripe adapter for one-off top-ups (Checkout `payment` mode), pack catalogue, webhooks, refunds, disputes, sales-country check | 3–4 d |
| **SP4c** | *(not planned, 2026-12-10)* Auto-recharge: saved card, off-session charges, monthly maximum, Customer Portal | 2–3 d |
| **SP4d** | *(not planned, 2026-12-10)* Subscriptions with included credit, statement charges for postpaid accounts, grace and suspension (optional, §10.8.2) | 5–6 d |
| **SP5** | Terms acceptance and versions, legal pages, abuse reports and takedown reasons | 2–3 d |
| **SP6** | Home and `/pricing` from the catalogue | 1–2 d |

About 21–29 working days without SP4c and SP4d (7–9 more with both). Order: SP1 and SP5 before
registration is opened to the public; SP3 and SP4a need no payment provider and already give the super
beta its caps and the DEMO grant by hand; SP4b only after the accountant check of §10.5 (the platform
choice is made, §0.7); SP4c and SP4d when the owner wants them; MONTHLY_BILLING B2 (alerts) alongside SP3; SP2
any time after SP1; SP6 last.

**Observable acceptance (summary).** SP1: a new address and a known one get the same 202 and the same
timing; the verification link works once; a reset revokes every session; no token in any log or stored
body. SP2: no tokens before the code; 5 wrong codes void the challenge. SP3: with the module off every
existing test passes unchanged; each limit refuses at its entry point with the stated code; republish is
never refused. SP4: a replayed or unsigned webhook changes nothing; a closed statement is charged once
whatever the retries; a failed payment leads to suspension after `graceDays` and a payment lifts it;
no card data in any Andy record. SP4a: the balance recomputed from lots and ledger equals the cached one;
a run never starts below its reservation; a grant is given once per normalised mailbox; premium models
are refused on a default-scope grant. SP4b: credit appears only after the paid webhook, once whatever the
replays; a refund never exceeds the unused part; a disputed top-up freezes the wallet. Negative and security tests as critical tier requires (forged
signature, duplicate event, out-of-order events, race on the last project slot).

## 8. Not in scope

Organisations and seats; coupons and referral; credit transfer between accounts; fiscal invoice
generation; payments inside published sites (BAAS); per-domain editions (MULTI_DOMAIN M4); a second
payment adapter (the port allows it; PayPal and a merchant of record are weighed in §10.4 and §10.10).
The prepaid wallet and top-ups, out of scope in the first version of this document, are now the target
(§4.0).

## 9. Open owner decisions, with recommendations

1. **Free plan.** *Decided 2026-12-09 (§0.4–0.5):* a €1–2 allowance as marketing, behind e-mail
   verification and blocklists; today €1 by hand only. Size and rules: §10.8.5.
2. **Cost cap of paying plans: alert or block?** *Decided 2026-12-09 (§0.5):* a cap is always present.
   Prepaid: the balance is the cap; postpaid (invoiced) accounts: `block` at `maxMonthlyCostEur`
   (amount per account is the owner's choice).
3. **Price model.** *Decided 2026-12-09 (§0.6):* prepaid credit with top-up packs; subscriptions with
   included credit stay an option (§10.8.2). Packs of service credits at €5/10/20/50 and the
   rate card replacing the markup: §0.7–0.8; expiry, refunds, sales area and the other points were decided on 2026-12-10 (§10.9).
4. **`maxMonthlyTokensK`.** *Recommended:* keep the field, leave it `-1` in every plan and limit on euros
   from the ledger; remove it later if nobody uses it.
5. **VAT and fiscal data.** How prices are stated (VAT included for consumers, excluded for businesses?)
   and which fiscal data checkout collects. *Recommended:* decide with the accountant before SP4b, with
   the questions of §10.5; consumer prices VAT included; collect tax id and recipient code in checkout
   for business buyers; no automatic tax calculation while sales stay in Italy and under the EU
   threshold.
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

## 10. Credits and top-ups: market and fees (analysis 2026-12-09)

### 10.1 Method and reading notes

Facts about other products and providers come from their public pages, read on **2026-12-09** (list in
§10.11); prices in USD are as published, euro figures are computed here. **(?)** marks a figure that
was not confirmed on the vendor's own page (secondary source, conflicting sources, or not stated), to be
checked before it is relied on. Nothing here is legal or tax advice: every point marked **[accountant]**
or **[lawyer]** must be confirmed by a professional before SP4b ships. Andy's own costs come from the
production ledger (§10.3), a small sample.

**Cross-check.** A sibling product of the same owner (a RAG service) researched the same day, in depth,
the payment fees, recurring payments, billing platforms and the shared credit-ledger design (private
document, 2026-12-09). This section is **aligned with the sibling product's analysis** unless it says
otherwise; where Andy differs, §10.8.8 says why. Product pricing (packs, models, free plan) is this
document's own part. **Positioning (owner, 2026-12-09, §0.8):** the credit is a service credit; the cost
and margin analysis below is internal (superadmin and owner) and is not shown to self-service customers.

### 10.2 How comparable products price

| Product | Billing unit | Free tier | Paid entry | Beyond the plan (top-up / overage) | Expiry and rollover | Fees on top? · refunds |
|---|---|---|---|---|---|---|
| **Lovable** | credits per message, weighted by effort (examples: 0.50 "make the button gray", 1.20 authentication, 1.70 landing page with images; Plan mode 1 per message) | 5 build credits a day, at most 30 a month, plus monthly grants (20 Cloud, 4 AI, 1 connector) | Pro $25/month 100 credits; Business $50/month 100 credits | top-ups only on Pro/Business: 50 credits $15 (Pro, $0.30/credit) or $30 (Business); minimum 50; auto top-up with threshold 25/50/100 and a monthly limit (default 100-credit top-ups, threshold 25, 400 a month) | plan credits roll over while subscribed, expire 2 months after issue; top-ups valid 12 months; daily grants do not roll over | no surcharge · "Credits aren't refundable" |
| **Bolt.new** | tokens | 1M tokens a month, 300K a day | Pro $25/month 10M tokens | reloads only on the top monthly Pro or any annual Pro; price shown in the app | subscription tokens roll over for 2 months; **reload tokens never expire**; rollover lost at cancellation (restored if resubscribed before expiry) | not stated |
| **v0** (Vercel) | dollars of credit, metered in tokens with a per-model price list (v0 Mini $0.10/$0.50 per 1M in/out … v0 Max Fast $8/$40) | free plan with a 7-message daily limit; $5 one-time credit for new users | Plus $30/user/month with $30 credit + $2/day on login | additional credits, shared across the team; minimums not stated | not stated | not stated |
| **Replit** | dollars of credit; Agent billed by effort, one checkpoint per request; **asks for confirmation before a paid action** | Starter closed to new builders from Nov 2026 (?); "Free Mode" inside paid plans | Core $20/month ($18 annual) with $20 credit | pay-as-you-go beyond credit; usage alerts and hard budget limits | Pro credits roll over 2 months | not stated |
| **Cursor** (cursor.com now serves Grok Build, "The X Subscription"; legacy Cursor plans kept) (?) | usage pools per plan; third-party models at API list price | limited | Plus $8, Premium $30 (4× Plus), Super $100, Ultra $200; legacy Pro $20 | third-party models drawn from **prepaid credit** at list price; on-demand usage on legacy plans | weekly pools | prorated refund on switching plan family |
| **Windsurf** (Cognition; now on devin.ai pricing) | daily/weekly quotas since spring 2026, credits retired (?) | "light quota" | Pro $20, Max $200, Teams $80 | "extra usage at API pricing"; add-on credits $10 per 250 per one source (?); **add-on credits do not expire**, need an active subscription | quotas refresh daily/weekly | not stated |
| **Framer** | AI credits per workspace | 500 AI credits a month | Basic $10 (1,000 credits), Pro $30 (3,000) | "add more anytime" (price not on the page) | not stated | not stated |
| **Wix** (Harmony editor) | AI credits renewed monthly with a Premium plan | the retired Wix Vibe gave 6 daily credits free (?) | plans $17–159/month on yearly billing; Harmony has no separate price | **no top-ups on Premium plans: upgrade** (Wix FAQ) (?) | monthly | — |
| **Hostinger** AI Builder / Horizons | Hostinger Credits | free trial, no card | 48-month hosting prepay with a **one-time** 250–1,000 credits | top-ups from 500 credits, no subscription needed | **top-ups expire after 3 months** | credits non-refundable; 30-day money-back on the plan |
| **OpenRouter** | dollars = provider price, passed through | 50 free-model requests a day without credit | none (pay-as-you-go) | minimum $5 per purchase (?) | may expire 1 year after purchase | **fee added on top: 5.5% (min $0.80) by card, 5% crypto**; refund of unused credit only within 24 h, fees never |

**Patterns.**

- **Unit.** Builders aimed at non-developers (Lovable, Framer, Hostinger, Wix) sell an abstract *credit*;
  developer tools (v0, Replit, Cursor, OpenRouter) sell *dollars* metered at API prices with a per-model
  price. Bolt is the one left on raw tokens. Nobody sells a fixed price per "generation": all weight by
  effort or model, because a run's cost spreads widely (Andy's spreads 25×, §10.3).
- **Subscription with included credit, plus top-ups beyond it**, is the dominant model (Lovable, Bolt,
  Replit, Cursor, Windsurf, Framer). Top-ups usually **require a paid plan** (Lovable, Bolt, Windsurf); the
  exceptions selling credit without a subscription are OpenRouter and Hostinger. Rollover of included
  credit is short (2 months at Lovable, Bolt, Replit); bought top-ups last longer (12 months at Lovable,
  never for Bolt reloads and Windsurf add-ons) except at Hostinger (3 months).
- **Overage** is either a top-up pack (Lovable: 50-credit minimum ≈ $15, auto top-up with a monthly
  limit) or pay-as-you-go billed after the fact under a budget cap (Replit, Cursor's legacy on-demand).
- **Free tiers** are small and renewing (Lovable ≈ 30 credits a month, Bolt 1M tokens a month, Framer 500
  credits) or one-off (v0 $5, Hostinger plan credits).
- **Payment fee on top** of the credit is rare: only OpenRouter, a US company, adds it as a visible fee.
  Everyone else prices the credit and absorbs the fee. In Italy a surcharge for the payment method is
  forbidden (§10.5), so the OpenRouter shape is not an option for consumers.
- **Refunds:** credit is generally non-refundable (Lovable, Hostinger), or refundable only for a short
  window (OpenRouter 24 h). EU consumers keep their statutory rights regardless (§10.7).
- **Cost shown before spending:** Replit asks for confirmation before a paid action; Lovable shows the
  cost of each message afterwards. Andy needs both (§10.8.4).
- **AI APIs and infrastructure** (OpenAI, Anthropic, Replicate and others) have moved to prepaid with a
  $5-type minimum, opt-in auto-recharge with a monthly cap, 12-month expiry and a small negative tolerance
  for calls already running: aligned with the sibling product's analysis, and the shape §4.0 follows.

### 10.3 Andy's cost per operation (production ledger, 2026-05..12, two users, small sample)

Internal figures (never shown to customers, §0.8): ledger `totalEur` (provider cost × 1.05 infra × the
former 1.1 markup) per main generation call (`llm.chat`). The customer-facing figure is these costs
converted into service credits by the rate card.

| Model | Average € per call | Max | Relative to the default (gemini-3.8-flash) |
|---|---|---|---|
| gemma-4-31B | 0.028 | — | ×0.3 |
| gemini-3.8-flash (default) | 0.090 | 0.148 (n=46) | ×1 |
| kimi-k3 | 0.113 | — | ×1.3 |
| grok-4.6 | 0.195 | — | ×2.2 |
| gemini-4-hydrogen | 0.198 | — | ×2.2 |
| MiniMax-M3 | 0.247 | 0.466 | ×2.7 |
| kimi-k3.1-pro | 0.346 | — | ×3.8 |
| gemini-4-neon | 0.706 (n=1) | — | ×7.8 |

Background steps around a run: preprompt ≈ €0.033, background ≈ €0.047, prompt optimisation ≈ €0.006
each. A full Vibe creation ≈ **€0.10–0.40** with default models, **€0.8+** with premium models; a
"Migliora" iteration ≈ one chat call (€0.09 on the default model).

What a euro of ledger value buys (at the former rates, a reference for the rate card): **€1** ≈ 3–10
creations or ≈ 11 "Migliora" on the default model, about 1 premium creation. Lovable's comparable action
("landing page with images", 1.70 credits) costs about $0.51 at its top-up price; the rate card should
keep an Andy default creation clearly cheaper for the buyer, **without a subscription**.

Margin at the former rates: of each ledger euro, ≈ €0.866 is provider cost, ≈ €0.043 the infrastructure
share and ≈ €0.091 the markup. That 10% is thin once payment fees, disputes and free grants are paid from
it: the rate card (§4.0, §10.8.1) is where the owner sets the margin, replacing the old markup decision.

### 10.4 Payment providers and fees (Italy, EU)

#### 10.4.1 Published rates

| Provider · method | Rate per transaction | Disputes | Notes |
|---|---|---|---|
| **Stripe** · standard EEA cards, Link | 1.5% + €0.25 | €20 per dispute received (EEA), not refunded if won (?); a separate fee to counter it (?) | Checkout and Payment Links cost nothing beyond the card rate; Apple Pay and Google Pay through Checkout |
| Stripe · premium EEA cards via Link | 2.8% + €0.25 | as above | the premium-card rate outside Link is not on the page (?) |
| Stripe · UK cards | 2.5% + €0.25 | | |
| Stripe · international cards | 3.15% + €0.25, + 2% if converted (?) | | |
| Stripe · **Satispay** | 1.8% + €0.25 | Satispay disputes within 120 days | Italian consumers only (B2C), minimum €0.50; recurring supported; **MCCs 5701/5913 "Software" (and 5968, subscriptions) listed as prohibited**: check with Stripe which MCC Andy's account has (SaaS usually 5734/5817/7372, not listed); not available with Managed Payments |
| Stripe · SEPA Direct Debit | €0.35 | 8-week refund right | delayed confirmation: unsuitable for instant credit |
| Stripe · PayPal (in Checkout) | Stripe 0.2% + €0.10 **on top of** PayPal's own fee (sibling analysis) | PayPal's | access request reviewed by Stripe and PayPal, "can take several weeks"; recurring after PayPal's approval |
| Stripe Tax | +0.5% per transaction | | needed only once VAT varies by customer country |
| Stripe Billing · Invoicing | +0.7% of subscription volume · +0.4% per paid invoice | | Billing only for subscriptions (§10.4.3) |
| **Stripe Managed Payments** (merchant of record, via Link) | **+3.5% on the full amount incl. VAT**, on top of processing | Stripe handles disputes; the dispute received fee still applies | Italy is a supported seller country; "electronically supplied services" and AI-as-a-service tax codes eligible; the buyer sees "Sold through Link" |
| **PayPal** · standard (domestic, EEA) | 3.40% + €0.35 | €14 dispute fee; €16 chargeback settlement | refunds free but the fee is not returned; page updated 2026-11-04 |
| PayPal · micropayments | 5.0% + €0.10, **on request**, meant for payments under €5.00 | | once enabled it applies to **every** payment of the account (sibling analysis), so it worsens €10–20 packs |
| PayPal · Advanced card payments | 1.20% + €0.35 | | |
| **Satispay** direct (Business) | in store: 0% under €10, 0.95% from €10; **e-commerce: "standard conditions", rate not published** (?) | | own integration |
| **Paddle** (merchant of record) | 5% + $0.50 | included | "bespoke pricing" for products under $10 |
| **Polar** (merchant of record) | Starter 5% + 50¢; Pro $20/month 3.8% + 40¢; +1.5% non-US cards | $15 per dispute | |
| **Lemon Squeezy** (merchant of record) | 5% + 50¢ | | **no new sign-ups; shuts down 2027-03-31**: excluded |

#### 10.4.2 Effective fee on small top-ups

Fee in euros and as a share of the amount paid (VAT included). Paddle's $0.50 is taken as ≈ €0.43
(assumption: ≈ 1.16 USD per EUR; check the day's rate).

| Provider · method | €2 | €5 | €10 | €20 |
|---|---|---|---|---|
| Stripe · standard EEA card / Link | 0.28 (14.0%) | 0.33 (6.5%) | 0.40 (4.0%) | 0.55 (2.8%) |
| Stripe · premium EEA via Link | 0.31 (15.3%) | 0.39 (7.8%) | 0.53 (5.3%) | 0.81 (4.1%) |
| Stripe · international card (?) | 0.31 (15.7%) | 0.41 (8.2%) | 0.57 (5.7%) | 0.88 (4.4%) |
| Stripe · Satispay | 0.29 (14.3%) | 0.34 (6.8%) | 0.43 (4.3%) | 0.61 (3.1%) |
| Stripe · standard EEA card + Stripe Tax | 0.29 (14.5%) | 0.35 (7.0%) | 0.45 (4.5%) | 0.65 (3.3%) |
| Stripe Managed Payments (EEA card) | 0.35 (17.5%) | 0.50 (10.0%) | 0.75 (7.5%) | 1.25 (6.3%) |
| PayPal · standard | 0.42 (20.9%) | 0.52 (10.4%) | 0.69 (6.9%) | 1.03 (5.2%) |
| PayPal via Stripe (PayPal standard + Stripe 0.2% + €0.10) | 0.52 (26.1%) | 0.63 (12.6%) | 0.81 (8.1%) | 1.17 (5.9%) |
| PayPal · micropayments (on request, whole account) | 0.20 (10.0%) | 0.35 (7.0%) | 0.60 (6.0%) | 1.10 (5.5%) |
| PayPal · Advanced card payments | 0.37 (18.7%) | 0.41 (8.2%) | 0.47 (4.7%) | 0.59 (3.0%) |
| Paddle | 0.53 (26.5%) | 0.68 (13.6%) | 0.93 (9.3%) | 1.43 (7.2%) |

**Reading.** The fixed part dominates below €10: at €2 every option costs 10–27%, and **one dispute
(€14–20) costs as much as the fees of 50–70 small packs**. Tiny card charges are also what card-testing
fraud uses. A €2 pack is not worth selling; €5 is the sensible minimum, €10 the pack to push. Stripe on
EEA cards is the cheapest general option; PayPal costs about 1.7× (direct) to 2× (through Stripe) Stripe
on a €10 pack; merchants of record cost 2–3× Stripe but take VAT and disputes off the owner's hands. The
verdict (no paid €2 top-up, €2 only as free credit; packs €5/€10/€20 with €10 as default) is aligned with
the sibling product's analysis.

#### 10.4.3 Recurring payments: renewal, auto-recharge, dunning

**SCA rules (PSD2).** Strong customer authentication applies to payer-initiated payments. A payment the
merchant starts later under a prior agreement (a *merchant-initiated transaction*, MIT) is out of scope,
provided the **first** payment that set up the agreement was authenticated and the customer agreed to the
future charges (EBA Q&A 2018_4031; Nexi lists "automatic top-up when the stored value drops below a
threshold" as such an agreement). Issuers may still decline or ask for authentication, more often for
merchants with high fraud. Rules for Andy's auto-recharge: SCA on the first top-up, with the card saved
for off-session use (Stripe: `setup_future_usage: "off_session"`; later charges are flagged as MIT
automatically); the agreement states pack, threshold and monthly maximum; a change of those terms asks for
a new authenticated payment (?); a soft decline (`authentication_required`) sends the user a link to pay
on-session and turns auto-recharge off.

| Provider | Subscription renewal | Auto-recharge (off-session, card on file) | Dunning (failed payments) |
|---|---|---|---|
| **Stripe Payments + Billing** | Billing subscriptions (+0.7%) | yes: off-session PaymentIntent on the saved card or Link; no Billing fee needed | Billing: automatic retries ("Smart Retries"), failed-payment and expiring-card e-mails, Customer Portal |
| Stripe · Satispay | supported (mandate approved in the Satispay app; the user can revoke it there) | supported with the saved Satispay method and its mandate | through Billing or Andy |
| Satispay direct | "Pagamenti automatici" authorised in the app | same | own handling |
| **PayPal** | Subscriptions API; through Stripe, recurring after PayPal's approval | Vault is generally available, but charging without the buyer (reference transactions) is a **limited release for approved merchants**; without it the buyer confirms each renewal | PayPal retries subscription payments (?) |
| Stripe Managed Payments | yes, with Billing | **unclear**: advanced Payment Intents integrations are not supported (?) | Billing's |
| Paddle | yes | not documented as a pay-as-you-go recharge (?); Paddle suggests selling prepaid credit as one-time products tracked in the app | handled by Paddle (?) |
| Polar | yes | not checked (?) | not checked (?) |

**Recommendation:** Stripe covers the three needs in one integration: one-off top-ups (Payments),
auto-recharge (off-session PaymentIntents, no extra fee) and, only if subscriptions are adopted, renewal
with dunning (Billing, +0.7%). PayPal's off-session charging needs PayPal's approval; leave it out of
auto-recharge. Auto-recharge is an unscheduled merchant-initiated charge outside Billing, so its dunning
is Andy's own (§4.0: e-mail, one retry after 24 h, then off; threshold €2, at least €10, monthly cap):
aligned with the sibling product's analysis.

### 10.5 VAT and invoicing (Italy, EU) **[accountant]**

- **Place of supply.** Electronically supplied services to consumers are taxed in the customer's country.
  Below an EU-wide **€10,000** a year of cross-border B2C sales (TBE services and distance sales of goods
  together) the seller may charge its own country's VAT (Italy 22%) to consumers anywhere in the EU; above
  it, or by option, the customer's country VAT applies, declared through the **OSS** (Union scheme):
  quarterly return and payment by the end of the month after the quarter. With mostly Italian customers,
  Andy is likely below the threshold at first: Italian VAT on every EU consumer sale, no OSS.
- **Prices to consumers** are stated VAT included (`pricesIncludeVat: true` on the consumer pricing page).
- **No surcharge.** Italian law forbids the payee to charge the payer for using a payment instrument
  (D.Lgs. 11/2010 art. 3 c. 4, as replaced when PSD2 was transposed; Codice del Consumo art. 62; AGCM
  notice of 2018-11-26). So the payment fee cannot be added at checkout as a card or PayPal fee: it is
  priced into the pack (§10.8.1). Whether a platform fee that is the same for every payment method is
  allowed is a different question **[lawyer]**; packs avoid it.
- **Receipts and invoices.** B2C electronic services are exempt from the certification of takings (no
  receipt), by DM 27 October 2015; an invoice is due only if the customer asks for it; takings are
  recorded in the register. A business buyer gets an invoice: an Italian one an electronic invoice through
  the exchange system with 22% VAT (tax id and recipient code collected at checkout); an EU business with
  a valid VIES number an invoice without VAT (reverse charge). Under OSS, the invoicing rules of the member
  state of identification apply.
- **When VAT is due on a credit pack.** Likely at payment: either as a *single-purpose voucher*
  (DPR 633/72 art. 6-ter: place and rate of the underlying service known when the credit is sold) or as a
  payment received before the service (art. 6). A *multi-purpose voucher* (art. 6-quater, VAT only on use)
  seems unlikely for a single-service credit.
- **Outside the EU** other regimes apply from small amounts (for example the UK has no registration
  threshold for non-established sellers of digital services) (?). **Recommendation:** sell top-ups only
  to EU countries at launch (`salesCountries`), or use a merchant of record.
- **Flat-rate regime.** If the business uses the Italian flat-rate regime (forfettario), domestic sales
  carry no VAT and EU consumer sales are treated differently; this changes the pack table of §10.8.1 (no
  22% to take out) and must be settled first.
- **With a merchant of record** (Stripe Managed Payments, Paddle, Polar) the MoR sells to the consumer:
  it charges and remits VAT in each country, issues receipts and invoices, handles refunds, disputes and
  payment support. Andy's business then sells to the MoR (one business customer, one periodic document;
  its VAT treatment depends on the MoR's entity): no OSS, no takings register for those sales, no consumer
  invoices on request. Income tax stays. The price is +3.5% (Stripe) or 5% + $0.50 (Paddle) on every
  sale, Satispay and PayPal are not available under Managed Payments, and **Italian business buyers**
  who buy from a foreign MoR must self-invoice under reverse charge, a nuisance for the small Italian
  organisations Andy sells to. No MoR for now: aligned with the sibling product's analysis.
- **E-invoices.** Manual at first (few business buyers; consumers only on request). When volume grows,
  an invoicing adapter (`issueInvoice(payment)`) on an Italian e-invoicing provider's API, shared with
  the sibling product: aligned with its analysis. A monthly deferred invoice grouping a business buyer's
  top-ups is a question for the accountant.

**Questions for the accountant:** (1) the regime of the business and its effect on VAT on packs; (2)
voucher or advance: when VAT is due on a pack; (3) recording B2C takings without receipts, and how the
provider's payout reports feed the books; (4) invoices on request and to businesses: who issues them,
with which tool; (5) monitoring the EU threshold and when OSS becomes worthwhile; (6) direct sale vs a
merchant of record, all costs considered; (7) treatment of free grants (a free promotional service?)
and of expired credit (§10.6); (8) a monthly deferred invoice for business buyers' top-ups. The sibling
product's list asks the same questions: one meeting can settle both.

### 10.6 Accounting of prepaid credit **[accountant]**

- A top-up received is an **obligation to deliver service**: unused credit at the close of the year is
  deferred revenue (a liability), recognised as revenue as it is consumed. The ledger gives consumption
  per period exactly; the monthly credit-movements report (§4.0) gives top-ups, consumption, expiries,
  refunds and the unused balance at month end.
- **Expired credit** becomes revenue when it expires ("breakage"); refunds reduce the liability.
- **Free grants** are not revenue: their cost is the provider cost of what they consume (marketing).
- Under a cash-basis regime revenue may follow the cash received instead: the treatment depends on the
  regime.
- Aligned with the sibling product's analysis, which proposes the same monthly report (receipts, VAT,
  consumption of paid and free credit, breakage).

### 10.7 Refunds, expiry and consumer law **[lawyer]**

**Superseded in part (owner, 2026-12-10):** no refunds and no expiry of paid credit for now (§10.9 D4, D5); the
analysis below stays as the legal background. The lawyer still confirms the withdrawal-right handling.

- **Withdrawal.** EU consumers have 14 days to withdraw from a distance contract (Directive 2011/83/EU;
  Codice del Consumo art. 52 ff.); for a service started at their express request within that period they
  owe the part already supplied. Simplest compliant policy: **unused credit of a pack is refunded within
  14 days on request**, minus what was spent; after that, credit is not refundable except where the law
  requires it. The online withdrawal function for contracts concluded online, applicable from 2026-06-19
  (Directive (EU) 2023/2673) (?), must be checked for pack purchases and any subscription.
- **Expiry** of paid credit: 12 months is common (Lovable top-ups, OpenRouter's reserved right); Bolt and
  Windsurf never expire bought credit; Hostinger 3 months. Whether an expiry is fair to consumers under
  Italian law, and how it must be stated, is for the lawyer; the ban on expiry of prepaid phone credit
  (L. 40/2007) does not apply directly but is a risk signal (sibling analysis). Free grants can expire
  (nothing was paid) and stay in their own lot, apart from paid credit.
- **Not e-money.** Credit usable only on Andy's own service, not transferable and not convertible into
  cash stays outside e-money rules; keep it that way (§4.0). Stripe's billing-credit terms likewise forbid
  using credits as stored value or gift cards.

### 10.8 Recommendation for Andy

#### 10.8.1 Packs, prices, unit and fees

- **Unit: the service credit** (owner, 2026-12-09, §0.8), not euros of AI cost, not "generations" (a run's
  cost spreads 25×, §10.3). The pack price is the price of the site-generation service, VAT included; the
  credits granted per pack are set by the internal **rate card** (§4.0), computed on the net of VAT, so
  the same net amount gives the same credit in every country (EU business buyers pay without VAT; the
  rate varies once OSS applies).
- **Fees inside the price, never a surcharge** (§10.5). The pack card states the price VAT included, the
  credits, and "IVA e costi di pagamento inclusi". It never shows a cost, a markup or a conversion rate.
- **Packs** (owner, 2026-12-09): €5 / €10 / €20 / €50, VAT included (Stripe direct, Italian VAT 22%). The
  fee and VAT analysis below is unchanged; what it leaves to the owner is how many credits each net amount
  buys (the rate card):

| Pack (price, VAT incl.) | VAT | Net | Stripe fee (EEA card) | Net after Stripe fee | Net after PayPal standard fee |
|---|---|---|---|---|---|
| €5 (minimum) | 0.90 | 4.10 | 0.33 | 3.77 | 3.58 |
| €10 (default) | 1.80 | 8.20 | 0.40 | 7.80 | 7.51 |
| €20 | 3.61 | 16.39 | 0.55 | 15.84 | 15.36 |
| €50 | 9.02 | 40.98 | 1.00 | 39.98 | 38.93 |

  The net after fee must cover: the provider cost of the credits consumed, the infrastructure share, a
  buffer for premium and foreign cards, refunds and disputes, and the margin. The rate card sets the
  credits per pack so that this holds. With the former ledger rates (infra ×1.05, markup ×1.1) the margin
  was thin (about 16% of net on a €10 pack fully consumed, before the infrastructure bill, free grants and
  disputes); a larger margin simply means fewer credits per pack. **The owner sets the rate-card values
  later** (this replaces decision D2); until then no pack is published.
- **No €2 pack**: 14% fees, one dispute eats the buffer of about 70 packs, and small charges attract card
  testing. The free grant (§10.8.5) already covers "trying it".
- With a merchant of record the net after fee drops by about €0.25–0.50 per pack (for example a €10 pack
  keeps about €7.55 with Managed Payments, €7.30 with Paddle), so fewer credits per pack.

#### 10.8.2 Subscriptions vs packs

- **Packs first** (owner decision §0.6): no renewals, no dunning, no cancellation flows, one payment
  type; suits occasional consumers and small businesses who make a site and then iterate now and then.
- **Subscription with included credit, top-ups beyond it** (the Lovable, Bolt, Replit and Cursor model)
  is the option for regular users: predictable revenue, a lower fee share per euro, and a place for plan
  benefits (more projects, custom domain). Shape if adopted: for example €9/month VAT incl. → service credits a
  month set by the rate card (about €6.50 net of VAT, the card fee and Billing's 0.7%); unused credit rolls over once and expires
  2 months after issue (as Lovable and Bolt); top-ups at the pack prices; auto-recharge optional. It reuses
  the same wallet (`subscription` lots, §4.4) and needs Stripe Billing for renewal and dunning (SP4d).
- **Suggested path:** packs at launch; offer the subscription when the ledger shows users topping up every
  month (for example ≥ 2 packs a month for 3 months). **Decision D8.**

#### 10.8.3 Payment provider

**Stripe direct (Payments, Checkout in `payment` mode)** first: lowest fee on EEA cards; Apple Pay,
Google Pay and Link with no extra work; Satispay with one switch if Andy's MCC allows it; off-session
auto-recharge later without a billing product; and the same Checkout can be turned into Managed Payments
(merchant of record) if the accountant prefers it. PayPal later (through Stripe once access is granted,
or direct), never for auto-recharge. Paddle or Polar only if a merchant of record is chosen and Stripe's
does not fit. **Decisions D6, D7.**

#### 10.8.4 Making expensive models visible

- **Per-model price from the ledger**, not static multipliers: for each model and operation (creation,
  "Migliora", chat, image) the median and p90 of `totalEur` over the last 30 days (at least 10 rows,
  otherwise an estimate from the provider's token prices), recomputed nightly, **then converted to service
  credits by the rate card**: the customer sees credits only. The model picker shows "≈ 9 crediti a
  creazione · fino a 15" and a relative badge (×1, ×2.7, ×7.8 against the default).
- **Before starting**, the button shows the estimate ("Crea · ~20 crediti"); a confirmation is asked when
  the p90 exceeds a threshold in credits (a rate-card parameter) or 20% of the balance (as Replit
  confirms paid actions).
- **The gate reserves the p90** (§3.3), so a run never starts without cover and never surprises; after the
  run its real consumption is in the summary, in credits (the superadmin keeps the cost).
- No prompt or routing change: the estimates are reads of the ledger at the entry point (no new prompt
  paths, PP-024–029).

#### 10.8.5 Free plan

- **Today:** DEMO credit worth €1 granted by hand by the owner (superadmin "Concedi credito", 30-day expiry); events:
  a grant window with a larger amount for a few days.
- **Target:** **€1 one-time** (service credits worth €1; the sibling product gives the equivalent of €2
  for 30 days) at the first verified sign-in, **default models only**, valid 30 days;
  event windows €2–3. One grant costs at most ≈ €0.87 of provider cost; 100 grants a month ≈ €87 of
  marketing. A monthly refresh (for example €0.50 a month for verified accounts with 2FA) is the
  Lovable-like option, to decide when abuse data exists. **Decision D9.**

#### 10.8.6 Abuse controls (no automated sign-up burns money)

1. Grant only after **e-mail verification** (SP1) and only once per **normalised mailbox** (lowercase;
   dots and `+tags` removed for providers that ignore them), remembered as a keyed hash even after the
   account is deleted (retention justified as anti-abuse in the privacy notice **[lawyer]**).
2. **Disposable domains**: a maintained public blocklist refreshed weekly, kept as data; such accounts
   may register but get no grant.
3. **IP/ASN**: no grant from known datacenter, VPN and Tor ranges or from IPs/ASNs in the operator's
   blocklist; at most a few grants per IPv4 /24 or IPv6 /64 per 30 days; registration rate limits as §2.5.
4. **Challenge** (a Turnstile-type adapter, §2.5) switched on whenever `signupGrant` > 0.
5. **Grant limits**: default models only, per-run cap €0.30, daily cap €0.50, 30-day expiry.
6. **Monitoring and kill switch**: superadmin alert when grants per day exceed a threshold; setting the
   grant to 0 stops new grants at once.
7. **Top-ups**: SCA/3-D Secure on every customer-initiated payment (fraud liability moves to the issuer),
   the provider's fraud rules, new accounts limited to 3 top-ups and €100 a day, card or billing country
   outside `salesCountries` refused, a dispute freezes the wallet.

#### 10.8.7 Caps (always present, §0.5)

Prepaid: the balance, plus the per-run cap and the reservation. Free: the grant and its limits. Postpaid
(invoiced): `maxMonthlyCostEur` with `block`, required by the admin form. Auto-recharge: its monthly
maximum. Kiosks: their own cap, inside the owner's wallet.

#### 10.8.8 Where Andy differs from the sibling product's analysis, and why

Everything else in §10 agrees with it; these points differ because Andy's product differs.

- **Free credit €1, not €2–3.** Fixed by the owner as marketing (§0.4–0.5), with the €1 DEMO by hand
  today. €1 already buys 3–10 site creations on the default model (§10.3), enough to see a first site;
  event windows raise it for a few days. Both agree that a paid €2 top-up makes no sense.
- **Estimate per model and operation from the ledger, not tokens × `max_tokens`.** An Andy operation is a
  multi-call run (preprompt, generation, background steps, images), not one call, and a site cannot be
  generated with a cut output budget: Andy refuses with the estimate shown instead of shrinking
  `max_tokens` to the available balance.
- **Expensive models made visible.** Andy lets the user pick models that cost up to ≈ 8× the default, so
  it shows a per-model price and asks confirmation above a threshold (§10.8.4); the RAG service runs on
  models it chooses itself.
- **Consumption is not copied into the wallet.** It stays in `cost_transactions`, already the source of
  Consumi and the statements; holds and lots sit beside it (§4.0). The sibling analysis allows this
  ("aggregated debits") as long as the gate reads an up-to-date available balance.
- **Kiosk guests** spend from the kiosk owner's wallet within the kiosk cap: no counterpart in the RAG
  service.
- **A €50 pack** and the credits per pack (set by the rate card) are Andy's pricing (§10.8.1), which the
  sibling analysis leaves to this document.

### 10.9 Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
**Taken (owner, 2026-12-09):** D1 packs at €5 / €10 / €20 / €50 VAT included, credits per pack set by the
rate card; D2 markup replaced by setting the rate card (values open); D3 unit = service credit; D12 shared
in-house credit-ledger package, Stripe, invoicing API (§0.7–0.8); D4–D11 taken on 2026-12-10 (below). Still open:

| # | Decision | Recommendation |
|---|---|---|
| R1 | Rate-card values (credits per provider euro, credits per pack, margin target) | owner sets them later, before any pack is published; take the net after fee of §10.8.1 as the floor to cover |
| D4 | Expiry of paid credit | **Decided 2026-12-10:** paid credit does not expire for now. An expiry stays as a parameter (installation setting, default 100 years) so it remains under control and can change later; grants keep their own short validity (30 days proposed) |
| D5 | Refunds | **Decided 2026-12-10:** none. There is no unused credit to refund: the customer pays the platform, and in exchange the platform grants service credits for generations (§0.7–0.9). **[lawyer]** to confirm the handling of the EU 14-day withdrawal right for consumers (typically the customer's express request to start the service immediately, with acknowledgement of losing the right of withdrawal, collected at checkout) |
| D6 | Payment methods at launch | **Decided 2026-12-10:** delegated to WooCommerce, its plugins and the TassoPay plugin (TassoPay is an open protocol that lets credit-based apps use an ordinary web shop for payments, top-ups, codes, entitlements and invoices, with signed grants each app verifies itself). The open-source app provides only the store connector (C3); a future internal module connecting directly to a payment service is possible but not planned |
| D7 | Direct sale or merchant of record | **Decided 2026-12-10:** not applicable inside Andy (the store handles payment and invoices); the accountant check of §10.5 stays |
| D8 | Subscriptions | **Decided 2026-12-10:** not at launch; top-ups only |
| D9 | Free plan size | **Decided 2026-12-09, unchanged:** €1 one-time on default models, events €2–3; a monthly refresh later if abuse stays low |
| D10 | Sales area | **Decided 2026-12-10, confirmed:** EU only |
| D11 | Auto-recharge | **Decided 2026-12-10:** later (it is close to a subscription); not planned now |
| D13 | Invoicing API | Fatture in Cloud or Aruba, to be chosen |

### 10.10 Billing platforms

The in-depth comparison (features, real-time balance, self-hosting stack, Italian e-invoicing) is the
sibling product's analysis; this table only records what decides Andy's path.

| Platform | Role | Published cost (read 2026-12-09) | Verdict for Andy |
|---|---|---|---|
| **Stripe Payments** (+ **Billing** only for subscriptions) | top-ups, saved cards, off-session auto-recharge; Billing adds renewals and dunning | 1.5% + €0.25 (EEA cards); Billing +0.7% | **use (decided)**. Billing's credit grants apply only to metered subscription invoices, so they cannot be the live wallet |
| **Lago** | metering, billing, wallets | self-hosted AGPLv3 free; Cloud 0.7% after the first $100k | **not now**: an extra service, and per the sibling analysis the free edition lacks a real-time balance and threshold top-up; at most a billing system downstream of the ledger, later |
| **OpenMeter** (Kong since 2025-09), **Flexprice**, **Kill Bill** | metering / subscription billing | open source | **no**: heavy stacks (Kafka, ClickHouse, Temporal or a JVM) for one person; nothing to add to the gate |
| **Chargebee** | subscription billing | $0 + 0.80% or $99/month + 0.65% | **no**: built for subscription businesses |
| **Merchants of record**: Stripe Managed Payments, Paddle, Polar | seller of record, VAT, disputes | +3.5% on gross (Stripe); 5% + $0.50 (Paddle, Polar Starter) | **not now** (§10.5): 2–3× the fees, no Satispay or PayPal on Stripe's, reverse charge for Italian business buyers; Managed Payments stays the switch if non-EU sales grow. Lemon Squeezy excluded (closes 2027-03-31) |

**Recommended path (aligned with the sibling product's analysis):** **build** a small credit ledger (lots
with priority and expiry, holds, idempotent writes, micro-euro integers: §4.0) and **buy** Stripe for
payments, plus Stripe Billing only if subscriptions are adopted and an e-invoicing API later. Andy keeps
its meter in `cost_transactions` (§10.8.8), so no external metering service would add anything but a
second source of truth for the same money (MONTHLY_BILLING §3.1). **Decided (owner,
2026-12-09, §0.7):** Andy uses the **shared credit-ledger package**, built in-house with the sibling
product (both run on MongoDB); §4.0 describes its use in Andy. Italian SdI e-invoices go through an
invoicing API (Fatture in Cloud or Aruba, to be chosen).

### 10.11 Sources (all read 2026-12-09)

- Lovable: [pricing](https://lovable.dev/pricing), [plans and credits](https://docs.lovable.dev/introduction/plans-and-credits),
  [subscription plans](https://docs.lovable.dev/introduction/subscription-plans),
  [credit top-ups](https://docs.lovable.dev/introduction/credit-top-ups).
- Bolt: [pricing](https://bolt.new/pricing), [tokens](https://support.bolt.new/account-and-subscription/tokens).
- v0: [pricing](https://v0.app/pricing).
- Replit: [pricing](https://replit.com/pricing), [AI billing](https://docs.replit.com/billing/ai-billing),
  [usage-based billing](https://docs.replit.com/billing/about-usage-based-billing),
  [pricing and plans help](https://docs.replit.com/help/pricing-and-plans) (Starter status).
- Cursor: cursor.com/pricing redirects to [grok.com/pricing](https://grok.com/pricing);
  [pricing help](https://docs.grok.com/build/agents-window/help/account-and-billing/pricing) (legacy plans).
- Windsurf: windsurf.com/pricing redirects to [devin.ai/pricing](https://devin.ai/pricing);
  [new Windsurf pricing plans](https://devin.ai/blog/windsurf-pricing-plans); the add-on credit price comes
  from secondary sources only.
- Framer: [pricing](https://www.framer.com/pricing). Wix: [About AI credits](https://support.wix.com/en/article/about-ai-credits),
  [Harmony cost](https://www.wix.com/blog/how-much-does-wix-harmony-cost) (page not readable; figures from
  search results). Hostinger: [AI Builder pricing](https://www.hostinger.com/pricing/horizons),
  [Hostinger Credits](https://www.hostinger.com/support/11136677-hostinger-horizons-plan-details/).
- OpenRouter: [FAQ](https://openrouter.ai/docs/faq), [platform fee](https://openrouter.ai/blog/simplifying-our-platform-fee);
  the $5 minimum from a third-party copy of the terms.
- Stripe: [pricing Italy](https://stripe.com/it/pricing), [pricing en-IT](https://stripe.com/en-it/pricing),
  [June 2025 dispute fees](https://support.stripe.com/questions/june-2025-pricing-updates-for-disputes),
  [Managed Payments](https://docs.stripe.com/payments/managed-payments),
  [eligibility](https://docs.stripe.com/payments/managed-payments/eligibility),
  [how it works](https://docs.stripe.com/payments/managed-payments/how-it-works),
  [Managed Payments pricing](https://support.stripe.com/questions/managed-payments-pricing),
  [Satispay](https://docs.stripe.com/payments/satispay), [PayPal](https://docs.stripe.com/payments/paypal),
  [billing credits](https://docs.stripe.com/billing/subscriptions/usage-based/billing-credits),
  [SCA and saved cards](https://support.stripe.com/questions/saving-payment-methods-for-subscriptions-after-strong-customer-authentication-(sca)-regulations-take-effect).
- PayPal: [business fees Italy](https://www.paypal.com/it/business/paypal-business-fees) (updated 2026-11-04),
  [reference transactions](https://developer.paypal.com/limited-release/reference-transactions).
- Satispay: [Business](https://www.satispay.com/it-it/business/),
  [automatic payments](https://support.satispay.com/en/articles/automatic-payments).
- Paddle: [pricing](https://www.paddle.com/pricing), [usage-based billing](https://developer.paddle.com/build/usage-based-billing).
  Polar: [pricing](https://polar.sh/resources/pricing). Lemon Squeezy: [pricing](https://www.lemonsqueezy.com/pricing).
  Lago: [pricing](https://www.getlago.com/pricing). Chargebee: [pricing](https://www.chargebee.com/pricing/).
  OpenMeter: [Kong acquires OpenMeter](https://konghq.com/company/press-room/press-release/kong-acquires-openmeter-to-unlock-ai-and-api-monetization-for-the-agentic-era).
  Kill Bill: [repository](https://github.com/killbill/killbill). Flexprice: [repository](https://github.com/flexprice/flexprice),
  [pricing](https://flexprice.io/pricing).
- SCA: [EBA Q&A 2018_4031](https://eba.europa.eu/single-rule-book-qa/qna/view/publicId/2018_4031),
  [Nexi SCA exemptions](https://developer.nexigroup.com/netaxept/en-EU/docs/sca-exemptions/).
- EU VAT: [Your Europe, cross-border VAT](https://europa.eu/youreurope/business/taxation/vat/cross-border-vat/index_en.htm),
  [OSS declare and pay](https://vat-one-stop-shop.ec.europa.eu/one-stop-shop/declare-and-pay-oss_en).
- Italy: [DM 27 October 2015 (text)](https://www.fiscoetasse.com/index.php/files/4450/decreto-del-mef-del-27102015.pdf),
  [Agenzia delle Entrate, answer 96/2018](https://agenziaentrate.gov.it/portale/documents/20143/307263/Interpello+96+2018_Risposta+n+96+del+2018.pdf/aa84f5b1-5ed0-1f07-a697-e4c816e3cf4d),
  [vouchers, DPR 633/72 art. 6-ter](https://www.brocardi.it/testo-unico-iva/titolo-i/art6ter.html),
  [AGCM notice on surcharges](https://agcm.it/dotcmsdoc/allegati-news/avviso_credit_card_surcharge.pdf).


## 11. Payments: local first (owner, 2026-12-09, final)

The earlier plan, "Andy as a client of a shared payments service", is shelved together with that
service.
- **Phases and module:** C0–C5 in
  [ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md](../architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md).
- **Top-ups (C3):** one-off packs of 5, 10, 20, 50 and 100 €, bought on an **external WooCommerce
  store** that is the single entry point for payments, free credits and invoices of every app. Andy
  holds only a store connector: a signed purchase link with auto-login, signed paid and refunded
  webhooks, and later redeem codes and trial grants.
- **Later and optional:** auto-recharge and subscriptions; any external meter or billing service
  becomes an adapter, outside the core.
