import React, { useMemo, useState } from 'react';
import { BookOpen, Heart, Loader2, RefreshCw } from 'lucide-react';
import type { ChapterItem, LiveUpdateEntry, MangaEntry, MangaFormat } from '../domain/models';
import { formatTypeLabel } from '../domain/interactors';
import { useKomikku } from '../data/KomikkuStore';
import { MangaCover } from '../presentation-core/MangaCover';

interface UpdatesScreenProps {
  onOpenManga: (manga: MangaEntry) => void;
  onReadChapter: (manga: MangaEntry, chapter: ChapterItem) => void;
}

export const UpdatesScreen: React.FC<UpdatesScreenProps> = ({ onOpenManga, onReadChapter }) => {
  const {
    library,
    liveUpdates,
    loadingLiveUpdates,
    refreshLiveUpdates,
    toggleLibraryManga,
  } = useKomikku();

  const [formatFilter, setFormatFilter] = useState<MangaFormat | 'all'>('all');

  const libraryIds = useMemo(() => new Set(library.map((m) => m.id)), [library]);

  const visibleUpdates = useMemo(() => {
    if (formatFilter === 'all') return liveUpdates;
    return liveUpdates.filter((u) => u.manga.format === formatFilter);
  }, [formatFilter, liveUpdates]);

  const handleReadLatest = (entry: LiveUpdateEntry) => {
    const ch: ChapterItem = {
      id: entry.latestChapterId || '',
      remoteId: (entry.latestChapterId || '').replace(/^(mdch_|kich_)/, ''),
      mangaId: entry.manga.id,
      sourceId: entry.manga.sourceId,
      chapterNumber: entry.latestChapterNumber || '1',
      title: entry.latestChapterTitle || '',
      lang: 'id',
      scanlator: 'Xheaven ID',
      pageCount: 0,
      publishedAt: entry.publishedAt,
    };
    onReadChapter(entry.manga, ch);
  };

  const handleFormatChange = (fmt: MangaFormat | 'all') => {
    setFormatFilter(fmt);
    if (liveUpdates.length === 0) {
      void refreshLiveUpdates(fmt, false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Pembaruan Terbaru</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
            Rilis bab terbaru Manhwa, Manga & Manhua Bahasa Indonesia
          </p>
        </div>

        <button
          type="button"
          disabled={loadingLiveUpdates}
          onClick={() => void refreshLiveUpdates(formatFilter, true)}
          className="h-11 px-4 rounded-xl inline-flex items-center justify-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 self-start disabled:opacity-60"
          style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
        >
          <RefreshCw className={`w-4 h-4 ${loadingLiveUpdates ? 'animate-spin' : ''}`} />
          <span>{loadingLiveUpdates ? 'Memuat...' : 'Perbarui'}</span>
        </button>
      </div>

      {/* Format Filter */}
      <div
        className="inline-flex items-center gap-1 p-1 rounded-xl border overflow-x-auto max-w-full"
        style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
      >
        {(['all', 'manhwa', 'manga', 'manhua'] as const).map((fmt) => (
          <button
            key={fmt}
            type="button"
            onClick={() => handleFormatChange(fmt)}
            className="h-9 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            style={{
              backgroundColor: formatFilter === fmt ? 'var(--k-surface)' : 'transparent',
              color: formatFilter === fmt ? 'var(--k-text)' : 'var(--k-text-muted)',
            }}
          >
            {fmt === 'all' ? 'Semua' : formatTypeLabel(fmt)}
          </button>
        ))}
      </div>

      {/* Updates Feed */}
      {loadingLiveUpdates && visibleUpdates.length === 0 ? (
        <div
          className="py-16 flex items-center justify-center gap-2 text-sm"
          style={{ color: 'var(--k-text-muted)' }}
        >
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>Memuat pembaruan terbaru...</span>
        </div>
      ) : visibleUpdates.length === 0 ? (
        <div
          className="rounded-2xl border p-10 text-center space-y-3"
          style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
        >
          <p className="text-base font-semibold">Belum ada rilis untuk kategori ini</p>
          <button
            type="button"
            onClick={() => void refreshLiveUpdates(formatFilter, true)}
            className="h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2"
            style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
          >
            <RefreshCw className="w-4 h-4" />
            <span>Muat Ulang</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleUpdates.map((entry) => {
            const saved = libraryIds.has(entry.manga.id);
            return (
              <div
                key={entry.id}
                className="p-3 rounded-2xl border flex items-center gap-3.5"
                style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
              >
                <button
                  type="button"
                  onClick={() => onOpenManga(entry.manga)}
                  className="w-14 h-20 rounded-xl overflow-hidden shrink-0"
                >
                  <MangaCover
                    src={entry.manga.coverUrl}
                    alt={entry.manga.title}
                    className="w-full h-full"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenManga(entry.manga)}
                  className="flex-1 text-left min-w-0 py-1"
                >
                  <h2 className="text-sm font-bold line-clamp-2 leading-snug">
                    {entry.manga.title}
                  </h2>
                  <p
                    className="text-xs mt-1 truncate font-medium"
                    style={{ color: 'var(--k-accent)' }}
                  >
                    Ch. <span className="font-mono-num">{entry.latestChapterNumber}</span>
                  </p>
                  <p className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--k-text-muted)' }}>
                    {formatTypeLabel(entry.manga.format)}
                    {entry.updatedAgo ? ` · ${entry.updatedAgo}` : ''}
                  </p>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleLibraryManga(entry.manga)}
                    aria-label={saved ? 'Hapus dari Tersimpan' : 'Simpan'}
                    className="w-10 h-10 rounded-xl border inline-flex items-center justify-center"
                    style={{
                      borderColor: 'var(--k-border)',
                      color: saved ? 'var(--k-accent)' : 'var(--k-text-muted)',
                    }}
                  >
                    <Heart className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleReadLatest(entry)}
                    className="h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Baca</span>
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
