import type {
  ChapterItem,
  ExtensionRepo,
  LiveUpdateEntry,
  MangaEntry,
  MangaFormat,
  ReaderPage,
  SourceExtension,
} from '../domain/models';
import { getLocalImportedMangas, getOfflineChapterPages } from '../core/offlineDb';

export const INDONESIAN_GENRES: Array<{ slug: string; label: string }> = [
  { slug: 'all', label: 'Semua Genre' },
  { slug: 'action', label: 'Action' },
  { slug: 'adventure', label: 'Adventure' },
  { slug: 'comedy', label: 'Comedy' },
  { slug: 'drama', label: 'Drama' },
  { slug: 'fantasy', label: 'Fantasy' },
  { slug: 'horror', label: 'Horror' },
  { slug: 'isekai', label: 'Isekai' },
  { slug: 'martial-arts', label: 'Martial Arts' },
  { slug: 'mystery', label: 'Mystery' },
  { slug: 'romance', label: 'Romance' },
  { slug: 'sci-fi', label: 'Sci-Fi' },
  { slug: 'slice-of-life', label: 'Slice of Life' },
  { slug: 'supernatural', label: 'Supernatural' },
];

export const DEFAULT_EXTENSION_REPOS: ExtensionRepo[] = [
  {
    id: 'repo_kaneki_api_manga',
    name: 'KanekiCraynet / api-manga & KomikIndo (Indonesia)',
    url: 'https://github.com/KanekiCraynet/api-manga',
    enabled: true,
    extensionCount: 4,
  },
  {
    id: 'repo_xheaven_backup_id',
    name: 'Xheaven Nusantara Backup Index (Bahasa Indonesia)',
    url: 'internal://xheaven/id-backup-repo.json',
    enabled: true,
    extensionCount: 2,
  },
];

// Admin-managed extension metadata (not exposed to regular APK users)
export const DEFAULT_EXTENSIONS: SourceExtension[] = [
  {
    id: 'komikindo_id',
    name: 'KomikIndo ID (Lengkap)',
    lang: 'ID',
    version: '2.4.0',
    repoUrl: DEFAULT_EXTENSION_REPOS[0].url,
    nsfw: false,
    enabled: true,
    pinned: true,
    formats: ['manhwa', 'manhua', 'manga'],
    description: 'Sumber utama Bahasa Indonesia dengan daftar chapter lengkap (Ch. 1 sampai terbaru).',
  },
  {
    id: 'komikcast_id',
    name: 'Komikcast (Kaneki API)',
    lang: 'ID',
    version: '2.1.0',
    repoUrl: DEFAULT_EXTENSION_REPOS[0].url,
    nsfw: false,
    enabled: true,
    pinned: true,
    formats: ['manhwa', 'manhua', 'manga'],
    description: 'Sumber Manhwa, Manhua, dan Manga Bahasa Indonesia via modul KanekiCraynet/api-manga.',
  },
  {
    id: 'shinigami_id',
    name: 'Shinigami ID (Kaneki API)',
    lang: 'ID',
    version: '2.0.4',
    repoUrl: DEFAULT_EXTENSION_REPOS[0].url,
    nsfw: false,
    enabled: true,
    pinned: true,
    formats: ['manhwa', 'manga', 'manhua'],
    description: 'Katalog Manhwa & Manga terjemahan Indonesia via API Shinigami.',
  },
  {
    id: 'aquareader_id',
    name: 'AquaReader ID (Kaneki API)',
    lang: 'ID',
    version: '1.9.2',
    repoUrl: DEFAULT_EXTENSION_REPOS[0].url,
    nsfw: false,
    enabled: true,
    pinned: false,
    formats: ['manhwa', 'manhua'],
    description: 'Koleksi Manhwa & Manhua berbahasa Indonesia dari AquaReader.',
  },
  {
    id: 'mangadex_id',
    name: 'Xheaven Backup ID',
    lang: 'ID',
    version: '2.0.0',
    repoUrl: DEFAULT_EXTENSION_REPOS[1].url,
    nsfw: false,
    enabled: true,
    pinned: true,
    formats: ['manhwa', 'manhua', 'manga'],
    description: 'API cadangan berkecepatan tinggi khusus rilis Bahasa Indonesia.',
  },
  {
    id: 'local',
    name: 'Local Source (CBZ & Offline)',
    lang: 'LOCAL',
    version: '2.0.0',
    repoUrl: 'internal://xheaven/local',
    nsfw: false,
    enabled: true,
    pinned: true,
    formats: ['manga', 'manhwa', 'manhua', 'comic'],
    description: 'Membaca arsip .CBZ / .ZIP dan folder gambar yang diimpor dari perangkat.',
  },
];

