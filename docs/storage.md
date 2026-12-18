# ArchViewer plan storage

Keep the original baseline files separately. Neither a portable plan nor a local save contains the scans. Compute `hash = await fingerprint(parts)` from the current immutable baseline, **not** from an imported plan's fingerprint field. Recompute it after changing the baseline.

- Export with `await encodePlan(plan, hash)`. The returned JSON is **plaintext** and may be sensitive. Protect it separately.
- Save locally with `await saveLocal(text, hash, password)` using that JSON. `await loadLocal(hash, password)` returns portable JSON, not a validated case.
- For either source, call `await decodePlan(text, hash, parts)` before applying it. This compares the supplied hash and checks the baseline tooth IDs. It does not rehash the meshes or determine whether a plan is clinically appropriate.
- `await deleteLocal(hash)` removes the current local record without requiring a passphrase. It does not erase exported copies or guarantee forensic erasure.

## Portable JSON v1

Example for a single tooth (illustrative fingerprint):

```json
{
  "format": "archviewer-plan",
  "version": 1,
  "fingerprint": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "plan": {
    "stages": 20,
    "moves": {
      "11": {
        "translation": [0.1, 0, 0],
        "rotation": [0, 0, 0],
        "pivot": [0, 0, 0],
        "start": 0,
        "end": 1,
        "locked": false
      }
    },
    "ipr": {},
    "attachments": {}
  }
}
```

Required fields are `stages`, `moves`, `ipr`, and `attachments`. Optional `iprAt` may be present. Other fields, unknown versions and inputs over 1,000,000 UTF-16 code units are rejected. Numbers must be finite; vectors have exactly three components.

- `stages` is an integer from 1 to 1000. `moves` has one entry per baseline tooth, including stationary teeth, keyed by permanent FDI strings. Translation is mesial, buccal, extrusion (mm); rotation is axial, tip, torque (degrees). Pivot is a world-axis offset from tooth center (mm). Timing satisfies `0 ≤ start < end ≤ 1`; `locked` is boolean.
- `ipr` maps pairs such as `"12:11"` to nonnegative mm. Both teeth must be present, distinct and in the same arch. Do not repeat a pair in reverse.
- Optional `iprAt` maps the same pair keys to a timeline fraction `0 ≤ at ≤ 1` for when that IPR annotation is scheduled. Pair orientation must match `ipr` when both list the contact.
- `attachments` maps a baseline tooth ID to `{"point":[x,y,z],"normal":[nx,ny,nz]}` in baseline world coordinates. The normal must be nonzero.

The fingerprint is lowercase SHA-256 hex. Sort parts by unique ID (JavaScript string order). For each part, concatenate all XYZ positions as little-endian float64 (negative zero becomes zero), then all indices as little-endian uint32, preserving order. Hash those bytes. Each manifest row is `[id,arch,kind,vertexCount,indexCountOrNull,partHashHex]`. Hash UTF-8 `JSON.stringify(["archviewer-baseline-v1",rows])` to produce the fingerprint. Use stable part IDs unrelated to filenames or patient identity. Filenames, materials, colors, normals and other display attributes are excluded. Reordering vertices or indices can invalidate a match. The fingerprint detects mismatches, not deliberate edits to plaintext exports.

## Local encryption and limits

WebCrypto and IndexedDB require a supported browser on a secure origin (HTTPS or localhost). IndexedDB `archviewer-local` / `plans` holds one record per SHA-256 digest of UTF-8 `archviewer-local:<fingerprint>`. The last committed save replaces any prior save, even if the passphrase differs. A fresh random 16-byte salt and PBKDF2-HMAC-SHA-256 (600,000 iterations, UTF-8 passphrase) derive a nonextractable AES-256-GCM key. Each save uses a fresh random 12-byte IV, a 128-bit tag and UTF-8 `archviewer-local-v1:<fingerprint>` as authenticated additional data.

Only the record version, salt, IV and ciphertext with tag are stored under the derived key. The plan and latest `savedAt` UTC timestamp are encrypted together. No version history, independent audit trail, patient identifiers, filenames, scans, passwords or decryption keys are persisted by this module. The slot is pseudonymous: record count, sizes and matches against known baselines may be visible.

Use a strong, unique, user-managed passphrase and keep it in a password manager. There is no recovery mechanism. Weak phrases can be guessed offline. Encryption protects stored content, not an unlocked browser, malicious scripts, rollback or deletion. Browser cleanup, storage eviction, private sessions or changing origin/profile can remove or hide local saves. Maintain protected backups.
