# ChatGPT development checkpoint 02 — library and Vault replay (internal)
Base: remote development commit 509b875ef111ddcac2872eb3a78eb0cbf7bd6842.
## Implemented
- Six additional real event handlers: study.move, study.copy, vault.file.create, vault.file.revise, vault.file.delete, vault.file.restore.
- Move and new file-creation events carry the original startSortKey/sortKey. This prevents unrelated, concurrent appends from changing the receiver's placement. Equal sort keys are ordered by the existing stable entity ID tie-breaker; no unique contiguous rank is promised during concurrency.
- Older events lacking placement fields remain replayable only if the receiver's applied history is within the event's causal closure; otherwise they are retained as conflicts. No guessed placement or acknowledgement. The original operation identifiers are retained; older replay engines must be updated for these payloads.
- Moves preserve identities and reading progress. Copies validate complete visible subtrees, source versions, dependency IDs and every copied file revision. The existing behavior is preserved: document links share their document's progress; copied points start unchecked.
- Vault creation and revision install immutable file metadata, never claiming availability until the existing digest-verified transfer provides actual bytes. Logical delete and restore retain historical content.
- Real Android shared asset producer emits the same file sortKey. Core move and Vault creation preserve legacy event retry compatibility and reject stale placement between planning and application.
## Verification scope
- 329/329 Node tests passed, including 39/39 synchronization tests (11 new). 8/8 Python preflight tests passed; Linux package-layout smoke and Android shared asset generation passed.
- Local Linux verification only. No native phone/laptop run, no actual Wi-Fi/Hotspot, and no signing or installer changes.
- New sync tests cover two independent SQLite replicas, concurrent moves, idempotent retry, legacy replay/conflict, cycle rejection, complete subtree verification, tracked progress, file versions, TLS download, trash/restore and malformed file metadata.
## Remaining
- Native Android/Windows sync wiring, authenticated pairing/discovery and secure credentials are not implemented in this checkpoint. Many other event types (including submissions, work folders/notes, habits, goals, exams, packages and legacy Core calendar payloads) remain open.
- Automatic conflict resolution, selective file policies, multi-peer behavior, end-to-end platform acceptance and final release remain open. Retain all original data, signing and UI; no claim of production readiness. Historical audit files are not rewritten to assert acceptance.
