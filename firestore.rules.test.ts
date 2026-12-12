/**
 * Firestore Security Rules Test Specification (Dirty Dozen Verification)
 * Validates schema boundaries, ownership invariants, and anti-update-gap rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const dirtyDozenCases: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on user profile',
    collection: 'users/userA',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user list on library subcollection',
    collection: 'users/userB/library',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified email write on library',
    collection: 'users/userA/library/manga1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity spoofing ownerId mismatch',
    collection: 'users/userA/library/manga1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'userB', mangaId: 'manga1' },
  },
  {
    id: 5,
    name: 'Shadow field injection on category',
    collection: 'users/userA/categories/cat1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'userA', name: 'Action', isAdmin: true },
  },
  {
    id: 6,
    name: 'Immutable createdAt mutation on update',
    collection: 'users/userA/library/manga1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 7,
    name: 'Oversized document ID poisoning',
    collection: `users/userA/categories/${'x'.repeat(200)}`,
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Oversized description string poisoning',
    collection: 'users/userA/library/manga1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { description: 'a'.repeat(2500) },
  },
  {
    id: 9,
    name: 'Unbounded genres array poisoning',
    collection: 'users/userA/library/manga1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { genres: Array.from({ length: 40 }, (_, i) => `g${i}`) },
  },
  {
    id: 10,
    name: 'Client timestamp forgery on history',
    collection: 'users/userA/history/hist1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { updatedAt: '1999-01-01T00:00:00Z' },
  },
  {
    id: 11,
    name: 'Invalid themeId enum value',
    collection: 'users/userA',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { themeId: 'malicious_theme' },
  },
  {
    id: 12,
    name: 'Out-of-bounds tracker score value poisoning',
    collection: 'users/userA/trackers/tr1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { score: 999 },
  },
  {
    id: 13,
    name: 'Non-admin user attempting to read or write /admin_config/global',
    collection: 'admin_config/global',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      configId: 'global',
      primaryProvider: 'komikcast',
      updatedByEmail: 'attacker@example.com',
    },
  },
  {
    id: 14,
    name: 'Non-admin user attempting to list /admin_config',
    collection: 'admin_config/global',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 15,
    name: 'Regular member attempting to list or read /login_logs (IP/PII leak)',
    collection: 'login_logs/log1',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 16,
    name: 'Member attempting to forge login_logs entry for another UID',
    collection: 'login_logs/log_spoof',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      logId: 'log_spoof',
      uid: 'victim_uid',
      email: 'victim@example.com',
      loginMethod: 'google',
      ipAddress: '1.2.3.4',
    },
  },
  {
    id: 17,
    name: 'Regular member spoofing authorIsOwner badge or oversized body on chapter comment',
    collection: 'chapter_threads/ch_1/comments/c_spoof',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      commentId: 'c_spoof',
      chapterKey: 'ch_1',
      authorUid: 'userA',
      authorName: 'Member',
      authorIsOwner: true,
      body: 'x'.repeat(700),
      isSpoiler: false,
    },
  },
  {
    id: 18,
    name: 'Non-author member attempting to delete another user chapter comment',
    collection: 'chapter_threads/ch_1/comments/c_other',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
  },
];
