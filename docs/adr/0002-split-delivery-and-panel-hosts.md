---
id: ADR-0002
title: Subscription delivery and the web panel live on separate hosts
status: Accepted
date: 2026-12-06
decision: "Apex domain serves utka-sub only; the panel moves to dash. so a token can never collide with a UI route."
rejected: "One host with nginx regex heuristics separating tokens from panel routes: word tokens collide with real route names and make edge rate limiting impossible."
revisit_if: "Subscription tokens stop being word-based, or the panel moves off the apex domain entirely."
supersedes: null
superseded_by: null
---

# ADR-0002: Subscription delivery and the web panel live on separate hosts

* **Status**: Accepted
* **Date**: 2026-12-06
* **Authors**: DanyaNADAMU

---

## 1. Context and Problem Statement

Subscriptions are short, readable URLs on the apex domain, which is also where
the administrative panel lives. Two processes therefore share one nginx `server`
block and one path namespace: `utka-sub` for tokens and `utka-web` for
everything else.

With UUID tokens the split was expressible as one regex. With six-word tokens it
is not: `dash` and `icon` are BIP39 words, so a prefix rule such as `/dash`
swallows `dash-river-tempo-...`, and a suffix rule cannot both exclude
`/_next/static` and cover arbitrary separator variants.

## 2. Decision Drivers

* Short, readable, copy-pasteable subscription URLs must not be compromised.
* Edge rate limiting and log masking need a path region that is *only* tokens.
* The panel must be switchable off without touching delivery.
* No heuristic may decide whether a path is a credential.

## 3. Considered Options

* **One host, regex heuristics**: cheaper to deploy, but each new route name is a
  potential collision, and a rate limit that covers tokens also throttles
  `/_next/static` and the traffic SSE stream.
* **Tokens under a path prefix (`/s/`)**: removes ambiguity, but breaks the
  short-link requirement and forces every existing link to change.
* **Separate hosts**: the apex domain belongs to delivery, the panel gets its own
  hostname; the boundary becomes a `server_name`, not a pattern.

## 4. Decision Outcome

Chosen option: **separate hosts** — the apex domain (and `test.` on staging)
serves `utka-sub` for its whole path space, while the panel moves to `dash.`
(already an alias and already the Authentik launch URL). Aliases redirect.

### Positive Consequences

* The entire apex vhost is a token space: rate limits, log masking and the
  404-on-unknown policy apply to everything without heuristics.
* Route names can never collide with tokens again, including future routes.
* `utka_enable_web=false` becomes a clean stealth mode: the panel host answers
  404 while delivery keeps serving.

### Negative Consequences / Tradeoffs

* Existing links that point at the old panel host must keep working: a narrow
  legacy compatibility block remains on the panel vhost for UUID-shaped paths.
* Two vhosts, two certificates and two DNS names to keep correct; `AUTH_URL` and
  `SUB_BASE_URL` must be distinct or links point at the wrong host.

## 5. Pros and Cons of the Options

### Regex heuristics on one host

* Good, because nothing moves.
* Bad, because correctness depends on a word list no one will re-check, and the
  first collision is a redirected subscription.

### Path prefix

* Good, because it is unambiguous.
* Bad, because it contradicts the readability requirement that started the work.

## 6. Links and References

* Plan: `/root/.opencode/plan/2026-12-06-utka-authentik-device-model.md`
* Related: ADR-0001
