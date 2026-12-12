import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, ChevronRight, Heart, Loader2, RefreshCw, Search } from 'lucide-react';
import type { MangaEntry, MangaFormat } from '../domain/models';
import { formatTypeLabel } from '../domain/interactors';
import { useKomikku } from '../data/KomikkuStore';
import { browseSource, INDONESIAN_GENRES } from '../source-api/SourceRegistry';
import { MangaCover } from '../presentation-core/MangaCover';

interface LibraryScreenProps {
  onOpenManga: (manga: MangaEntry) => void;
  onGoBrowse: () => void;
}

export const LibraryScreen: React.FC<LibraryScreenProps> = ({ onOpenManga }) => {
  const {
    library,
    categories,
    preferences,
    topCatalog,
    loadingTopCatalog,
    refreshTopCatalog,
    publicAnnouncement,
    toggleLibraryManga,
  } = useKomikku();

  const [viewMode, setViewMode] = useState<'popular' | 'saved'>('popular');
  const [formatFilter, setFormatFilter] = useState<MangaFormat | 'all'>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [filteredResults, setFilteredResults] = useState<MangaEntry[]>([]);
  const [loadingFiltered, setLoadingFiltered] = useState(false);

  const libraryIds = useMemo(() => new Set(library.map((m) => m.id)), [library]);
  const hiddenCategoryIds = useMemo(
    () => new Set(categories.filter((c) => c.hidden).map((c) => c.id)),
    [categories],
  );

  const isFilteredPopular =
    viewMode === 'popular' &&
    (formatFilter !== 'all' || selectedGenre !== 'all' || searchQuery.trim().length > 0);

  const fetchPopularFiltered = async (
    fmt = formatFilter,
    genre = selectedGenre,
    q = searchQuery,
  ) => {
    setLoadingFiltered(true);
    try {
      const res = await browseSource({
        sourceId: 'komikindo_id',
        mode: q.trim() ? 'search' : 'popular',
        query: q.trim(),
        format: fmt,
        genre: genre === 'all' ? '' : genre,
        nsfw: preferences.nsfwEnabled,
      });
      setFilteredResults(res.items);
    } finally {
      setLoadingFiltered(false);
    }
  };

  useEffect(() => {
    if (!isFilteredPopular) return;
    const timer = setTimeout(() => {
      void fetchPopularFiltered(formatFilter, selectedGenre, searchQuery);
    }, searchQuery.trim() ? 260 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFilteredPopular, formatFilter, selectedGenre, searchQuery, preferences.nsfwEnabled]);

  const savedList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return library.filter((m) => {
      const allHidden =
        m.categoryIds.length > 0 && m.categoryIds.every((cid) => hiddenCategoryIds.has(cid));
      if (allHidden && !preferences.showHiddenCategories) return false;
      if (formatFilter !== 'all' && m.format !== formatFilter) return false;
      if (selectedGenre !== 'all') {
        const gTarget = selectedGenre.replace(/-/g, ' ').toLowerCase();
        const hasGenre = (m.genres || []).some((g) => g.toLowerCase().includes(gTarget));
        if (!hasGenre) return false;
      }
      if (q && !m.title.toLowerCase().includes(q) && !m.author.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [
    library,
    hiddenCategoryIds,
    preferences.showHiddenCategories,
    formatFilter,
    selectedGenre,
    searchQuery,
  ]);

  const renderMangaCard = (manga: MangaEntry, rankBadge?: number) => {
    const saved = libraryIds.has(manga.id);
    return (
      <div
        key={manga.id}
        className="group flex flex-col rounded-2xl overflow-hidden border transition-transform active:scale-[0.98]"
        style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
      >
        <button
          type="button"
          onClick={() => onOpenManga(manga)}
          className="relative aspect-[3/4] w-full overflow-hidden text-left"
        >
          <MangaCover
            src={manga.coverUrl}
            alt={manga.title}
            className="w-full h-full transition-transform duration-200 group-hover:scale-[1.03]"
          />
          <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
          {typeof rankBadge === 'number' && (
            <span
              className="absolute top-2 left-2 font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md shadow"
              style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
            >
              #{rankBadge}
            </span>
          )}
          {manga.unreadCount > 0 && viewMode === 'saved' && (
            <span
              className="absolute top-2 left-2 font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md shadow"
              style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
            >
              {manga.unreadCount}
            </span>
          )}
          <div className="absolute inset-x-2.5 bottom-2 text-white">
            <h3 className="text-xs sm:text-sm font-semibold leading-snug line-clamp-2">
              {manga.title}
            </h3>
          </div>
        </button>

        <div
          className="px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]"
          style={{ color: 'var(--k-text-muted)' }}
        >
          <span className="truncate font-medium">
            {formatTypeLabel(manga.format)}
            {manga.genres && manga.genres.length > 0 ? ` · ${manga.genres[0]}` : ''}
          </span>
          <button
            type="button"
            onClick={() => void toggleLibraryManga(manga)}
            aria-label={saved ? 'Hapus dari Tersimpan' : 'Simpan ke Pustaka'}
            className="w-9 h-9 -my-1 -mr-1 rounded-xl inline-flex items-center justify-center shrink-0"
            style={{ color: saved ? 'var(--k-accent)' : 'var(--k-text-muted)' }}
          >
            <Heart className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
          </button>
        </div>
      </div>
    );
  };

  const popularSections: Array<{
    key: MangaFormat;
    title: string;
    items: MangaEntry[];
  }> = [
    { key: 'manhwa', title: 'Manhwa Populer', items: topCatalog.topManhwa },
    { key: 'manga', title: 'Manga Populer', items: topCatalog.topManga },
    { key: 'manhua', title: 'Manhua Populer', items: topCatalog.topManhua },
  ];

  return (
    <div className="space-y-5">
      {publicAnnouncement && (
        <div
          className="rounded-2xl border px-4 py-2.5 text-xs sm:text-sm font-medium"
          style={{ backgroundColor: 'var(--k-accent-soft)', borderColor: 'var(--k-accent)' }}
        >
          {publicAnnouncement}
        </div>
      )}

      {/* Header & Popular / Tersimpan Switch */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Pustaka</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
            Manhwa, Manga & Manhua Populer Bahasa Indonesia
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 p-1 rounded-xl border self-start"
          style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
        >
          <button
            type="button"
            onClick={() => setViewMode('popular')}
            className="h-9 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            style={{
              backgroundColor: viewMode === 'popular' ? 'var(--k-surface)' : 'transparent',
              color: viewMode === 'popular' ? 'var(--k-text)' : 'var(--k-text-muted)',
            }}
          >
            Populer
          </button>
          <button
            type="button"
            onClick={() => setViewMode('saved')}
            className="h-9 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors inline-flex items-center gap-1.5"
            style={{
              backgroundColor: viewMode === 'saved' ? 'var(--k-surface)' : 'transparent',
              color: viewMode === 'saved' ? 'var(--k-text)' : 'var(--k-text-muted)',
            }}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Tersimpan ({library.length})</span>
          </button>
        </div>
      </div>

      {/* Search & Format Controls */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1 md:max-w-sm">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={viewMode === 'saved' ? 'Cari di koleksi tersimpan...' : 'Cari judul populer...'}
            className="w-full h-11 pl-10 pr-3 rounded-xl border text-sm focus:outline-none"
            style={{
              backgroundColor: 'var(--k-surface)',
              borderColor: 'var(--k-border)',
              color: 'var(--k-text)',
            }}
          />
        </div>

        <div
          className="inline-flex items-center gap-1 p-1 rounded-xl border overflow-x-auto max-w-full"
          style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
        >
          {(['all', 'manhwa', 'manga', 'manhua'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => setFormatFilter(fmt)}
              className="h-9 px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              style={{
                backgroundColor: formatFilter === fmt ? 'var(--k-surface)' : 'transparent',
                color: formatFilter === fmt ? 'var(--k-text)' : 'var(--k-text-muted)',
              }}
            >
              {fmt === 'all' ? 'Semua' : formatTypeLabel(fmt)}
            </button>
          ))}
        </div>
      </div>

      {/* Genre Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {INDONESIAN_GENRES.map((g) => {
          const active = selectedGenre === g.slug;
          return (
            <button
              key={g.slug}
              type="button"
              onClick={() => setSelectedGenre(g.slug)}
              className="h-10 px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              style={{
                backgroundColor: active ? 'var(--k-accent)' : 'var(--k-surface)',
                borderColor: active ? 'var(--k-accent)' : 'var(--k-border)',
                color: active ? 'var(--k-accent-fg)' : 'var(--k-text-muted)',
              }}
            >
              {g.label}
            </button>
          );
        })}
      </div>

      {/* Content */}
      {viewMode === 'saved' ? (
        savedList.length === 0 ? (
          <div
            className="rounded-2xl border p-10 text-center space-y-3"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <p className="text-base font-semibold">Belum ada komik tersimpan</p>
            <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--k-text-muted)' }}>
              Ketuk ikon hati pada manhwa, manga, atau manhua populer untuk menyimpannya di sini.
            </p>
            <button
              type="button"
              onClick={() => {
                setViewMode('popular');
                setFormatFilter('all');
                setSelectedGenre('all');
                setSearchQuery('');
              }}
              className="mt-2 h-11 px-5 rounded-xl text-sm font-semibold whitespace-nowrap"
              style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
            >
              Jelajahi Komik Populer
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
            {savedList.map((m) => renderMangaCard(m))}
          </div>
        )
      ) : isFilteredPopular ? (
        loadingFiltered ? (
          <div
            className="py-16 flex items-center justify-center gap-2 text-sm"
            style={{ color: 'var(--k-text-muted)' }}
          >
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Memuat daftar komik...</span>
          </div>
        ) : filteredResults.length === 0 ? (
          <div
            className="rounded-2xl border p-10 text-center space-y-3"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <p className="text-base font-semibold">Tidak ditemukan judul yang cocok</p>
            <button
              type="button"
              onClick={() => void fetchPopularFiltered(formatFilter, selectedGenre, searchQuery)}
              className="h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2"
              style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
            >
              <RefreshCw className="w-4 h-4" />
              <span>Muat Ulang</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
            {filteredResults.map((m, idx) => renderMangaCard(m, idx + 1))}
          </div>
        )
      ) : loadingTopCatalog &&
        topCatalog.topManhwa.length === 0 &&
        topCatalog.topManga.length === 0 &&
        topCatalog.topManhua.length === 0 ? (
        <div
          className="py-16 flex items-center justify-center gap-2 text-sm"
          style={{ color: 'var(--k-text-muted)' }}
        >
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>Memuat manhwa, manga & manhua populer...</span>
        </div>
      ) : popularSections.every((s) => s.items.length === 0) ? (
        <div
          className="rounded-2xl border p-10 text-center space-y-3"
          style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
        >
          <p className="text-base font-semibold">Katalog sedang disiapkan</p>
          <button
            type="button"
            onClick={() => void refreshTopCatalog()}
            className="h-11 px-5 rounded-xl text-xs font-semibold inline-flex items-center gap-2"
            style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
          >
            <RefreshCw className="w-4 h-4" />
            <span>Muat Ulang Katalog</span>
          </button>
        </div>
      ) : (
        <div className="space-y-7">
          {popularSections.map(
            (section) =>
              section.items.length > 0 && (
                <section key={section.key} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-bold tracking-tight">{section.title}</h2>
                    <button
                      type="button"
                      onClick={() => setFormatFilter(section.key)}
                      className="h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      style={{ color: 'var(--k-accent)' }}
                    >
                      <span>Lihat Semua</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
                    {section.items.slice(0, 10).map((m, idx) => renderMangaCard(m, idx + 1))}
                  </div>
                </section>
              ),
          )}
        </div>
      )}
    </div>
  );
};