const API_BASE =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL?.replace(/\/+$/, '')) ||
  '';

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

const clientApiCache = new Map<string, { expiresAt: number; data: unknown }>();
async function fetchJsonReliable<T>(url: string, ttlMs = 60_000): Promise<T> {
  const cached = clientApiCache.get(url);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data as T;
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 11_000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('json')) throw new Error('Non-JSON response');
      const data = (await res.json()) as T;
      if (ttlMs > 0) {
        if (clientApiCache.size > 120) {
          const first = clientApiCache.keys().next().value;
          if (first) clientApiCache.delete(first);
        }
        clientApiCache.set(url, { expiresAt: Date.now() + ttlMs, data });
      }
      return data;
    } catch (err) {
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 220));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Gagal terhubung ke server.');
}

function normalizeEntryForXheaven(item: MangaEntry): MangaEntry {
  return {
    ...item,
    sourceName: 'Xheaven ID',
    lang: 'id',
    categoryIds: item.categoryIds || ['cat_default'],
    readerModeOverride: item.readerModeOverride || 'default',
    unreadCount: item.unreadCount || 0,
  };
}

export async function browseSource(params: {
  sourceId?: string;
  mode?: 'popular' | 'latest' | 'search';
  query?: string;
  format?: MangaFormat | 'all';
  genre?: string;
  nsfw?: boolean;
  offset?: number;
}): Promise<{ items: MangaEntry[]; total: number; fallbackUsed?: boolean; providerUsed?: string }> {
  const {
    sourceId = 'komikindo_id',
    mode = 'popular',
    query = '',
    format = 'all',
    genre = '',
    nsfw = false,
    offset = 0,
  } = params;

  if (sourceId === 'local') {
    const imported = await getLocalImportedMangas();
    const onlyImported = imported.map((i) => i.manga);
    const filtered = onlyImported.filter((m) => {
      const matchFormat = format === 'all' || m.format === format;
      const matchQuery =
        !query.trim() ||
        m.title.toLowerCase().includes(query.toLowerCase()) ||
        m.author.toLowerCase().includes(query.toLowerCase()) ||
        m.genres.some((g) => g.toLowerCase().includes(query.toLowerCase()));
      return matchFormat && matchQuery;
    });
    return { items: filtered.map(normalizeEntryForXheaven), total: filtered.length, providerUsed: 'local' };
  }

  try {
    const searchParams = new URLSearchParams({
      sourceId,
      mode,
      q: query,
      format,
      genre: genre === 'all' ? '' : genre,
      nsfw: String(nsfw),
      offset: String(offset),
    });
    const data = await fetchJsonReliable<{
      items?: MangaEntry[];
      total?: number;
      providerUsed?: string;
      fallbackUsed?: boolean;
    }>(apiUrl(`/api/sources/id/browse?${searchParams.toString()}`), 60_000);
    const items = (data.items || []).map(normalizeEntryForXheaven);
    return {
      items,
      total: data.total || items.length,
      fallbackUsed: Boolean(data.fallbackUsed),
      providerUsed: data.providerUsed,
    };
  } catch {
    return { items: [], total: 0, fallbackUsed: true, providerUsed: 'error' };
  }
}

export async function fetchTopIndonesianCatalog(genre = ''): Promise<{
  topManhwa: MangaEntry[];
  topManhua: MangaEntry[];
  topManga: MangaEntry[];
}> {
  try {
    const qs = genre && genre !== 'all' ? `?genre=${encodeURIComponent(genre)}` : '';
    const data = await fetchJsonReliable<{
      topManhwa?: MangaEntry[];
      topManhua?: MangaEntry[];
      topManga?: MangaEntry[];
    }>(apiUrl(`/api/sources/id/top${qs}`), 90_000);
    return {
      topManhwa: (data.topManhwa || []).map(normalizeEntryForXheaven),
      topManhua: (data.topManhua || []).map(normalizeEntryForXheaven),
      topManga: (data.topManga || []).map(normalizeEntryForXheaven),
    };
  } catch {
    return {
      topManhwa: [],
      topManhua: [],
      topManga: [],
    };
  }
}

export async function fetchLiveIndonesianUpdates(
  format: MangaFormat | 'all' = 'all',
  page = 1,
  bypassCache = false,
): Promise<LiveUpdateEntry[]> {
  try {
    const url = apiUrl(`/api/sources/id/updates?format=${encodeURIComponent(format)}&page=${page}`);
    if (bypassCache) clientApiCache.delete(url);
    const data = await fetchJsonReliable<{ updates?: LiveUpdateEntry[] }>(url, 60_000);
    return (data.updates || []).map((u) => ({
      ...u,
      manga: normalizeEntryForXheaven(u.manga),
    }));
  } catch {
    return [];
  }
}

