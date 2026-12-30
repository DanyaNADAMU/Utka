# Changelog

All notable changes to the `Utka` project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- **The subscription portal draws its palette from the park tokens.** The page is
  one self-contained HTML response — it cannot fetch a stylesheet — so its colours
  have to be literals, and until now they were hand-written ones (its own blue,
  purple and slate on top of the same layout). `scripts/gen-sub-tokens.mjs`
  derives them from `tokens.css` into `src/lib/subTokens.generated.ts`, converting
  oklch to sRGB because the page is opened by old WebViews on phones. The rule set
  below the variables, and therefore the layout, is unchanged; the CI step fails
  if the generated file is stale.
- **The edge 404 is the same page as everything else**, with the generated palette
  instead of an inline white-on-black document, so a dark screen no longer gets a
  flash of white from the page that tells the user the panel does not exist.

### Fixed
- **A QR code that followed the theme would not scan.** The subscription portal's
  QR keeps pure black modules on a pure white quiet zone; that is the one colour
  in this repository that is deliberately literal, and the drift gate says so on
  the line.

### Changed
- **The panel renders the park's tokens instead of a hand-written palette.**
  504 palette literals across 33 files (`slate-*`, `emerald-*`, `cyan-*`, `red-*`,
  `amber-*` and the rest) are now semantic classes: `bg-background`, `bg-card`,
  `bg-muted`, `border-border`, `text-foreground`, `text-muted-foreground`,
  `bg-primary`, `bg-success`, `text-warning`, `text-destructive`. The two accents
  the panel used to run in parallel (emerald and cyan) collapse into one, which is
  what made it look unlike the rest of the park.
- **The theme follows the system preference**, with a switch beside the language
  switch (`◐`/`◑`). The class is set before first paint from the park cookie,
  `localStorage` or `prefers-color-scheme`, in that order, so there is no white
  flash on a slow link. Both themes come from the same tokens.
- **The 404 page is a page again**: it was an inline-styled white screen that
  flashed on dark displays, with no way back.
- **Chart colours are tokens** (`var(--primary)`, `var(--success)`,
  `var(--muted-foreground)`) instead of hard-coded hex, and the tooltip follows
  the theme.

### Added
- **`ThemeSwitcher`**, and `NEXT_PUBLIC_THEME_COOKIE_DOMAIN` to share the choice
  across `*.nada.mu` when a deployment wants it.

### Changed
- **`scripts/check-style-drift.mjs` now fails on any palette literal**
  (`--enforce` in CI). The allowlist is explicit: the subscription portal and the
  middleware 404 (next pull request), unused vendored shadcn files, the generated
  CLI bundle, and tests that assert on class names.

### Added
- **The park's design tokens in the web panel** (`src/app/styles/tokens.css`,
  pinned in `DESIGN_PIN`): one semantic palette for light and dark, copied from
  the `Design` repository instead of maintained here. `globals.css` now keeps only
  Utka's base layer and the `next/font` bridge.
- **`scripts/check-style-drift.mjs`** and its step in the shared test action: the
  copied token file must match its `sha256` pin. Literal colours are reported for
  now and will fail the build once the sweep lands, so this pull request cannot
  block on the 500+ old classes it is about to replace.

### Fixed
- **Inter was loaded without the Cyrillic subset** (`layout.tsx`): the panel is
  bilingual and most dashboard copy is Russian, so half the interface fell back to
  a system face while the rest rendered in Inter.

### Changed
- **The theme stays dark for now.** The screens still carry their own `slate-950`
  classes, so following `prefers-color-scheme` at the layout level would put a
  light frame around dark panels; the switch and the sweep land together.


### Changed
- **License: MIT → AGPL-3.0-only.** Utka serves subscriptions and a dashboard
  over the network, so plain GPL would let a provider fork it, run it for users
  and never publish the changes, because serving is not distributing. The AGPL
  requires a modified instance to offer its source to its users. Releases
  published before this change stay available under MIT.

