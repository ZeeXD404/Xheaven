import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Bell,
  BookMarked,
  Compass,
  History,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MoreHorizontal,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { ChapterItem, MangaEntry } from './modules/domain/models';
import { KomikkuProvider, useKomikku } from './modules/data/KomikkuStore';
import { fetchMangaChapters } from './modules/source-api/SourceRegistry';
import { ErrorBoundary } from './modules/presentation-core/ErrorBoundary';
import { OfflineIndicator } from './modules/presentation-core/PWAInstallButton';
import { LibraryScreen } from './modules/app/LibraryScreen';
import { UpdatesScreen } from './modules/app/UpdatesScreen';
import { HistoryScreen } from './modules/app/HistoryScreen';
import { BrowseScreen } from './modules/app/BrowseScreen';
import { MoreScreen } from './modules/app/MoreScreen';
import { MangaDetailView } from './modules/app/MangaDetailView';
import { KomikkuReaderView } from './modules/app/KomikkuReaderView';

const LazyAdminScreen = lazy(() =>
  import('./modules/app/AdminScreen').then((m) => ({ default: m.AdminScreen })),
);

type MainTab = 'library' | 'updates' | 'history' | 'browse' | 'more' | 'admin';

function mapFirebaseAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
    return 'Email atau kata sandi salah.';
  }
  if (msg.includes('auth/user-not-found')) {
    return 'Akun tidak ditemukan. Silakan daftar akun baru terlebih dahulu.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'Email sudah terdaftar. Silakan masuk menggunakan email tersebut.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Kata sandi terlalu lemah (minimal 6 karakter).';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Metode login Email & Password belum diaktifkan di Firebase Console.';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Jendela login Google ditutup sebelum selesai.';
  }
  if (msg.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return host
      ? `Domain "${host}" belum diotorisasi di Firebase Authentication. Buka Firebase Console > Authentication > Settings > Authorized domains dan tambahkan "${host}".`
      : 'Domain ini belum diotorisasi di Firebase Authentication. Buka Firebase Console > Authentication > Settings > Authorized domains.';
  }
  return msg || 'Terjadi kendala saat masuk.';
}

const XheavenSplash: React.FC = () => (
  <div
    className="min-h-dvh flex flex-col items-center justify-center p-4 sm:p-6 text-center select-none"
    style={{ backgroundColor: 'var(--k-bg)', color: 'var(--k-text)' }}
  >
    <div className="w-full max-w-[92vw] sm:max-w-lg md:max-w-xl rounded-3xl overflow-hidden bg-white px-2 py-2 shadow-2xl border border-purple-500/25 mb-6">
      <img
        src="/assets/aistudio/file_000000001bf08211bb464368ca83c415_57ab2e29.png"
        alt="Xheaven - Baca Manga, Manhwa, Manhua Berbahasa Indonesia"
        className="w-full h-auto object-contain scale-[1.04]"
      />
    </div>
    <div
      className="mt-6 w-64 sm:w-72 h-1.5 rounded-full overflow-hidden"
      style={{ backgroundColor: 'var(--k-surface-alt)' }}
    >
      <div
        className="h-full rounded-full animate-splash-6s"
        style={{ background: 'linear-gradient(90deg, #7c3aed 0%, #a855f7 100%)' }}
      />
    </div>
    <p className="mt-3 text-xs font-mono-num" style={{ color: 'var(--k-text-muted)' }}>
      Menyiapkan katalog Bahasa Indonesia...
    </p>
  </div>
);

