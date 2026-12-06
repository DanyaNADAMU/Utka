---
id: ADR-0001
title: Identity gates issuance, not delivery
status: Accepted
date: 2026-12-06
decision: "Authentik is consulted when a device token is issued, never while a subscription is delivered."
rejected: "Per-request OIDC validation of the subscription URL: proxy clients cannot follow a login redirect and hold no session."
revisit_if: "A proxy client that performs OIDC or mTLS on subscription fetch becomes common on mobile."
supersedes: null
superseded_by: null
---

# ADR-0001: Identity gates issuance, not delivery

* **Status**: Accepted
* **Date**: 2026-12-06
* **Authors**: DanyaNADAMU

---

## 1. Context and Problem Statement

Utka issues proxy subscriptions to clients that fetch them on a timer: Hiddify,
Streisand, v2rayN, sing-box, Clash Meta. None of them can complete an OIDC
redirect, carry a browser session, or present a client certificate. At the same
time the owner needs new clients to appear behind the single sign-on account
rather than being created implicitly.

The question is therefore not "how do we authenticate each fetch" — the clients
cannot do it — but "which act does identity actually guard".

## 2. Decision Drivers

* Mobile clients must keep working without modification or helper software.
* Existing subscriptions must continue to work untouched.
* The data plane must not depend on the availability of the identity provider.
* Revocation must be possible per device, not only per account.

## 3. Considered Options

* **Authentik on every fetch (forward auth / per-request OIDC)**: strongest on
  paper; in practice it breaks every client, because the redirect is shown to a
  background HTTP client and the subscription simply stops.
* **Authentik token stored in the client as the subscription credential**: works
  with a plain GET, but puts an account credential into a proxy profile, expires
  on the provider's schedule, and makes delivery depend on Authentik.
* **Identity at issuance only**: the user proves identity once (web session or
  device-code flow), Utka mints an opaque per-device token, and delivery stays
  local.

## 4. Decision Outcome

Chosen option: **identity at issuance**, because it is the only option that is
simultaneously compatible with existing clients, independent of the identity
provider at request time, and capable of per-device revocation.

### Positive Consequences

* Any client that can fetch a URL works, unchanged, forever.
* `utka-sub` never calls Authentik: an outage of the identity provider cannot
  take down existing subscriptions.
* Each device holds a token that can be revoked alone; the account credential
  never leaves Authentik.

### Negative Consequences / Tradeoffs

* A subscription URL is a bearer credential: whoever holds it is served. This is
  documented and mitigated (per-device tokens, detection, revocation), never
  "solved".
* Revocation takes effect on the next fetch plus one reconcile cycle, not
  immediately, because the UUID must also be removed from Xray.

## 5. Pros and Cons of the Options

### Per-request OIDC

* Good, because the credential cannot outlive the session.
* Bad, because no proxy client can complete the flow; the feature would exist
  only for browsers.

### Authentik token in the client

* Good, because revocation is centralised and immediate.
* Bad, because it hands the device an account credential, expires on the
  provider's schedule, and couples subscription delivery to the IdP.

## 6. Links and References

* Plan: `/root/.opencode/plan/2026-12-06-utka-authentik-device-model.md`
* Related: ADR-0003 (what a "device" means)
