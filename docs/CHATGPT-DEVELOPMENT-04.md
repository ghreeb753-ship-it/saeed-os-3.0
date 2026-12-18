# Development checkpoint 04 — Android metadata sync integration

Continues the isolated chatgpt-development branch; not a production release.

## Implementation

- Android More → Local sync opens a native pairing dialog. User confirms the
  Windows private IPv4 and SHA-256 certificate fingerprint, and the descriptor
  must target the actual local UUID and have a valid bounded expiry. The dialog
  uses secure-window protection. It does not send the descriptor, private key,
  certificate or bearer secret to WebView. The original Windows session format
  and desktop identity are preserved.
- Native LocalSyncTransport uses direct numeric private IPv4 (no proxy or
  redirects), TLS 1.3 only, exact peer-certificate SHA-256 pin, certificate
  validity and IP SAN, bounded timeouts and messages. Only inventory, push and
  pull are relayed. Android adds INTERNET for this explicit local connection;
  both WebViews block network loads and retain existing request/CSP controls.
  Imported lessons receive neither native sync bridge.
- The bundled Android UI reuses the desktop event replay and exchange code.
  The asset generator emits the literal bound SQL allowlist and the same sync
  schema (initialized additively). Android's bridge executes real per-event
  SQLite transactions with durable out-of-transaction inbox recording. An
  abandoned or failed transaction rolls back; no network wait spans a
  transaction. Unsupported/conflicting events remain unacknowledged.
- Refactored three fixed work-state queries to static SQL for the allowlist.
  An Android user can now initiate a metadata exchange with a compatible
  Windows host; the actual native device path still requires validation.
- Fixed two WPF compilation errors reported by GitHub Actions run
  50209869101, SyncWindow.cs lines 35–36 (invalid two-argument Thickness).
- Added PR-triggered Android candidate build (unsigned release and isolated
  debug trial only) and standalone JVM transport check against the real
  desktop HTTPS runtime with temporary private-IP certificates. No release
  signing keys or real pairing credentials are used.

## Verified locally

- 340 Node tests passed, no failures; 50 sync-suite tests in desktop and
  mobile sync suites combined. Seven new Android sync tests exercise generated
  fixed SQL/schema, actual mobile study command and independent desktop
  database over pinned loopback TLS, work/calendar replay, reverse rename,
  duplicate/idempotent exchange, retained conflicts, SQL rollback including
  actual constraint error, and source-boundary checks.
- Eight build preflight tests and Linux packaged layout smoke passed.
- The native Android class, secure dialog and network permission change were
  not run on Android. Local runtime has no JDK compiler/Android SDK, and
  network-interface enumeration is restricted; Java cross-language/private
  IP acceptance and Android builds are queued through GitHub Actions.
- The old "no permissions" source test now requires INTERNET as the **only**
  permission plus cleartext prohibition and WebView network blocking. This is
  a deliberate change required for native local HTTPS, not a claim of isolation
  verified on Android.

## Remaining release blockers

- Actual file bytes are not transferred by Android yet; only metadata/event
  synchronization. Add native hash-verified resumable file transfer, including
  upload path, and do physical Android–Windows Wi-Fi and Hotspot tests.
- Device trials must verify UI, offline HTML and imported-content sandboxing
  after permission/network-block changes, and routing/firewall, cancellation,
  deadline and data recovery. Native WPF/Android compilation and Java transport
  results are separate CI evidence, not proof of device operation.
- Pairing still depends on human comparison and protected transfer of the
  descriptor. No discovery, automatic key agreement, hardware-keystore-backed
  permanent pairing, independent security audit or crash-safe peer trust cleanup.
  Forced termination may leave a temporary trust record; ephemeral credentials
  are not persisted. Never treat this checkpoint as signed production binaries.
