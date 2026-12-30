Release-ID: REL-2026-12-30-soft-fields
Base: be8ac2bc
Head: 6deba2ba
Environment: production
Declared-Risk: R2
Staging-Worker: 80c66796-6a9d-4a5f-9b8f-e472edac600e
Production-Worker: 233d7b48-c21b-47b6-96f6-fdd44f45b7c0
Rollback-Ref: bed9bf0c-a5b4-4d00-b8ec-52ab4717e569 (`be8ac2bc`, same tenant schema 29)
Rollback-Command: wrangler rollback bed9bf0c-a5b4-4d00-b8ec-52ab4717e569 --env production (code-only release, DEC-255; owner approval)
Backup-Proof: not needed; no D1 or tenant migration in this range.
Status: DEPLOYED (2026-12-30)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-847 to TASK-851 with DEC-366 to DEC-371: search and link previews of the public pages, the still workspace frame,
one area input (Kecamatan, Kelurahan, kode pos), the optional `Kelurahan/Desa` column of Paket Massal, the pinned pay
foot and the soft fields. Owner approval: "oke sudah, deploy ke production", then the owner's own approval of the GitHub
`production` environment (2026-12-30).

- Released by `deploy-production.yml`, run 52733682021: `verify`, then `deploy`; D1 without new migrations, 13 of 13
  tenant objects already current, probes 6/6. After it: the 13 public pages with both link previews correct, the new
  stylesheet served on `app.`, its source map answers 404.
- It replaces run 52691498413 (`5539749b`, search and previews only), cancelled before approval; this range contains it.
- **Independent review:** none for this range; the owner did not ask for one.
- **Not proven on a real order:** see `STATUS.md` › `Now`. TASK-844 still needs one real COD quote.
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai.
- **Not in this release:** TASK-852 (level columns in Cek Ongkir).
