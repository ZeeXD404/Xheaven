import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  AdminConfigState,
  BrowseFeedItem,
  ChapterItem,
  DownloadTask,
  ExtensionRepo,
  HistoryRecord,
  KomikkuBackupPayload,
  LibraryCategory,
  LiveUpdateEntry,
  LoginAuditLog,
  MangaEntry,
  MangaFormat,
  ReaderFilterSettings,
  ReaderMode,
  SourceExtension,
  TopIndonesianCatalog,
  TrackerRecord,
  UpdateErrorItem,
  UpdateItem,
  UserPreferences,
} from '../domain/models';
import { parseChapterNumber, toSafeDocId, upsertHistoryRecord } from '../domain/interactors';
import {
  ADMIN_OWNER_EMAIL,
  auth,
  db,
  getCurrentIdToken,
  handleFirestoreError,
  loginWithEmailPassword,
  OperationType,
  registerWithEmailPassword,
  reloadCurrentAuthUser,
  resendVerificationEmail,
  signInWithGoogle,
  signOutUser,
} from '../core/firebase';
import {
  clearOfflineCache,
  deleteOfflineChapter,
  getDownloadedChapterIds,
  getOfflineStorageBytes,
  saveChapterOffline,
} from '../core/offlineDb';
import {
  apiUrl,
  DEFAULT_EXTENSION_REPOS,
  DEFAULT_EXTENSIONS,
  fetchChapterPages,
  fetchLiveIndonesianUpdates,
  fetchMangaChapters,
  fetchTopIndonesianCatalog,
} from '../source-api/SourceRegistry';
import { applyThemeToDocument } from '../presentation-core/themes';

const GUEST_STORAGE_KEY = 'xheaven_state_v2';
const LEGACY_STORAGE_KEY = 'komikku_guest_state_v1';
const EXTENSIONS_STORAGE_KEY = 'xheaven_extensions_v2';
const REPOS_STORAGE_KEY = 'xheaven_repos_v2';
const FILTERS_STORAGE_KEY = 'xheaven_reader_filters_v1';

const ALLOWED_ID_SOURCE_IDS = new Set(DEFAULT_EXTENSIONS.map((e) => e.id));
const PURGED_FAKE_MANGA_IDS = new Set([
  'local_kurogane_no_tsuki',
  'local_astral_monarch',
  'local_celestial_jade_sword',
]);

function isFakeShowcaseManga(entry: { id?: string; mangaId?: string; sourceName?: string }): boolean {
  const id = entry.id || entry.mangaId || '';
  return (
    PURGED_FAKE_MANGA_IDS.has(id) ||
    entry.sourceName === 'Xheaven ID Lokal' ||
    entry.sourceName === 'Komikku Showcase'
  );
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  themeId: 'midnight_dusk',
  colorMode: 'dark',
  dynamicCoverTheme: true,
  incognitoMode: false,
  defaultReaderMode: 'long_strip',
  defaultScaleType: 'fit_width',
  readerBg: 'black',
  cropBorders: false,
  splitTallPages: true,
  longStripGapPx: 14,
  disableWebtoonZoom: false,
  dockSide: 'right',
  showHiddenCategories: false,
  nsfwEnabled: false,
  dataSaver: false,
  libraryDisplayMode: 'grid',
  pinLockCode: '',
};

export const DEFAULT_READER_FILTERS: ReaderFilterSettings = {
  brightness: 100,
  contrast: 100,
  sepia: 0,
  grayscale: false,
  invert: false,
  customTintColor: '#fbbf24',
  customTintAlpha: 0,
};

export const DEFAULT_CATEGORIES: LibraryCategory[] = [
  { id: 'cat_default', name: 'Utama', sortOrder: 0, hidden: false },
  { id: 'cat_manhwa', name: 'Manhwa ID', sortOrder: 1, hidden: false },
  { id: 'cat_manhua', name: 'Manhua ID', sortOrder: 2, hidden: false },
  { id: 'cat_manga', name: 'Manga ID', sortOrder: 3, hidden: false },
  { id: 'cat_secret', name: 'Koleksi Rahasia', sortOrder: 4, hidden: true },
];

const DEFAULT_FEEDS: BrowseFeedItem[] = [
  {
    id: 'feed_id_komikindo',
    sourceId: 'komikindo_id',
    sourceName: 'Xheaven ID (Utama)',
    feedType: 'popular',
    query: '',
    format: 'all',
  },
  {
    id: 'feed_id_manhwa',
    sourceId: 'komikindo_id',
    sourceName: 'Xheaven ID (Manhwa Terbaru)',
    feedType: 'latest',
    query: '',
    format: 'manhwa',
  },
  {
    id: 'feed_id_backup',
    sourceId: 'mangadex_id',
    sourceName: 'Xheaven ID (Cadangan)',
    feedType: 'popular',
    query: '',
    format: 'manga',
  },
];

export interface ChapterStateEntry {
  read: boolean;
  bookmark: boolean;
  lastPageRead: number;
  totalPages: number;
}

interface PersistedGuestState {
  preferences: UserPreferences;
  categories: LibraryCategory[];
  library: MangaEntry[];
  chapterStates: Record<string, ChapterStateEntry>;
  history: HistoryRecord[];
  trackers: TrackerRecord[];
  feeds: BrowseFeedItem[];
}

function buildInitialGuestState(): PersistedGuestState {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedGuestState>;
      const validFeeds = Array.isArray(parsed.feeds)
        ? parsed.feeds.filter((f) => ALLOWED_ID_SOURCE_IDS.has(f.sourceId))
        : [];
      const cleanedLibrary = Array.isArray(parsed.library)
        ? parsed.library.filter((m) => !isFakeShowcaseManga(m))
        : [];
      const cleanedHistory = Array.isArray(parsed.history)
        ? parsed.history.filter((h) => !PURGED_FAKE_MANGA_IDS.has(h.mangaId))
        : [];
      return {
        preferences: { ...DEFAULT_PREFERENCES, ...(parsed.preferences || {}) },
        categories: parsed.categories?.length ? parsed.categories : DEFAULT_CATEGORIES,
        library: cleanedLibrary,
        chapterStates: parsed.chapterStates || {},
        history: cleanedHistory,
        trackers: Array.isArray(parsed.trackers) ? parsed.trackers : [],
        feeds: validFeeds.length > 0 ? validFeeds : DEFAULT_FEEDS,
      };
    }
  } catch {
    // ignore corrupted local storage
  }
  return {
    preferences: DEFAULT_PREFERENCES,
    categories: DEFAULT_CATEGORIES,
    library: [],
    chapterStates: {},
    history: [],
    trackers: [],
    feeds: DEFAULT_FEEDS,
  };
}

