import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FolderPlus,
  Globe,
  KeyRound,
  Lock,
  Mail,
  MonitorSmartphone,
  Pin,
  Plus,
  RefreshCw,
  Rss,
  Save,
  Search,
  Server,
  Shield,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AdminConfigState,
  AdminPrimaryProvider,
  LoginAuditLog,
  MangaEntry,
  MangaFormat,
} from '../domain/models';
import { formatTypeLabel } from '../domain/interactors';
import { exportBackupJson, parseBackupFile } from '../core/backup';
import { useKomikku } from '../data/KomikkuStore';
import { importCbzOrImagesToLocalSource } from '../source-api/CbzImporter';
import { browseSource } from '../source-api/SourceRegistry';
import { MangaCover } from '../presentation-core/MangaCover';

interface AdminScreenProps {
  onBack: () => void;
}

type AdminTab = 'audit_api' | 'feeds_ext' | 'local_cat_backup';

function formatDateTimeId(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'medium',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const AdminScreen: React.FC<AdminScreenProps> = ({ onBack }) => {
  const {
    isAdmin,
    user,
    adminConfig,
    loadAdminConfiguration,
    saveAdminConfiguration,
    loadAdminLoginLogs,
    clearAdminLoginLogs,
    refreshTopCatalog,
    // Admin-exclusive power tools moved out of user APK screens:
    library,
    categories,
    preferences,
    feeds,
    extensions,
    repos,
    updatePreferences,
    toggleLibraryManga,
    migrateLibraryEntry,
    createCategory,
    toggleCategoryHidden,
    deleteCategory,
    addFeed,
    removeFeed,
    toggleExtensionEnabled,
    toggleExtensionPinned,
    addExtensionRepo,
    toggleRepoEnabled,
    exportBackup,
    importBackup,
  } = useKomikku();

  const [adminTab, setAdminTab] = useState<AdminTab>('audit_api');

  const [form, setForm] = useState<AdminConfigState>(adminConfig);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [logs, setLogs] = useState<LoginAuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logSearch, setLogSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | 'google' | 'email'>('all');
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  // Multi-Feed & Extensions state
  const [newFeedSourceId, setNewFeedSourceId] = useState<string>('komikindo_id');
  const [newFeedType, setNewFeedType] = useState<'popular' | 'latest' | 'saved_search'>('popular');
  const [newFeedFormat, setNewFeedFormat] = useState<MangaFormat | 'all'>('all');
  const [newFeedQuery, setNewFeedQuery] = useState('');
  const [feedResults, setFeedResults] = useState<Record<string, MangaEntry[]>>({});
  const [loadingFeeds, setLoadingFeeds] = useState(false);
  const [repoName, setRepoName] = useState('');
  const [repoUrl, setRepoUrl] = useState('');

  // Local CBZ Import state
  const [importTitle, setImportTitle] = useState('');
  const [importAuthor, setImportAuthor] = useState('');
  const [importFormat, setImportFormat] = useState<MangaFormat>('manga');
  const [importFiles, setImportFiles] = useState<FileList | null>(null);
  const [importingCbz, setImportingCbz] = useState(false);

  // Source Migration state
  const [migrateFromId, setMigrateFromId] = useState<string>(library[0]?.id || '');
  const [migrateTargetSource, setMigrateTargetSource] = useState<string>('komikindo_id');
  const [migrateCandidates, setMigrateCandidates] = useState<MangaEntry[]>([]);
  const [loadingMigrate, setLoadingMigrate] = useState(false);

  // Categories & Hidden Categories state
  const [newCatName, setNewCatName] = useState('');
  const [newCatHidden, setNewCatHidden] = useState(false);

  // Backup & PIN lock state
  const [pinInput, setPinInput] = useState(preferences.pinLockCode);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const fetchAllOwnerData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setLoadingLogs(true);
    try {
      const [loadedCfg, loadedLogs] = await Promise.all([
        loadAdminConfiguration(),
        loadAdminLoginLogs(),
      ]);
      if (loadedCfg) setForm(loadedCfg);
      setLogs(loadedLogs);
    } finally {
      setLoading(false);
      setLoadingLogs(false);
    }
  }, [isAdmin, loadAdminConfiguration, loadAdminLoginLogs]);

  useEffect(() => {
    if (!isAdmin) {
      onBack();
      return;
    }
    void fetchAllOwnerData();
  }, [fetchAllOwnerData, isAdmin, onBack]);

  const loadFeedsPreview = useCallback(async () => {
    setLoadingFeeds(true);
    try {
      const entries = await Promise.all(
        feeds.map(async (f) => {
          const res = await browseSource({
            sourceId: f.sourceId,
            mode: f.feedType === 'saved_search' ? 'search' : f.feedType,
            query: f.query,
            format: f.format || 'all',
            nsfw: preferences.nsfwEnabled,
          });
          return [f.id, res.items.slice(0, 6)] as const;
        }),
      );
      setFeedResults(Object.fromEntries(entries));
    } finally {
      setLoadingFeeds(false);
    }
  }, [feeds, preferences.nsfwEnabled]);

  useEffect(() => {
    if (adminTab === 'feeds_ext') {
      void loadFeedsPreview();
    }
  }, [adminTab, loadFeedsPreview]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((item) => {
      if (methodFilter !== 'all' && item.loginMethod !== methodFilter) return false;
      if (!q) return true;
      return (
        item.email.toLowerCase().includes(q) ||
        item.displayName.toLowerCase().includes(q) ||
        item.ipAddress.toLowerCase().includes(q) ||
        item.deviceLabel.toLowerCase().includes(q) ||
        item.uid.toLowerCase().includes(q)
      );
    });
  }, [logSearch, logs, methodFilter]);

  const logStats = useMemo(() => {
    const googleCount = logs.filter((l) => l.loginMethod === 'google').length;
    const emailCount = logs.filter((l) => l.loginMethod === 'email').length;
    const uniqueIps = new Set(logs.map((l) => l.ipAddress).filter(Boolean)).size;
    return { total: logs.length, googleCount, emailCount, uniqueIps };
  }, [logs]);

  // Never render any admin markup for non-owners
  if (!isAdmin) {
    return null;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await saveAdminConfiguration(form);
      setForm(updated);
      await refreshTopCatalog();
      setFeedback({
        type: 'ok',
        text: 'Konfigurasi berhasil disimpan ke server & Firestore.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearLogs = async () => {
    setLoadingLogs(true);
    try {
      await clearAdminLoginLogs();
      setLogs([]);
      setConfirmClearLogs(false);
      setFeedback({ type: 'ok', text: 'Seluruh riwayat audit login berhasil dibersihkan.' });
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleImportCbz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFiles || importFiles.length === 0) {
      setFeedback({ type: 'err', text: 'Pilih file .CBZ / .ZIP atau gambar terlebih dahulu.' });
      return;
    }
    setImportingCbz(true);
    setFeedback(null);
    try {
      const { manga, chapters } = await importCbzOrImagesToLocalSource(importFiles, {
        title: importTitle || importFiles[0].name.replace(/\.(cbz|zip)$/i, ''),
        author: importAuthor,
        format: importFormat,
      });
      await toggleLibraryManga(manga);
      setFeedback({
        type: 'ok',
        text: `Berhasil mengimpor "${manga.title}" (${chapters.length} bab) ke Sumber Lokal.`,
      });
      setImportTitle('');
      setImportAuthor('');
      setImportFiles(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengimpor arsip CBZ.',
      });
    } finally {
      setImportingCbz(false);
    }
  };

  const runMigrationSearch = async () => {
    const sourceManga = library.find((m) => m.id === migrateFromId);
    if (!sourceManga) return;
    setLoadingMigrate(true);
    try {
      const res = await browseSource({
        sourceId: migrateTargetSource,
        mode: 'search',
        query: sourceManga.title,
        nsfw: preferences.nsfwEnabled,
      });
      setMigrateCandidates(res.items.filter((i) => i.id !== sourceManga.id));
    } finally {
      setLoadingMigrate(false);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const payload = await parseBackupFile(file);
      await importBackup(payload);
      setFeedback({
        type: 'ok',
        text: `Cadangan berhasil dipulihkan (${payload.library.length} judul).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membaca file cadangan.',
      });
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5"
            style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface)' }}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali</span>
          </button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Lock className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
              <span>Panel Admin Xheaven</span>
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
              Pemilik Google terverifikasi: {user?.email}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchAllOwnerData()}
          disabled={loading || loadingLogs}
          className="h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5"
          style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface)' }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading || loadingLogs ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Admin Sub-Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'audit_api', label: 'Audit Login & API', icon: Activity },
            { id: 'feeds_ext', label: 'Multi-Feed & Ekstensi', icon: Sparkles },
            { id: 'local_cat_backup', label: 'CBZ, Kategori & Cadangan', icon: Shield },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = adminTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAdminTab(tab.id)}
              className="h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              style={{
                backgroundColor: active ? 'var(--k-accent)' : 'var(--k-surface-alt)',
                color: active ? 'var(--k-accent-fg)' : 'var(--k-text-muted)',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          className="rounded-xl border p-3.5 text-xs font-semibold flex items-center gap-2"
          style={{
            backgroundColor: feedback.type === 'ok' ? 'var(--k-accent-soft)' : 'rgba(244,63,94,0.12)',
            borderColor: feedback.type === 'ok' ? 'var(--k-accent)' : '#f43f5e',
          }}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: AUDIT LOGIN & API CONFIG */}
      {adminTab === 'audit_api' && (
        <div className="space-y-6">
          <section
            className="rounded-2xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b"
              style={{ borderColor: 'var(--k-border)' }}
            >
              <div className="flex items-center gap-2.5">
                <Activity className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
                <div>
                  <h2 className="text-base font-bold">Audit Login Pengguna & Alamat IP</h2>
                  <p className="text-xs" style={{ color: 'var(--k-text-muted)' }}>
                    Mencatat setiap anggota yang masuk via Google atau Email & Password beserta IP asli perangkat.
                  </p>
                </div>
              </div>

              {logs.length > 0 && (
                <div className="flex items-center gap-2">
                  {confirmClearLogs ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleClearLogs()}
                        disabled={loadingLogs}
                        className="h-9 px-3 rounded-xl text-xs font-semibold bg-rose-600 text-white"
                      >
                        Ya, Hapus Semua
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearLogs(false)}
                        className="h-9 px-3 rounded-xl border text-xs font-semibold"
                        style={{ borderColor: 'var(--k-border)' }}
                      >
                        Batal
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearLogs(true)}
                      className="h-9 px-3 rounded-xl border text-xs font-semibold text-rose-400 inline-flex items-center gap-1.5"
                      style={{ borderColor: 'var(--k-border)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Bersihkan Log</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { label: 'Total Login', value: logStats.total },
                { label: 'Via Google', value: logStats.googleCount },
                { label: 'Via Email', value: logStats.emailCount },
                { label: 'IP Unik', value: logStats.uniqueIps },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border p-3"
                  style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--k-text-muted)' }}>
                    {stat.label}
                  </div>
                  <div className="text-lg font-bold font-mono-num mt-0.5">{stat.value}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  type="search"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Cari email, nama, IP address, atau perangkat..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl border text-xs"
                  style={{
                    backgroundColor: 'var(--k-surface-alt)',
                    borderColor: 'var(--k-border)',
                    color: 'var(--k-text)',
                  }}
                />
              </div>

              <div
                className="inline-flex items-center gap-1 p-1 rounded-xl border self-start"
                style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
              >
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'google', label: 'Google' },
                    { id: 'email', label: 'Email' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMethodFilter(opt.id)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold"
                    style={{
                      backgroundColor: methodFilter === opt.id ? 'var(--k-surface)' : 'transparent',
                      color: methodFilter === opt.id ? 'var(--k-text)' : 'var(--k-text-muted)',
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingLogs && logs.length === 0 ? (
              <div className="py-8 text-center text-xs" style={{ color: 'var(--k-text-muted)' }}>
                Memuat catatan login pengguna...
              </div>
            ) : filteredLogs.length === 0 ? (
              <div
                className="rounded-xl border p-6 text-center text-xs"
                style={{ borderColor: 'var(--k-border)', color: 'var(--k-text-muted)' }}
              >
                Belum ada catatan login yang sesuai filter.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {filteredLogs.map((entry) => (
                  <div
                    key={entry.logId}
                    className="rounded-xl border p-3.5 space-y-2"
                    style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold truncate">
                            {entry.displayName || 'Pembaca Xheaven'}
                          </span>
                          <span
                            className="px-2 py-0.5 rounded-md text-[10px] font-bold inline-flex items-center gap-1"
                            style={{
                              backgroundColor:
                                entry.loginMethod === 'google'
                                  ? 'rgba(56,189,248,0.16)'
                                  : 'rgba(168,85,247,0.16)',
                              color: entry.loginMethod === 'google' ? '#38bdf8' : '#c084fc',
                            }}
                          >
                            {entry.loginMethod === 'google' ? (
                              <Globe className="w-3 h-3" />
                            ) : (
                              <KeyRound className="w-3 h-3" />
                            )}
                            <span>{entry.loginMethod === 'google' ? 'Google' : 'Email & Password'}</span>
                          </span>
                          {entry.emailVerified ? (
                            <span className="text-[10px] font-semibold text-emerald-400">
                              Terverifikasi
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold text-amber-400">
                              Belum Verifikasi
                            </span>
                          )}
                        </div>
                        <div className="text-xs mt-0.5 flex items-center gap-1.5" style={{ color: 'var(--k-text-muted)' }}>
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{entry.email || '(tanpa email)'}</span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className="font-mono-num text-xs font-bold px-2.5 py-1 rounded-lg border inline-block"
                          style={{
                            backgroundColor: 'var(--k-surface)',
                            borderColor: 'var(--k-border)',
                            color: 'var(--k-accent)',
                          }}
                        >
                          IP: {entry.ipAddress}
                        </div>
                        <div className="text-[11px] mt-1 font-mono-num" style={{ color: 'var(--k-text-muted)' }}>
                          {formatDateTimeId(entry.createdAt)}
                        </div>
                      </div>
                    </div>

                    <div
                      className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      style={{ borderColor: 'var(--k-border)', color: 'var(--k-text-muted)' }}
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <MonitorSmartphone className="w-3.5 h-3.5" />
                        <span>{entry.deviceLabel}</span>
                      </span>
                      <span className="font-mono-num truncate max-w-md" title={entry.userAgent}>
                        UID: {entry.uid}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <form
            onSubmit={(e) => void handleSave(e)}
            className="rounded-2xl border p-5 space-y-5"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <div className="flex items-center gap-2.5 pb-3 border-b" style={{ borderColor: 'var(--k-border)' }}>
              <Server className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
              <div>
                <h2 className="text-base font-bold">Pengaturan Sumber KanekiCraynet & API Cadangan</h2>
                <p className="text-xs" style={{ color: 'var(--k-text-muted)' }}>
                  Mengatur prioritas penyedia komik Bahasa Indonesia dan mekanisme failover otomatis.
                </p>
              </div>
            </div>

            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold" style={{ color: 'var(--k-text-muted)' }}>
                Provider Utama (KanekiCraynet/api-manga)
              </span>
              <select
                value={form.primaryProvider}
                onChange={(e) => setForm({ ...form, primaryProvider: e.target.value as AdminPrimaryProvider })}
                className="w-full h-11 px-3 rounded-xl border text-sm font-medium"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              >
                <option value="komikindo">KomikIndo ID (Lengkap & Bebas Cloudflare)</option>
                <option value="komikcast">Komikcast (Scraper KanekiCraynet)</option>
                <option value="shinigami">Shinigami ID (API v1 KanekiCraynet)</option>
                <option value="aquareader">AquaReader ID (Scraper KanekiCraynet)</option>
                <option value="mangadex_id">Xheaven Backup ID (Langsung Bahasa Indonesia)</option>
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold" style={{ color: 'var(--k-text-muted)' }}>
                URL Server KanekiCraynet/api-manga Eksternal (Opsional HTTPS)
              </span>
              <input
                type="url"
                value={form.customApiMangaUrl}
                onChange={(e) => setForm({ ...form, customApiMangaUrl: e.target.value })}
                placeholder="https://api-manga-anda.vercel.app"
                className="w-full h-11 px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              />
            </label>

            <label
              className="p-3.5 rounded-xl border flex items-center justify-between gap-4 cursor-pointer"
              style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
            >
              <div>
                <div className="text-sm font-semibold">Aktifkan API Cadangan Otomatis (Failover)</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--k-text-muted)' }}>
                  Jika provider utama terkena Cloudflare / 502 / sensitif, alihkan otomatis ke API cadangan Bahasa Indonesia.
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.backupApiEnabled}
                onChange={(e) => setForm({ ...form, backupApiEnabled: e.target.checked })}
                className="w-5 h-5"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold" style={{ color: 'var(--k-text-muted)' }}>
                Pengumuman Halaman Utama Xheaven
              </span>
              <textarea
                rows={2}
                maxLength={500}
                value={form.announcement}
                onChange={(e) => setForm({ ...form, announcement: e.target.value })}
                placeholder="Tulis pengumuman untuk pembaca Xheaven..."
                className="w-full p-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="h-11 px-5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
              style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan Admin'}</span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: MULTI-FEED & EKSTENSI / REPO */}
      {adminTab === 'feeds_ext' && (
        <div className="space-y-6">
          {/* Multi-Feed Manager */}
          <section
            className="rounded-2xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Rss className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
                <h2 className="text-base font-bold">Multi-Feed Sumber</h2>
              </div>
              <button
                type="button"
                onClick={() => void loadFeedsPreview()}
                disabled={loadingFeeds}
                className="h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ borderColor: 'var(--k-border)' }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingFeeds ? 'animate-spin' : ''}`} />
                <span>Segarkan Feed</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <select
                value={newFeedSourceId}
                onChange={(e) => setNewFeedSourceId(e.target.value)}
                className="h-10 px-3 rounded-xl border text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              >
                {extensions.map((ext) => (
                  <option key={ext.id} value={ext.id}>
                    {ext.name}
                  </option>
                ))}
              </select>

              <select
                value={newFeedType}
                onChange={(e) => setNewFeedType(e.target.value as typeof newFeedType)}
                className="h-10 px-3 rounded-xl border text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              >
                <option value="popular">Populer</option>
                <option value="latest">Terbaru</option>
                <option value="saved_search">Pencarian</option>
              </select>

              <select
                value={newFeedFormat}
                onChange={(e) => setNewFeedFormat(e.target.value as MangaFormat | 'all')}
                className="h-10 px-3 rounded-xl border text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              >
                <option value="all">Semua Format</option>
                <option value="manhwa">Manhwa</option>
                <option value="manga">Manga</option>
                <option value="manhua">Manhua</option>
              </select>

              {newFeedType === 'saved_search' && (
                <input
                  type="text"
                  value={newFeedQuery}
                  onChange={(e) => setNewFeedQuery(e.target.value)}
                  placeholder="Kata kunci pencarian..."
                  className="h-10 px-3 rounded-xl border text-xs flex-1 min-w-[160px]"
                  style={{
                    backgroundColor: 'var(--k-surface-alt)',
                    borderColor: 'var(--k-border)',
                    color: 'var(--k-text)',
                  }}
                />
              )}

              <button
                type="button"
                onClick={() => {
                  const ext = extensions.find((e) => e.id === newFeedSourceId);
                  void addFeed({
                    sourceId: newFeedSourceId,
                    sourceName: ext?.name || newFeedSourceId,
                    feedType: newFeedType,
                    format: newFeedFormat,
                    query: newFeedQuery,
                  });
                  setNewFeedQuery('');
                }}
                className="h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Feed</span>
              </button>
            </div>

            <div className="space-y-3">
              {feeds.map((feed) => (
                <div
                  key={feed.id}
                  className="rounded-xl border p-3.5 space-y-2.5"
                  style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold">
                      {feed.sourceName} · {feed.feedType}
                      {feed.query ? ` ("${feed.query}")` : ''}
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeFeed(feed.id)}
                      className="w-8 h-8 rounded-lg border inline-flex items-center justify-center text-rose-500"
                      style={{ borderColor: 'var(--k-border)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex gap-2.5 overflow-x-auto pb-1">
                    {(feedResults[feed.id] || []).map((m) => (
                      <div
                        key={m.id}
                        className="w-24 shrink-0 rounded-lg border overflow-hidden"
                        style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
                      >
                        <div className="aspect-[3/4] w-full">
                          <MangaCover src={m.coverUrl} alt={m.title} className="w-full h-full" />
                        </div>
                        <div className="p-1.5 text-[10px] font-semibold line-clamp-2">{m.title}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Extension Repositories & Extensions */}
          <section
            className="rounded-2xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <h2 className="text-base font-bold">Repositori Ekstensi & Modul Sumber</h2>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={repoName}
                onChange={(e) => setRepoName(e.target.value)}
                placeholder="Nama Repo (mis. Xheaven ID)"
                className="h-11 px-3 rounded-xl border text-sm min-w-[180px]"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              />
              <input
                type="url"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://.../index.min.json"
                className="flex-1 h-11 px-3 rounded-xl border text-sm min-w-[220px]"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  addExtensionRepo(repoName, repoUrl);
                  setRepoName('');
                  setRepoUrl('');
                }}
                className="h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Repo</span>
              </button>
            </div>

            <div className="space-y-2">
              {repos.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl border flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{r.name}</div>
                    <div className="text-xs font-mono-num truncate" style={{ color: 'var(--k-text-muted)' }}>
                      {r.url}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleRepoEnabled(r.id)}
                    className="h-9 px-3 rounded-lg text-xs font-semibold shrink-0"
                    style={{
                      backgroundColor: r.enabled ? 'var(--k-accent)' : 'var(--k-surface)',
                      color: r.enabled ? 'var(--k-accent-fg)' : 'var(--k-text-muted)',
                    }}
                  >
                    {r.enabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
              {extensions.map((ext) => (
                <div
                  key={ext.id}
                  className="p-4 rounded-2xl border flex items-start justify-between gap-3"
                  style={{ backgroundColor: 'var(--k-surface-alt)', borderColor: 'var(--k-border)' }}
                >
                  <div className="space-y-1">
                    <div className="text-sm font-bold">
                      {ext.name} · <span className="font-mono-num text-xs opacity-70">v{ext.version}</span>
                    </div>
                    <div className="text-xs" style={{ color: 'var(--k-text-muted)' }}>
                      {ext.lang} · {ext.formats.map(formatTypeLabel).join(', ')}
                    </div>
                    <p className="text-xs leading-relaxed pt-1" style={{ color: 'var(--k-text-muted)' }}>
                      {ext.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleExtensionPinned(ext.id)}
                      title="Sematkan sumber"
                      className="w-9 h-9 rounded-lg border inline-flex items-center justify-center"
                      style={{
                        borderColor: 'var(--k-border)',
                        color: ext.pinned ? 'var(--k-accent)' : 'var(--k-text-muted)',
                      }}
                    >
                      <Pin className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleExtensionEnabled(ext.id)}
                      className="h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                      style={{
                        backgroundColor: ext.enabled ? 'var(--k-accent)' : 'var(--k-surface)',
                        color: ext.enabled ? 'var(--k-accent-fg)' : 'var(--k-text)',
                      }}
                    >
                      {ext.enabled && <Check className="w-3.5 h-3.5" />}
                      <span>{ext.enabled ? 'Aktif' : 'Pasang'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: CBZ LOKAL, KATEGORI & CADANGAN */}
      {adminTab === 'local_cat_backup' && (
        <div className="space-y-6">
          {/* Local CBZ Import */}
          <form
            onSubmit={(e) => void handleImportCbz(e)}
            className="rounded-2xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <div className="flex items-center gap-2">
              <FileArchive className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
              <h2 className="text-base font-bold">Impor Arsip .CBZ / .ZIP atau Gambar Lokal</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
                placeholder="Judul Komik (opsional)"
                className="h-11 px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              />
              <select
                value={importFormat}
                onChange={(e) => setImportFormat(e.target.value as MangaFormat)}
                className="h-11 px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              >
                <option value="manga">Manga (RTL Default)</option>
                <option value="manhwa">Manhwa (Long Strip)</option>
                <option value="manhua">Manhua (Long Strip)</option>
              </select>
            </div>

            <input
              type="file"
              multiple
              accept=".cbz,.zip,image/*"
              onChange={(e) => setImportFiles(e.target.files)}
              className="w-full p-3 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--k-surface-alt)',
                borderColor: 'var(--k-border)',
                color: 'var(--k-text)',
              }}
            />

            <button
              type="submit"
              disabled={importingCbz}
              className="h-11 px-5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
              style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
            >
              <FileArchive className="w-4 h-4" />
              <span>{importingCbz ? 'Memproses Arsip...' : 'Impor ke Sumber Lokal'}</span>
            </button>
          </form>

          {/* Source Migration */}
          {library.length > 0 && (
            <section
              className="rounded-2xl border p-5 space-y-4"
              style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
            >
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
                <h2 className="text-base font-bold">Migrasi Sumber Entri Pustaka</h2>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <select
                  value={migrateFromId}
                  onChange={(e) => setMigrateFromId(e.target.value)}
                  className="flex-1 min-w-[200px] h-11 px-3 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--k-surface-alt)',
                    borderColor: 'var(--k-border)',
                    color: 'var(--k-text)',
                  }}
                >
                  {library.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>

                <select
                  value={migrateTargetSource}
                  onChange={(e) => setMigrateTargetSource(e.target.value)}
                  className="h-11 px-3 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--k-surface-alt)',
                    borderColor: 'var(--k-border)',
                    color: 'var(--k-text)',
                  }}
                >
                  {extensions.map((ext) => (
                    <option key={ext.id} value={ext.id}>
                      Ke: {ext.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={loadingMigrate}
                  onClick={() => void runMigrationSearch()}
                  className="h-11 px-4 rounded-xl text-xs font-semibold"
                  style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
                >
                  {loadingMigrate ? 'Mencari...' : 'Cari Pengganti'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {migrateCandidates.map((cand) => (
                  <div
                    key={cand.id}
                    className="p-3 rounded-xl border flex items-center gap-3"
                    style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
                  >
                    <div className="w-12 h-16 rounded-lg overflow-hidden shrink-0">
                      <MangaCover src={cand.coverUrl} alt={cand.title} className="w-full h-full" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-bold truncate">{cand.title}</div>
                      <div className="text-xs" style={{ color: 'var(--k-text-muted)' }}>
                        {formatTypeLabel(cand.format)} · {cand.status}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await migrateLibraryEntry(migrateFromId, cand);
                        setFeedback({ type: 'ok', text: `Berhasil memigrasikan judul ke "${cand.title}".` });
                        setMigrateCandidates([]);
                      }}
                      className="h-9 px-3 rounded-lg text-xs font-semibold shrink-0"
                      style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
                    >
                      Migrasikan
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Categories & Hidden Categories Manager */}
          <section
            className="rounded-2xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <FolderPlus className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
                <h2 className="text-base font-bold">Manajemen Kategori & Kategori Tersembunyi</h2>
              </div>

              <button
                type="button"
                onClick={() =>
                  void updatePreferences({ showHiddenCategories: !preferences.showHiddenCategories })
                }
                className="h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5"
                style={{
                  backgroundColor: preferences.showHiddenCategories ? 'var(--k-accent-soft)' : 'var(--k-surface-alt)',
                  borderColor: preferences.showHiddenCategories ? 'var(--k-accent)' : 'var(--k-border)',
                  color: preferences.showHiddenCategories ? 'var(--k-accent)' : 'var(--k-text)',
                }}
              >
                {preferences.showHiddenCategories ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{preferences.showHiddenCategories ? 'Kategori Tersembunyi Terlihat' : 'Tampilkan Kategori Tersembunyi'}</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Nama kategori baru..."
                className="flex-1 min-w-[200px] h-11 px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              />
              <label
                className="inline-flex items-center gap-2 px-3 h-11 rounded-xl border text-xs font-medium cursor-pointer"
                style={{ borderColor: 'var(--k-border)' }}
              >
                <input
                  type="checkbox"
                  checked={newCatHidden}
                  onChange={(e) => setNewCatHidden(e.target.checked)}
                />
                <span>Sembunyikan (Privat)</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  if (!newCatName.trim()) return;
                  void createCategory(newCatName, newCatHidden);
                  setNewCatName('');
                  setNewCatHidden(false);
                }}
                className="h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
              >
                <Plus className="w-4 h-4" />
                <span>Tambah</span>
              </button>
            </div>

            <div className="space-y-2">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--k-border)', backgroundColor: 'var(--k-surface-alt)' }}
                >
                  <span className="text-sm font-medium">{cat.name}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void toggleCategoryHidden(cat.id)}
                      className="h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5"
                      style={{ borderColor: 'var(--k-border)' }}
                    >
                      {cat.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{cat.hidden ? 'Tersembunyi' : 'Terlihat'}</span>
                    </button>
                    {cat.id !== 'cat_default' && (
                      <button
                        type="button"
                        onClick={() => void deleteCategory(cat.id)}
                        className="w-9 h-9 rounded-lg border inline-flex items-center justify-center text-rose-500"
                        style={{ borderColor: 'var(--k-border)' }}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Backup Data JSON & App PIN Lock */}
          <section
            className="rounded-2xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
          >
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5" style={{ color: 'var(--k-accent)' }} />
              <h2 className="text-base font-bold">Cadangan Data & Kunci PIN Aplikasi</h2>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => exportBackupJson(exportBackup())}
                className="h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2"
                style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
              >
                <Download className="w-4 h-4" />
                <span>Ekspor Cadangan (.JSON)</span>
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="h-11 px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2"
                style={{ borderColor: 'var(--k-border)' }}
              >
                <Upload className="w-4 h-4" />
                <span>Pulihkan Cadangan</span>
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept="application/json"
                onChange={(e) => void handleImportBackup(e)}
                className="hidden"
              />
            </div>

            <div className="pt-3 border-t flex flex-wrap items-center gap-2" style={{ borderColor: 'var(--k-border)' }}>
              <Lock className="w-4 h-4 shrink-0 opacity-70" />
              <input
                type="password"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                placeholder="PIN Kunci (kosongkan = nonaktif)"
                className="flex-1 min-w-[200px] h-10 px-3 rounded-xl border text-xs font-mono-num"
                style={{
                  backgroundColor: 'var(--k-surface-alt)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-text)',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  void updatePreferences({ pinLockCode: pinInput });
                  setFeedback({
                    type: 'ok',
                    text: pinInput ? 'Kunci PIN aplikasi diaktifkan.' : 'Kunci PIN aplikasi dinonaktifkan.',
                  });
                }}
                className="h-10 px-3.5 rounded-xl border text-xs font-semibold"
                style={{ borderColor: 'var(--k-border)' }}
              >
                Simpan PIN
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