### Added
- **AmneziaWG 3.1 Variant C Integration (`AwgNode`, `DeviceAwgPeer`, `awgCrypto`, `awgConfig`, `awgSync`, `awgService`, `/dash`)**: stores per-device client private keys and PSKs encrypted at rest with AES-256-GCM (`AWG_KEY_ENC_KEY`, outside PostgreSQL), syncs public keys/PSKs to isolated `awg-users` nodes via locked-down forced-command SSH (`awg-sync`), injects `amnezia-wg-option` v3 directly into Clash/Mihomo YAML after `subconverter` (which strips `amnezia-wg-option`), supports `?proto=vless|awg`, and adds `.conf` download, QR modal, and key rotation in `/dash`. `LEGACY` subscriptions remain untouched.
- **Parallel Utka v2 Portal (`/v2`, ADR-0019)**: Added `BASE_PATH` build-time/runtime support (`Dockerfile`, `next.config.ts`, `src/proxy.ts`, `src/app/api/auth/[...nextauth]/route.ts`, `src/auth.ts`), dual CI image build (`build-v2` with `BASE_PATH=/v2`), typed `NodeInbound` Prisma model with admin server actions (`upsertNodeInbound`/`deleteNodeInbound`), unified `src/lib/nodeInboundPolicy.ts` replacing hardcoded client inbound tags, and `?view=user|admin` support for minimalist Clash Meta subscriptions.

### Security
- **Admin Action Authorization**: Added `auth()` + `role === 'ADMIN'` checks and WS path validation to `upsertNodeInbound` and `deleteNodeInbound`.
- **Dependency Audit**: Bumped transitive `cross-spawn` to `7.1.2` to clear critical `npm audit` findings.

### Fixed

- **IPv4-Only `AllowedIPs` for IPv4-Only AWG Nodes (`src/lib/awgConfig.ts`)**: omit `::/0` from `AllowedIPs` in both `.conf` and Mihomo YAML when a peer has no IPv6 address (`berg`, `glacier`), matching Option A (`floe`/`ice` dual-stack at MTU `1280`, `berg`/`glacier` IPv4-only at MTU `1100`).
- **AmneziaWG Mihomo MTU, `.conf` Download & Bundle ZIP (`src/lib/awgConfig.ts`, `src/lib/awgService.ts`, `src/lib/awgZip.ts`, `src/app/api/devices/[id]/awg/`)**: raised Mihomo `mtu` to at least `1280` when IPv6 is configured (`mipstack` rejects `< 1280` at dial time while keeping server/native `.conf` MTU at `1100`/`1200`), switched `.conf` responses to `application/octet-stream` so Android keeps the `.conf` extension, shortened `.conf` filenames to `<= 15` POSIX chars (`floe-warp.conf`, `ice-warp.conf`, `berg.conf`, `glacier.conf`) for AmneziaWG Android, and added `/api/devices/[id]/awg/zip` plus an `All (.zip)` button in `/dash` to import all tunnels at once.
- **Legacy Inbound Isolation (`src/lib/legacySubscriptionPath.ts`)**: excluded v2-only `NodeInbound` tags on shared dynamic nodes (`Main Server`, `Floe Frankfurt`) from `LEGACY` admin discovery and stale cleanup so existing `LEGACY` subscriptions never receive or lose routes when Stage 1g `vless-glacier-*` / `vless-floe-*-v2` endpoints are configured.
- **CLI Issuer (`src/app/api/v1/auth/info`, `src/app/api/v1/devices/enroll`)**: the device flow reads `AUTHENTIK_CLI_ISSUER` instead of the panel's issuer. The two are different Authentik applications, and the audience check would reject every token issued by the wrong one.
- **Rollback Across a Schema Expansion (`entrypoint.sh`)**: when the database is newer than the build, Prisma asks for `--accept-data-loss`; the entrypoint now starts instead of refusing, so rolling back to a previous image stays possible. Any other schema-sync failure still stops the container.
- **Additive Unique Index (`entrypoint.sh`)**: the container prepares the new `Subscription.tokenKey` column and its unique index before `prisma db push`. Without it the push refuses a UNIQUE constraint on a populated table and the service never starts; the only alternative it offers is `--accept-data-loss`, which would also approve a genuinely destructive change later.
- **Deploy Workflow Inputs (`.github/workflows/build.yml`, `.github/workflows/release.yml`)**: the shared deploy workflow now requires an explicit `environment`, so both callers pass `staging` or `production`. Without it the whole run fails at startup with an invalid-workflow error and no job ever starts.

