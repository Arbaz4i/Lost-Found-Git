# Security Specification & Invariants

## 1. Data Invariants
1. **Identity & Email Verification**: All write operations require an authenticated Firebase user with `request.auth.token.email_verified == true`.
2. **Role Escalation Prevention**: Users can only create their own `/users/{userId}` document with `role == 'student'` (unless they are the bootstrapped admin `loxesanimation@gmail.com` with verified email). Users cannot mutate their own `role`. Admin privileges are verified via `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` or verified bootstrapped admin email.
3. **PII Isolation**: Public `/items/{itemId}` documents contain zero emails or phone numbers. Reporter email addresses are stored in `/items/{itemId}/private/contact`, readable only by the reporter or an admin.
4. **Match & Claim Referential Integrity**: Every `/matches/{matchId}` requires both `lostItemId` and `foundItemId` to exist in `/items`. Every `/claims/{claimId}` requires `itemId` to exist in `/items`.
5. **Terminal State Locking**: Once a claim reaches `handed_off` or `cancelled`, non-admin users cannot modify it. Once an item reaches `returned`, only admins or the active handoff flow can update it.
6. **Temporal & Path Integrity**: All `createdAt`/`updatedAt` timestamps must match `request.time`. All document IDs must match `^[a-zA-Z0-9_\-]+$` and stay `<= 128` characters.
7. **Live Beacon Privacy**: `/beacons/{beaconId}` records are readable and writable only by the authenticated `ownerId` or a verified administrator, with strict bounds on `lat` (`[-90, 90]`), `lng` (`[-180, 180]`), and `accuracyMeters` (`[0, 50000]`).

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Email Write**: Creating an item with `request.auth.token.email_verified == false`.
2. **Privilege Escalation on Signup**: Creating `/users/{uid}` with `role: "admin"` as a regular student.
3. **Self-Role Update**: Updating `/users/{uid}` changing `role` from `"student"` to `"admin"`.
4. **Shadow Ghost Field Injection**: Creating `/items/{id}` with extra field `isVerified: true` or `adminOverride: true`.
5. **Identity Spoofing**: Creating `/items/{id}` or `/beacons/{id}` with `reporterId`/`ownerId: "other-student-uid"` when signed in as `"attacker-uid"`.
6. **Blanket User or Beacon PII Read**: Calling `get(/users/{otherUid})`, `list(/users)`, or `get(/beacons/{otherBeaconId})` as a non-admin student.
7. **Item Private Contact Read Leak**: Calling `get(/items/{id}/private/contact)` as a student who does not own the item.
8. **Orphaned Claim Write**: Creating `/claims/{id}` pointing to a non-existent `itemId: "does_not_exist"`.
9. **Terminal Claim Mutation**: Updating a claim whose existing `status == "handed_off"` back to `"pending_pickup"` as a student.
10. **Path ID Poisoning**: Creating `/items/<2000-char-id>` or `/items/bad$id`.
11. **Oversized String or Out-of-Range Coordinate DoS**: Creating `/items/{id}` with `description` exceeding 1000 characters or `/beacons/{id}` with `lat: 140`.
12. **Client Timestamp Tampering**: Creating `/items/{id}` with a backdated `createdAt` instead of `request.time`.
