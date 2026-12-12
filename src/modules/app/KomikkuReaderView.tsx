import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize,
  MessageSquare,
  Minimize,
  Settings,
  SlidersHorizontal,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ChapterItem,
  MangaEntry,
  ReaderBg,
  ReaderMode,
  ReaderPage,
  ScaleType,
} from '../domain/models';
import { useKomikku } from '../data/KomikkuStore';
import { fetchChapterPages } from '../source-api/SourceRegistry';

const LazyChapterCommentsDrawer = lazy(() =>
  import('./ChapterCommentsDrawer').then((m) => ({ default: m.ChapterCommentsDrawer })),
);

interface KomikkuReaderViewProps {
  manga: MangaEntry;
  chapter: ChapterItem;
  allChapters: ChapterItem[];
  onClose: () => void;
  onChangeChapter: (nextChapter: ChapterItem) => void;
}

export const KomikkuReaderView: React.FC<KomikkuReaderViewProps> = ({
  manga,
  chapter,
  allChapters,
  onClose,
  onChangeChapter,
}) => {
  const {
    preferences,
    readerFilters,
    chapterStates,
    dynamicAccentHex,
    updatePreferences,
    updateReaderFilters,
    setMangaReaderOverride,
    markChapterProgress,
    toggleChapterBookmark,
  } = useKomikku();

  const [pages, setPages] = useState<ReaderPage[]>([]);
  const [fromOfflineCache, setFromOfflineCache] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const [showHud, setShowHud] = useState(true);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [showCommentsDrawer, setShowCommentsDrawer] = useState(false);
  const [commentCountHint, setCommentCountHint] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollStripRef = useRef<HTMLDivElement | null>(null);

  const activeMode: ReaderMode =
    manga.readerModeOverride && manga.readerModeOverride !== 'default'
      ? manga.readerModeOverride
      : preferences.defaultReaderMode;

  const isStripMode = activeMode === 'long_strip' || activeMode === 'long_strip_gaps';
  const isBookmarked = Boolean(chapterStates[chapter.id]?.bookmark);

  // Load chapter pages (checks IndexedDB offline -> Local -> MangaDex At-Home)
  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    setCommentCountHint(null);

    void fetchChapterPages(chapter, preferences.dataSaver)
      .then((res) => {
        if (!active) return;
        setPages(res.pages);
        setFromOfflineCache(res.fromOfflineCache);
        const savedPage = chapterStates[chapter.id]?.lastPageRead || 0;
        const safeStart = Math.min(Math.max(0, savedPage), Math.max(0, res.pages.length - 1));
        setCurrentPage(safeStart);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat halaman chapter.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter.id]);

  // Persist reading progress cleanly
  useEffect(() => {
    if (loading || pages.length === 0) return;
    const timer = setTimeout(() => {
      void markChapterProgress({
        manga,
        chapter,
        lastPageRead: currentPage,
        totalPages: pages.length,
        markRead: currentPage >= pages.length - 1,
      });
    }, 650);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, pages.length, chapter.id, loading]);

  const chapterIndex = useMemo(
    () => allChapters.findIndex((c) => c.id === chapter.id),
    [allChapters, chapter.id],
  );
  const prevChapter = chapterIndex > 0 ? allChapters[chapterIndex - 1] : null;
  const nextChapter =
    chapterIndex >= 0 && chapterIndex < allChapters.length - 1 ? allChapters[chapterIndex + 1] : null;

  const goNextPage = useCallback(() => {
    if (currentPage < pages.length - 1) {
      setCurrentPage((p) => p + 1);
    } else if (nextChapter) {
      onChangeChapter(nextChapter);
    }
  }, [currentPage, nextChapter, onChangeChapter, pages.length]);

  const goPrevPage = useCallback(() => {
    if (currentPage > 0) {
      setCurrentPage((p) => p - 1);
    } else if (prevChapter) {
      onChangeChapter(prevChapter);
    }
  }, [currentPage, onChangeChapter, prevChapter]);

  // Keyboard navigation (disabled while typing inside comment inputs)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      const isTyping =
        targetTag === 'INPUT' ||
        targetTag === 'TEXTAREA' ||
        targetTag === 'SELECT' ||
        Boolean((e.target as HTMLElement | null)?.isContentEditable);

      if (e.key === 'Escape') {
        if (showCommentsDrawer) setShowCommentsDrawer(false);
        else if (showSettingsDrawer) setShowSettingsDrawer(false);
        else onClose();
        return;
      }

      if (isTyping || showCommentsDrawer) return;

      if (e.key === 'ArrowRight') {
        if (activeMode === 'rtl') goPrevPage();
        else if (!isStripMode) goNextPage();
      } else if (e.key === 'ArrowLeft') {
        if (activeMode === 'rtl') goNextPage();
        else if (!isStripMode) goPrevPage();
      } else if (e.key === ' ' && !isStripMode) {
        e.preventDefault();
        goNextPage();
      } else if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeMode, goNextPage, goPrevPage, isStripMode, onClose, showCommentsDrawer, showSettingsDrawer]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // ignore fullscreen restrictions inside sandbox iframe
    }
  };

  // Track visible page while scrolling in Long Strip mode
  const handleStripScroll = () => {
    const el = scrollStripRef.current;
    if (!el || pages.length === 0) return;
    const ratio = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
    const estPage = Math.min(pages.length - 1, Math.max(0, Math.round(ratio * (pages.length - 1))));
    if (estPage !== currentPage) setCurrentPage(estPage);
  };

  const bgStyle: Record<ReaderBg, string> = {
    black: '#000000',
    gray: '#1f232b',
    white: '#f8fafc',
    dynamic: dynamicAccentHex ? `${dynamicAccentHex}22` : '#0b0e14',
  };

  const filterCss = `brightness(${readerFilters.brightness}%) contrast(${readerFilters.contrast}%) sepia(${readerFilters.sepia}%) ${
    readerFilters.grayscale ? 'grayscale(100%)' : ''
  } ${readerFilters.invert ? 'invert(100%)' : ''}`.trim();

  const imageScaleClass: Record<ScaleType, string> = {
    fit_width: 'w-full max-w-3xl h-auto object-contain mx-auto',
    fit_height: 'h-[calc(100dvh-16px)] w-auto max-w-full object-contain mx-auto',
    fit_screen: 'max-w-full max-h-[calc(100dvh-16px)] object-contain mx-auto',
    original: 'w-auto max-w-none mx-auto',
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex flex-col select-none"
      style={{ backgroundColor: bgStyle[preferences.readerBg], color: '#f8fafc' }}
    >
      {/* Custom Color Tint Overlay */}
      {readerFilters.customTintAlpha > 0 && (
        <div
          className="pointer-events-none fixed inset-0 z-10"
          style={{
            backgroundColor: readerFilters.customTintColor,
            opacity: readerFilters.customTintAlpha,
            mixBlendMode: 'multiply',
          }}
        />
      )}

      {/* Top Reader HUD */}
      {showHud && (
        <header className="fixed top-0 inset-x-0 z-30 h-14 px-3 sm:px-5 bg-black/80 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl hover:bg-white/10 inline-flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{manga.title}</div>
              <div className="text-[11px] text-white/70 truncate flex items-center gap-1.5">
                <span>
                  Ch. {chapter.chapterNumber}
                  {chapter.title ? ` — ${chapter.title}` : ''}
                </span>
                {fromOfflineCache && (
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <WifiOff className="w-3 h-3" /> Offline
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowSettingsDrawer(false);
                setShowCommentsDrawer((v) => !v);
              }}
              title="Diskusi & Komentar Bab"
              className="h-10 px-2.5 rounded-xl hover:bg-white/10 inline-flex items-center gap-1.5 text-xs font-semibold"
              style={{ color: showCommentsDrawer ? 'var(--k-accent)' : '#ffffff' }}
            >
              <MessageSquare className="w-4 h-4" />
              {commentCountHint !== null && commentCountHint > 0 && (
                <span className="font-mono-num text-[11px]">{commentCountHint}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => void toggleChapterBookmark(manga, chapter)}
              title="Bookmark bab ini"
              className="w-10 h-10 rounded-xl hover:bg-white/10 inline-flex items-center justify-center"
              style={{ color: isBookmarked ? 'var(--k-accent)' : '#ffffff' }}
            >
              <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              title="Layar Penuh (F)"
              className="w-10 h-10 rounded-xl hover:bg-white/10 inline-flex items-center justify-center"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setShowSettingsDrawer((v) => !v)}
              title="Pengaturan Pembaca"
              className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/20 inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <Settings className="w-4 h-4" />
              <span className="hidden sm:inline">Pengaturan</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Reader Viewport */}
      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-white/80">
          <Loader2 className="w-7 h-7 animate-spin" />
          <span>Memuat halaman chapter...</span>
        </div>
      ) : errorMsg ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-rose-400">{errorMsg}</p>
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl bg-white/15 text-xs font-semibold"
          >
            Kembali ke Detail
          </button>
        </div>
      ) : isStripMode ? (
        /* LONG STRIP / WEBTOON MODE */
        <div
          ref={scrollStripRef}
          onScroll={handleStripScroll}
          onClick={() => setShowHud((v) => !v)}
          className={`flex-1 overflow-y-auto pt-14 pb-20 ${
            preferences.disableWebtoonZoom ? 'touch-pan-y' : ''
          }`}
          style={{ filter: filterCss }}
        >
          <div
            className="flex flex-col items-center mx-auto"
            style={{
              gap: activeMode === 'long_strip_gaps' ? `${preferences.longStripGapPx}px` : '0px',
            }}
          >
            {pages.map((page) => (
              <div
                key={page.index}
                className={`w-full flex justify-center overflow-hidden ${
                  preferences.splitTallPages ? 'max-w-3xl' : ''
                }`}
              >
                <img
                  src={page.url}
                  alt={`Halaman ${page.index + 1}`}
                  referrerPolicy="no-referrer"
                  className={`${imageScaleClass[preferences.defaultScaleType]} ${
                    preferences.cropBorders ? 'scale-[1.05]' : ''
                  }`}
                />
              </div>
            ))}
          </div>

          <div className="max-w-md mx-auto mt-8 mb-3 px-4">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowSettingsDrawer(false);
                setShowCommentsDrawer(true);
              }}
              className="w-full h-11 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              <MessageSquare className="w-4 h-4 text-purple-400" />
              <span>
                Diskusi Bab Ini
                {commentCountHint !== null ? ` (${commentCountHint} komentar)` : ''}
              </span>
            </button>
          </div>

          <div className="max-w-md mx-auto mb-8 px-4 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={!prevChapter}
              onClick={(e) => {
                e.stopPropagation();
                if (prevChapter) onChangeChapter(prevChapter);
              }}
              className="flex-1 h-11 rounded-xl bg-white/10 disabled:opacity-30 text-xs font-semibold"
            >
              Bab Sebelumnya
            </button>
            <button
              type="button"
              disabled={!nextChapter}
              onClick={(e) => {
                e.stopPropagation();
                if (nextChapter) onChangeChapter(nextChapter);
              }}
              className="flex-1 h-11 rounded-xl text-xs font-semibold disabled:opacity-30"
              style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
            >
              Bab Berikutnya
            </button>
          </div>
        </div>
      ) : (
        /* PAGED MODES (RTL Manga, LTR Comic, Vertical Paged) */
        <div className="flex-1 relative flex items-center justify-center overflow-hidden pt-12 pb-16">
          <div className="w-full h-full flex items-center justify-center overflow-auto" style={{ filter: filterCss }}>
            {pages[currentPage] && (
              <img
                src={pages[currentPage].url}
                alt={`Halaman ${currentPage + 1}`}
                referrerPolicy="no-referrer"
                className={`${imageScaleClass[preferences.defaultScaleType]} ${
                  preferences.cropBorders ? 'scale-[1.06]' : ''
                } transition-transform duration-150`}
              />
            )}
          </div>

          {/* Interactive Tap Zones */}
          <button
            type="button"
            aria-label="Zona Kiri"
            onClick={() => (activeMode === 'rtl' ? goNextPage() : goPrevPage())}
            className="absolute inset-y-14 left-0 w-1/3 z-20 cursor-pointer bg-transparent"
          />
          <button
            type="button"
            aria-label="Zona Tengah (Toggle Menu)"
            onClick={() => setShowHud((v) => !v)}
            className="absolute inset-y-14 left-1/3 w-1/3 z-20 cursor-pointer bg-transparent"
          />
          <button
            type="button"
            aria-label="Zona Kanan"
            onClick={() => (activeMode === 'rtl' ? goPrevPage() : goNextPage())}
            className="absolute inset-y-14 right-0 w-1/3 z-20 cursor-pointer bg-transparent"
          />
        </div>
      )}

      {/* Bottom Scrubber & Chapter Navigation HUD */}
      {showHud && pages.length > 0 && (
        <footer className="fixed bottom-0 inset-x-0 z-30 px-4 py-2.5 bg-black/80 backdrop-blur-md border-t border-white/10">
          <div className="max-w-3xl mx-auto flex items-center gap-3">
            <button
              type="button"
              disabled={!prevChapter}
              onClick={() => prevChapter && onChangeChapter(prevChapter)}
              title="Bab Sebelumnya"
              className="w-10 h-10 rounded-xl bg-white/10 disabled:opacity-30 inline-flex items-center justify-center shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <span className="font-mono-num text-xs font-semibold w-14 text-center shrink-0">
              {currentPage + 1} / {pages.length}
            </span>

            <input
              type="range"
              min={0}
              max={Math.max(0, pages.length - 1)}
              value={currentPage}
              onChange={(e) => {
                const idx = Number(e.target.value);
                setCurrentPage(idx);
                if (isStripMode && scrollStripRef.current) {
                  const el = scrollStripRef.current;
                  const ratio = idx / Math.max(1, pages.length - 1);
                  el.scrollTo({ top: ratio * (el.scrollHeight - el.clientHeight), behavior: 'smooth' });
                }
              }}
              className="flex-1 accent-sky-400"
            />

            <button
              type="button"
              disabled={!nextChapter}
              onClick={() => nextChapter && onChangeChapter(nextChapter)}
              title="Bab Berikutnya"
              className="w-10 h-10 rounded-xl bg-white/10 disabled:opacity-30 inline-flex items-center justify-center shrink-0"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </footer>
      )}

      {/* Reader Settings & Color Filter Drawer */}
      {showSettingsDrawer && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs flex justify-end"
          onClick={() => setShowSettingsDrawer(false)}
        >
          <aside
            className="w-full max-w-sm h-full overflow-y-auto bg-zinc-950 text-white border-l border-white/10 p-5 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4" />
                <h2 className="text-base font-bold">Pengaturan Pembaca</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsDrawer(false)}
                className="w-9 h-9 rounded-lg hover:bg-white/10 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-white/70 block">
                Mode Baca (Khusus Seri Ini)
              </label>
              <select
                value={manga.readerModeOverride || 'default'}
                onChange={(e) =>
                  void setMangaReaderOverride(manga.id, e.target.value as ReaderMode | 'default')
                }
                className="w-full h-10 px-3 rounded-xl bg-zinc-900 border border-white/15 text-xs font-semibold"
              >
                <option value="default">Ikuti Default ({preferences.defaultReaderMode})</option>
                <option value="long_strip">Long Strip (Webtoon / Manhwa)</option>
                <option value="long_strip_gaps">Long Strip dengan Jarak</option>
                <option value="rtl">Halaman Kanan ke Kiri (Manga)</option>
                <option value="ltr">Halaman Kiri ke Kanan (Komik)</option>
                <option value="vertical_paged">Halaman Vertikal</option>
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-white/70 block">Skala Tampilan</label>
              <select
                value={preferences.defaultScaleType}
                onChange={(e) =>
                  void updatePreferences({ defaultScaleType: e.target.value as ScaleType })
                }
                className="w-full h-10 px-3 rounded-xl bg-zinc-900 border border-white/15 text-xs font-semibold"
              >
                <option value="fit_width">Sesuaikan Lebar</option>
                <option value="fit_height">Sesuaikan Tinggi</option>
                <option value="fit_screen">Sesuaikan Layar</option>
                <option value="original">Ukuran Asli</option>
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-white/70 block">Warna Latar Pembaca</label>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: 'black', label: 'Hitam' },
                    { id: 'gray', label: 'Abu' },
                    { id: 'white', label: 'Putih' },
                    { id: 'dynamic', label: 'Sampul' },
                  ] as const
                ).map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => void updatePreferences({ readerBg: bg.id })}
                    className={`h-9 rounded-lg border text-xs font-semibold ${
                      preferences.readerBg === bg.id
                        ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                        : 'border-white/15 bg-zinc-900 text-white/75'
                    }`}
                  >
                    {bg.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Crop Borders (Pangkas Margin)</span>
                <input
                  type="checkbox"
                  checked={preferences.cropBorders}
                  onChange={(e) => void updatePreferences({ cropBorders: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Split Tall Pages (Panel Tinggi)</span>
                <input
                  type="checkbox"
                  checked={preferences.splitTallPages}
                  onChange={(e) => void updatePreferences({ splitTallPages: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Kunci Zoom Webtoon</span>
                <input
                  type="checkbox"
                  checked={preferences.disableWebtoonZoom}
                  onChange={(e) => void updatePreferences({ disableWebtoonZoom: e.target.checked })}
                />
              </label>
              {activeMode === 'long_strip_gaps' && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs text-white/70">
                    <span>Jarak Antar Panel</span>
                    <span className="font-mono-num">{preferences.longStripGapPx}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={preferences.longStripGapPx}
                    onChange={(e) =>
                      void updatePreferences({ longStripGapPx: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </label>
              )}
            </div>

            {/* Color Filter Controls */}
            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="text-xs font-bold text-white/85">Filter Warna & Kenyamanan Mata</div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-white/70">
                  <span>Kecerahan</span>
                  <span className="font-mono-num">{readerFilters.brightness}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={140}
                  value={readerFilters.brightness}
                  onChange={(e) => updateReaderFilters({ brightness: Number(e.target.value) })}
                  className="w-full"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-white/70">
                  <span>Kontras</span>
                  <span className="font-mono-num">{readerFilters.contrast}%</span>
                </div>
                <input
                  type="range"
                  min={70}
                  max={140}
                  value={readerFilters.contrast}
                  onChange={(e) => updateReaderFilters({ contrast: Number(e.target.value) })}
                  className="w-full"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-white/70">
                  <span>Mode Hangat / Sepia</span>
                  <span className="font-mono-num">{readerFilters.sepia}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={readerFilters.sepia}
                  onChange={(e) => updateReaderFilters({ sepia: Number(e.target.value) })}
                  className="w-full"
                />
              </label>

              <div className="flex gap-4">
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={readerFilters.grayscale}
                    onChange={(e) => updateReaderFilters({ grayscale: e.target.checked })}
                  />
                  <span>Grayscale</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={readerFilters.invert}
                    onChange={(e) => updateReaderFilters({ invert: e.target.checked })}
                  />
                  <span>Invert Warna</span>
                </label>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-white/70">
                  <span>Filter Tint Kustom</span>
                  <input
                    type="color"
                    value={readerFilters.customTintColor}
                    onChange={(e) => updateReaderFilters({ customTintColor: e.target.value })}
                    className="w-6 h-5 rounded bg-transparent border-0"
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.45}
                  step={0.05}
                  value={readerFilters.customTintAlpha}
                  onChange={(e) =>
                    updateReaderFilters({ customTintAlpha: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </label>
            </div>
          </aside>
        </div>
      )}

      {/* Lazy-loaded Chapter Comments Drawer */}
      {showCommentsDrawer && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-purple-400" />
            </div>
          }
        >
          <LazyChapterCommentsDrawer
            manga={manga}
            chapter={chapter}
            onClose={() => setShowCommentsDrawer(false)}
            onCountChange={(cnt) => setCommentCountHint(cnt)}
          />
        </Suspense>
      )}
    </div>
  );
};