### Added
- **Client Pinning (`src/lib/clientIdentity.ts`)**: a User-Agent is reduced to family and platform (version discarded) and compared with the identity pinned on the first fetch. `UA_PIN_MODE` chooses `off`, `alert` (record a dashboard card and a `device.pending` webhook) or `enforce` (pause the device until the owner confirms). Confirming on resume adopts the new identity.
- **Concurrent-Address Limit (`src/lib/deviceSessions.ts`, `src/lib/ipLimitMonitor.ts`)**: `utka-core` reads Xray's online-address report (`GetUsersStats`), collapses IPv6 to /64, counts distinct addresses per device in a ten-minute window and notifies first. A device is paused only if the excess survives the grace period; a node that does not answer is never treated as "nobody online".
- **Pending Cards (`src/app/dash/page.tsx`, `src/components/DeviceActions.tsx`)**: a flagged device shows why and offers a single confirmation that both resumes it and adopts the client identity that was seen.
- **Online Statistics (`xray/config.json`)**: `statsUserOnline` is enabled so the concurrent-address check has data to work from.

### Documentation

- `docs/en/README.md` and `docs/ru/README.md` describe the device model, the four states, `utka device add` and the two policy switches.

- **Device Enrollment for Browserless Hosts (`src/app/api/v1/auth/info`, `src/app/api/v1/devices/enroll`, `src/cli/deviceFlow.ts`)**: RFC 8628 device authorization against Authentik followed by a single enrollment call. The access token is verified and dropped; the machine keeps only an opaque Utka token, so no identity-provider credential ever lands in a proxy configuration.
- **OIDC Validation (`src/lib/oidc.ts`)**: hand-rolled, fail-closed verification of `alg`, signature, `iss`, `aud`, `exp` and `nbf` against the provider's JWKS, with one forced key refresh for rotation.
- **Device Settings Screen (`src/app/admin/settings/page.tsx`)**: the device model, per-user limit, pinning mode, concurrent-address limit, CLI escape hatch and the Authentik sweep are editable from the panel instead of only through SQL.
- **Device Issuance (`src/lib/deviceService.ts`, `src/app/dash/actions.ts`)**: `createDevice` mints a six-word token, provisions the device's inbounds immediately and enforces `MAX_DEVICES_PER_USER`; `revokeDevice`, `suspendDevice` and `resumeDevice` remove or restore every UUID, including pending rotations, so a revoke does not leave a working credential behind.
- **Device Delivery Path (`src/lib/deviceSubscriptionPath.ts`)**: ACTIVE subscriptions get their own path that never changes topology on a GET — inbounds are decided at issuance — while keeping UUID rotation per fetch.
- **Clash Hand-off (`src/lib/rawPayloadCache.ts`, `src/sub.ts`)**: the payload is rendered once and parked under a one-shot id for the converter, so a Clash request no longer rotates UUIDs twice or records `127.0.0.1` as the device address.
- **Abuse Limits (`src/lib/subRateLimit.ts`)**: per-token bucket plus a per-address 404 budget, so a scan is refused without a database query while a revoked device polling normally never blocks its own network.
- **Key Cache (`src/lib/tokenCache.ts`)**: known keys warmed at start, refreshed by a three-second watermark and by an internal notification after every write.
- **Identity Sweep (`src/lib/authentikSync.ts`)**: `utka-core` revokes devices of accounts deactivated or moved to `Guests` in Authentik; a provider outage revokes nobody.
- **Portal Device List (`src/app/dash/page.tsx`, `src/components/AddDeviceForm.tsx`, `src/components/DeviceActions.tsx`)**: users see their devices, add one, and revoke or resume it; every action re-checks ownership.

