import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  Heart,
  Loader2,
  RefreshCw,
  Search,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import type { ChapterItem, MangaEntry, ReaderMode, TrackerServiceId, TrackerStatus } from '../domain/models';
import { formatTypeLabel, mergeChaptersInterleaved, sortChapters } from '../domain/interactors';
import { extractCoverAccent } from '../core/coverPalette';
import { useKomikku } from '../data/KomikkuStore';
import {
  fetchMangaChapters,
  fetchMangaDetailsAndSuggestions,
  searchAniListTrackers,
} from '../source-api/SourceRegistry';
import { MangaCover } from '../presentation-core/MangaCover';

interface MangaDetailViewProps {
  manga: MangaEntry;
  onBack: () => void;
  onOpenManga: (manga: MangaEntry) => void;
  onReadChapter: (manga: MangaEntry, chapter: ChapterItem, allChapters: ChapterItem[]) => void;
}

export const MangaDetailView: React.FC<MangaDetailViewProps> = ({
  manga,
  onBack,
  onOpenManga,
  onReadChapter,
}) => {
  const {
    library,
    chapterStates,
    trackers,
    preferences,
    downloadedChapterIds,
    toggleLibraryManga,
    setMangaReaderOverride,
    toggleChapterRead,
    toggleChapterBookmark,
    downloadChapter,
    removeDownloadedChapter,
    upsertTracker,
    removeTracker,
    setDynamicAccentHex,
  } = useKomikku();

  const liveLibraryEntry = useMemo(
    () => library.find((m) => m.id === manga.id) || manga,
    [library, manga],
  );
  const inLibrary = library.some((m) => m.id === manga.id);

  const [detail, setDetail] = useState<MangaEntry>(liveLibraryEntry);
  const [suggestions, setSuggestions] = useState<MangaEntry[]>([]);
  const [chapters, setChapters] = useState<ChapterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [chapterFilter, setChapterFilter] = useState<'all' | 'unread' | 'bookmarked' | 'downloaded'>('all');

  const [showTrackerModal, setShowTrackerModal] = useState(false);

  // Tracker Search state
  const [trackerService, setTrackerService] = useState<TrackerServiceId>('anilist');
  const [trackerQuery, setTrackerQuery] = useState(manga.title);
  const [trackerSearchResults, setTrackerSearchResults] = useState<
    Array<{ remoteId: string; title: string; chapters: number; averageScore: number }>
  >([]);
  const [searchingTracker, setSearchingTracker] = useState(false);

  // Extract Dynamic Cover Theme when viewing this title
  useEffect(() => {
    let active = true;
    if (preferences.dynamicCoverTheme && manga.coverUrl) {
      void extractCoverAccent(manga.coverUrl).then((hex) => {
        if (active) setDynamicAccentHex(hex);
      });
    }
    return () => {
      active = false;
      setDynamicAccentHex(null);
    };
  }, [manga.coverUrl, preferences.dynamicCoverTheme, setDynamicAccentHex]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [{ detail: det, suggestions: sugs }, primaryChs] = await Promise.all([
        fetchMangaDetailsAndSuggestions(liveLibraryEntry),
        fetchMangaChapters(liveLibraryEntry),
      ]);
      setDetail({ ...det, ...liveLibraryEntry, description: det.description || liveLibraryEntry.description });
      setSuggestions(sugs);

      // Merge chapters from any merged source IDs
      let combined = primaryChs;
      if (liveLibraryEntry.mergedSourceIds?.length) {
        for (const secId of liveLibraryEntry.mergedSourceIds) {
          const secEntry = library.find((m) => m.id === secId);
          if (secEntry) {
            const secChs = await fetchMangaChapters(secEntry);
            combined = mergeChaptersInterleaved(combined, secChs);
          }
        }
      }
      setChapters(combined);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manga.id, liveLibraryEntry.mergedSourceIds?.length]);

  const displayedChapters = useMemo(() => {
    const filtered = chapters.filter((ch) => {
      const st = chapterStates[ch.id];
      if (chapterFilter === 'unread' && st?.read) return false;
      if (chapterFilter === 'bookmarked' && !st?.bookmark) return false;
      if (chapterFilter === 'downloaded' && !downloadedChapterIds.has(ch.id)) return false;
      return true;
    });
    return sortChapters(filtered, sortOrder);
  }, [chapters, chapterStates, chapterFilter, downloadedChapterIds, sortOrder]);

  const resumeTarget = useMemo(() => {
    const asc = sortChapters(chapters, 'asc');
    return asc.find((ch) => !chapterStates[ch.id]?.read) || asc[asc.length - 1] || null;
  }, [chapters, chapterStates]);

  const mangaTrackers = useMemo(
    () => trackers.filter((t) => t.mangaId === manga.id),
    [manga.id, trackers],
  );

  const handleSearchTracker = async () => {
    setSearchingTracker(true);
    try {
      if (trackerService === 'anilist') {
        const res = await searchAniListTrackers(trackerQuery);
        setTrackerSearchResults(res);
      } else {
        setTrackerSearchResults([
          {
            remoteId: `${trackerService}_${Date.now()}`,
            title: trackerQuery || detail.title,
            chapters: chapters.length,
            averageScore: 8,
          },
        ]);
      }
    } finally {
      setSearchingTracker(false);
    }
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Panorama Header */}
      <div
        className="relative rounded-3xl overflow-hidden border"
        style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface)' }}
      >
        <div className="relative h-48 sm:h-60 w-full overflow-hidden">
          <MangaCover src={detail.coverUrl} alt={detail.title} className="w-full h-full scale-105 blur-[2px] opacity-55" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/30" />

          <button
            type="button"
            onClick={onBack}
            className="absolute top-4 left-4 h-11 px-3.5 rounded-xl bg-black/55 text-white backdrop-blur-md inline-flex items-center gap-2 text-xs font-semibold"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali</span>
          </button>

          <button
            type="button"
            onClick={() => void loadData()}
            title="Muat ulang bab"
            className="absolute top-4 right-4 w-11 h-11 rounded-xl bg-black/55 text-white backdrop-blur-md inline-flex items-center justify-center"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="relative px-5 pb-6 -mt-20 sm:-mt-24 flex flex-col sm:flex-row gap-5">
          <div className="w-32 sm:w-40 aspect-[3/4] rounded-2xl overflow-hidden shadow-2xl border border-white/15 shrink-0">
            <MangaCover src={detail.coverUrl} alt={detail.title} className="w-full h-full" />
          </div>

          <div className="flex-1 pt-2 sm:pt-14 space-y-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                {detail.title}
              </h1>
              <div
                className="mt-1.5 flex flex-wrap items-center gap-2 text-xs sm:text-sm"
                style={{ color: 'var(--k-text-muted)' }}
              >
                <span>{detail.author}</span>
                <span aria-hidden="true">·</span>
                <span>{formatTypeLabel(detail.format)}</span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{detail.status}</span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleLibraryManga(detail)}
                className="h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2"
                style={{
                  backgroundColor: inLibrary ? 'var(--k-accent)' : 'var(--k-surface-alt)',
                  color: inLibrary ? 'var(--k-accent-fg)' : 'var(--k-text)',
                }}
              >
                <Heart className={`w-4 h-4 ${inLibrary ? 'fill-current' : ''}`} />
                <span>{inLibrary ? 'Tersimpan' : 'Simpan'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowTrackerModal(true)}
                className="h-11 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
              >
                <Sliders className="w-4 h-4" />
                <span>Pelacak ({mangaTrackers.length})</span>
              </button>

              <select
                value={liveLibraryEntry.readerModeOverride || 'default'}
                onChange={(e) =>
                  void setMangaReaderOverride(detail.id, e.target.value as ReaderMode | 'default')
                }
                className="h-11 px-3 rounded-xl border text-xs font-semibold"
                style={{
                  borderColor: 'var(--k-border)',
                  backgroundColor: 'var(--k-surface-alt)',
                  color: 'var(--k-text)',
                }}
              >
                <option value="default">Mode Baca: Default</option>
                <option value="long_strip">Mode: Webtoon (Long Strip)</option>
                <option value="long_strip_gaps">Mode: Strip Berjarak</option>
                <option value="rtl">Mode: Manga (Kanan ke Kiri)</option>
                <option value="ltr">Mode: Komik (Kiri ke Kanan)</option>
                <option value="vertical_paged">Mode: Halaman Vertikal</option>
              </select>
            </div>

            <p className="text-sm leading-relaxed max-w-3xl" style={{ color: 'var(--k-text-muted)' }}>
              {detail.description}
            </p>

            {detail.genres.length > 0 && (
              <div className="text-xs" style={{ color: 'var(--k-text-muted)' }}>
                Genre: {detail.genres.join(' · ')}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Chapters Section */}
      <section
        className="rounded-2xl border overflow-hidden"
        style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
      >
        <div
          className="p-4 border-b flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--k-border)' }}
        >
          <h2 className="text-base font-bold">
            Daftar Bab (<span className="font-mono-num">{displayedChapters.length}</span>)
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex p-1 rounded-xl border"
              style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
            >
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'unread', label: 'Belum Dibaca' },
                  { id: 'bookmarked', label: 'Bookmark' },
                  { id: 'downloaded', label: 'Terunduh' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setChapterFilter(f.id)}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold"
                  style={{
                    backgroundColor: chapterFilter === f.id ? 'var(--k-surface)' : 'transparent',
                    color: chapterFilter === f.id ? 'var(--k-text)' : 'var(--k-text-muted)',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSortOrder((o) => (o === 'desc' ? 'asc' : 'desc'))}
              className="h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5"
              style={{ borderColor: 'var(--k-border)' }}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>{sortOrder === 'desc' ? 'Terbaru' : 'Terlama'}</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--k-text-muted)' }}>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Memuat daftar chapter...</span>
          </div>
        ) : displayedChapters.length === 0 ? (
          <div className="p-8 text-center space-y-3 text-sm" style={{ color: 'var(--k-text-muted)' }}>
            <p>
              {chapters.length === 0
                ? 'Daftar chapter belum tersedia dari server utama saat ini.'
                : 'Tidak ada chapter yang sesuai filter.'}
            </p>
            {chapters.length === 0 && (
              <button
                type="button"
                onClick={() => void loadData()}
                className="h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Muat Ulang Daftar Chapter</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--k-border)' }}>
            {displayedChapters.map((ch) => {
              const st = chapterStates[ch.id];
              const isRead = Boolean(st?.read);
              const isBookmarked = Boolean(st?.bookmark);
              const isDownloaded = downloadedChapterIds.has(ch.id);

              return (
                <div
                  key={ch.id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--k-border)', opacity: isRead ? 0.62 : 1 }}
                >
                  <button
                    type="button"
                    onClick={() => onReadChapter(detail, ch, sortChapters(chapters, 'asc'))}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="text-sm font-semibold truncate flex items-center gap-2">
                      {isBookmarked && (
                        <Bookmark className="w-3.5 h-3.5 shrink-0 fill-current" style={{ color: 'var(--k-accent)' }} />
                      )}
                      <span>
                        Chapter <span className="font-mono-num">{ch.chapterNumber}</span>
                        {ch.title ? ` — ${ch.title}` : ''}
                      </span>
                    </div>
                    <div className="text-xs mt-0.5 truncate" style={{ color: 'var(--k-text-muted)' }}>
                      {ch.publishedAt.slice(0, 10)} · Bahasa Indonesia
                      {st?.lastPageRead ? ` · Hal ${st.lastPageRead + 1}` : ''}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void toggleChapterBookmark(detail, ch)}
                      title="Bookmark bab"
                      className="w-9 h-9 rounded-lg border inline-flex items-center justify-center"
                      style={{
                        borderColor: 'var(--k-border)',
                        color: isBookmarked ? 'var(--k-accent)' : 'var(--k-text-muted)',
                      }}
                    >
                      <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => void toggleChapterRead(detail, ch, !isRead)}
                      title={isRead ? 'Tandai belum dibaca' : 'Tandai sudah dibaca'}
                      className="w-9 h-9 rounded-lg border inline-flex items-center justify-center"
                      style={{
                        borderColor: 'var(--k-border)',
                        color: isRead ? 'var(--k-accent)' : 'var(--k-text-muted)',
                      }}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        isDownloaded
                          ? void removeDownloadedChapter(ch.id)
                          : void downloadChapter(detail, ch)
                      }
                      title={isDownloaded ? 'Hapus unduhan offline' : 'Unduh untuk offline'}
                      className="w-9 h-9 rounded-lg border inline-flex items-center justify-center"
                      style={{
                        borderColor: 'var(--k-border)',
                        backgroundColor: isDownloaded ? 'var(--k-accent-soft)' : 'transparent',
                        color: isDownloaded ? 'var(--k-accent)' : 'var(--k-text-muted)',
                      }}
                    >
                      {isDownloaded ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Komikku Automatic Suggestions & Related Titles */}
      {suggestions.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-bold">Rekomendasi & Judul Serupa (Otomatis)</h2>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {suggestions.map((sug) => (
              <button
                key={sug.id}
                type="button"
                onClick={() => onOpenManga(sug)}
                className="w-32 shrink-0 text-left rounded-xl border overflow-hidden"
                style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
              >
                <div className="aspect-[3/4] w-full">
                  <MangaCover src={sug.coverUrl} alt={sug.title} className="w-full h-full" />
                </div>
                <div className="p-2 text-xs font-semibold line-clamp-2">{sug.title}</div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Dockable Read / Resume FAB (Left or Right per Komikku preference!) */}
      {resumeTarget && (
        <button
          type="button"
          onClick={() => onReadChapter(detail, resumeTarget, sortChapters(chapters, 'asc'))}
          className={`fixed bottom-20 md:bottom-6 z-30 h-12 px-5 rounded-2xl shadow-xl font-semibold text-sm inline-flex items-center gap-2 transition-transform active:scale-[0.97] ${
            preferences.dockSide === 'left' ? 'left-4 md:left-8' : 'right-4 md:right-8'
          }`}
          style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
        >
          <BookOpen className="w-4 h-4" />
          <span>Baca Ch. {resumeTarget.chapterNumber}</span>
        </button>
      )}

      {/* 2-Way Tracker Modal */}
      {showTrackerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowTrackerModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border p-5 space-y-4 max-h-[85vh] overflow-y-auto"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Pelacakan 2-Arah (AniList / MAL / Kitsu)</h3>
              <button type="button" onClick={() => setShowTrackerModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {mangaTrackers.length > 0 && (
              <div className="space-y-2">
                {mangaTrackers.map((tr) => (
                  <div
                    key={tr.id}
                    className="p-3 rounded-xl border space-y-2"
                    style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold uppercase">
                        {tr.serviceId} — {tr.remoteTitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => void removeTracker(tr.id)}
                        className="text-rose-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={tr.status}
                        onChange={(e) =>
                          void upsertTracker({
                            ...tr,
                            status: e.target.value as TrackerStatus,
                          })
                        }
                        className="h-9 px-2 rounded-lg border text-xs"
                        style={{
                          backgroundColor: 'var(--k-surface)',
                          borderColor: 'var(--k-border)',
                          color: 'var(--k-text)',
                        }}
                      >
                        <option value="reading">Reading</option>
                        <option value="completed">Completed</option>
                        <option value="on_hold">On Hold</option>
                        <option value="dropped">Dropped</option>
                        <option value="plan_to_read">Plan to Read</option>
                      </select>

                      <input
                        type="number"
                        min={0}
                        value={tr.lastChapterRead}
                        onChange={(e) =>
                          void upsertTracker({
                            ...tr,
                            lastChapterRead: Number(e.target.value || 0),
                          })
                        }
                        className="h-9 px-2 rounded-lg border text-xs font-mono-num"
                        style={{
                          backgroundColor: 'var(--k-surface)',
                          borderColor: 'var(--k-border)',
                          color: 'var(--k-text)',
                        }}
                      />

                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={tr.score}
                        onChange={(e) =>
                          void upsertTracker({
                            ...tr,
                            score: Math.min(10, Math.max(0, Number(e.target.value || 0))),
                          })
                        }
                        placeholder="Skor 0-10"
                        className="h-9 px-2 rounded-lg border text-xs font-mono-num"
                        style={{
                          backgroundColor: 'var(--k-surface)',
                          borderColor: 'var(--k-border)',
                          color: 'var(--k-text)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <select
                value={trackerService}
                onChange={(e) => setTrackerService(e.target.value as TrackerServiceId)}
                className="h-10 px-2.5 rounded-xl border text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              >
                <option value="anilist">AniList</option>
                <option value="myanimelist">MyAnimeList</option>
                <option value="kitsu">Kitsu</option>
                <option value="mangaupdates">MangaUpdates</option>
              </select>
              <input
                type="text"
                value={trackerQuery}
                onChange={(e) => setTrackerQuery(e.target.value)}
                className="flex-1 h-10 px-3 rounded-xl border text-xs"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              />
              <button
                type="button"
                onClick={() => void handleSearchTracker()}
                className="h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1"
                style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
              >
                <Search className="w-3.5 h-3.5" />
                <span>{searchingTracker ? '...' : 'Cari'}</span>
              </button>
            </div>

            <div className="space-y-2">
              {trackerSearchResults.map((res) => (
                <div
                  key={res.remoteId}
                  className="p-2.5 rounded-xl border flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{res.title}</div>
                    <div className="text-[11px]" style={{ color: 'var(--k-text-muted)' }}>
                      {res.chapters || '?'} ch · Skor {res.averageScore}/10
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void upsertTracker({
                        mangaId: detail.id,
                        serviceId: trackerService,
                        remoteId: res.remoteId,
                        remoteTitle: res.title,
                        status: 'reading',
                        lastChapterRead: 0,
                        totalChapters: res.chapters || chapters.length,
                        score: res.averageScore || 0,
                      })
                    }
                    className="h-8 px-3 rounded-lg text-xs font-semibold shrink-0"
                    style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
                  >
                    Tautkan
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
