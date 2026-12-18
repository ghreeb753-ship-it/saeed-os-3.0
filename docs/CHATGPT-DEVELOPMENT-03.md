# Development checkpoint 03 — Windows local session host

This checkpoint continues the isolated chatgpt-development branch. It does not
declare Stage 20 release-ready or change the legacy application identity.

## Implemented

- More → Local sync opens a native WPF dialog, never passing session credentials
  to WebView code. The dialog displays the actual local database device UUID and
  requires explicit selection of a private IPv4 network, port and peer UUID.
- Creates a fresh RSA 2048-bit self-signed TLS certificate with the selected IP SAN,
  SHA-256 fingerprint, 256-bit random bearer secret and ten-minute session lifetime.
  Private key and secret travel to the worker on its anonymous stdin, not via
  command-line arguments, files or HTML. The JSON pairing descriptor omits the
  private key. The descriptor is sensitive and must be transferred privately;
  it is not a short pairing code or a key-agreement protocol.
- The worker binds only to the chosen assigned private IPv4 (loopback for local
  diagnostics), validates the private key, certificate, IP SAN and expiry, then
  calls the existing pinned TLS 1.3 transport against the real SQLite database.
- On expiry, explicit stop or parent pipe EOF, close the listener and active
  sockets, and revoke trust provisioned for the session. Previously established
  trust remains unchanged. A forcibly killed worker may leave a trust row, but
  the ephemeral listener, certificate private key and bearer secret are gone;
  crash-safe trust cleanup is still required before production.
- Restricts bearer header format before constant-time comparison.
- The existing Windows package scripts copy the complete runtime directory,
  which includes the new worker.

## Evidence

- New sync-host tests: strict config validation, separate child process and pinned
  TLS with actual two-directional updates of independent SQLite databases, absence
  of secret/private key from readiness output, parent EOF shutdown, deadline and
  incomplete TLS socket shutdown, temporary trust revocation, preservation of
  previous trust, rollback on port conflict.
- Local Node v24.24.0: npm test — 333 passing tests (43 tests in sync suites),
  no failures; baseline 51 sections and 269 groups.
- Eight Python build preflight tests passed. Linux packaged-layout smoke passed
  with actual SQLite and ZIP import.
- The restricted local environment cannot enumerate LAN interfaces; the
  transport test used 127.0.0.1. Private LAN interfaces fail closed if they
  cannot be enumerated. No physical Wi-Fi/Hotspot or Windows WPF run was performed.

## Remaining

- Android has no compatible native pairing / sync client yet. No claim of actual
  Windows–Android synchronization. Add native pinned TLS client, validated
  transactional replay and file transfer, then run cross-device trials.
- Native Windows compile and UI/device tests, network firewall and non-local
  binding, crash-safe trust lifecycle, explicit pairing confirmation and
  independently reviewed security remain pending. No APK/EXE is delivered.
