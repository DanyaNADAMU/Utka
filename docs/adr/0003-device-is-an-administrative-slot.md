---
id: ADR-0003
title: A device is an administrative slot, not a hardware identity
status: Accepted
date: 2026-12-06
decision: "Per-device tokens give revocation granularity and attribution; device identity itself is unverifiable and we do not pretend otherwise."
rejected: "Claiming a real device count: HTTP subscription fetches carry no stable device identifier, so any such number is a guess presented as a fact."
revisit_if: "A widely used client starts sending a hardware identifier that the panel can verify, or the panel ships its own client."
supersedes: null
superseded_by: null
---

# ADR-0003: A device is an administrative slot, not a hardware identity

* **Status**: Accepted
* **Date**: 2026-12-06
* **Authors**: DanyaNADAMU

---

## 1. Context and Problem Statement

Users expect "N devices" limits, and the product wants them too: sharing one
subscription link with ten people should not be free. But a subscription fetch is
a plain HTTP GET carrying a token, a `User-Agent` and a source address — nothing
that identifies hardware. Every "device limit" in the commercial VPN market is
one of: concurrent IP count, a cooperating app's hardware ID, or a per-device
certificate.

Utka serves third-party clients, so it inherits none of those mechanisms.

## 2. Decision Drivers

* Revocation must be granular: losing a phone must not lock the account.
* Attribution must exist: an operator needs to know which token misbehaves.
* No false precision: a limit that cannot be enforced must not be advertised.
* Mobile networks break any scheme keyed on IP addresses.

## 3. Considered Options

* **Hardware identity (HWID headers)**: exact, but only the handful of clients
  that send `x-hwid` participate; everything else silently bypasses the limit.
* **Concurrent IP counting**: enforced by the core itself, works with every
  client, but counts sessions rather than devices and flaps on Wi-Fi/LTE
  handover and IPv6.
* **Administrative slots**: each token is a named row the user controls, with
  per-row quotas, audit and revocation; identity is nominal by design.

## 4. Decision Outcome

Chosen option: **administrative slots**, with concurrent-IP counting as a
secondary signal and HWID accepted opportunistically if a client sends it. The
product language says "devices" only where the limit is per token.

### Positive Consequences

* Revoke-one semantics work with every client and every platform.
* Traffic quotas, audit (`lastSeen*`, `uaFamily`) and support all key off a stable
  row instead of a guessed fingerprint.
* No client is disadvantaged for lacking a header.

### Negative Consequences / Tradeoffs

* Copying one token onto five phones is indistinguishable from one phone: the
  slot model cannot prevent it, only detect it (user-agent family change,
  concurrent-IP spikes) and price it (quotas).
* Operators must not describe the limit as a hardware guarantee.

## 5. Pros and Cons of the Options

### HWID-based limits

* Good, because the identifier is exact when present.
* Bad, because it is absent in most clients and trivially spoofed when present.

### Concurrent IP limits

* Good, because no client participation is needed.
* Bad, because NAT, CGNAT, dual-stack and roaming make it noisy, and Xray cannot
  refuse a single new connection for one user.

## 6. Links and References

* Plan: `/root/.opencode/plan/2026-12-06-utka-authentik-device-model.md`
* Related: ADR-0001
