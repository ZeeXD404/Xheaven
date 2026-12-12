import React from 'react';
import {
  Check,
  Cloud,
  HardDrive,
  Lock,
  LogIn,
  LogOut,
  Palette,
  Trash2,
} from 'lucide-react';
import type { AppThemeId, ColorMode, DockSide, ReaderMode, ScaleType } from '../domain/models';
import { useKomikku } from '../data/KomikkuStore';
import { KOMIKKU_THEMES } from '../presentation-core/themes';

interface MoreScreenProps {
  onOpenAdmin?: () => void;
}

export const MoreScreen: React.FC<MoreScreenProps> = ({ onOpenAdmin }) => {
  const {
    user,
    isAdmin,
    cloudSyncing,
    preferences,
    downloadQueue,
    offlineStats,
    loginWithGoogle,
    logout,
    updatePreferences,
    clearAllOfflineDownloads,
  } = useKomikku();

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pengaturan Xheaven</h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
          Akun cloud, tampilan tema, mode baca default, dan penyimpanan offline
        </p>
      </div>

      {/* Owner-only Admin Panel Card */}
      {isAdmin && onOpenAdmin && (
        <section
          className="rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
          style={{ backgroundColor: 'var(--k-accent-soft)', borderColor: 'var(--k-accent)' }}
        >
          <div className="flex items-center gap-3.5">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
            >
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">Panel Admin Xheaven</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
                Audit login & IP, pengaturan API, multi-feed, ekstensi, CBZ lokal, kategori, & cadangan JSON.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="h-11 px-4 rounded-xl text-xs font-semibold shrink-0 whitespace-nowrap"
            style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
          >
            Buka Panel Admin
          </button>
        </section>
      )}

      {/* Cloud Account Card */}
      <section
        className="rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
      >
        <div className="flex items-center gap-3.5">
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--k-accent-soft)', color: 'var(--k-accent)' }}
          >
            <Cloud className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold">
              {user ? user.displayName || 'Akun Xheaven Terhubung' : 'Sinkronisasi Cloud'}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
              {user
                ? `${user.email} · ${cloudSyncing ? 'Menyinkronkan...' : 'Simpanan & Riwayat tersinkron otomatis'}`
                : 'Masuk dengan Google atau Email untuk menyinkronkan koleksi & riwayat baca.'}
            </p>
          </div>
        </div>

        {user ? (
          <button
            type="button"
            onClick={() => void logout()}
            className="h-11 px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 shrink-0 whitespace-nowrap"
            style={{ borderColor: 'var(--k-border)', color: 'var(--k-text)' }}
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void loginWithGoogle()}
            className="h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 shrink-0 whitespace-nowrap"
            style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
          >
            <LogIn className="w-4 h-4" />
            <span>Masuk dengan Google</span>
          </button>
        )}
      </section>

      {/* Quick Reader Toggles */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          {
            title: 'Mode Incognito',
            desc: 'Jeda pencatatan riwayat baca sementara.',
            checked: preferences.incognitoMode,
            onToggle: () => void updatePreferences({ incognitoMode: !preferences.incognitoMode }),
          },
          {
            title: 'Tema Otomatis Sampul',
            desc: 'Sesuaikan aksen warna dari sampul komik.',
            checked: preferences.dynamicCoverTheme,
            onToggle: () =>
              void updatePreferences({ dynamicCoverTheme: !preferences.dynamicCoverTheme }),
          },
          {
            title: 'Konten Dewasa (18+)',
            desc: 'Tampilkan judul dengan rating dewasa di Jelajah.',
            checked: preferences.nsfwEnabled,
            onToggle: () => void updatePreferences({ nsfwEnabled: !preferences.nsfwEnabled }),
          },
        ].map((item) => (
          <button
            key={item.title}
            type="button"
            onClick={item.onToggle}
            className="p-4 rounded-2xl border text-left flex items-center justify-between gap-4"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <div>
              <div className="text-sm font-semibold">{item.title}</div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
                {item.desc}
              </div>
            </div>
            <div
              className="w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
              style={{
                backgroundColor: item.checked ? 'var(--k-accent)' : 'var(--k-surface-alt)',
                justifyContent: item.checked ? 'flex-end' : 'flex-start',
              }}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow" />
            </div>
          </button>
        ))}
      </section>

      {/* Appearance & Themes */}
      <section
        className="rounded-2xl border p-5 space-y-4"
        style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
            <h2 className="text-base font-bold">Tema & Tampilan Aplikasi</h2>
          </div>

          <div
            className="inline-flex p-1 rounded-xl border self-start"
            style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
          >
            {(['light', 'dark', 'amoled'] as ColorMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => void updatePreferences({ colorMode: mode })}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold capitalize whitespace-nowrap"
                style={{
                  backgroundColor: preferences.colorMode === mode ? 'var(--k-surface)' : 'transparent',
                  color: preferences.colorMode === mode ? 'var(--k-text)' : 'var(--k-text-muted)',
                }}
              >
                {mode === 'amoled' ? 'AMOLED Hitam' : mode === 'dark' ? 'Gelap' : 'Terang'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(Object.keys(KOMIKKU_THEMES) as AppThemeId[]).map((tid) => {
            const theme = KOMIKKU_THEMES[tid];
            const selected = preferences.themeId === tid;
            return (
              <button
                key={tid}
                type="button"
                onClick={() => void updatePreferences({ themeId: tid })}
                className="p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors"
                style={{
                  backgroundColor: selected ? 'var(--k-accent-soft)' : 'var(--k-surface-alt)',
                  borderColor: selected ? 'var(--k-accent)' : 'var(--k-border)',
                }}
              >
                <div>
                  <div className="text-sm font-bold flex items-center gap-1.5">
                    <span>{theme.name}</span>
                    {selected && <Check className="w-4 h-4" style={{ color: 'var(--k-accent)' }} />}
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
                    {theme.tagline}
                  </div>
                </div>
                <div className="flex items-center -space-x-1.5 shrink-0">
                  {theme.previewSwatches.map((hex) => (
                    <span
                      key={hex}
                      className="w-5 h-5 rounded-full border border-white/20"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Default Reader Configuration */}
      <section
        className="rounded-2xl border p-5 space-y-4"
        style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
      >
        <h2 className="text-base font-bold">Konfigurasi Pembaca Default</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold" style={{ color: 'var(--k-text-muted)' }}>
              Mode Baca Default
            </span>
            <select
              value={preferences.defaultReaderMode}
              onChange={(e) => void updatePreferences({ defaultReaderMode: e.target.value as ReaderMode })}
              className="w-full h-11 px-3 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--k-surface-alt)',
                borderColor: 'var(--k-border)',
                color: 'var(--k-text)',
              }}
            >
              <option value="long_strip">Long Strip (Webtoon / Manhwa)</option>
              <option value="long_strip_gaps">Long Strip dengan Jarak</option>
              <option value="rtl">Halaman Kanan ke Kiri (Manga)</option>
              <option value="ltr">Halaman Kiri ke Kanan (Komik)</option>
              <option value="vertical_paged">Halaman Vertikal</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold" style={{ color: 'var(--k-text-muted)' }}>
              Skala Gambar
            </span>
            <select
              value={preferences.defaultScaleType}
              onChange={(e) => void updatePreferences({ defaultScaleType: e.target.value as ScaleType })}
              className="w-full h-11 px-3 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--k-surface-alt)',
                borderColor: 'var(--k-border)',
                color: 'var(--k-text)',
              }}
            >
              <option value="fit_width">Sesuaikan Lebar</option>
              <option value="fit_height">Sesuaikan Tinggi</option>
              <option value="fit_screen">Sesuaikan Layar</option>
              <option value="original">Ukuran Asli</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold" style={{ color: 'var(--k-text-muted)' }}>
              Posisi Tombol Baca
            </span>
            <select
              value={preferences.dockSide}
              onChange={(e) => void updatePreferences({ dockSide: e.target.value as DockSide })}
              className="w-full h-11 px-3 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--k-surface-alt)',
                borderColor: 'var(--k-border)',
                color: 'var(--k-text)',
              }}
            >
              <option value="right">Kanan Bawah</option>
              <option value="left">Kiri Bawah</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-4 pt-1">
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.cropBorders}
              onChange={(e) => void updatePreferences({ cropBorders: e.target.checked })}
            />
            <span>Pangkas Margin Putih Otomatis</span>
          </label>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.splitTallPages}
              onChange={(e) => void updatePreferences({ splitTallPages: e.target.checked })}
            />
            <span>Pisah Halaman Panjang</span>
          </label>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.dataSaver}
              onChange={(e) => void updatePreferences({ dataSaver: e.target.checked })}
            />
            <span>Mode Hemat Kuota (Data Saver)</span>
          </label>
        </div>
      </section>

      {/* Offline Storage */}
      <section
        className="rounded-2xl border p-5 space-y-4"
        style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
            <h2 className="text-base font-bold">Unduhan & Penyimpanan Offline</h2>
          </div>
          <span className="font-mono-num text-xs" style={{ color: 'var(--k-text-muted)' }}>
            {offlineStats.chapterCount} bab · {(offlineStats.bytes / (1024 * 1024)).toFixed(2)} MB
          </span>
        </div>

        {downloadQueue.length > 0 && (
          <div className="space-y-2 max-h-40 overflow-y-auto">
            {downloadQueue.map((task) => (
              <div
                key={task.chapterId}
                className="p-2.5 rounded-xl border text-xs space-y-1"
                style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
              >
                <div className="flex justify-between font-medium">
                  <span className="truncate">{task.mangaTitle} — {task.chapterLabel}</span>
                  <span className="font-mono-num">
                    {task.progress}/{task.totalPages}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full overflow-hidden bg-black/20">
                  <div
                    className="h-full transition-all"
                    style={{
                      width: `${Math.round((task.progress / Math.max(1, task.totalPages)) * 100)}%`,
                      backgroundColor: 'var(--k-accent)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => void clearAllOfflineDownloads()}
          className="h-11 px-4 rounded-xl border text-xs font-semibold text-rose-500 inline-flex items-center gap-2"
          style={{ borderColor: 'var(--k-border)' }}
        >
          <Trash2 className="w-4 h-4" />
          <span>Bersihkan Cache Bab Offline</span>
        </button>
      </section>
    </div>
  );
};