export async function fetchMangaDetailsAndSuggestions(
  manga: MangaEntry,
): Promise<{ detail: MangaEntry; suggestions: MangaEntry[] }> {
  if (manga.sourceId === 'local' || manga.id.startsWith('local_import_')) {
    const imported = await getLocalImportedMangas();
    const foundLocal = imported.find((i) => i.id === manga.id)?.manga;
    const suggestions = imported.filter((i) => i.id !== manga.id).map((i) => normalizeEntryForXheaven(i.manga)).slice(0, 6);
    return { detail: normalizeEntryForXheaven(foundLocal || manga), suggestions };
  }

  try {
    const targetId = /^(md_|sh_|kc_|aq_|ki_)/.test(manga.id)
      ? manga.id
      : manga.remoteId || manga.id;
    const data = await fetchJsonReliable<{ manga?: MangaEntry; suggestions?: MangaEntry[] }>(
      apiUrl(`/api/sources/id/manga/${encodeURIComponent(targetId)}?title=${encodeURIComponent(manga.title)}`),
      120_000,
    );
    const detail: MangaEntry = {
      ...normalizeEntryForXheaven(data.manga || manga),
      categoryIds: manga.categoryIds || ['cat_default'],
      readerModeOverride: manga.readerModeOverride || 'default',
      unreadCount: manga.unreadCount || 0,
      inLibrary: manga.inLibrary,
      mergedSourceIds: manga.mergedSourceIds,
    };
    const suggestions = (data.suggestions || []).map(normalizeEntryForXheaven);
    return { detail, suggestions };
  } catch {
    return { detail: normalizeEntryForXheaven(manga), suggestions: [] };
  }
}

export async function fetchMangaChapters(manga: MangaEntry): Promise<ChapterItem[]> {
  if (manga.sourceId === 'local' || manga.id.startsWith('local_import_')) {
    const imported = await getLocalImportedMangas();
    const localMatch = imported.find((i) => i.id === manga.id);
    return localMatch ? localMatch.chapters : [];
  }

  try {
    const targetId = /^(md_|sh_|kc_|aq_|ki_)/.test(manga.id)
      ? manga.id
      : manga.remoteId || manga.id;
    const url = apiUrl(
      `/api/sources/id/manga/${encodeURIComponent(targetId)}/chapters?title=${encodeURIComponent(manga.title)}`,
    );
    const data = await fetchJsonReliable<{ chapters?: ChapterItem[] }>(url, 60_000);
    const chapters = data.chapters || [];
    if (chapters.length === 0) {
      clientApiCache.delete(url);
    }
    return chapters;
  } catch {
    return [];
  }
}

export async function fetchChapterPages(
  chapter: ChapterItem,
  dataSaver = false,
): Promise<{ pages: ReaderPage[]; fromOfflineCache: boolean }> {
  const cached = await getOfflineChapterPages(chapter.id);
  if (cached && cached.length > 0) {
    return { pages: cached, fromOfflineCache: true };
  }

  if (chapter.sourceId === 'local' || chapter.id.startsWith('local_import_')) {
    const imported = await getLocalImportedMangas();
    const localManga = imported.find((m) => m.id === chapter.mangaId);
    if (localManga && localManga.pagesByChapter[chapter.id]) {
      return { pages: localManga.pagesByChapter[chapter.id], fromOfflineCache: true };
    }
    return { pages: [], fromOfflineCache: true };
  }

  const targetChapterId = /^(mdch_|shch_|kcch_|aqch_|kich_)/.test(chapter.id)
    ? chapter.id
    : chapter.remoteId || chapter.id;

  const url = apiUrl(
    `/api/sources/id/pages/${encodeURIComponent(targetChapterId)}?dataSaver=${String(dataSaver)}`,
  );
  try {
    const data = await fetchJsonReliable<{ pages?: ReaderPage[] }>(url, 120_000);
    const pages = data.pages || [];
    if (pages.length === 0) {
      clientApiCache.delete(url);
    }
    return { pages, fromOfflineCache: false };
  } catch {
    throw new Error('Gagal memuat halaman chapter dari server.');
  }
}

export async function searchAniListTrackers(query: string): Promise<
  Array<{
    remoteId: string;
    title: string;
    chapters: number;
    status: string;
    averageScore: number;
    coverUrl: string;
    genres: string[];
  }>
> {
  if (!query.trim()) return [];
  const res = await fetch(apiUrl(`/api/trackers/anilist/search?q=${encodeURIComponent(query)}`));
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{
      remoteId: string;
      title: string;
      chapters: number;
      status: string;
      averageScore: number;
      coverUrl: string;
      genres: string[];
    }>;
  };
  return data.results || [];
}
