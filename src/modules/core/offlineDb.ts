import type { ChapterItem, MangaEntry, ReaderPage } from '../domain/models';

const DB_NAME = 'komikku_offline_db';
const DB_VERSION = 1;
const STORE_CHAPTERS = 'downloaded_chapters';
const STORE_LOCAL_MANGA = 'local_manga';

interface StoredChapter {
  chapterId: string;
  mangaId: string;
  pages: Array<{ index: number; dataUrl: string }>;
  sizeBytes: number;
  savedAt: number;
}

export interface StoredLocalManga {
  id: string;
  manga: MangaEntry;
  chapters: ChapterItem[];
  pagesByChapter: Record<string, ReaderPage[]>;
  createdAt: number;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CHAPTERS)) {
        db.createObjectStore(STORE_CHAPTERS, { keyPath: 'chapterId' });
      }
      if (!db.objectStoreNames.contains(STORE_LOCAL_MANGA)) {
        db.createObjectStore(STORE_LOCAL_MANGA, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function urlToDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return url;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function saveChapterOffline(
  chapterId: string,
  mangaId: string,
  pages: ReaderPage[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const cachedPages: Array<{ index: number; dataUrl: string }> = [];
  let totalBytes = 0;

  for (let i = 0; i < pages.length; i++) {
    const dataUrl = await urlToDataUrl(pages[i].url);
    totalBytes += dataUrl.length;
    cachedPages.push({ index: pages[i].index, dataUrl });
    onProgress?.(i + 1, pages.length);
  }

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CHAPTERS, 'readwrite');
    tx.objectStore(STORE_CHAPTERS).put({
      chapterId,
      mangaId,
      pages: cachedPages,
      sizeBytes: totalBytes,
      savedAt: Date.now(),
    } satisfies StoredChapter);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return totalBytes;
}

export async function getOfflineChapterPages(chapterId: string): Promise<ReaderPage[] | null> {
  try {
    const db = await openOfflineDb();
    const record = await new Promise<StoredChapter | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_CHAPTERS, 'readonly');
      const req = tx.objectStore(STORE_CHAPTERS).get(chapterId);
      req.onsuccess = () => resolve(req.result as StoredChapter | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record) return null;
    return record.pages.map((p) => ({ index: p.index, url: p.dataUrl }));
  } catch {
    return null;
  }
}

export async function deleteOfflineChapter(chapterId: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CHAPTERS, 'readwrite');
    tx.objectStore(STORE_CHAPTERS).delete(chapterId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getDownloadedChapterIds(): Promise<Set<string>> {
  try {
    const db = await openOfflineDb();
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const tx = db.transaction(STORE_CHAPTERS, 'readonly');
      const req = tx.objectStore(STORE_CHAPTERS).getAllKeys();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return new Set(keys.map(String));
  } catch {
    return new Set();
  }
}

export async function getOfflineStorageBytes(): Promise<{ chapterCount: number; bytes: number }> {
  try {
    const db = await openOfflineDb();
    const all = await new Promise<StoredChapter[]>((resolve, reject) => {
      const tx = db.transaction(STORE_CHAPTERS, 'readonly');
      const req = tx.objectStore(STORE_CHAPTERS).getAll();
      req.onsuccess = () => resolve((req.result as StoredChapter[]) || []);
      req.onerror = () => reject(req.error);
    });
    const bytes = all.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
    return { chapterCount: all.length, bytes };
  } catch {
    return { chapterCount: 0, bytes: 0 };
  }
}

export async function clearOfflineCache(): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CHAPTERS, 'readwrite');
    tx.objectStore(STORE_CHAPTERS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveLocalImportedManga(entry: StoredLocalManga): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_LOCAL_MANGA, 'readwrite');
    tx.objectStore(STORE_LOCAL_MANGA).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalImportedMangas(): Promise<StoredLocalManga[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<StoredLocalManga[]>((resolve, reject) => {
      const tx = db.transaction(STORE_LOCAL_MANGA, 'readonly');
      const req = tx.objectStore(STORE_LOCAL_MANGA).getAll();
      req.onsuccess = () => resolve((req.result as StoredLocalManga[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteLocalImportedManga(id: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_LOCAL_MANGA, 'readwrite');
    tx.objectStore(STORE_LOCAL_MANGA).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
