import React, { useEffect, useMemo, useState } from 'react';
import { Heart, Loader2, RefreshCw, Search } from 'lucide-react';
import type { MangaEntry, MangaFormat } from '../domain/models';
import { formatTypeLabel } from '../domain/interactors';
import { useKomikku } from '../data/KomikkuStore';
import { browseSource, INDONESIAN_GENRES } from '../source-api/SourceRegistry';
import { MangaCover } from '../presentation-core/MangaCover';

interface BrowseScreenProps {
  onOpenManga: (manga: MangaEntry) => void;
}

export const BrowseScreen: React.FC<BrowseScreenProps> = ({ onOpenManga }) => {
  const { library, preferences, toggleLibraryManga } = useKomikku();

  const [query, setQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<MangaFormat | 'all'>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('all');
  const [results, setResults] = useState<MangaEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const libraryIds = useMemo(() => new Set(library.map((m) => m.id)), [library]);

  const runSearch = async (
    q = query,
    fmt = formatFilter,
    genre = selectedGenre,
  ) => {
    setLoading(true);
    try {
      const res = await browseSource({
        sourceId: 'komikindo_id',
        mode: q.trim() ? 'search' : 'popular',
        query: q.trim(),
        format: fmt,
        genre: genre === 'all' ? '' : genre,
        nsfw: preferences.nsfwEnabled,
      });
      setResults(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void runSearch(query, formatFilter, selectedGenre);
    }, query.trim() ? 240 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formatFilter, selectedGenre, preferences.nsfwEnabled]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Jelajah</h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
          Cari Manhwa, Manga & Manhua Bahasa Indonesia
        </p>
      </div>

      {/* Search Form & Format Switch */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query, formatFilter, selectedGenre);
          }}
          className="flex-1 flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari judul manhwa, manga, atau manhua..."
              className="w-full h-11 pl-10 pr-3 rounded-xl border text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--k-surface)',
                borderColor: 'var(--k-border)',
                color: 'var(--k-text)',
              }}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="h-11 px-5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
            style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
          >
            {loading ? 'Mencari...' : 'Cari'}
          </button>
        </form>

        <div
          className="inline-flex items-center gap-1 p-1 rounded-xl border self-start overflow-x-auto max-w-full"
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

      {/* Genre Selector */}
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

      {/* Results */}
      {loading ? (
        <div
          className="py-16 flex items-center justify-center gap-2 text-sm"
          style={{ color: 'var(--k-text-muted)' }}
        >
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>Mencari komik...</span>
        </div>
      ) : results.length === 0 ? (
        <div
          className="rounded-2xl border p-10 text-center space-y-3"
          style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
        >
          <p className="text-base font-semibold">Tidak ada hasil yang ditemukan</p>
          <p className="text-sm" style={{ color: 'var(--k-text-muted)' }}>
            Coba kata kunci lain atau pilih format dan genre yang berbeda.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setFormatFilter('all');
              setSelectedGenre('all');
              void runSearch('', 'all', 'all');
            }}
            className="h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2"
            style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reset Pencarian</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
          {results.map((manga) => {
            const inLib = libraryIds.has(manga.id);
            return (
              <div
                key={manga.id}
                className="group flex flex-col rounded-2xl border overflow-hidden transition-transform active:scale-[0.98]"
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
                  <div className="absolute inset-x-2.5 bottom-2 text-white">
                    <h2 className="text-xs sm:text-sm font-semibold line-clamp-2 leading-snug">
                      {manga.title}
                    </h2>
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
                    aria-label={inLib ? 'Hapus dari Tersimpan' : 'Simpan'}
                    className="w-9 h-9 -my-1 -mr-1 rounded-xl inline-flex items-center justify-center shrink-0"
                    style={{ color: inLib ? 'var(--k-accent)' : 'var(--k-text-muted)' }}
                  >
                    <Heart className={`w-4 h-4 ${inLib ? 'fill-current' : ''}`} />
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
