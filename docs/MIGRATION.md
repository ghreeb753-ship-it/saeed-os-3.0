# Stage 18 — compatibility and migration reference (partial)

No authentic S16/S17 source, data export, SQLite layout, package identity, signature or legacy HTML Connect protocol was available. This is a **normalized intermediate format**, not reverse engineering or direct migration of any authentic older APK. All acceptance gates remain open. No binaries built. No device installation requested.

## Run
Requires Node 22 with node:sqlite, TypeScript build and Python 3 for ZIP validation. Use absolute paths; destination must be new and outside the source tree, with an existing real parent. Example from project root (Linux shell):

```
npm run build
node tools/migrate-legacy.mjs inspect "$PWD/packages/protocols/examples/legacy-normalized"
node tools/migrate-legacy.mjs migrate "$PWD/packages/protocols/examples/legacy-normalized" /tmp/saeed-migration-example-new
node tools/migrate-legacy.mjs normalize-package /absolute/example.saeed.zip /absolute/new.saeed
```

`inspect` is read-only. `migrate` creates a separate SQLite + Vault destination, `legacy-export.original.json` (exact bytes) and `migration-report.json`. Activation remains manual/unimplemented; never replace the original application or DB with this tool. For backup and restoration, the existing isolated backup service covers DB and Vault only; retain the original export and migration report independently, especially when there is pending progress. Do not treat copies as separate paired devices until identity handling is implemented.

## Intermediate v1 contract
`legacy-export.json` in source folder: exact root keys `format: "saeed.legacy.normalized"`, `version: 1`, `source` stable source namespace, `items` array. Common item fields `oldId` (unique string), `parentOldId` (null or existing container), `kind`, `title`. Supported kinds: subject/section/chapter/lesson/folder; point adds `checked` boolean; html adds `file` (relative regular HTML path), `sha256` lowercase hex, `pageCount` integer, `pageIds` ordered IDs or null, `completedPages` unique 1-based indices, `lastPage` 1-based index or null. Source manifest input order establishes sibling order. Bounds: 1000 items, depth 128, 2 MiB manifest, 1 MiB per HTML, 64 MiB unique HTML data, 2048 pages per document. Unsupported fields, kinds, missing files, invalid hashes, unsafe paths/symlinks, incompatible revisions, ambiguous last-page values or mismatched explicit page mappings are rejected. Unknown legacy DB layouts are not interpreted. Export adapters must be authored against inspected legacy evidence.

## Preservation policy
- Existing UUIDs for container/point items are retained where valid, non-UUID IDs deterministically mapped by namespace and ID. HTML links get new IDs; the canonical HTML document ID is retained, plain HTML IDs are content-derived. The legacy_ids table and report retain the mapping; same document in the same parent has one link with aliases, across parents shares one document. Original titles are retained in report including alternate aliases. Source files are never altered. Actual bytes stored and checked with SHA-256. Import into a fresh target only; normal exceptions remove incomplete destination. Abrupt power failure recovery remains unverified.
- Apply completed pages and last position only with an explicit ordered page-ID map matching canonical v1 metadata. Unknown HTML is imported untracked; old numeric progress remains in the report, not guessed into the new database. If last page was absent but completed pages replayed, current Core sets a provisional position; explicitly flagged in the report, not claimed recovered. Original event timestamps are not inferred; replay events are dated at migration time. Legacy alias with conflicting positions is rejected for review. Canonical revisions other than 1 require a separate adapter. No legacy JS bridge added.
- `normalize-package` checks current v1 structure and hashes before copying bytes unchanged using private staging and exclusive link; this only normalizes the suffix of already compatible `.saeed.zip`, not arbitrary archive contents. It does not guarantee all items have platform adapters.
- Migration tool is reference CLI on Linux, not integrated with Android or WPF. No complete domain migration beyond study tree/points/HTML; no legacy app update/signature acceptance. Native platform tests, complete asset imports, HTML exams, backup encryption/activation, sync coverage and other previously recorded gaps remain open.
