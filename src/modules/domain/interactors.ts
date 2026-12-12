import type { ChapterItem, HistoryRecord, MangaEntry, UpdateItem } from './models';

/**
 * Parse numeric chapter value for accurate Komikku chapter ordering & tracking.
 */
export function parseChapterNumber(numStr: string): number {
  const parsed = parseFloat(numStr.replace(/[^0-9.]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Sort chapters descending or ascending by numeric chapter number.
 */
export function sortChapters(chapters: ChapterItem[], order: 'desc' | 'asc' = 'desc'): ChapterItem[] {
  return [...chapters].sort((a, b) => {
    const na = parseChapterNumber(a.chapterNumber);
    const nb = parseChapterNumber(b.chapterNumber);
    if (na !== nb) return order === 'desc' ? nb - na : na - nb;
    return order === 'desc'
      ? b.publishedAt.localeCompare(a.publishedAt)
      : a.publishedAt.localeCompare(b.publishedAt);
  });
}

/**
 * Komikku's "Prevent double-counted reading history" interactor:
 * Updates existing history entry for the same manga rather than creating duplicate rows.
 */
export function upsertHistoryRecord(
  current: HistoryRecord[],
  incoming: Omit<HistoryRecord, 'id' | 'readCount' | 'updatedAt'>,
): HistoryRecord[] {
  const existing = current.find((h) => h.mangaId === incoming.mangaId);
  const now = Date.now();
  const nextRecord: HistoryRecord = existing
    ? {
        ...existing,
        chapterId: incoming.chapterId,
        chapterLabel: incoming.chapterLabel,
        readCount: existing.chapterId === incoming.chapterId ? existing.readCount : existing.readCount + 1,
        updatedAt: now,
      }
    : {
        id: `hist_${incoming.mangaId}`,
        ...incoming,
        readCount: 1,
        updatedAt: now,
      };

  const filtered = current.filter((h) => h.mangaId !== incoming.mangaId);
  return [nextRecord, ...filtered].slice(0, 120);
}

/**
 * Group updates by YYYY-MM-DD date label and manga (TachiyomiJ2K / Komikku grouped updates style).
 */
export function groupUpdatesByDate(updates: UpdateItem[]): Array<{
  dateLabel: string;
  groups: Array<{ mangaId: string; mangaTitle: string; coverUrl: string; items: UpdateItem[] }>;
}> {
  const byDate = new Map<string, UpdateItem[]>();
  for (const item of updates) {
    const dateKey = item.publishedAt.slice(0, 10) || 'Terbaru';
    const list = byDate.get(dateKey) || [];
    list.push(item);
    byDate.set(dateKey, list);
  }

  return Array.from(byDate.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([dateLabel, items]) => {
      const byManga = new Map<string, { mangaId: string; mangaTitle: string; coverUrl: string; items: UpdateItem[] }>();
      for (const item of items) {
        const grp = byManga.get(item.mangaId) || {
          mangaId: item.mangaId,
          mangaTitle: item.mangaTitle,
          coverUrl: item.coverUrl,
          items: [],
        };
        grp.items.push(item);
        byManga.set(item.mangaId, grp);
      }
      return {
        dateLabel,
        groups: Array.from(byManga.values()),
      };
    });
}

/**
 * Sanitize ID to match Firestore `^[a-zA-Z0-9_\-]+$` rules.
 */
export function toSafeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || 'item_default';
}

/**
 * Merge chapter lists from primary + merged sources (Komikku Merge Entries feature).
 */
export function mergeChaptersInterleaved(primary: ChapterItem[], secondary: ChapterItem[]): ChapterItem[] {
  const seen = new Set(primary.map((c) => c.id));
  const combined = [...primary];
  for (const ch of secondary) {
    if (!seen.has(ch.id)) {
      combined.push(ch);
      seen.add(ch.id);
    }
  }
  return sortChapters(combined, 'desc');
}

/**
 * Compute format display label cleanly.
 */
export function formatTypeLabel(format: MangaEntry['format']): string {
  switch (format) {
    case 'manga':
      return 'Manga';
    case 'manhwa':
      return 'Manhwa';
    case 'manhua':
      return 'Manhua';
    default:
      return 'Komik';
  }
}
