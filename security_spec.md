# Security Specification — Clipnote Cloud Sync

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document under `/users/{userId}`, `/users/{userId}/clips/{clipId}`, and `/users/{userId}/categories/{categoryId}` belongs exclusively to `userId` (`request.auth.uid == userId`). No cross-user reads or writes are permitted.
2. **Verified Identity for Writes**: All write operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Immutable Ownership & Timestamps**: `ownerId`, `uid`, `id`, and `createdAt` can never be mutated after document creation. `createdAt` and `updatedAt` must match `request.time`.
4. **Strict Payload & Size Caps**:
   - Document IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars (categories `<= 64`).
   - Text content `<= 16000` chars; `imageData` strictly limited to `photo` clips, must begin with `data:image/`, and `<= 180000` chars.
   - `tags` list capped at `<= 10` entries; if non-empty, element 0 must be a string `<= 32` chars.
   - Shadow fields rejected via strict `keys().hasAll(...)` / `keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.

## 2. The "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-user clip read**: User B attempts `get /users/userA/clips/clip1`.
2. **Cross-user clip list without scoping**: User B attempts `list /users/userA/clips`.
3. **Owner spoofing on create**: User A creates `/users/userA/clips/clip2` with `ownerId: "userB"`.
4. **Unverified email write**: User with `email_verified: false` attempts to create a clip.
5. **Shadow field injection on create**: User A creates a clip with extra field `isAdmin: true`.
6. **Shadow field injection on update**: User A updates a clip with `affectedKeys` containing `role: "admin"`.
7. **Immutable field tampering**: User A updates a clip changing `ownerId` or `createdAt`.
8. **Client timestamp forgery**: User A creates a clip with `createdAt: Timestamp(2020, 1, 1)` instead of `request.time`.
9. **ID poisoning**: User A creates `/users/userA/clips/bad id with spaces!!!`.
10. **Oversized imageData on non-photo**: User A creates a `text` clip containing `imageData: "data:image/jpeg;base64,..."`.
11. **Unbounded tags array**: User A creates a clip with 11 tags.
12. **PII blanket read**: User B attempts `get /users/userA` to read User A's email address.

## 3. Red Team Audit Summary
- **Identity Spoofing**: Blocked (`userId == request.auth.uid`, `ownerId == request.auth.uid`, immutable on update).
- **State Shortcutting / Type Poisoning**: Blocked (`isValidClip`, `isValidCategory`, `isValidUserProfile` executed on both create and update with strict enum/type/size checks).
- **Resource Poisoning**: Blocked (`isValidId` on single-doc paths, `.size()` enforced on every string and array).
- **Query Trust Test**: Blocked (`allow list` checks `isOwner(userId) && existing().ownerId == request.auth.uid`).
- **Shadow Update Test**: Blocked (`hasOnly(...)` on both create keys and update `affectedKeys()`).
- **PII Blanket Test**: Blocked (`/users/{userId}` strictly owner-only).
