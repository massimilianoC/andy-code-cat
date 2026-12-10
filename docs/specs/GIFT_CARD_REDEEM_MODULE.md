# Gift Cards and Codes: One Redeem Module for the Account Hub and the Kiosk

**Status:** TODO, owner idea (2026-12-10). Not planned before the beta-hardening plan (B1–B5) is
complete. It belongs to phase C3 (store connector) of
[ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md](../architecture/ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md) and
widens its "Gift codes and trials" paragraph.
**Risk tier:** critical (credit enters the wallet).
**Related:** [SERVICE_PLANS_AND_PAYMENTS.md](SERVICE_PLANS_AND_PAYMENTS.md),
[ACCOUNT_HUB_AND_PROJECT_TREE.md](ACCOUNT_HUB_AND_PROJECT_TREE.md) (section "Piano e crediti"),
[KIOSK_MODE.md](KIOSK_MODE.md).

## 1. The owner's idea

- **The store issues gift cards that belong to no account.** WooCommerce, through its gift-card plugin
  or the TassoPay plugin, sells or issues a card. The card is a code that belongs to nobody until
  someone redeems it.
- **Redeeming binds and authenticates the code.** Entering the code on an account checks it with the
  store, binds it to that account, and turns it into credit. Only then is it valid for that account.
- **One back-end service, several front-ends.** A single redeem flow on the server. On screen, one
  module that can be placed wherever it is useful, as an "Attiva / Ricarica / Inserisci codice" panel:
  - in the Account Hub, "Piano e crediti";
  - in a kiosk, with a barcode reader, a webcam (QR or barcode) or a typed code.
- **Buying stays in the store.** "Acquista" or "Ricarica" opens the store through a deep link, in a
  new or floating window, already logged in and with the cart set. Andy never handles the payment.

## 2. Shape (proposal)

**Server: one use case, `RedeemCode`.**
1. Input: the code (normalised: trimmed, case-folded, separators removed), the target (an account, or a
   kiosk, see §3), the actor and the IP address.
2. Andy calls the store server-to-server through `StoreConnector.redeemCode`, with its per-app key,
   the code and the opaque account ref. The store marks the code redeemed **atomically** and answers
   with a signed grant (code id, credits, kind `gift`). A code already redeemed, unknown or expired gets
   one generic refusal, so the answer does not reveal which codes exist.
3. Andy checks the credits against its own pack table, then writes one `credit_movements` row with
   `movementId = code:<store code id>`. Redeeming twice, or a retry after a timeout, cannot credit
   twice.
4. Limits: attempts per account, per IP and per kiosk, with a cool-down after repeated failures. Each
   failure is recorded, because brute-forcing codes is the abuse to expect.
5. Never trust the browser: the client sends only the code. Credit comes only from the store's signed
   answer.

**Front-end: one module, `RedeemCodePanel`,** configured with props rather than copied:
- `target`: the account (Hub) or the kiosk.
- `inputs`: any of
  - typed text;
  - a USB or Bluetooth barcode reader (it acts as a keyboard: a fast burst of characters ending in
    Enter);
  - a camera (QR and barcode through the browser's `BarcodeDetector` where it exists, otherwise a
    small library; camera permission asked only when the user picks it).
- `onRedeemed`: refreshes the balance view.
- It uses the existing Hub controls and the kiosk's input layer (touch, keyboard, gamepad), following
  `docs/guides/UI_DESIGN_SYSTEM.md`.

**Buying through a deep link.** "Ricarica" calls `prepare-purchase` (C3, §4 of the architecture
document) and opens the one-time URL in a new window or popup. Andy then waits for the signed
`order.paid`: it polls the balance or listens on the existing notification channel, and it never
credits from the return page.

## 3. Open questions for the owner (to decide when this is picked up)

1. **Who receives the credit of a code redeemed in a kiosk?**
   - (a) The kiosk owner's wallet: the operator tops up the totem.
   - (b) A budget for the guest's session only, like a play token: the code unlocks N games or
     creations for whoever is at the totem, and it expires with the session.

   They are different products, and (b) needs a guest-scoped budget under the kiosk's caps (B2).
2. Validity of gift credit once redeemed: the same as paid credit (100 years), or shorter.
3. Can a code be split across accounts, or is it one code, one account, one redemption? Recommended:
   one redemption.
4. Can codes be printed by Andy (QR on a card), or always by the store?

## 4. Dependencies

- B1 (wallet, movements with an idempotency key) is in place.
- B2 (budgets, guest caps) is needed for option 1(b).
- C3 (the store connector and its signed answers) is needed.
- The Account Hub (AH1) gives the panel its home.
