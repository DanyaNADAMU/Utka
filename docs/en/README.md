# Utka User Documentation

Welcome to the Utka user and administrator documentation.

## Table of Contents

1. [Architecture Overview](../../README.md#architecture)
2. [CLI Manual](#cli-manual)
3. [Client Setup Guide](#client-setup-guide)
4. [Deployment with Docker Compose](../../README.md#quick-start)

---

## CLI Manual

The `utka` command-line utility provides zero-overhead administration directly from the server:

### Commands

| Command | Description |
|---|---|
| `utka status` | Check PostgreSQL database connectivity, worker loop state, and Xray gRPC socket status. |
| `utka sync` | Reconcile active users in database with in-memory Xray clients across all configured nodes. |
| `utka user list` | Tabular display of all subscriptions, traffic consumption, and active inbounds. |
| `utka user add <name>` | Provision a new user with default client inbounds and print subscription link. |
| `utka user get <name\|token>` | Show user details, copyable VLESS links, and an ASCII QR code in terminal. |
| `utka user delete <name\|token>` | Remove user credentials from all nodes and delete database records. |
| `utka device add [--label <name>]` | Enroll this machine through Authentik (RFC 8628 device code) and print its subscription link. |

### Device model

When `DEVICE_MODEL_ENABLED` is on, a subscription is created only by an explicit
act: the "Add device" button in the dashboard, or `utka device add` on a server.
Signing in alone no longer provisions anything.

Each device carries its own link, shaped `https://<subscription-host>/<six-words>`,
and its own state:

| State | Meaning |
|---|---|
| `LEGACY` | Created before the device model. Behaves exactly as before. |
| `ACTIVE` | Issued through SSO; serves the subscription and rotates its UUID per fetch. |
| `SUSPENDED` | Paused by the owner or by a policy. The link answers 403 and can be resumed. |
| `REVOKED` | Removed permanently. The link answers 404 like an unknown token. |

Revoking a device removes every UUID from Xray, including rotations still pending
expiry, so the old link cannot keep working. Suspending keeps the client
configuration intact so "Resume" restores the same device.

`UA_PIN_MODE` controls what happens when a link is fetched by a different client
than the one it was pinned to: `off` ignores it, `alert` records a card in the
dashboard, `enforce` pauses the device until the owner confirms. `MAX_CONCURRENT_IPS`
does the same for the number of networks a device is seen from, with a grace period
before any pause.

---

## Client Setup Guide

Utka generates dynamic, universal subscription feeds compatible with major modern proxy clients:

- **Clash Verge Rev / Mihomo Party (Desktop)**: Import subscription URL directly into Profiles. Mode: Rule.
- **Hiddify (Android / iOS / Desktop)**: Tap "New Profile" $\rightarrow$ "Add from Clipboard".
- **Karing / ClashMi (iOS / Android)**: Tap "Add Profile" and paste the `/s/:token` URL.
- **Sing-box**: Use the `/api/sub/:token` endpoint for native JSON configurations.