interface KomikkuContextValue {
  user: User | null;
  authReady: boolean;
  emailVerified: boolean;
  isAdmin: boolean;
  cloudSyncing: boolean;
  publicAnnouncement: string;
  adminConfig: AdminConfigState;
  topCatalog: TopIndonesianCatalog;
  loadingTopCatalog: boolean;
  refreshTopCatalog: () => Promise<void>;
  liveUpdates: LiveUpdateEntry[];
  loadingLiveUpdates: boolean;
  refreshLiveUpdates: (format?: MangaFormat | 'all', bypassCache?: boolean) => Promise<void>;
  preferences: UserPreferences;
  readerFilters: ReaderFilterSettings;
  categories: LibraryCategory[];
  library: MangaEntry[];
  chapterStates: Record<string, ChapterStateEntry>;
  history: HistoryRecord[];
  updates: UpdateItem[];
  updateErrors: UpdateErrorItem[];
  updatingLibrary: boolean;
  trackers: TrackerRecord[];
  feeds: BrowseFeedItem[];
  extensions: SourceExtension[];
  repos: ExtensionRepo[];
  downloadedChapterIds: Set<string>;
  downloadQueue: DownloadTask[];
  offlineStats: { chapterCount: number; bytes: number };
  dynamicAccentHex: string | null;
  setDynamicAccentHex: (hex: string | null) => void;
  // Auth
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  sendVerificationAgain: () => Promise<void>;
  refreshAuthSession: () => Promise<boolean>;
  logout: () => Promise<void>;
  // Owner-only config & login audit logs
  loadAdminConfiguration: () => Promise<AdminConfigState | null>;
  saveAdminConfiguration: (next: AdminConfigState) => Promise<AdminConfigState>;
  loadAdminLoginLogs: () => Promise<LoginAuditLog[]>;
  clearAdminLoginLogs: () => Promise<void>;
  // Preferences & Filters
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  updateReaderFilters: (patch: Partial<ReaderFilterSettings>) => void;
  // Library & Categories
  toggleLibraryManga: (manga: MangaEntry, categoryIds?: string[]) => Promise<boolean>;
  bulkFavoriteMangas: (mangas: MangaEntry[], categoryIds?: string[]) => Promise<void>;
  assignMangaCategories: (mangaId: string, categoryIds: string[]) => Promise<void>;
  setMangaReaderOverride: (mangaId: string, mode: ReaderMode | 'default') => Promise<void>;
  mergeLibraryEntries: (primaryMangaId: string, secondaryManga: MangaEntry) => Promise<void>;
  migrateLibraryEntry: (oldMangaId: string, newManga: MangaEntry) => Promise<void>;
  createCategory: (name: string, hidden?: boolean) => Promise<void>;
  toggleCategoryHidden: (categoryId: string) => Promise<void>;
  deleteCategory: (categoryId: string) => Promise<void>;
  // Chapters, History & Updates
  markChapterProgress: (params: {
    manga: MangaEntry;
    chapter: ChapterItem;
    lastPageRead: number;
    totalPages: number;
    markRead?: boolean;
  }) => Promise<void>;
  toggleChapterRead: (manga: MangaEntry, chapter: ChapterItem, read: boolean) => Promise<void>;
  toggleChapterBookmark: (manga: MangaEntry, chapter: ChapterItem) => Promise<void>;
  removeHistoryItem: (historyId: string) => Promise<void>;
  clearAllHistory: () => Promise<void>;
  runLibraryUpdates: (selectedMangaIds?: string[]) => Promise<void>;
  // Downloads & Offline
  downloadChapter: (manga: MangaEntry, chapter: ChapterItem) => Promise<void>;
  removeDownloadedChapter: (chapterId: string) => Promise<void>;
  clearAllOfflineDownloads: () => Promise<void>;
  refreshOfflineStats: () => Promise<void>;
  // Trackers
  upsertTracker: (entry: Omit<TrackerRecord, 'id' | 'updatedAt'>) => Promise<void>;
  removeTracker: (trackerId: string) => Promise<void>;
  // Browse Feeds & Extensions
  addFeed: (feed: Omit<BrowseFeedItem, 'id'>) => Promise<void>;
  removeFeed: (feedId: string) => Promise<void>;
  toggleExtensionEnabled: (sourceId: string) => void;
  toggleExtensionPinned: (sourceId: string) => void;
  addExtensionRepo: (name: string, url: string) => void;
  toggleRepoEnabled: (repoId: string) => void;
  // Backup
  exportBackup: () => KomikkuBackupPayload;
  importBackup: (payload: KomikkuBackupPayload) => Promise<void>;
}

const KomikkuContext = createContext<KomikkuContextValue | null>(null);

