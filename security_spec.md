# DIES Firestore Security Specification

## 1. Data Invariants
1. **UserProfile (`/users/{userId}`)**:
   - Contains PII (`email`, `displayName`, `photoURL`). Strictly readable and writable only by the authenticated, email-verified user whose `request.auth.uid == userId`.
   - `uid` and `createdAt` are immutable after creation.
   - Only allowed profile keys may be written (zero shadow fields).
2. **ProcessingHistoryRecord (`/processingHistory/{recordId}`)**:
   - Every record must carry `ownerId == request.auth.uid` on creation.
   - `list` queries MUST enforce `resource.data.ownerId == request.auth.uid`.
   - Terminal status: records are append-and-delete logs (no client updates permitted once written).
   - No base64 blobs stored inside Firestore documents; sizes strictly bounded.
3. **CustomPreset (`/presets/{presetId}`)**:
   - Every preset must carry `ownerId == request.auth.uid`.
   - `list` queries MUST enforce `resource.data.ownerId == request.auth.uid`.
   - `ownerId` and `createdAt` are immutable after creation; updates only allow allowlisted fields.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Identity Spoofing on History Create**: `{ ownerId: "victim-uid", originalFilename: "a.png", ... }` sent by `attacker-uid`.
2. **Unverified Email Write**: Creating `/users/{uid}` when `request.auth.token.email_verified == false`.
3. **PII Read by Another User**: `GET /users/victim-uid` by `attacker-uid`.
4. **Shadow Field Injection on Profile Create**: Adding `isAdmin: true` to `/users/{uid}`.
5. **Shadow Field Injection on Preset Update**: Adding `role: "pro"` alongside `name`.
6. **ID Poisoning**: Creating `/presets/` with a 150-character document ID or illegal characters (`foo$bar`).
7. **Blanket List Query Scraping**: Listing `/processingHistory` without `where("ownerId", "==", uid)`.
8. **Immutable Field Overwrite**: Updating `/presets/{id}` to change `ownerId` or `createdAt`.
9. **Timestamp Forgery**: Creating a history record with client-forged `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
10. **Value Poisoning (Oversized String)**: Setting `originalFilename` to a 500-character string or `parametersSummary` to 2000 characters.
11. **Invalid Enum Status**: Creating a history record with `status: "hacked"` or `outputFormat: "exe"`.
12. **Mutating Completed History**: Updating any field on `/processingHistory/{recordId}` after creation.
