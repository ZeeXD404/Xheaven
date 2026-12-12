# Xheaven Security Specification (Phase 0)

## 1. Data Invariants
1. Every document in `/users/{userId}` and its subcollections (`categories`, `library`, `chapters`, `history`, `trackers`, `feeds`) MUST belong strictly to `{userId}`, and `ownerId` must equal `request.auth.uid` and `{userId}`.
2. All write operations require an authenticated, email-verified user (`request.auth != null && request.auth.token.email_verified == true`).
3. Owner-exclusive collections `/admin_config/{configId}` and `/login_logs/{logId}` (reads/lists/deletes) MUST ONLY be accessible when `request.auth != null && request.auth.token.email_verified == true && request.auth.token.email == 'meowchii.tryhackme@gmail.com' && request.auth.token.firebase.sign_in_provider == 'google.com'`. Regular members (email/password or non-owner Google accounts) are strictly denied.
4. Members creating an immutable audit record in `/login_logs/{logId}` MUST set `uid == request.auth.uid`, `createdAt == request.time`, bounded `ipAddress`, `userAgent`, and `loginMethod` matching `request.auth.token.firebase.sign_in_provider`. Updates to `/login_logs` are forbidden for all users.
5. Document IDs (`userId`, `categoryId`, `mangaId`, `chapterDocId`, `historyId`, `trackerDocId`, `feedId`, `configId`, `logId`) MUST match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
6. Immutable ownership & temporal fields (`ownerId`, `configId`, `createdAt`) cannot be altered after creation; `createdAt` and `updatedAt` must equal `request.time`.
7. Unbounded payloads or shadow fields are rejected via `keys().hasAll(...)`, `keys().hasOnly(...)`, `.size()` bounds on every string and array, and action-scoped `affectedKeys().hasOnly(...)` on every update.
8. No PII (`email`, `displayName`, `ipAddress`) is exposed to any user other than the owning `userId` or verified Google owner on `/login_logs`.
9. Chapter discussion threads (`/chapter_threads/{chapterKey}`) and comments (`/chapter_threads/{chapterKey}/comments/{commentId}`) contain zero PII (`email`, `ipAddress`), require `request.auth != null && request.auth.token.email_verified == true` for reads and writes, enforce `authorUid == request.auth.uid`, enforce `authorIsOwner == isAdmin()` to prevent badge spoofing, require atomic parent thread sync (`getAfter`), and restrict comment deletion strictly to the author or verified Google owner.

## 2. The "Dirty Dozen" Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read or write on `/users/{userId}` or `/users/{userId}/library/{mangaId}`.
2. Authenticated user A attempting to read or list `/users/{userB}/library` or `/users/{userB}` (PII leak / cross-tenant list).
3. Unverified email user (`email_verified: false`) attempting to write to `/users/{userId}/library/{mangaId}`.
4. Identity spoofing: User A creating `/users/{userA}/library/m1` with `ownerId: userB`.
5. Shadow field injection: Creating `/users/{userA}/categories/c1` with extra key `isAdmin: true`.
6. Update-gap bypass: Updating `/users/{userA}/library/m1` attempting to mutate `ownerId` or `createdAt`.
7. Resource poisoning (ID): Creating a category at `/users/{userA}/categories/${'a'.repeat(200)}`.
8. Resource poisoning (String): Creating a library entry with `description` exceeding 2000 characters.
9. Array poisoning: Creating a library entry with `genres` array containing > 30 items or non-string element.
10. Timestamp forgery: Creating or updating a history record with client-supplied `updatedAt` != `request.time`.
11. Enum violation: Updating `UserProfile.themeId` to an invalid value `"hacked_theme"`.
12. Value poisoning: Updating `TrackerEntry.score` to `-5` or `100` (outside `0..10`).
13. Unauthorized owner-config access: Non-owner authenticated user attempting `get`, `list`, `create`, `update`, or `delete` on `/admin_config/global`.
14. Non-Google provider spoofing: Password-auth user attempting owner read/write on `/admin_config/global` or `/login_logs`.
15. Non-owner reading or listing `/login_logs` (IP & PII leak attempt).
16. Spoofed `login_logs` creation with mismatched `uid` or `loginMethod: 'google'` from password session or forged `createdAt`.
17. Regular member spoofing `authorIsOwner: true` or mismatched `authorUid` on `/chapter_threads/{chapterKey}/comments/{commentId}`.
18. Non-author regular member attempting to delete another reader's comment on `/chapter_threads/{chapterKey}/comments/{commentId}`, or writing oversized `body` (> 600 chars) without atomic parent thread sync.

## 3. Verification Runner
See `firestore.rules.test.ts` for payload validation assertions across all collections.