const XheavenAuthScreen: React.FC = () => {
  const { loginWithGoogle, loginWithEmail, registerWithEmail } = useKomikku();
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGoogle = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await loginWithGoogle();
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (authTab === 'login') {
        await loginWithEmail(email, password);
      } else {
        await registerWithEmail(email, password, displayName);
      }
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-dvh flex items-center justify-center p-4 sm:p-6"
      style={{ backgroundColor: 'var(--k-bg)', color: 'var(--k-text)' }}
    >
      <div
        className="w-full max-w-md rounded-3xl border p-6 sm:p-7 space-y-6 shadow-2xl"
        style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
      >
        <div className="space-y-1">
          <h1 className="text-3xl font-brand-wordmark leading-none inline-block pr-1">
            Xheaven
          </h1>
          <p className="text-xs leading-snug" style={{ color: 'var(--k-text-muted)' }}>
            Baca Manga, Manhwa, Manhua Berbahasa Indonesia
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-medium text-rose-400">
            {errorMsg}
          </div>
        )}

        {/* Option 1: Google Sign-In */}
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleGoogle()}
          className="w-full h-12 px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2.5 transition-transform active:scale-[0.98] disabled:opacity-60"
          style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
        >
          <LogIn className="w-4 h-4" />
          <span>Masuk dengan Google</span>
        </button>

        <div className="flex items-center gap-3">
          <div className="flex-1 h-px" style={{ backgroundColor: 'var(--k-border)' }} />
          <span className="text-[11px] font-semibold uppercase" style={{ color: 'var(--k-text-muted)' }}>
            atau Email & Password
          </span>
          <div className="flex-1 h-px" style={{ backgroundColor: 'var(--k-border)' }} />
        </div>

        {/* Option 2: Email & Password Login / Sign Up */}
        <div
          className="grid grid-cols-2 p-1 rounded-xl border"
          style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
        >
          <button
            type="button"
            onClick={() => {
              setAuthTab('login');
              setErrorMsg(null);
            }}
            className="h-9 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            style={{
              backgroundColor: authTab === 'login' ? 'var(--k-surface)' : 'transparent',
              color: authTab === 'login' ? 'var(--k-text)' : 'var(--k-text-muted)',
            }}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Masuk</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthTab('register');
              setErrorMsg(null);
            }}
            className="h-9 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            style={{
              backgroundColor: authTab === 'register' ? 'var(--k-surface)' : 'transparent',
              color: authTab === 'register' ? 'var(--k-text)' : 'var(--k-text-muted)',
            }}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Buat Akun</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
          {authTab === 'register' && (
            <label className="block space-y-1">
              <span className="text-xs font-semibold" style={{ color: 'var(--k-text-muted)' }}>
                Nama Tampilan
              </span>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Nama pembaca Anda"
                className="w-full h-11 px-3.5 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-semibold" style={{ color: 'var(--k-text-muted)' }}>
              Alamat Email
            </span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@email.com"
              className="w-full h-11 px-3.5 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--k-surface-alt)',
                borderColor: 'var(--k-border)',
                color: 'var(--k-text)',
              }}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold" style={{ color: 'var(--k-text-muted)' }}>
              Kata Sandi
            </span>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimal 6 karakter"
              className="w-full h-11 px-3.5 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--k-surface-alt)',
                borderColor: 'var(--k-border)',
                color: 'var(--k-text)',
              }}
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
            style={{
              backgroundColor: 'var(--k-surface-alt)',
              borderColor: 'var(--k-border)',
              color: 'var(--k-text)',
            }}
          >
            <Mail className="w-4 h-4" />
            <span>
              {submitting
                ? 'Memproses...'
                : authTab === 'login'
                  ? 'Masuk dengan Email'
                  : 'Daftar & Kirim Verifikasi Email'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};

const XheavenVerifyEmailScreen: React.FC = () => {
  const { user, sendVerificationAgain, refreshAuthSession, logout } = useKomikku();
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div
      className="min-h-dvh flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--k-bg)', color: 'var(--k-text)' }}
    >
      <div
        className="w-full max-w-md rounded-3xl border p-6 space-y-4 text-center"
        style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
      >
        <div
          className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
          style={{ backgroundColor: 'var(--k-accent-soft)', color: 'var(--k-accent)' }}
        >
          <Mail className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold">Verifikasi Email Anda</h2>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--k-text-muted)' }}>
          Kami telah mengirim tautan verifikasi ke <strong className="text-white">{user?.email}</strong>. Buka kotak
          masuk email Anda, klik tautan verifikasi, lalu tekan tombol cek status di bawah ini.
        </p>

        {status && (
          <div
            className="rounded-xl border p-3 text-xs font-medium"
            style={{ backgroundColor: 'var(--k-accent-soft)', borderColor: 'var(--k-accent)' }}
          >
            {status}
          </div>
        )}

        <div className="space-y-2.5 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const ok = await refreshAuthSession();
                if (!ok) setStatus('Email belum terverifikasi. Cek folder Inbox / Spam Anda.');
              } finally {
                setBusy(false);
              }
            }}
            className="w-full h-11 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2"
            style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
            <span>Saya Sudah Verifikasi</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await sendVerificationAgain();
                setStatus('Email verifikasi baru telah dikirim ulang.');
              } catch (err) {
                setStatus(err instanceof Error ? err.message : 'Gagal mengirim ulang email.');
              } finally {
                setBusy(false);
              }
            }}
            className="w-full h-11 rounded-xl border text-xs font-semibold"
            style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
          >
            Kirim Ulang Tautan Verifikasi
          </button>

          <button
            type="button"
            onClick={() => void logout()}
            className="w-full h-10 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 text-rose-400"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar / Ganti Akun</span>
          </button>
        </div>
      </div>
    </div>
  );
};