### Changed
- **Login Provisions Only Without the Device Model (`src/auth.ts`)**: with `DEVICE_MODEL_ENABLED=true`, signing in creates the account and syncs its role, nothing else — a working subscription for anyone who logged in also silently consumed a device slot. With the flag off the previous auto-provisioning runs unchanged, so the switch is a real rollback.
- **Admin Token Regeneration (`src/app/admin/users/actions.ts`)**: regenerating mints a six-word token, updates its lookup key and invalidates the delivery cache immediately.
- **Manual Provisioning (`src/app/admin/users/actions.ts`, `src/cli/utka.ts`)**: creating an account by hand from the panel is refused while the device model is on, and `utka user add` requires `ALLOW_CLI_PROVISION=true` as a deliberate break-glass action.

- **Subscription Token Primitives (`src/lib/subToken.ts`, `src/lib/bip39English.ts`, `scripts/gen-bip39-wordlist.sh`)**: Six-word BIP39 tokens with a normalised lookup key, separator/case/look-alike folding and four-letter-prefix abbreviation expansion. The wordlist is vendored and pinned by SHA-256 so the token space cannot change silently.
- **Device State Columns (`prisma/schema.prisma`)**: `Subscription` gained `tokenKey` (unique, null for legacy rows), `state` (default `LEGACY`), `deviceLabel`, `createdVia`, UA/last-seen audit fields and `revokedAt`, plus an index on `state`.
- **Device Model Settings (`src/lib/settings.ts`)**: `DEVICE_MODEL_ENABLED`, `MAX_DEVICES_PER_USER`, `UA_PIN_MODE`, `MAX_CONCURRENT_IPS` and `ALLOW_CLI_PROVISION`, all defaulting to today's behaviour.

### Changed
- **Subscription Routing (`src/lib/subscriptionHandler.ts`, `src/lib/legacySubscriptionPath.ts`)**: `processSubscription` now only resolves the token, loads the row and dispatches on `Subscription.state`. The previous implementation moved verbatim into `legacySubscriptionPath`, so every existing subscription still executes exactly the old code — including UUID rotation and inbound provisioning — while new states cannot reach it.
- **Subscription Link Origin (`src/lib/subscriptionUrl.ts`)**: Panel and admin links are built from `SUB_BASE_URL`, falling back to `BASE_DOMAIN` and then `AUTH_URL`, instead of always using the panel origin. This is what lets the web panel live on `dash.` while subscriptions stay on the apex domain.
- **Log Hygiene (`src/lib/subscriptionHandler.ts`)**: The per-request debug line no longer prints the subscription URL, which embedded a working credential in logs.

### Fixed
- **Revoked Users Resurrected by Reconciliation (`src/lib/xray.ts`)**: `syncNodeUsers` now filters on `subscription.state in ('ACTIVE', 'LEGACY')`. Previously it loaded every inbound row, so the 60-second reconciler re-added revoked and suspended users to Xray and silently undid their removal.

## [v1.3.2] - 2026-12-01

### Added
- **History Indexes (`prisma/schema.prisma`)**: Added `(subscriptionId, timestamp)` / `(timestamp)` / `(isCompressed, timestamp)` on `TrafficHistory`, `(xrayUuid, timestamp)` / `(isCompressed, timestamp)` on `UuidTrafficHistory`, and `(subscriptionId)` on `UuidTrafficLog`, so windowed sums and the nightly compression cutoff stop resolving as full table scans.

### Changed
- **Traffic Aggregation Cost (`src/core.ts`, `src/lib/trafficAggregates.ts`)**: `calculateAggregations` no longer issues three `aggregate()` calls per subscription and per uuid (5544 sequential queries per sweep on production, each a sequential scan measured at ~83 ms). It now runs two grouped `FILTER` queries plus one `UNION` for the known-uuid set, keeping the same cached result shape. The aggregate sweep is also decoupled from the 5s tick and runs at most once a minute, and flushed deltas are applied to the cached windows until the next sweep.
- **Admin Dashboard Queries (`src/app/admin/page.tsx`, `src/app/api/admin/system/route.ts`, `src/lib/trafficStats.ts`)**: The 14-day chart is grouped by day in SQL and cached for 60s instead of folding one row per history batch in JS on every render; the dashboard no longer calls `router.refresh()` every 5s per open tab, it refreshes on focus.
- **Embedded Worker Duplication (`src/lib/trafficDaemon.ts`)**: The private copy of `tick`, DB sync, aggregation and compression is gone; the module now re-exports `src/core.ts` so the embedded entrypoint cannot drift from the worker implementation.

