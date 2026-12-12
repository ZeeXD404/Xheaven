import React, { useMemo, useState } from 'react';
import { Clock, EyeOff, Play, Search, Trash2 } from 'lucide-react';
import type { ChapterItem, MangaEntry } from '../domain/models';
import { useKomikku } from '../data/KomikkuStore';
import { MangaCover } from '../presentation-core/MangaCover';

interface HistoryScreenProps {
  onOpenManga: (manga: MangaEntry) => void;
  onResumeChapter: (manga: MangaEntry, chapter: ChapterItem) => void;
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({ onOpenManga, onResumeChapter }) => {
  const { history, library, preferences, removeHistoryItem, clearAllHistory } = useKomikku();
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) => h.mangaTitle.toLowerCase().includes(q) || h.chapterLabel.toLowerCase().includes(q),
    );
  }, [history, query]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Riwayat Baca</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
            Pencegahan duplikasi entri otomatis aktif ·{' '}
            <span className="font-mono-num">{filtered.length}</span> judul terakhir
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari riwayat..."
              className="w-full h-11 pl-9 pr-3 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--k-surface)',
                borderColor: 'var(--k-border)',
                color: 'var(--k-text)',
              }}
            />
          </div>

          {history.length > 0 && (
            <button
              type="button"
              onClick={() => void clearAllHistory()}
              className="h-11 px-3.5 rounded-xl border text-xs font-semibold text-rose-500 inline-flex items-center gap-1.5 shrink-0"
              style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface)' }}
            >
              <Trash2 className="w-4 h-4" />
              <span>Bersihkan</span>
            </button>
          )}
        </div>
      </div>

      {preferences.incognitoMode && (
        <div
          className="rounded-xl border p-3.5 flex items-center gap-3 text-sm"
          style={{ backgroundColor: 'var(--k-accent-soft)', borderColor: 'var(--k-accent)' }}
        >
          <EyeOff className="w-4 h-4 shrink-0" />
          <span>Mode Incognito aktif — bacaan saat ini tidak dicatat ke Riwayat maupun Tracker.</span>
        </div>
      )}

      {filtered.length === 0 ? (
        <div
          className="rounded-2xl border p-10 text-center space-y-2"
          style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
        >
          <Clock className="w-8 h-8 mx-auto opacity-50" />
          <p className="text-base font-semibold">Riwayat baca masih kosong</p>
          <p className="text-sm" style={{ color: 'var(--k-text-muted)' }}>
            Mulai membaca Manga, Manhwa, atau Manhua dari Pustaka atau Jelajah untuk melanjutkan kapan saja.
          </p>
        </div>
      ) : (
        <div
          className="rounded-2xl border divide-y overflow-hidden"
          style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
        >
          {filtered.map((item) => {
            const matchedManga: MangaEntry = library.find((m) => m.id === item.mangaId) || {
              id: item.mangaId,
              remoteId: item.mangaId.replace(/^md_/, ''),
              sourceId: item.sourceId,
              sourceName: 'Xheaven ID',
              title: item.mangaTitle,
              author: 'Unknown',
              format: 'manga',
              status: 'ongoing',
              coverUrl: item.coverUrl,
              description: '',
              lang: 'id',
              genres: [],
              categoryIds: ['cat_default'],
              readerModeOverride: 'default',
              unreadCount: 0,
            };

            const resumeChapter: ChapterItem = {
              id: item.chapterId,
              remoteId: item.chapterId.replace(/^mdch_/, ''),
              mangaId: item.mangaId,
              sourceId: item.sourceId,
              chapterNumber: item.chapterLabel.replace(/^Ch\.\s*/i, '').split(' ')[0] || '1',
              title: item.chapterLabel,
              lang: 'id',
              scanlator: 'Xheaven ID',
              pageCount: 4,
              publishedAt: new Date(item.updatedAt).toISOString(),
            };

            return (
              <div
                key={item.id}
                className="p-3.5 flex items-center gap-3.5"
                style={{ borderColor: 'var(--k-border)' }}
              >
                <button
                  type="button"
                  onClick={() => onOpenManga(matchedManga)}
                  className="w-12 h-16 rounded-lg overflow-hidden shrink-0"
                >
                  <MangaCover src={item.coverUrl} alt={item.mangaTitle} className="w-full h-full" />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenManga(matchedManga)}
                  className="flex-1 text-left min-w-0"
                >
                  <h3 className="text-sm font-bold truncate">{item.mangaTitle}</h3>
                  <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--k-text-muted)' }}>
                    {item.chapterLabel}
                  </p>
                  <p className="text-[11px] mt-1 font-mono-num" style={{ color: 'var(--k-text-muted)' }}>
                    {new Date(item.updatedAt).toLocaleString('id-ID')} · {item.readCount}x sesi
                  </p>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onResumeChapter(matchedManga, resumeChapter)}
                    className="h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                    style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Lanjut</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeHistoryItem(item.id)}
                    title="Hapus dari riwayat"
                    className="w-10 h-10 rounded-xl border inline-flex items-center justify-center"
                    style={{ borderColor: 'var(--k-border)', color: 'var(--k-text-muted)' }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
