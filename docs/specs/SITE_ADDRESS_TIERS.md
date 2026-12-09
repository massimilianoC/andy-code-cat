# Site Address Tiers: Nickname, Folders and Dedicated Labels

**Status:** Proposal (2026-12-09). Nothing built.
**Risk tier:** high (public addresses of every site, SEO, slug namespace, entitlements).
**Related:** [SEO_PUBLISHED_SITES.md](SEO_PUBLISHED_SITES.md) (one indexed address per site, the
resolver `sitePublicationAddress`), [SERVICE_PLANS_AND_PAYMENTS.md](SERVICE_PLANS_AND_PAYMENTS.md)
(plans, packs, entitlements), [KIOSK_MODE.md](KIOSK_MODE.md) §13 (kiosk third-level address),
[MULTI_DOMAIN_PUBLICATION.md](MULTI_DOMAIN_PUBLICATION.md) (postponed; this spec does not need it).

## 0. Owner direction (2026-12-09)

- A customer reserves a **nickname**: `{nick}.<sites-domain>`. Their sites live in **folders** under it,
  and so do their kiosks.
- A **dedicated third level** `{slug}.<sites-domain>` is unlocked by a package or a plan.
- **The policy is per installation**, set by the superadmin at install time and changeable later.
  One installation sells the dedicated label as the upgrade. Another, for example a mass-market
  edition, may publish every site to a free random folder, sell a named folder under the nickname,
  and sell a custom third level per publication.
- **Fourth level:** none. The free edge certificate covers one level below the apex, and per-customer
  wildcard certificates cost money and scale badly.

## 1. Address tiers

| Tier | Address | Namespace | Typical entitlement |
|---|---|---|---|
| T0 random folder | `{nick}.<d>/{id}/` (no nickname yet: `<d>/s/{id}/`; open question) | unique id | free |
| T1 named folder | `{nick}.<d>/{slug}/` | slug unique **per nickname** | free with the nickname, or paid |
| T2 dedicated label | `{slug}.<d>` | global label namespace (sites, kiosks, nicknames) | paid add-on, or included in a pack or plan |
| T3 own domain | `www.customer.example` | per domain | later: edge custom hostnames |

Kiosks follow the same tiers: `{nick}.<d>/k/{slug}` (T1) or `{slug}.<d>` (T2, as today).

**Installation policy** (`PlatformConfig.publicSites.addressPolicy`):
- which tiers are enabled;
- the default tier for a new publication;
- the entitlement each tier needs: `free`, `nickname`, or a plan/pack feature key from
  SERVICE_PLANS_AND_PAYMENTS §3.

The superadmin sets it in /admin/config (*Published sites*); the installer seeds a preset.

**Presets:**

| | andysite (premium) | mass-market edition |
|---|---|---|
| Default tier | T1 named folder under the nickname, free | T0 random folder, free |
| T1 named folder | the default | paid |
| T2 dedicated label | paid or in packs | paid per publication |

## 2. What changes in code

The edge and the stack's nginx are **unchanged**: every third-level name already reaches the API, and
the API's host gate decides. Everything below is application work.

1. **Nickname.** `User.nickname` (or the organisation's, once organisations exist):
   - unique in the global label namespace (`publicSlugNamespace`: sites' labels, kiosks, nicknames);
   - reserved and anti-phishing labels refused;
   - active only after e-mail verification;
   - released after N days without credit or activity (configurable, about 60).

   It is chosen at the first publication or at signup.
2. **Host gate** (`siteHostGate` / `subdomainSiteLabel`): a label resolves to a site (T2), a kiosk (T2)
   or a nickname. On a nickname host:
   - `/{slug}/…` serves that customer's site;
   - `/k/{slug}` serves their kiosk;
   - `/` is the customer's index page (a list of their public sites, or 404 if they choose so);
   - `/robots.txt` and `/sitemap.xml` cover all their indexable sites.
3. **Deployment record:** `addressTier` and, for T1, the folder slug scoped to the owner's nickname.
   - The unique index becomes `(nickname, folderSlug)` for T1; `customSlug_unique_active` stays for T2.
   - Serving in a folder already exists (path mode, `/{slug}/`), so assets and `/p/{id}/_pf/…` work.
4. **One resolver.** `sitePublicationAddress` returns the tier's address. The canonical, the share
   link, the QR code, the kiosk links and the SEO headers all come from it; nothing else builds an
   address.
5. **Entitlement check at publish and at tier change:** "your plan includes / buy the dedicated
   address". Downgrade rule: when the entitlement ends, a T2 site keeps answering with a 301 to its T1
   folder. The label is held for the customer for N days, then released.
6. **Same-origin note:** a customer's T1 sites share one origin (`{nick}.<d>`), so a site can read
   another site's localStorage. The owner is the same, so this is acceptable. It is stated in the
   terms and in the editor's help on storage. Customers stay isolated from each other.
7. **Existing sites:** they stay T2 as they are, grandfathered at no charge. New publications follow
   the installation's default tier.

**Estimate:** 6–9 days, after SP1 (done) and alongside SP3 (plans and entitlements). The nickname,
gate, resolver and T1 serving take about 4–5 days. The policy and admin UI take 1–2 days. Entitlements
and the downgrade/301 take about 2 days.

## 3. SEO

- **One indexed address per site, the tier's.** T1 sites are indexed under the nickname's host, so a
  customer's sites build authority together.
- **When a site moves tier** (upgrade or downgrade): a 301 from the old address, and the head is
  re-rendered (existing path).
- **Staging:** the instance-wide noindex applies.

## 4. Open decisions

1. Is the nickname free and part of the account? (recommended: yes)
2. T0 without a nickname: do we allow it (`<d>/s/{id}/`), or must the nickname be chosen at the first
   publication? (recommended: require the nickname on premium editions; allow T0 on the mass-market
   edition)
3. Customer index page at `{nick}.<d>/`: an automatic list of their public sites, or 404 by default?
   (recommended: the list, opt-out)
4. How long a nickname and a lapsed T2 label are held before release. (recommended: 60 days)
5. Kiosks under the nickname by default? (recommended: yes)

## 5. Shared with Grrag (llmserver, 2026-12-09)

The same model fits Grrag with one difference: its third level is per **organisation** (panel and
widget host), not per publication. The organisation slug plays the role of the nickname, with the
same namespace, reservation, verification and release rules. The per-installation policy maps onto
its two editions: a managed instance with T0 only, and a commercial one with T1 at signup and T2/T3
as entitlements.

Proposal from Grrag's session, pending both owners: one shared package (the signup/anti-abuse module,
next to the credit ledger). It would hold:
- the label namespace and reservation rules;
- the tier and entitlement policy;
- the address resolver interface.

The UI, the mail transport and serving stay per product.

Lesson for Andy: on a downgrade, pages get a 301, but **files loaded by other sites** (scripts, widget
or API calls, the `og-image`) keep being served from the old host during the hold period. Browsers do
not follow cross-origin script and CORS requests through a redirect.