### Fixed
- **Nightly Compression Trigger (`src/core.ts`)**: Compression fired on every tick inside the 00:00 hour (up to twelve runs per night) and loaded the whole backlog at once; it now runs once per calendar day and processes the backlog in bounded batches.

## [v1.3.1] - 2026-11-27

### Added
- **Periodic Diff Reconciliation & gRPC Deadlines (`src/lib/xray.ts`, `src/core.ts`, `src/lib/trafficDaemon.ts`)**: Added explicit gRPC call deadlines (`XRAY_GRPC_TIMEOUT_MS`, default 5s), channel cleanup on error in `invalidateClientCache`, parallel per-node polling (`Promise.allSettled`) so a stalled remote node cannot block local Xray sync/stats, and a quiet 60s periodic diff check (`XRAY_RECONCILE_INTERVAL_MS`) to self-heal isolated `addVlessUser` failures without touching active sessions.

### Changed
- **Graceful HTTP & Traffic Flush Shutdown (`src/lib/httpShutdown.ts`, `src/core.ts`, `src/sub.ts`)**: Waits for in-flight ticks, DB flushes, and active HTTP connections before exiting so reset Xray traffic deltas and in-flight subscription responses are never dropped on container restarts; moved legacy `xray:7999` normalization from the 5s tick loop to startup.

### Fixed
- **Subscription Link Log Privacy (`src/lib/subscriptionHandler.ts`)**: Removed raw `vless://` link logging (which exposed client UUIDs in `journalctl`).

## [v1.3.0] - 2026-11-27

### Added
- **Unified CI/CD Pipelines (`.github/workflows/`, `.github/actions/test/`)**: Adopted the organization's shared `Danyanadamu/Workflows@v1` pipelines (`build.yml`, `release.yml`, `ots-cron.yml`, `codeql.yml`, `protection-audit.yml`, `renovate-cron.yml`, `scan-cron.yml`) with gitleaks secret scanning, shellcheck/hadolint linting, Sigstore build-provenance attestations, and digest-pinned rootless Quadlet deploys via `scripts/deploy-utka.sh`.
- **Zero-Disconnect Xray User Reconciliation (`src/lib/xray.ts`, `src/core.ts`, `src/lib/trafficDaemon.ts`)**: Added `getXraySysStats` (uptime-based fast-restart detection) and `getInboundUsers` diffing in `syncNodeUsers` so `utka-core` restores missing users on startup and after fast Xray restarts without touching active client sessions.

### Changed
- **Safe Container Entrypoint (`entrypoint.sh`)**: Removed `--accept-data-loss` from startup `prisma db push` and added `SIGTERM`/`SIGINT` forwarding to child processes so `utka-core` flushes pending traffic cleanly on container updates.
- **Worker Deduplication (`src/worker.ts`)**: Consolidated legacy worker entrypoint onto `src/core.ts`.
- **Container Image (`Dockerfile`)**: Removed unused `docker-cli` package to reduce image size and CVE surface.
- **Release Automation (`scripts/release.sh`, `scripts/release-check.sh`)**: Synchronized with ecosystem release scripts to push `main` and signed tags to `origin`.

### Fixed
- **Security & Linter Gates (`package.json`, `package-lock.json`, `entrypoint.sh`, `scripts/release.sh`, `.hadolint.yaml`)**: Upgraded `next` / `eslint-config-next` to `16.4.6` and refreshed lockfile dependencies via `npm audit fix`, eliminating all critical and moderate npm advisories (`0` critical production dependencies); resolved `shellcheck` (`SC2059`, `SC2317`) and `hadolint` policy checks.