const XheavenShell: React.FC = () => {
  const { preferences, user, authReady, emailVerified, isAdmin } = useKomikku();

  const [splashDone, setSplashDone] = useState(false);
  const [activeTab, setActiveTab] = useState<MainTab>('library');
  const [selectedManga, setSelectedManga] = useState<MangaEntry | null>(null);
  const [readerSession, setReaderSession] = useState<{
    manga: MangaEntry;
    chapter: ChapterItem;
    allChapters: ChapterItem[];
  } | null>(null);

  const [unlocked, setUnlocked] = useState<boolean>(() => !preferences.pinLockCode);
  const [pinEntry, setPinEntry] = useState('');
  const [pinError, setPinError] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSplashDone(true), 6000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!preferences.pinLockCode) setUnlocked(true);
  }, [preferences.pinLockCode]);

  useEffect(() => {
    if (activeTab === 'admin' && !isAdmin) {
      setActiveTab('library');
    }
  }, [activeTab, isAdmin]);

  if (!splashDone || !authReady) {
    return <XheavenSplash />;
  }

  if (!user) {
    return <XheavenAuthScreen />;
  }

  if (!emailVerified) {
    return <XheavenVerifyEmailScreen />;
  }

  const openChapterDirect = async (
    manga: MangaEntry,
    chapter: ChapterItem,
    knownChapters?: ChapterItem[],
  ) => {
    let list = knownChapters;
    if (!list || list.length === 0) {
      list = await fetchMangaChapters(manga);
    }
    const resolvedChapter =
      chapter.id && chapter.id.trim().length > 0
        ? chapter
        : list[list.length - 1] || list[0] || chapter;
    if (!resolvedChapter || !resolvedChapter.id) {
      setSelectedManga(manga);
      return;
    }
    setReaderSession({
      manga,
      chapter: resolvedChapter,
      allChapters: list.length > 0 ? list : [resolvedChapter],
    });
  };

  if (!unlocked && preferences.pinLockCode) {
    return (
      <div
        className="min-h-dvh flex items-center justify-center p-6"
        style={{ backgroundColor: 'var(--k-bg)', color: 'var(--k-text)' }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pinEntry === preferences.pinLockCode) {
              setUnlocked(true);
              setPinError(false);
            } else {
              setPinError(true);
              setPinEntry('');
            }
          }}
          className="w-full max-w-xs rounded-2xl border p-6 space-y-4 text-center"
          style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
        >
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
            style={{ backgroundColor: 'var(--k-accent-soft)', color: 'var(--k-accent)' }}
          >
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold">Xheaven Terkunci</h1>
          <input
            type="password"
            maxLength={6}
            value={pinEntry}
            onChange={(e) => setPinEntry(e.target.value.replace(/\D/g, ''))}
            placeholder="Masukkan PIN"
            autoFocus
            className="w-full h-11 px-3 rounded-xl border text-center text-base font-mono-num tracking-widest"
            style={{
              backgroundColor: 'var(--k-surface-alt)',
              borderColor: pinError ? '#ef4444' : 'var(--k-border)',
              color: 'var(--k-text)',
            }}
          />
          {pinError && <p className="text-xs text-rose-500">PIN tidak sesuai.</p>}
          <button
            type="submit"
            className="w-full h-11 rounded-xl text-sm font-semibold"
            style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
          >
            Buka Xheaven
          </button>
        </form>
      </div>
    );
  }

  const navItems: Array<{ id: Exclude<MainTab, 'admin'>; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'library', label: 'Pustaka', icon: BookMarked },
    { id: 'updates', label: 'Pembaruan', icon: Bell },
    { id: 'history', label: 'Riwayat', icon: History },
    { id: 'browse', label: 'Jelajah', icon: Compass },
    { id: 'more', label: 'Lainnya', icon: MoreHorizontal },
  ];

  return (
    <div
      className="min-h-dvh flex flex-col"
      style={{ backgroundColor: 'var(--k-bg)', color: 'var(--k-text)' }}
    >
      <header
        className="sticky top-0 z-30 h-14 md:h-16 px-4 md:px-8 border-b backdrop-blur-md flex items-center justify-between gap-4"
        style={{ backgroundColor: 'var(--k-nav-bg)', borderColor: 'var(--k-border)' }}
      >
        <button
          type="button"
          onClick={() => {
            setSelectedManga(null);
            setActiveTab('library');
          }}
          aria-label="Xheaven"
          className="inline-flex items-center whitespace-nowrap shrink-0 py-1 pr-1"
        >
          <span className="text-2xl sm:text-[26px] leading-none font-brand-wordmark">
            Xheaven
          </span>
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-semibold">
          {navItems.map((item) => {
            const active = !selectedManga && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedManga(null);
                  setActiveTab(item.id);
                }}
                className="relative py-1 whitespace-nowrap shrink-0 transition-colors"
                style={{ color: active ? 'var(--k-accent)' : 'var(--k-text-muted)' }}
              >
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setSelectedManga(null);
                setActiveTab('admin');
              }}
              className="h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              style={{
                backgroundColor: activeTab === 'admin' ? 'var(--k-accent)' : 'var(--k-accent-soft)',
                borderColor: 'var(--k-accent)',
                color: activeTab === 'admin' ? 'var(--k-accent-fg)' : 'var(--k-accent)',
              }}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Admin</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 md:px-8 py-6 pb-24 md:pb-10">
        {selectedManga ? (
          <MangaDetailView
            manga={selectedManga}
            onBack={() => setSelectedManga(null)}
            onOpenManga={(next) => setSelectedManga(next)}
            onReadChapter={(m, ch, all) => void openChapterDirect(m, ch, all)}
          />
        ) : (
          <>
            {activeTab === 'library' && (
              <LibraryScreen
                onOpenManga={(m) => setSelectedManga(m)}
                onGoBrowse={() => setActiveTab('browse')}
              />
            )}
            {activeTab === 'updates' && (
              <UpdatesScreen
                onOpenManga={(m) => setSelectedManga(m)}
                onReadChapter={(m, ch) => void openChapterDirect(m, ch)}
              />
            )}
            {activeTab === 'history' && (
              <HistoryScreen
                onOpenManga={(m) => setSelectedManga(m)}
                onResumeChapter={(m, ch) => void openChapterDirect(m, ch)}
              />
            )}
            {activeTab === 'browse' && <BrowseScreen onOpenManga={(m) => setSelectedManga(m)} />}
            {activeTab === 'more' && (
              <MoreScreen onOpenAdmin={isAdmin ? () => setActiveTab('admin') : undefined} />
            )}
            {activeTab === 'admin' && isAdmin && (
              <Suspense fallback={null}>
                <LazyAdminScreen onBack={() => setActiveTab('library')} />
              </Suspense>
            )}
          </>
        )}
      </main>

      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 border-t backdrop-blur-md grid grid-cols-5 items-center"
        style={{ backgroundColor: 'var(--k-nav-bg)', borderColor: 'var(--k-border)' }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = !selectedManga && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSelectedManga(null);
                setActiveTab(item.id);
              }}
              className="h-full flex flex-col items-center justify-center gap-1 relative"
              style={{ color: active ? 'var(--k-accent)' : 'var(--k-text-muted)' }}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {readerSession && (
        <KomikkuReaderView
          manga={readerSession.manga}
          chapter={readerSession.chapter}
          allChapters={readerSession.allChapters}
          onClose={() => setReaderSession(null)}
          onChangeChapter={(nextCh) =>
            setReaderSession((prev) => (prev ? { ...prev, chapter: nextCh } : null))
          }
        />
      )}

      <OfflineIndicator />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <KomikkuProvider>
        <XheavenShell />
      </KomikkuProvider>
    </ErrorBoundary>
  );
}
