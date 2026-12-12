export type MangaFormat = 'manga' | 'manhwa' | 'manhua' | 'comic';
export type MangaStatus = 'ongoing' | 'completed' | 'hiatus' | 'cancelled' | 'unknown';
export type ReaderMode = 'rtl' | 'ltr' | 'vertical_paged' | 'long_strip' | 'long_strip_gaps';
export type ScaleType = 'fit_width' | 'fit_height' | 'fit_screen' | 'original';
export type ReaderBg = 'black' | 'gray' | 'white' | 'dynamic';
export type AppThemeId =
  | 'tachiyomi'
  | 'midnight_dusk'
  | 'strawberry'
  | 'tako'
  | 'yin_yang'
  | 'lavender'
  | 'cloudburst';
export type ColorMode = 'light' | 'dark' | 'amoled';
export type LibraryDisplayMode = 'grid' | 'compact' | 'list';
export type DockSide = 'left' | 'right';

export type TrackerServiceId = 'anilist' | 'myanimelist' | 'kitsu' | 'mangaupdates';
export type TrackerStatus = 'reading' | 'completed' | 'on_hold' | 'dropped' | 'plan_to_read';

export interface UserPreferences {
  themeId: AppThemeId;
  colorMode: ColorMode;
  dynamicCoverTheme: boolean;
  incognitoMode: boolean;
  defaultReaderMode: ReaderMode;
  defaultScaleType: ScaleType;
  readerBg: ReaderBg;
  cropBorders: boolean;
  splitTallPages: boolean;
  longStripGapPx: number;
  disableWebtoonZoom: boolean;
  dockSide: DockSide;
  showHiddenCategories: boolean;
  nsfwEnabled: boolean;
  dataSaver: boolean;
  libraryDisplayMode: LibraryDisplayMode;
  pinLockCode: string;
}

export interface LibraryCategory {
  id: string;
  name: string;
  sortOrder: number;
  hidden: boolean;
  isDynamic?: boolean;
}

export interface MangaEntry {
  id: string;
  remoteId: string;
  sourceId: string;
  sourceName: string;
  title: string;
  author: string;
  artist?: string;
  format: MangaFormat;
  status: MangaStatus;
  coverUrl: string;
  description: string;
  lang: string;
  genres: string[];
  nsfw?: boolean;
  year?: number | null;
  // Library-specific properties
  inLibrary?: boolean;
  categoryIds: string[];
  mergedSourceIds?: string[];
  readerModeOverride: ReaderMode | 'default';
  unreadCount: number;
  lastChapterTitle?: string;
  updatedAt?: number;
}

export interface ChapterItem {
  id: string;
  remoteId: string;
  mangaId: string;
  sourceId: string;
  sourceName?: string;
  chapterNumber: string;
  volume?: string;
  title: string;
  lang: string;
  scanlator: string;
  pageCount: number;
  publishedAt: string;
  // Local/User progress
  read?: boolean;
  bookmark?: boolean;
  lastPageRead?: number;
  downloaded?: boolean;
}

export interface ReaderPage {
  index: number;
  url: string;
  rawUrl?: string;
  caption?: string;
}

export interface HistoryRecord {
  id: string;
  mangaId: string;
  sourceId: string;
  mangaTitle: string;
  coverUrl: string;
  chapterId: string;
  chapterLabel: string;
  readCount: number;
  updatedAt: number;
}

export interface UpdateItem {
  id: string;
  mangaId: string;
  mangaTitle: string;
  coverUrl: string;
  sourceId: string;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string;
  scanlator: string;
  publishedAt: string;
  read: boolean;
  downloaded: boolean;
}

export interface UpdateErrorItem {
  mangaId: string;
  mangaTitle: string;
  sourceName: string;
  message: string;
  timestamp: number;
}

export interface TrackerRecord {
  id: string;
  mangaId: string;
  serviceId: TrackerServiceId;
  remoteId: string;
  remoteTitle: string;
  status: TrackerStatus;
  lastChapterRead: number;
  totalChapters: number;
  score: number;
  updatedAt: number;
}

export interface BrowseFeedItem {
  id: string;
  sourceId: string;
  sourceName: string;
  feedType: 'popular' | 'latest' | 'saved_search';
  query: string;
  format?: MangaFormat | 'all';
}

export interface SourceExtension {
  id: string;
  name: string;
  lang: string;
  version: string;
  repoUrl: string;
  nsfw: boolean;
  enabled: boolean;
  pinned: boolean;
  formats: MangaFormat[];
  description: string;
}

export interface ExtensionRepo {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  extensionCount: number;
}

export interface DownloadTask {
  chapterId: string;
  mangaId: string;
  mangaTitle: string;
  chapterLabel: string;
  progress: number;
  totalPages: number;
  status: 'queued' | 'downloading' | 'completed' | 'error';
  error?: string;
}

export interface ReaderFilterSettings {
  brightness: number; // 50 - 150 (%)
  contrast: number; // 70 - 140 (%)
  sepia: number; // 0 - 100 (%)
  grayscale: boolean;
  invert: boolean;
  customTintColor: string;
  customTintAlpha: number; // 0 - 0.5
}

export interface KomikkuBackupPayload {
  version: number;
  exportedAt: string;
  app: 'komikku-pwa' | 'xheaven-pwa';
  preferences: UserPreferences;
  categories: LibraryCategory[];
  library: MangaEntry[];
  chapterStates: Record<string, { read: boolean; bookmark: boolean; lastPageRead: number; totalPages: number }>;
  history: HistoryRecord[];
  trackers: TrackerRecord[];
  feeds: BrowseFeedItem[];
}

export type AdminPrimaryProvider = 'komikindo' | 'komikcast' | 'shinigami' | 'aquareader' | 'mangadex_id';

export interface AdminConfigState {
  primaryProvider: AdminPrimaryProvider;
  customApiMangaUrl: string;
  backupApiEnabled: boolean;
  announcement: string;
  featuredTopIds: string[];
  updatedAt?: string;
}

export interface TopIndonesianCatalog {
  topManhwa: MangaEntry[];
  topManhua: MangaEntry[];
  topManga: MangaEntry[];
}

export interface LoginAuditLog {
  logId: string;
  uid: string;
  email: string;
  displayName: string;
  loginMethod: 'google' | 'email';
  emailVerified: boolean;
  ipAddress: string;
  deviceLabel: string;
  userAgent: string;
  createdAt: string;
}

export interface LiveUpdateEntry {
  id: string;
  manga: MangaEntry;
  latestChapterId: string;
  latestChapterNumber: string;
  latestChapterTitle: string;
  updatedAgo: string;
  publishedAt: string;
}

export interface ChapterCommentItem {
  id: string;
  chapterKey: string;
  authorUid: string;
  authorName: string;
  authorIsOwner: boolean;
  body: string;
  isSpoiler: boolean;
  replyToId?: string;
  replyToName?: string;
  createdAtMs: number;
}