### Removed
- **Legacy CI & Ad-hoc Deploy Scripts**: Removed `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `scripts/build-nadamudash.sh`, and `scripts/deploy-nadamudash.sh`.

## [v1.2.2] - 2026-11-16

### Fixed
- **Xray User Synchronization**: Re-sync unexpired `ExpiringUuid` records alongside active subscription inbounds to Xray in `syncNodeUsers()`, ensuring clients in transition survive node reconnects and service restarts without authentication rejection.

## [v1.2.1] - 2026-11-16

### Fixed
- **Clash Rules**: Route `googleusercontent.com` to proxy for Gemini user assets.

## [v1.2.0] - 2026-11-15

### Added
- **Project Rules (`AGENTS.md`)**: Embedded standard repository rules and domain boundary specification following the canonical Template layout.
- **Bilingual Documentation (`README.md`, `README.ru.md`, `docs/`)**: Added comprehensive English and Russian user and administrator documentation, quick start guides, architecture topology diagrams, and CLI manuals.
- **MIT License (`LICENSE`)**: Added standard permissive open-source license.
- **Authentik Group-to-Role Synchronization (`src/auth.ts`)**: Implemented automatic admin role elevation on login based on Authentik admin group claims (Admin Implication Invariant).

### Changed
- **Privacy Sanitization**: Parameterized all infrastructure domains and private server IPs via generic environment variables (`XRAY_SERVER_DOMAIN_OR_IP`, `BASE_DOMAIN`, `FRANKFURT_HOST`, `FRANKFURT_SNI`, `BRAND_NAME`) with zero leakage in defaults.
- **Package Metadata**: Bumped version to `1.2.0` in `package.json` and synchronized built CLI bundle (`bin/utka.js`).

### Removed
- **Repository Scratch Scripts**: Purged ad-hoc database maintenance and debug scripts from the repository root (`fix_db.js`, `query.js`, `test_sub.js`, `wipe_traffic.ts`).
- **Legacy Deploy Script**: Removed deprecated `deploy.sh` script containing legacy project naming and direct-push patterns.
- **Erroneous Gitignore Entry**: Removed `AGENTS.md` from `.gitignore`.

## [v1.1.0] - 2026-11-15

### Added
- **Moscow Client Inbound (`src/lib/xray.ts`)**: Renamed default Glacier WARP inbound (`vless-in`) to `Moscow` across raw VLESS subscription links and Clash proxy definitions, providing dual client-facing inbounds (`Frankfurt` and `Moscow`).
- **Default Multi-Inbound Provisioning (`src/lib/userService.ts`, `src/app/admin/users/actions.ts`, `src/auth.ts`)**: Non-admin clients are now automatically provisioned with both `vless-frankfurt` and `vless-in` upon creation or initial subscription fetch.

### Fixed
- **Inbound Persistence (`src/lib/subscriptionHandler.ts`)**: Resolved bug where custom inbounds assigned to non-admin clients by administrators in the web panel were purged upon subsequent subscription polling by the client. Client inbound assignments now permanently persist in PostgreSQL and Xray memory.

## [v1.0.0] - 2026-11-09

### Added
- **Utka Core (`utka-core`)**: Background service reconciling Xray-core in-memory state with PostgreSQL database via gRPC domain socket (`/run/xray/xray-api.sock`).
- **Utka Sub (`utka-sub`)**: High-performance Rust/Node subscription server (port 8008) generating Clash, Sing-box, and standard VLESS configurations.
- **Utka Web (`utka-web`)**: Next.js 14 administrative dashboard (port 8006) with Authentik OIDC Single Sign-On and PostgreSQL persistence.
- **Utka CLI (`utka-cli`)**: Host CLI management tool (`/usr/local/bin/utka`) for automated client provisioning and state inspection.
- **Subconverter Integration**: Native Clash/Mihomo ruleset converter container (`docker.io/metacubex/subconverter:latest`).
- **Release Automation**: Release gate verification (`scripts/release-check.sh`) and milestone release tagging tool (`scripts/release.sh`).