export const KomikkuProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialGuest = useMemo(() => buildInitialGuestState(), []);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);

  const emailVerified = Boolean(user?.emailVerified);
  const isGoogleOwnerProvider = Boolean(
    user?.providerData?.some((p) => p.providerId === 'google.com'),
  );
  const isAdmin = Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === ADMIN_OWNER_EMAIL &&
      isGoogleOwnerProvider,
  );

  const [publicAnnouncement, setPublicAnnouncement] = useState<string>(
    'Xheaven — Baca Manhwa, Manhua & Manga Berbahasa Indonesia',
  );
  const [adminConfig, setAdminConfig] = useState<AdminConfigState>({
    primaryProvider: 'komikindo',
    customApiMangaUrl: '',
    backupApiEnabled: true,
    announcement: '',
    featuredTopIds: [],
  });

  const [topCatalog, setTopCatalog] = useState<TopIndonesianCatalog>({
    topManhwa: [],
    topManhua: [],
    topManga: [],
  });
  const [loadingTopCatalog, setLoadingTopCatalog] = useState(true);
  const [liveUpdates, setLiveUpdates] = useState<LiveUpdateEntry[]>([]);
  const [loadingLiveUpdates, setLoadingLiveUpdates] = useState(true);

  const [preferences, setPreferences] = useState<UserPreferences>(initialGuest.preferences);
  const [readerFilters, setReaderFilters] = useState<ReaderFilterSettings>(() => {
    try {
      const raw = localStorage.getItem(FILTERS_STORAGE_KEY);
      return raw ? { ...DEFAULT_READER_FILTERS, ...JSON.parse(raw) } : DEFAULT_READER_FILTERS;
    } catch {
      return DEFAULT_READER_FILTERS;
    }
  });

  const [categories, setCategories] = useState<LibraryCategory[]>(initialGuest.categories);
  const [library, setLibrary] = useState<MangaEntry[]>(initialGuest.library);
  const [chapterStates, setChapterStates] = useState<Record<string, ChapterStateEntry>>(
    initialGuest.chapterStates,
  );
  const [history, setHistory] = useState<HistoryRecord[]>(initialGuest.history);
  const [trackers, setTrackers] = useState<TrackerRecord[]>(initialGuest.trackers);
  const [feeds, setFeeds] = useState<BrowseFeedItem[]>(initialGuest.feeds);
  const [updates, setUpdates] = useState<UpdateItem[]>([]);
  const [updateErrors, setUpdateErrors] = useState<UpdateErrorItem[]>([]);
  const [updatingLibrary, setUpdatingLibrary] = useState(false);

  const [extensions, setExtensions] = useState<SourceExtension[]>(() => {
    try {
      const raw = localStorage.getItem(EXTENSIONS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SourceExtension[];
        const onlyId = parsed.filter((e) => ALLOWED_ID_SOURCE_IDS.has(e.id));
        if (onlyId.length > 0) {
          const missing = DEFAULT_EXTENSIONS.filter((d) => !onlyId.some((o) => o.id === d.id));
          return [...missing, ...onlyId];
        }
      }
      return DEFAULT_EXTENSIONS;
    } catch {
      return DEFAULT_EXTENSIONS;
    }
  });
  const [repos, setRepos] = useState<ExtensionRepo[]>(() => {
    try {
      const raw = localStorage.getItem(REPOS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : DEFAULT_EXTENSION_REPOS;
    } catch {
      return DEFAULT_EXTENSION_REPOS;
    }
  });

  const [downloadedChapterIds, setDownloadedChapterIds] = useState<Set<string>>(new Set());
  const [downloadQueue, setDownloadQueue] = useState<DownloadTask[]>([]);
  const [offlineStats, setOfflineStats] = useState<{ chapterCount: number; bytes: number }>({
    chapterCount: 0,
    bytes: 0,
  });
  const [dynamicAccentHex, setDynamicAccentHex] = useState<string | null>(null);

  const refreshOfflineStats = useCallback(async () => {
    const [ids, stats] = await Promise.all([getDownloadedChapterIds(), getOfflineStorageBytes()]);
    setDownloadedChapterIds(ids);
    setOfflineStats(stats);
  }, []);

  const refreshTopCatalog = useCallback(async () => {
    setLoadingTopCatalog(true);
    try {
      const top = await fetchTopIndonesianCatalog();
      setTopCatalog(top);
    } finally {
      setLoadingTopCatalog(false);
    }
  }, []);

  const refreshLiveUpdates = useCallback(
    async (format: MangaFormat | 'all' = 'all', bypassCache = false) => {
      setLoadingLiveUpdates(true);
      try {
        const items = await fetchLiveIndonesianUpdates(format, 1, bypassCache);
        setLiveUpdates(items);
      } finally {
        setLoadingLiveUpdates(false);
      }
    },
    [],
  );

  useEffect(() => {
    void refreshOfflineStats();
    void refreshTopCatalog();
    void refreshLiveUpdates('all');
    void fetch(apiUrl('/api/public-config'))
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { announcement?: string } | null) => {
        if (cfg?.announcement) setPublicAnnouncement(cfg.announcement);
      })
      .catch(() => undefined);
  }, [refreshLiveUpdates, refreshOfflineStats, refreshTopCatalog]);

  useEffect(() => {
    applyThemeToDocument(
      preferences.themeId,
      preferences.colorMode,
      preferences.dynamicCoverTheme ? dynamicAccentHex : null,
    );
  }, [preferences.themeId, preferences.colorMode, preferences.dynamicCoverTheme, dynamicAccentHex]);

  // Persist local snapshot for fast startup / offline support
  useEffect(() => {
    try {
      const snapshot: PersistedGuestState = {
        preferences,
        categories,
        library,
        chapterStates,
        history,
        trackers,
        feeds,
      };
      localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore storage quota errors
    }
  }, [preferences, categories, library, chapterStates, history, trackers, feeds]);

  const hydrateFromFirestore = useCallback(
    async (firebaseUser: User) => {
      if (!firebaseUser.emailVerified) return;
      const uid = firebaseUser.uid;
      setCloudSyncing(true);
      try {
        // 1. User Profile
        const userRef = doc(db, 'users', uid);
        const userSnap = await getDoc(userRef);
        if (userSnap.exists()) {
          const data = userSnap.data();
          setPreferences((prev) => ({
            ...prev,
            themeId: data.themeId || prev.themeId,
            colorMode: data.colorMode || prev.colorMode,
            dynamicCoverTheme: data.dynamicCoverTheme ?? prev.dynamicCoverTheme,
            incognitoMode: data.incognitoMode ?? prev.incognitoMode,
            defaultReaderMode: data.defaultReaderMode || prev.defaultReaderMode,
            showHiddenCategories: data.showHiddenCategories ?? prev.showHiddenCategories,
            nsfwEnabled: data.nsfwEnabled ?? prev.nsfwEnabled,
          }));
        } else {
          await setDoc(userRef, {
            ownerId: uid,
            displayName: (firebaseUser.displayName || 'Pembaca Xheaven').slice(0, 80),
            email: (firebaseUser.email || '').slice(0, 160),
            themeId: preferences.themeId,
            colorMode: preferences.colorMode,
            dynamicCoverTheme: preferences.dynamicCoverTheme,
            incognitoMode: preferences.incognitoMode,
            defaultReaderMode: preferences.defaultReaderMode,
            showHiddenCategories: preferences.showHiddenCategories,
            nsfwEnabled: preferences.nsfwEnabled,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        // 2. Categories
        const catQ = query(collection(db, `users/${uid}/categories`), where('ownerId', '==', uid), limit(50));
        const catSnap = await getDocs(catQ);
        if (!catSnap.empty) {
          const loadedCats = catSnap.docs
            .map((d) => ({
              id: d.id,
              name: String(d.data().name || ''),
              sortOrder: Number(d.data().sortOrder || 0),
              hidden: Boolean(d.data().hidden),
            }))
            .sort((a, b) => a.sortOrder - b.sortOrder);
          setCategories(loadedCats);
        } else {
          for (const cat of DEFAULT_CATEGORIES) {
            await setDoc(doc(db, `users/${uid}/categories`, cat.id), {
              ownerId: uid,
              name: cat.name,
              sortOrder: cat.sortOrder,
              hidden: cat.hidden,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          setCategories(DEFAULT_CATEGORIES);
        }

        // 3. Library (purge any legacy fake showcase entries automatically)
        const libQ = query(collection(db, `users/${uid}/library`), where('ownerId', '==', uid), limit(200));
        const libSnap = await getDocs(libQ);
        if (!libSnap.empty) {
          const staleFakeIds: string[] = [];
          const loadedLib: MangaEntry[] = [];
          libSnap.docs.forEach((d) => {
            const v = d.data();
            const entryId = String(v.mangaId || d.id);
            if (PURGED_FAKE_MANGA_IDS.has(entryId) || PURGED_FAKE_MANGA_IDS.has(d.id)) {
              staleFakeIds.push(d.id);
              return;
            }
            loadedLib.push({
              id: entryId,
              remoteId: entryId.replace(/^(md_|ki_|kc_|sh_|aq_)/, ''),
              sourceId: String(v.sourceId || 'komikindo_id'),
              sourceName: 'Xheaven ID',
              title: String(v.title || 'Tanpa Judul'),
              author: String(v.author || 'Unknown'),
              format: v.format || 'manhwa',
              status: v.status || 'ongoing',
              coverUrl: String(v.coverUrl || ''),
              description: String(v.description || ''),
              lang: 'id',
              genres: Array.isArray(v.genres) ? v.genres : [],
              categoryIds: Array.isArray(v.categoryIds) ? v.categoryIds : ['cat_default'],
              mergedSourceIds: Array.isArray(v.mergedSourceIds) ? v.mergedSourceIds : [],
              readerModeOverride: v.readerModeOverride || 'default',
              unreadCount: Number(v.unreadCount || 0),
              lastChapterTitle: v.lastChapterTitle ? String(v.lastChapterTitle) : undefined,
              inLibrary: true,
            });
          });
          setLibrary(loadedLib);
          for (const fakeId of staleFakeIds) {
            void deleteDoc(doc(db, `users/${uid}/library`, fakeId)).catch(() => undefined);
          }
        }

        // 4. Chapters progress
        const chQ = query(collection(db, `users/${uid}/chapters`), where('ownerId', '==', uid), limit(300));
        const chSnap = await getDocs(chQ);
        const chMap: Record<string, ChapterStateEntry> = {};
        chSnap.docs.forEach((d) => {
          const v = d.data();
          chMap[String(v.chapterId || d.id)] = {
            read: Boolean(v.read),
            bookmark: Boolean(v.bookmark),
            lastPageRead: Number(v.lastPageRead || 0),
            totalPages: Number(v.totalPages || 0),
          };
        });
        if (!chSnap.empty) setChapterStates(chMap);

        // 5. History (also purge any stale fake entries)
        const histQ = query(collection(db, `users/${uid}/history`), where('ownerId', '==', uid), limit(100));
        const histSnap = await getDocs(histQ);
        if (!histSnap.empty) {
          const loadedHist: HistoryRecord[] = [];
          histSnap.docs.forEach((d) => {
            const v = d.data();
            const mId = String(v.mangaId || '');
            if (PURGED_FAKE_MANGA_IDS.has(mId)) {
              void deleteDoc(doc(db, `users/${uid}/history`, d.id)).catch(() => undefined);
              return;
            }
            loadedHist.push({
              id: d.id,
              mangaId: mId,
              sourceId: String(v.sourceId || 'komikindo_id'),
              mangaTitle: String(v.mangaTitle),
              coverUrl: String(v.coverUrl || ''),
              chapterId: String(v.chapterId),
              chapterLabel: String(v.chapterLabel || ''),
              readCount: Number(v.readCount || 1),
              updatedAt: v.updatedAt?.toMillis?.() || Date.now(),
            });
          });
          setHistory(loadedHist.sort((a, b) => b.updatedAt - a.updatedAt));
        }

        // 6. Trackers
        const trQ = query(collection(db, `users/${uid}/trackers`), where('ownerId', '==', uid), limit(100));
        const trSnap = await getDocs(trQ);
        if (!trSnap.empty) {
          setTrackers(
            trSnap.docs.map((d) => {
              const v = d.data();
              return {
                id: d.id,
                mangaId: String(v.mangaId),
                serviceId: v.serviceId,
                remoteId: String(v.remoteId),
                remoteTitle: String(v.remoteTitle),
                status: v.status,
                lastChapterRead: Number(v.lastChapterRead || 0),
                totalChapters: Number(v.totalChapters || 0),
                score: Number(v.score || 0),
                updatedAt: v.updatedAt?.toMillis?.() || Date.now(),
              };
            }),
          );
        }

        // 7. Feeds (Indonesian only)
        const feedQ = query(collection(db, `users/${uid}/feeds`), where('ownerId', '==', uid), limit(40));
        const feedSnap = await getDocs(feedQ);
        if (!feedSnap.empty) {
          const loadedFeeds = feedSnap.docs
            .map((d) => {
              const v = d.data();
              return {
                id: d.id,
                sourceId: String(v.sourceId),
                sourceName: String(v.sourceName),
                feedType: v.feedType,
                query: String(v.query || ''),
              };
            })
            .filter((f) => ALLOWED_ID_SOURCE_IDS.has(f.sourceId));
          if (loadedFeeds.length > 0) setFeeds(loadedFeeds);
        }
      } catch (err) {
        console.error('Cloud hydration error:', err);
      } finally {
        setCloudSyncing(false);
      }
    },
    [
      preferences.colorMode,
      preferences.defaultReaderMode,
      preferences.dynamicCoverTheme,
      preferences.incognitoMode,
      preferences.nsfwEnabled,
      preferences.showHiddenCategories,
      preferences.themeId,
    ],
  );

  const recordLoginAudit = useCallback(
    async (firebaseUser: User, explicitMethod?: 'google' | 'email', force = false) => {
      try {
        const sessionKey = `xheaven_login_logged_${firebaseUser.uid}_${firebaseUser.metadata.lastSignInTime || 'active'}`;
        if (!force && sessionStorage.getItem(sessionKey)) {
          return;
        }
        const token = await firebaseUser.getIdToken();
        if (!token) return;
        const isGoogle = firebaseUser.providerData?.some((p) => p.providerId === 'google.com');
        const clientMethod = explicitMethod || (isGoogle ? 'google' : 'email');
        const res = await fetch(apiUrl('/api/auth/record-login'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ clientMethod }),
        });
        if (res.ok) {
          sessionStorage.setItem(sessionKey, '1');
        }
      } catch {
        // Non-blocking audit hook
      }
    },
    [],
  );

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        void recordLoginAudit(firebaseUser);
        if (firebaseUser.emailVerified) {
          await hydrateFromFirestore(firebaseUser);
        }
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loginWithGoogle = useCallback(async () => {
    const cred = await signInWithGoogle();
    if (cred?.user) {
      await recordLoginAudit(cred.user, 'google', true);
    }
  }, [recordLoginAudit]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const cred = await loginWithEmailPassword(email, password);
      if (cred?.user) {
        await recordLoginAudit(cred.user, 'email', true);
      }
    },
    [recordLoginAudit],
  );

  const registerWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      const cred = await registerWithEmailPassword(email, password, displayName);
      if (cred?.user) {
        await recordLoginAudit(cred.user, 'email', true);
      }
    },
    [recordLoginAudit],
  );

  const sendVerificationAgain = useCallback(async () => {
    await resendVerificationEmail();
  }, []);

  const refreshAuthSession = useCallback(async (): Promise<boolean> => {
    const reloaded = await reloadCurrentAuthUser();
    if (!reloaded) return false;
    await reloaded.getIdToken(true);
    setUser({ ...reloaded } as User);
    if (reloaded.emailVerified) {
      await recordLoginAudit(reloaded, undefined, false);
      await hydrateFromFirestore(reloaded);
      return true;
    }
    return false;
  }, [hydrateFromFirestore, recordLoginAudit]);

  const logout = useCallback(async () => {
    try {
      sessionStorage.clear();
    } catch {
      // ignore
    }
    await signOutUser();
  }, []);

  // Strict Google-Owner-Only Configuration & Login Audit Loaders
  const loadAdminConfiguration = useCallback(async (): Promise<AdminConfigState | null> => {
    if (!isAdmin) return null;
    try {
      const token = await getCurrentIdToken();
      if (!token) return null;
      const res = await fetch(apiUrl('/api/admin/config'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { config?: AdminConfigState };
        if (data.config) {
          setAdminConfig(data.config);
          return data.config;
        }
      }
      const adminDoc = await getDoc(doc(db, 'admin_config', 'global'));
      if (adminDoc.exists()) {
        const d = adminDoc.data();
        const cfg: AdminConfigState = {
          primaryProvider: d.primaryProvider || 'komikindo',
          customApiMangaUrl: String(d.customApiMangaUrl || ''),
          backupApiEnabled: Boolean(d.backupApiEnabled ?? true),
          announcement: String(d.announcement || ''),
          featuredTopIds: Array.isArray(d.featuredTopIds) ? d.featuredTopIds : [],
        };
        setAdminConfig(cfg);
        return cfg;
      }
    } catch (err) {
      console.error('Owner config load error:', err);
    }
    return null;
  }, [isAdmin]);

  const saveAdminConfiguration = useCallback(
    async (next: AdminConfigState): Promise<AdminConfigState> => {
      if (!isAdmin || !user) {
        throw new Error('Akses ditolak.');
      }
      const token = await getCurrentIdToken();
      if (!token) throw new Error('Token sesi tidak ditemukan.');

      const res = await fetch(apiUrl('/api/admin/config'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(next),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Gagal menyimpan konfigurasi.');
      }
      const savedData = (await res.json()) as { config: AdminConfigState };

      // Also persist in /admin_config/global protected by Firestore rules
      const adminRef = doc(db, 'admin_config', 'global');
      const existingSnap = await getDoc(adminRef);
      const baseFields = {
        configId: 'global',
        primaryProvider: savedData.config.primaryProvider,
        customApiMangaUrl: savedData.config.customApiMangaUrl.slice(0, 512),
        backupApiEnabled: savedData.config.backupApiEnabled,
        announcement: savedData.config.announcement.slice(0, 500),
        featuredTopIds: savedData.config.featuredTopIds.slice(0, 24),
        updatedByEmail: ADMIN_OWNER_EMAIL,
        updatedAt: serverTimestamp(),
      };
      if (existingSnap.exists()) {
        await updateDoc(adminRef, {
          primaryProvider: baseFields.primaryProvider,
          customApiMangaUrl: baseFields.customApiMangaUrl,
          backupApiEnabled: baseFields.backupApiEnabled,
          announcement: baseFields.announcement,
          featuredTopIds: baseFields.featuredTopIds,
          updatedByEmail: baseFields.updatedByEmail,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(adminRef, {
          ...baseFields,
          createdAt: serverTimestamp(),
        });
      }

      setAdminConfig(savedData.config);
      if (savedData.config.announcement) {
        setPublicAnnouncement(savedData.config.announcement);
      }
      return savedData.config;
    },
    [isAdmin, user],
  );

  const loadAdminLoginLogs = useCallback(async (): Promise<LoginAuditLog[]> => {
    if (!isAdmin) return [];
    const byId = new Map<string, LoginAuditLog>();
    try {
      const token = await getCurrentIdToken();
      if (token) {
        const res = await fetch(apiUrl('/api/admin/login-logs'), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { logs?: LoginAuditLog[] };
          for (const item of data.logs || []) {
            if (item?.logId) byId.set(item.logId, item);
          }
        }
      }
    } catch {
      // continue to Firestore fallback
    }

    try {
      const logsQ = query(collection(db, 'login_logs'), orderBy('createdAt', 'desc'), limit(200));
      const snap = await getDocs(logsQ);
      snap.docs.forEach((d) => {
        const v = d.data();
        const logId = String(v.logId || d.id);
        if (!byId.has(logId)) {
          const createdMs = v.createdAt?.toMillis?.();
          byId.set(logId, {
            logId,
            uid: String(v.uid || ''),
            email: String(v.email || ''),
            displayName: String(v.displayName || 'Pembaca Xheaven'),
            loginMethod: v.loginMethod === 'google' ? 'google' : 'email',
            emailVerified: Boolean(v.emailVerified),
            ipAddress: String(v.ipAddress || 'unknown'),
            deviceLabel: String(v.deviceLabel || 'Perangkat'),
            userAgent: String(v.userAgent || ''),
            createdAt: createdMs ? new Date(createdMs).toISOString() : new Date().toISOString(),
          });
        }
      });
    } catch {
      // ignore if rules or network unavailable
    }

    return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [isAdmin]);

  const clearAdminLoginLogs = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const token = await getCurrentIdToken();
      if (token) {
        await fetch(apiUrl('/api/admin/login-logs'), {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch {
      // continue
    }
    try {
      const snap = await getDocs(query(collection(db, 'login_logs'), limit(200)));
      for (const d of snap.docs) {
        await deleteDoc(d.ref);
      }
    } catch {
      // ignore
    }
  }, [isAdmin]);

  const canSyncCloud = Boolean(user && user.emailVerified);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      setPreferences((prev) => ({ ...prev, ...patch }));
      if (!canSyncCloud || !user) return;
      const uid = user.uid;
      const path = `users/${uid}`;
      const allowedPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      const cloudKeys = [
        'themeId',
        'colorMode',
        'dynamicCoverTheme',
        'incognitoMode',
        'defaultReaderMode',
        'showHiddenCategories',
        'nsfwEnabled',
      ] as const;
      let hasCloudKey = false;
      for (const k of cloudKeys) {
        if (k in patch) {
          allowedPatch[k] = patch[k];
          hasCloudKey = true;
        }
      }
      if (!hasCloudKey) return;
      try {
        await updateDoc(doc(db, 'users', uid), allowedPatch);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [canSyncCloud, user],
  );

  const updateReaderFilters = useCallback((patch: Partial<ReaderFilterSettings>) => {
    setReaderFilters((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleLibraryManga = useCallback(
    async (manga: MangaEntry, categoryIds?: string[]): Promise<boolean> => {
      const safeId = toSafeDocId(manga.id);
      const exists = library.some((m) => toSafeDocId(m.id) === safeId);

      if (exists) {
        setLibrary((prev) => prev.filter((m) => toSafeDocId(m.id) !== safeId));
        if (canSyncCloud && user) {
          const path = `users/${user.uid}/library/${safeId}`;
          try {
            await deleteDoc(doc(db, `users/${user.uid}/library`, safeId));
          } catch (error) {
            handleFirestoreError(error, OperationType.DELETE, path);
          }
        }
        return false;
      }

      const defaultCat =
        manga.format === 'manhwa'
          ? 'cat_manhwa'
          : manga.format === 'manhua'
            ? 'cat_manhua'
            : manga.format === 'manga'
              ? 'cat_manga'
              : 'cat_default';
      const chosenCats = categoryIds?.length ? categoryIds : [defaultCat];
      const newEntry: MangaEntry = {
        ...manga,
        id: safeId,
        lang: 'id',
        inLibrary: true,
        categoryIds: chosenCats.slice(0, 20),
        readerModeOverride: manga.readerModeOverride || 'default',
        unreadCount: manga.unreadCount || 0,
      };
      setLibrary((prev) => [newEntry, ...prev]);

      if (canSyncCloud && user) {
        const uid = user.uid;
        const path = `users/${uid}/library/${safeId}`;
        try {
          await setDoc(doc(db, `users/${uid}/library`, safeId), {
            ownerId: uid,
            mangaId: safeId,
            sourceId: newEntry.sourceId.slice(0, 64),
            title: newEntry.title.slice(0, 240),
            author: (newEntry.author || 'Unknown').slice(0, 120),
            format: newEntry.format,
            status: newEntry.status || 'ongoing',
            coverUrl: (newEntry.coverUrl || '').slice(0, 512),
            description: (newEntry.description || '').slice(0, 2000),
            lang: 'id',
            genres: (newEntry.genres || []).slice(0, 30).map((g) => g.slice(0, 64)),
            categoryIds: newEntry.categoryIds.slice(0, 20),
            mergedSourceIds: (newEntry.mergedSourceIds || []).slice(0, 10),
            readerModeOverride: newEntry.readerModeOverride,
            unreadCount: Math.max(0, newEntry.unreadCount),
            lastChapterTitle: (newEntry.lastChapterTitle || '').slice(0, 120),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, path);
        }
      }
      return true;
    },
    [canSyncCloud, library, user],
  );

  const bulkFavoriteMangas = useCallback(
    async (mangas: MangaEntry[], categoryIds?: string[]) => {
      for (const m of mangas) {
        const safeId = toSafeDocId(m.id);
        if (!library.some((item) => toSafeDocId(item.id) === safeId)) {
          await toggleLibraryManga(m, categoryIds);
        }
      }
    },
    [library, toggleLibraryManga],
  );

  const assignMangaCategories = useCallback(
    async (mangaId: string, categoryIds: string[]) => {
      const safeId = toSafeDocId(mangaId);
      const bounded = categoryIds.slice(0, 20);
      setLibrary((prev) =>
        prev.map((m) => (toSafeDocId(m.id) === safeId ? { ...m, categoryIds: bounded } : m)),
      );
      if (!canSyncCloud || !user) return;
      const path = `users/${user.uid}/library/${safeId}`;
      try {
        await updateDoc(doc(db, `users/${user.uid}/library`, safeId), {
          categoryIds: bounded,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [canSyncCloud, user],
  );

  const setMangaReaderOverride = useCallback(
    async (mangaId: string, mode: ReaderMode | 'default') => {
      const safeId = toSafeDocId(mangaId);
      setLibrary((prev) =>
        prev.map((m) => (toSafeDocId(m.id) === safeId ? { ...m, readerModeOverride: mode } : m)),
      );
      if (!canSyncCloud || !user) return;
      const path = `users/${user.uid}/library/${safeId}`;
      try {
        await updateDoc(doc(db, `users/${user.uid}/library`, safeId), {
          readerModeOverride: mode,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [canSyncCloud, user],
  );

  const mergeLibraryEntries = useCallback(
    async (primaryMangaId: string, secondaryManga: MangaEntry) => {
      const safePrimary = toSafeDocId(primaryMangaId);
      const safeSecondary = toSafeDocId(secondaryManga.id);
      if (safePrimary === safeSecondary) return;

      const primary = library.find((m) => toSafeDocId(m.id) === safePrimary);
      if (!primary) return;
      const mergedIds = Array.from(
        new Set([...(primary.mergedSourceIds || []), safeSecondary]),
      ).slice(0, 10);

      setLibrary((prev) =>
        prev
          .filter((m) => toSafeDocId(m.id) !== safeSecondary)
          .map((m) => (toSafeDocId(m.id) === safePrimary ? { ...m, mergedSourceIds: mergedIds } : m)),
      );

      if (canSyncCloud && user) {
        const uid = user.uid;
        try {
          await updateDoc(doc(db, `users/${uid}/library`, safePrimary), {
            mergedSourceIds: mergedIds,
            updatedAt: serverTimestamp(),
          });
          await deleteDoc(doc(db, `users/${uid}/library`, safeSecondary));
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/library/${safePrimary}`);
        }
      }
    },
    [canSyncCloud, library, user],
  );

  const migrateLibraryEntry = useCallback(
    async (oldMangaId: string, newManga: MangaEntry) => {
      const oldEntry = library.find((m) => toSafeDocId(m.id) === toSafeDocId(oldMangaId));
      const cats = oldEntry?.categoryIds || ['cat_default'];
      if (oldEntry) {
        await toggleLibraryManga(oldEntry);
      }
      await toggleLibraryManga(newManga, cats);
    },
    [library, toggleLibraryManga],
  );

  const createCategory = useCallback(
    async (name: string, hidden = false) => {
      const clean = name.trim().slice(0, 48);
      if (!clean) return;
      const catId = toSafeDocId(`cat_${Date.now()}_${clean.slice(0, 16)}`);
      const newCat: LibraryCategory = {
        id: catId,
        name: clean,
        sortOrder: categories.length,
        hidden,
      };
      setCategories((prev) => [...prev, newCat]);
      if (!canSyncCloud || !user) return;
      const path = `users/${user.uid}/categories/${catId}`;
      try {
        await setDoc(doc(db, `users/${user.uid}/categories`, catId), {
          ownerId: user.uid,
          name: clean,
          sortOrder: newCat.sortOrder,
          hidden,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [canSyncCloud, categories.length, user],
  );

  const toggleCategoryHidden = useCallback(
    async (categoryId: string) => {
      const target = categories.find((c) => c.id === categoryId);
      if (!target) return;
      const nextHidden = !target.hidden;
      setCategories((prev) =>
        prev.map((c) => (c.id === categoryId ? { ...c, hidden: nextHidden } : c)),
      );
      if (!canSyncCloud || !user) return;
      const path = `users/${user.uid}/categories/${categoryId}`;
      try {
        await updateDoc(doc(db, `users/${user.uid}/categories`, categoryId), {
          hidden: nextHidden,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [canSyncCloud, categories, user],
  );

  const deleteCategory = useCallback(
    async (categoryId: string) => {
      if (categoryId === 'cat_default') return;
      setCategories((prev) => prev.filter((c) => c.id !== categoryId));
      if (!canSyncCloud || !user) return;
      const path = `users/${user.uid}/categories/${categoryId}`;
      try {
        await deleteDoc(doc(db, `users/${user.uid}/categories`, categoryId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [canSyncCloud, user],
  );

  const upsertTracker = useCallback(
    async (entry: Omit<TrackerRecord, 'id' | 'updatedAt'>) => {
      const safeMangaId = toSafeDocId(entry.mangaId);
      const trackerId = toSafeDocId(`tr_${safeMangaId}_${entry.serviceId}`);
      const next: TrackerRecord = {
        ...entry,
        id: trackerId,
        mangaId: safeMangaId,
        updatedAt: Date.now(),
      };
      setTrackers((prev) => {
        const filtered = prev.filter((t) => t.id !== trackerId);
        return [next, ...filtered];
      });
      if (!canSyncCloud || !user) return;
      const path = `users/${user.uid}/trackers/${trackerId}`;
      try {
        const ref = doc(db, `users/${user.uid}/trackers`, trackerId);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            status: next.status,
            lastChapterRead: next.lastChapterRead,
            totalChapters: next.totalChapters,
            score: Math.min(10, Math.max(0, next.score)),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: user.uid,
            mangaId: safeMangaId,
            serviceId: next.serviceId,
            remoteId: next.remoteId.slice(0, 64),
            remoteTitle: next.remoteTitle.slice(0, 240),
            status: next.status,
            lastChapterRead: next.lastChapterRead,
            totalChapters: next.totalChapters,
            score: Math.min(10, Math.max(0, next.score)),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },
    [canSyncCloud, user],
  );

  const removeTracker = useCallback(
    async (trackerId: string) => {
      setTrackers((prev) => prev.filter((t) => t.id !== trackerId));
      if (!canSyncCloud || !user) return;
      try {
        await deleteDoc(doc(db, `users/${user.uid}/trackers`, trackerId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/trackers/${trackerId}`);
      }
    },
    [canSyncCloud, user],
  );

  const markChapterProgress = useCallback(
    async ({
      manga,
      chapter,
      lastPageRead,
      totalPages,
      markRead = false,
    }: {
      manga: MangaEntry;
      chapter: ChapterItem;
      lastPageRead: number;
      totalPages: number;
      markRead?: boolean;
    }) => {
      const safeMangaId = toSafeDocId(manga.id);
      const safeChapterId = toSafeDocId(chapter.id);
      const prevState = chapterStates[chapter.id];
      const nextRead = Boolean(markRead || prevState?.read || (totalPages > 0 && lastPageRead >= totalPages - 1));
      const nextState: ChapterStateEntry = {
        read: nextRead,
        bookmark: prevState?.bookmark || false,
        lastPageRead,
        totalPages,
      };
      setChapterStates((prev) => ({ ...prev, [chapter.id]: nextState }));

      if (!preferences.incognitoMode) {
        const chapterLabel = `Ch. ${chapter.chapterNumber}${chapter.title ? ` — ${chapter.title}` : ''}`.slice(0, 120);
        setHistory((prev) =>
          upsertHistoryRecord(prev, {
            mangaId: safeMangaId,
            sourceId: manga.sourceId,
            mangaTitle: manga.title,
            coverUrl: manga.coverUrl,
            chapterId: chapter.id,
            chapterLabel,
          }),
        );

        if (nextRead) {
          const chNum = Math.floor(parseChapterNumber(chapter.chapterNumber));
          const linkedTrackers = trackers.filter((t) => t.mangaId === safeMangaId);
          for (const tr of linkedTrackers) {
            if (chNum > tr.lastChapterRead) {
              void upsertTracker({
                mangaId: tr.mangaId,
                serviceId: tr.serviceId,
                remoteId: tr.remoteId,
                remoteTitle: tr.remoteTitle,
                status: tr.totalChapters > 0 && chNum >= tr.totalChapters ? 'completed' : 'reading',
                lastChapterRead: chNum,
                totalChapters: tr.totalChapters,
                score: tr.score,
              });
            }
          }
        }
      }

      if (!canSyncCloud || !user) return;
      const uid = user.uid;
      try {
        const chRef = doc(db, `users/${uid}/chapters`, safeChapterId);
        const chSnap = await getDoc(chRef);
        if (chSnap.exists()) {
          await updateDoc(chRef, {
            read: nextState.read,
            lastPageRead,
            totalPages,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(chRef, {
            ownerId: uid,
            mangaId: safeMangaId,
            chapterId: safeChapterId,
            chapterNumber: String(chapter.chapterNumber).slice(0, 32),
            read: nextState.read,
            bookmark: nextState.bookmark,
            lastPageRead,
            totalPages,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (!preferences.incognitoMode) {
          const histId = toSafeDocId(`hist_${safeMangaId}`);
          const histRef = doc(db, `users/${uid}/history`, histId);
          const histSnap = await getDoc(histRef);
          const chapterLabel = `Ch. ${chapter.chapterNumber}${chapter.title ? ` — ${chapter.title}` : ''}`.slice(0, 120);
          if (histSnap.exists()) {
            const oldCount = Number(histSnap.data().readCount || 1);
            const sameChapter = histSnap.data().chapterId === chapter.id;
            await updateDoc(histRef, {
              chapterId: chapter.id.slice(0, 128),
              chapterLabel,
              readCount: sameChapter ? oldCount : oldCount + 1,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(histRef, {
              ownerId: uid,
              mangaId: safeMangaId,
              sourceId: manga.sourceId.slice(0, 64),
              mangaTitle: manga.title.slice(0, 240),
              coverUrl: (manga.coverUrl || '').slice(0, 512),
              chapterId: chapter.id.slice(0, 128),
              chapterLabel,
              readCount: 1,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${uid}/chapters/${safeChapterId}`);
      }
    },
    [canSyncCloud, chapterStates, preferences.incognitoMode, trackers, upsertTracker, user],
  );

  const toggleChapterRead = useCallback(
    async (manga: MangaEntry, chapter: ChapterItem, read: boolean) => {
      const prev = chapterStates[chapter.id];
      const next: ChapterStateEntry = {
        read,
        bookmark: prev?.bookmark || false,
        lastPageRead: read ? chapter.pageCount : 0,
        totalPages: prev?.totalPages || chapter.pageCount,
      };
      setChapterStates((p) => ({ ...p, [chapter.id]: next }));
      if (!canSyncCloud || !user) return;
      const safeChapterId = toSafeDocId(chapter.id);
      const safeMangaId = toSafeDocId(manga.id);
      const ref = doc(db, `users/${user.uid}/chapters`, safeChapterId);
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            read: next.read,
            lastPageRead: next.lastPageRead,
            totalPages: next.totalPages,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: user.uid,
            mangaId: safeMangaId,
            chapterId: safeChapterId,
            chapterNumber: String(chapter.chapterNumber).slice(0, 32),
            read: next.read,
            bookmark: next.bookmark,
            lastPageRead: next.lastPageRead,
            totalPages: next.totalPages,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/chapters/${safeChapterId}`);
      }
    },
    [canSyncCloud, chapterStates, user],
  );

  const toggleChapterBookmark = useCallback(
    async (manga: MangaEntry, chapter: ChapterItem) => {
      const prev = chapterStates[chapter.id];
      const nextBookmark = !prev?.bookmark;
      const next: ChapterStateEntry = {
        read: prev?.read || false,
        bookmark: nextBookmark,
        lastPageRead: prev?.lastPageRead || 0,
        totalPages: prev?.totalPages || chapter.pageCount,
      };
      setChapterStates((p) => ({ ...p, [chapter.id]: next }));
      if (!canSyncCloud || !user) return;
      const safeChapterId = toSafeDocId(chapter.id);
      const safeMangaId = toSafeDocId(manga.id);
      const ref = doc(db, `users/${user.uid}/chapters`, safeChapterId);
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, { bookmark: nextBookmark, updatedAt: serverTimestamp() });
        } else {
          await setDoc(ref, {
            ownerId: user.uid,
            mangaId: safeMangaId,
            chapterId: safeChapterId,
            chapterNumber: String(chapter.chapterNumber).slice(0, 32),
            read: next.read,
            bookmark: nextBookmark,
            lastPageRead: next.lastPageRead,
            totalPages: next.totalPages,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/chapters/${safeChapterId}`);
      }
    },
    [canSyncCloud, chapterStates, user],
  );

  const removeHistoryItem = useCallback(
    async (historyId: string) => {
      setHistory((prev) => prev.filter((h) => h.id !== historyId));
      if (!canSyncCloud || !user) return;
      try {
        await deleteDoc(doc(db, `users/${user.uid}/history`, historyId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/history/${historyId}`);
      }
    },
    [canSyncCloud, user],
  );

  const clearAllHistory = useCallback(async () => {
    const items = [...history];
    setHistory([]);
    if (!canSyncCloud || !user) return;
    for (const h of items) {
      try {
        await deleteDoc(doc(db, `users/${user.uid}/history`, h.id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/history/${h.id}`);
      }
    }
  }, [canSyncCloud, history, user]);

  const runLibraryUpdates = useCallback(
    async (selectedMangaIds?: string[]) => {
      setUpdatingLibrary(true);
      const targets = selectedMangaIds?.length
        ? library.filter((m) => selectedMangaIds.includes(m.id))
        : library.filter((m) => m.status !== 'completed');

      const nextUpdates: UpdateItem[] = [];
      const nextErrors: UpdateErrorItem[] = [];

      for (const manga of targets.slice(0, 18)) {
        try {
          const chs = await fetchMangaChapters(manga);
          if (chs.length === 0 && manga.sourceId !== 'local') {
            nextErrors.push({
              mangaId: manga.id,
              mangaTitle: manga.title,
              sourceName: manga.sourceName,
              message: 'Belum ada chapter baru Bahasa Indonesia atau sumber sedang sibuk.',
              timestamp: Date.now(),
            });
            continue;
          }
          for (const ch of chs.slice(0, 3)) {
            nextUpdates.push({
              id: `${manga.id}_${ch.id}`,
              mangaId: manga.id,
              mangaTitle: manga.title,
              coverUrl: manga.coverUrl,
              sourceId: manga.sourceId,
              chapterId: ch.id,
              chapterNumber: ch.chapterNumber,
              chapterTitle: ch.title || `Chapter ${ch.chapterNumber}`,
              scanlator: ch.scanlator,
              publishedAt: ch.publishedAt,
              read: Boolean(chapterStates[ch.id]?.read),
              downloaded: downloadedChapterIds.has(ch.id),
            });
          }
        } catch (err) {
          nextErrors.push({
            mangaId: manga.id,
            mangaTitle: manga.title,
            sourceName: manga.sourceName,
            message: err instanceof Error ? err.message : 'Gagal memperbarui sumber.',
            timestamp: Date.now(),
          });
        }
      }

      setUpdates(nextUpdates.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)));
      setUpdateErrors(nextErrors);
      setUpdatingLibrary(false);
    },
    [chapterStates, downloadedChapterIds, library],
  );

  useEffect(() => {
    if (library.length > 0 && updates.length === 0) {
      void runLibraryUpdates(library.slice(0, 3).map((m) => m.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library.length]);

  const downloadChapter = useCallback(
    async (manga: MangaEntry, chapter: ChapterItem) => {
      const label = `Ch. ${chapter.chapterNumber}`;
      setDownloadQueue((prev) => [
        ...prev.filter((d) => d.chapterId !== chapter.id),
        {
          chapterId: chapter.id,
          mangaId: manga.id,
          mangaTitle: manga.title,
          chapterLabel: label,
          progress: 0,
          totalPages: chapter.pageCount || 1,
          status: 'downloading',
        },
      ]);

      try {
        const { pages } = await fetchChapterPages(chapter, preferences.dataSaver);
        await saveChapterOffline(chapter.id, manga.id, pages, (done, total) => {
          setDownloadQueue((prev) =>
            prev.map((d) =>
              d.chapterId === chapter.id ? { ...d, progress: done, totalPages: total } : d,
            ),
          );
        });
        setDownloadQueue((prev) =>
          prev.map((d) =>
            d.chapterId === chapter.id ? { ...d, status: 'completed', progress: d.totalPages } : d,
          ),
        );
        await refreshOfflineStats();
      } catch (err) {
        setDownloadQueue((prev) =>
          prev.map((d) =>
            d.chapterId === chapter.id
              ? { ...d, status: 'error', error: err instanceof Error ? err.message : 'Unduhan gagal' }
              : d,
          ),
        );
      }
    },
    [preferences.dataSaver, refreshOfflineStats],
  );

  const removeDownloadedChapter = useCallback(
    async (chapterId: string) => {
      await deleteOfflineChapter(chapterId);
      setDownloadQueue((prev) => prev.filter((d) => d.chapterId !== chapterId));
      await refreshOfflineStats();
    },
    [refreshOfflineStats],
  );

  const clearAllOfflineDownloads = useCallback(async () => {
    await clearOfflineCache();
    setDownloadQueue([]);
    await refreshOfflineStats();
  }, [refreshOfflineStats]);

  const addFeed = useCallback(
    async (feed: Omit<BrowseFeedItem, 'id'>) => {
      const feedId = toSafeDocId(`feed_${Date.now()}`);
      const item: BrowseFeedItem = { ...feed, id: feedId };
      setFeeds((prev) => [item, ...prev]);
      if (!canSyncCloud || !user) return;
      try {
        await setDoc(doc(db, `users/${user.uid}/feeds`, feedId), {
          ownerId: user.uid,
          sourceId: item.sourceId.slice(0, 64),
          sourceName: item.sourceName.slice(0, 64),
          feedType: item.feedType,
          query: item.query.slice(0, 120),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}/feeds/${feedId}`);
      }
    },
    [canSyncCloud, user],
  );

  const removeFeed = useCallback(
    async (feedId: string) => {
      setFeeds((prev) => prev.filter((f) => f.id !== feedId));
      if (!canSyncCloud || !user) return;
      try {
        await deleteDoc(doc(db, `users/${user.uid}/feeds`, feedId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/feeds/${feedId}`);
      }
    },
    [canSyncCloud, user],
  );

  const toggleExtensionEnabled = useCallback((sourceId: string) => {
    setExtensions((prev) => {
      const next = prev.map((e) => (e.id === sourceId ? { ...e, enabled: !e.enabled } : e));
      localStorage.setItem(EXTENSIONS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const toggleExtensionPinned = useCallback((sourceId: string) => {
    setExtensions((prev) => {
      const next = prev.map((e) => (e.id === sourceId ? { ...e, pinned: !e.pinned } : e));
      localStorage.setItem(EXTENSIONS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const addExtensionRepo = useCallback((name: string, url: string) => {
    if (!url.trim()) return;
    setRepos((prev) => {
      const next: ExtensionRepo[] = [
        ...prev,
        {
          id: `repo_${Date.now()}`,
          name: name.trim() || 'Repo Xheaven Indonesia',
          url: url.trim(),
          enabled: true,
          extensionCount: 1,
        },
      ];
      localStorage.setItem(REPOS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const toggleRepoEnabled = useCallback((repoId: string) => {
    setRepos((prev) => {
      const next = prev.map((r) => (r.id === repoId ? { ...r, enabled: !r.enabled } : r));
      localStorage.setItem(REPOS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const exportBackup = useCallback((): KomikkuBackupPayload => {
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      app: 'xheaven-pwa',
      preferences,
      categories,
      library,
      chapterStates,
      history,
      trackers,
      feeds,
    };
  }, [categories, chapterStates, feeds, history, library, preferences, trackers]);

  const importBackup = useCallback(
    async (payload: KomikkuBackupPayload) => {
      if (payload.preferences) await updatePreferences(payload.preferences);
      if (payload.categories.length) setCategories(payload.categories);
      if (payload.library.length) {
        setLibrary(payload.library.filter((m) => !isFakeShowcaseManga(m)));
      }
      if (payload.chapterStates) setChapterStates(payload.chapterStates);
      if (payload.history.length) {
        setHistory(payload.history.filter((h) => !PURGED_FAKE_MANGA_IDS.has(h.mangaId)));
      }
      if (payload.trackers.length) setTrackers(payload.trackers);
      if (payload.feeds.length) setFeeds(payload.feeds.filter((f) => ALLOWED_ID_SOURCE_IDS.has(f.sourceId)));
    },
    [updatePreferences],
  );

  const value: KomikkuContextValue = {
    user,
    authReady,
    emailVerified,
    isAdmin,
    cloudSyncing,
    publicAnnouncement,
    adminConfig,
    topCatalog,
    loadingTopCatalog,
    refreshTopCatalog,
    liveUpdates,
    loadingLiveUpdates,
    refreshLiveUpdates,
    preferences,
    readerFilters,
    categories,
    library,
    chapterStates,
    history,
    updates,
    updateErrors,
    updatingLibrary,
    trackers,
    feeds,
    extensions,
    repos,
    downloadedChapterIds,
    downloadQueue,
    offlineStats,
    dynamicAccentHex,
    setDynamicAccentHex,
    loginWithGoogle,
    loginWithEmail,
    registerWithEmail,
    sendVerificationAgain,
    refreshAuthSession,
    logout,
    loadAdminConfiguration,
    saveAdminConfiguration,
    loadAdminLoginLogs,
    clearAdminLoginLogs,
    updatePreferences,
    updateReaderFilters,
    toggleLibraryManga,
    bulkFavoriteMangas,
    assignMangaCategories,
    setMangaReaderOverride,
    mergeLibraryEntries,
    migrateLibraryEntry,
    createCategory,
    toggleCategoryHidden,
    deleteCategory,
    markChapterProgress,
    toggleChapterRead,
    toggleChapterBookmark,
    removeHistoryItem,
    clearAllHistory,
    runLibraryUpdates,
    downloadChapter,
    removeDownloadedChapter,
    clearAllOfflineDownloads,
    refreshOfflineStats,
    upsertTracker,
    removeTracker,
    addFeed,
    removeFeed,
    toggleExtensionEnabled,
    toggleExtensionPinned,
    addExtensionRepo,
    toggleRepoEnabled,
    exportBackup,
    importBackup,
  };

  return <KomikkuContext.Provider value={value}>{children}</KomikkuContext.Provider>;
};

export function useKomikku(): KomikkuContextValue {
  const ctx = useContext(KomikkuContext);
  if (!ctx) throw new Error('useKomikku must be used inside KomikkuProvider');
  return ctx;
}
