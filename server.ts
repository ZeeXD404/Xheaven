import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import * as cheerio from 'cheerio';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MANGADEX_BASE = 'https://api.mangadex.org';
const SHINIGAMI_BASE = 'https://api.shngm.io/v1';
const KOMIKINDO_BASE = 'https://komikindo.ch';
const KOMIKCAST_BASE = 'https://komikcast03.com';
const AQUAREADER_BASE = 'https://aquareader.net';
const ANILIST_GQL = 'https://graphql.anilist.co';
const ADMIN_OWNER_EMAIL = 'meowchii.tryhackme@gmail.com';
const ADMIN_CONFIG_FILE = path.resolve(__dirname, '.xheaven-admin-config.json');
const LOGIN_LOGS_FILE = path.resolve(__dirname, '.xheaven-login-logs.json');
const PROXY_HMAC_SECRET =
  process.env.SESSION_SECRET || process.env.PROXY_HMAC_SECRET || 'xheaven-cdn-proxy-hmac-v2';

type ProviderId = 'komikindo' | 'komikcast' | 'shinigami' | 'aquareader' | 'mangadex_id';
type MangaFormat = 'manga' | 'manhwa' | 'manhua' | 'comic';

interface NormalizedManga {
  id: string;
  remoteId: string;
  sourceId: string;
  sourceName: string;
  title: string;
  author: string;
  artist?: string;
  format: MangaFormat;
  status: 'ongoing' | 'completed' | 'hiatus' | 'cancelled' | 'unknown';
  coverUrl: string;
  description: string;
  lang: 'id';
  genres: string[];
  nsfw?: boolean;
  year?: number | null;
}

interface NormalizedChapter {
  id: string;
  remoteId: string;
  mangaId: string;
  sourceId: string;
  sourceName: string;
  chapterNumber: string;
  volume?: string;
  title: string;
  lang: 'id';
  scanlator: string;
  pageCount: number;
  publishedAt: string;
}

interface AdminRuntimeConfig {
  primaryProvider: ProviderId;
  customApiMangaUrl: string;
  backupApiEnabled: boolean;
  announcement: string;
  featuredTopIds: string[];
  updatedAt: string;
}

interface ServerLoginLog {
  logId: string;
  uid: string;
  email: string;
  displayName: string;
  loginMethod: 'google' | 'email';
  emailVerified: boolean;
  ipAddress: string;
  deviceLabel: string;
  userAgent: string;
  createdAt: string;
}

interface FirebaseRuntimeCfg {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId: string;
}

function loadFirebaseRuntimeCfg(): FirebaseRuntimeCfg {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as Partial<FirebaseRuntimeCfg>;
      return {
        apiKey: parsed.apiKey || process.env.VITE_FIREBASE_API_KEY || '',
        projectId: parsed.projectId || '',
        firestoreDatabaseId: parsed.firestoreDatabaseId || '(default)',
      };
    }
  } catch {
    // ignore
  }
  return {
    apiKey: process.env.VITE_FIREBASE_API_KEY || '',
    projectId: '',
    firestoreDatabaseId: '(default)',
  };
}

const FIREBASE_CFG = loadFirebaseRuntimeCfg();
const FIREBASE_API_KEY = FIREBASE_CFG.apiKey;

function loadInitialAdminConfig(): AdminRuntimeConfig {
  const defaults: AdminRuntimeConfig = {
    primaryProvider: 'komikindo',
    customApiMangaUrl: (process.env.API_MANGA_BASE_URL || '').trim(),
    backupApiEnabled: true,
    announcement: 'Selamat datang di Xheaven — Baca Manhwa, Manhua & Manga Bahasa Indonesia!',
    featuredTopIds: [],
    updatedAt: new Date().toISOString(),
  };
  try {
    if (fs.existsSync(ADMIN_CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(ADMIN_CONFIG_FILE, 'utf-8')) as Partial<AdminRuntimeConfig>;
      return {
        ...defaults,
        ...raw,
        featuredTopIds: Array.isArray(raw.featuredTopIds) ? raw.featuredTopIds : [],
      };
    }
  } catch {
    // ignore malformed local config
  }
  return defaults;
}

let adminConfig: AdminRuntimeConfig = loadInitialAdminConfig();

function saveAdminConfig(next: AdminRuntimeConfig) {
  adminConfig = next;
  try {
    fs.writeFileSync(ADMIN_CONFIG_FILE, JSON.stringify(next, null, 2), 'utf-8');
  } catch {
    // ignore read-only fs errors
  }
}

function loadInitialLoginLogs(): ServerLoginLog[] {
  try {
    if (fs.existsSync(LOGIN_LOGS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(LOGIN_LOGS_FILE, 'utf-8')) as ServerLoginLog[];
      if (Array.isArray(raw)) return raw.slice(0, 500);
    }
  } catch {
    // ignore malformed log file
  }
  return [];
}

let loginLogs: ServerLoginLog[] = loadInitialLoginLogs();

function saveLoginLogs(next: ServerLoginLog[]) {
  loginLogs = next.slice(0, 500);
  try {
    fs.writeFileSync(LOGIN_LOGS_FILE, JSON.stringify(loginLogs, null, 2), 'utf-8');
  } catch {
    // ignore read-only fs errors
  }
}

function extractClientIp(req: express.Request): string {
  const cfIp = String(req.headers['cf-connecting-ip'] || '').trim();
  const xff = String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  const realIp = String(req.headers['x-real-ip'] || '').trim();
  const raw = cfIp || xff || realIp || req.ip || req.socket.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/i, '').slice(0, 64) || 'unknown';
}

function deriveDeviceLabel(ua: string): string {
  const s = ua.toLowerCase();
  if (s.includes('android')) {
    if (s.includes('; wv)') || s.includes('capacitor') || s.includes('xheaven')) {
      return 'Android APK';
    }
    return 'Android Browser';
  }
  if (s.includes('iphone') || s.includes('ipad')) return 'iOS Device';
  if (s.includes('windows')) return 'Windows Desktop';
  if (s.includes('macintosh') || s.includes('mac os')) return 'macOS Desktop';
  if (s.includes('linux')) return 'Linux Desktop';
  return 'Perangkat Lain';
}

function decodeVerifiedJwtProvider(idToken: string): string {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return '';
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8')) as {
      firebase?: { sign_in_provider?: string };
    };
    return String(payload.firebase?.sign_in_provider || '');
  } catch {
    return '';
  }
}

async function verifyFirebaseSession(req: express.Request): Promise<{
  ok: boolean;
  uid?: string;
  email?: string;
  displayName?: string;
  emailVerified?: boolean;
  signInProvider?: string;
  idToken?: string;
  reason?: string;
}> {
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !FIREBASE_API_KEY) {
    return { ok: false, reason: 'Token autentikasi diperlukan.' };
  }
  const idToken = match[1].trim();
  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!lookupRes.ok) {
      return { ok: false, reason: 'Sesi tidak valid.' };
    }
    const data = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
        providerUserInfo?: Array<{ providerId?: string }>;
      }>;
    };
    const user = data.users?.[0];
    if (!user || !user.localId) {
      return { ok: false, reason: 'Pengguna tidak ditemukan.' };
    }
    const tokenProvider = decodeVerifiedJwtProvider(idToken);
    const fallbackProvider = user.providerUserInfo?.[0]?.providerId || '';
    const signInProvider = tokenProvider || fallbackProvider;
    return {
      ok: true,
      uid: String(user.localId),
      email: String(user.email || '').toLowerCase(),
      displayName: String(user.displayName || '').slice(0, 80),
      emailVerified: Boolean(user.emailVerified),
      signInProvider,
      idToken,
    };
  } catch {
    return { ok: false, reason: 'Gagal memverifikasi sesi.' };
  }
}

async function verifyAdminToken(req: express.Request): Promise<{ ok: boolean; email?: string; reason?: string }> {
  const session = await verifyFirebaseSession(req);
  if (!session.ok) {
    return { ok: false, reason: 'Akses ditolak.' };
  }
  // Strictly allow ONLY verified Google Sign-In for owner email meowchii.tryhackme@gmail.com
  if (
    !session.emailVerified ||
    session.email !== ADMIN_OWNER_EMAIL ||
    session.signInProvider !== 'google.com'
  ) {
    return { ok: false, reason: 'Akses ditolak.' };
  }
  return { ok: true, email: session.email };
}

async function writeLoginLogToFirestore(log: ServerLoginLog, idToken: string): Promise<void> {
  if (!FIREBASE_CFG.projectId) return;
  const dbId = FIREBASE_CFG.firestoreDatabaseId || '(default)';
  const docName = `projects/${FIREBASE_CFG.projectId}/databases/${dbId}/documents/login_logs/${log.logId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_CFG.projectId,
  )}/databases/${encodeURIComponent(dbId)}/documents:commit`;

  try {
    await fetch(commitUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        writes: [
          {
            currentDocument: { exists: false },
            update: {
              name: docName,
              fields: {
                logId: { stringValue: log.logId },
                uid: { stringValue: log.uid },
                email: { stringValue: log.email },
                displayName: { stringValue: log.displayName },
                loginMethod: { stringValue: log.loginMethod },
                emailVerified: { booleanValue: log.emailVerified },
                ipAddress: { stringValue: log.ipAddress },
                deviceLabel: { stringValue: log.deviceLabel },
                userAgent: { stringValue: log.userAgent },
              },
            },
            updateTransforms: [
              {
                fieldPath: 'createdAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
    });
  } catch {
    // Non-blocking fallback; local server store already captured the login
  }
}

// Stale-while-revalidate in-memory cache + inflight deduplication for instant API responses
interface CacheEntry {
  freshUntil: number;
  staleUntil: number;
  data: unknown;
}
const apiCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<unknown>>();

function getCached<T>(key: string): { data: T; isStale: boolean } | null {
  const entry = apiCache.get(key);
  if (!entry) return null;
  const now = Date.now();
  if (now > entry.staleUntil) {
    apiCache.delete(key);
    return null;
  }
  return { data: entry.data as T, isStale: now > entry.freshUntil };
}

function setCached(key: string, data: unknown, freshMs = 180_000, staleMs = 900_000): void {
  if (apiCache.size > 600) {
    const firstKey = apiCache.keys().next().value;
    if (firstKey) apiCache.delete(firstKey);
  }
  const now = Date.now();
  apiCache.set(key, {
    freshUntil: now + freshMs,
    staleUntil: now + Math.max(freshMs, staleMs),
    data,
  });
}

async function withStaleWhileRevalidate<T>(
  key: string,
  freshMs: number,
  staleMs: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const hit = getCached<T>(key);
  if (hit && !hit.isStale) {
    return hit.data;
  }

  const runFetch = async (): Promise<T> => {
    const existing = inflightRequests.get(key);
    if (existing) return existing as Promise<T>;
    const p = fetcher()
      .then((res) => {
        setCached(key, res, freshMs, staleMs);
        return res;
      })
      .finally(() => {
        inflightRequests.delete(key);
      });
    inflightRequests.set(key, p);
    return p;
  };

  if (hit && hit.isStale) {
    void runFetch().catch(() => undefined);
    return hit.data;
  }

  return runFetch();
}

// Fast in-memory cover/image cache (max 250 small covers <= 512KB, 15m TTL)
const imageCache = new Map<string, { expiresAt: number; contentType: string; buf: Buffer }>();
function getCachedImage(url: string): { contentType: string; buf: Buffer } | null {
  const hit = imageCache.get(url);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    imageCache.delete(url);
    return null;
  }
  return { contentType: hit.contentType, buf: hit.buf };
}
function setCachedImage(url: string, contentType: string, buf: Buffer): void {
  if (buf.byteLength > 524_288) return;
  if (imageCache.size >= 250) {
    const firstKey = imageCache.keys().next().value;
    if (firstKey) imageCache.delete(firstKey);
  }
  imageCache.set(url, { expiresAt: Date.now() + 900_000, contentType, buf });
}

// Compact token encoder so Firestore document IDs never get truncated (>120 chars)
const shortTokenMap = new Map<string, string>();
function encodeIdToken(raw: string, stripOrigin?: string): string {
  const compact = stripOrigin
    ? raw.replace(stripOrigin, '').replace(/^\/+/, '').replace(/\/+$/, '')
    : raw;
  const b64 = Buffer.from(compact, 'utf-8').toString('base64url');
  if (b64.length <= 105) return b64;
  const digest = `h_${crypto.createHash('sha256').update(raw).digest('base64url').slice(0, 24)}`;
  shortTokenMap.set(digest, raw);
  return digest;
}

function decodeIdToken(encoded: string, defaultOrigin?: string): string {
  if (shortTokenMap.has(encoded)) {
    return shortTokenMap.get(encoded) || '';
  }
  const decoded = Buffer.from(encoded, 'base64url').toString('utf-8');
  if (decoded.startsWith('https://')) return decoded;
  if (defaultOrigin) {
    return `${defaultOrigin.replace(/\/+$/, '')}/${decoded.replace(/^\/+/, '')}/`;
  }
  return decoded;
}

function signProxyUrl(rawUrl: string, providerKey = ''): string {
  return crypto
    .createHmac('sha256', PROXY_HMAC_SECRET)
    .update(`${providerKey}|${rawUrl}`)
    .digest('hex')
    .slice(0, 24);
}

function verifyProxySignature(rawUrl: string, providerKey: string, sig: string): boolean {
  if (!sig || !/^[a-f0-9]{24}$/i.test(sig)) return false;
  const expected = signProxyUrl(rawUrl, providerKey);
  return crypto.timingSafeEqual(Buffer.from(sig.toLowerCase()), Buffer.from(expected));
}

function proxyImageUrl(rawUrl: string, providerKey = ''): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || !trimmed.startsWith('https://')) return trimmed;
  const sig = signProxyUrl(trimmed, providerKey);
  return `/api/image-proxy?url=${encodeURIComponent(trimmed)}${providerKey ? `&p=${providerKey}` : ''}&sig=${sig}`;
}

function isPrivateOrUnsafeHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (!h || h === 'localhost' || h.includes(':') || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    return true;
  }
  return false;
}

function isAllowedStaticImageHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (isPrivateOrUnsafeHost(h)) return false;
  if (h === 'uploads.mangadex.org' || h.endsWith('.mangadex.network') || h.endsWith('.mangadex.org')) return true;
  if (h === 's4.anilist.co' || h === 'cdn.myanimelist.net') return true;
  if (
    h.includes('komikindo') ||
    h.includes('komikcast') ||
    h.includes('shngm') ||
    h.includes('shinigami') ||
    h.includes('aquareader') ||
    h.includes('maid.my.id')
  ) {
    return true;
  }
  if (h.endsWith('.wp.com') || h.endsWith('.googleusercontent.com')) return true;
  return false;
}

function isAllowedExternalApiUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const h = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:') return false;
    if (isPrivateOrUnsafeHost(h)) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 5_500,
  expectedHostIncludes?: string,
  retries = 1,
): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'id-ID,id;q=0.9,en;q=0.5',
        },
      });
      if (expectedHostIncludes) {
        const finalHost = new URL(res.url).hostname.toLowerCase();
        if (!finalHost.includes(expectedHostIncludes.toLowerCase())) {
          throw new Error(`Redirected off-domain to ${finalHost}`);
        }
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const html = await res.text();
      if (html.includes('Just a moment...') || html.includes('cf-browser-verification')) {
        throw new Error('Blocked by Cloudflare challenge');
      }
      return html;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('Cloudflare') || msg.includes('off-domain')) break;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 180));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Request timeout');
}

async function fetchJsonWithTimeout(url: string, init?: RequestInit, timeoutMs = 5_500, retries = 1) {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'User-Agent': 'XheavenReader/2.0',
          Accept: 'application/json',
          ...(init?.headers || {}),
        },
      });
      if (!res.ok) {
        throw new Error(`Upstream HTTP ${res.status}`);
      }
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('json') && !ct.includes('graphql')) {
        throw new Error('Upstream returned non-JSON challenge');
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('non-JSON')) break;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 180));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream JSON timeout');
}

// ---------------- HELPERS ----------------

function detectFormat(originalLang?: string, tags: string[] = [], hint?: string): MangaFormat {
  const lowerHint = (hint || '').toLowerCase();
  if (lowerHint.includes('manhwa')) return 'manhwa';
  if (lowerHint.includes('manhua')) return 'manhua';
  if (lowerHint.includes('manga')) return 'manga';
  if (originalLang === 'ko') return 'manhwa';
  if (originalLang === 'zh' || originalLang === 'zh-hk') return 'manhua';
  if (originalLang === 'ja') return 'manga';
  if (tags.some((t) => t.toLowerCase().includes('long strip'))) return 'manhwa';
  return 'manga';
}

function cleanKomikIndoTitle(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^Komik\s+/i, '')
    .trim();
}

function parseIndoChapterLabel(label: string): { chapterNumber: string; extraTitle: string } {
  const cleaned = label.replace(/\s+/g, ' ').trim();
  const chMatch = cleaned.match(/(?:chapter|ch\.?|bab)\s*([0-9]+(?:\.[0-9]+)?)(.*)/i);
  if (chMatch) {
    const extra = chMatch[2].replace(/^[\s\-–—:]+/, '').trim();
    return { chapterNumber: chMatch[1], extraTitle: extra };
  }
  const numMatch = cleaned.match(/(\d+(?:\.\d+)?)(.*)/);
  if (numMatch) {
    return {
      chapterNumber: numMatch[1],
      extraTitle: numMatch[2].replace(/^[\s\-–—:]+/, '').trim(),
    };
  }
  return { chapterNumber: '0', extraTitle: cleaned };
}

function normalizeTitleTokens(s: string): string[] {
  return cleanKomikIndoTitle(s)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function scoreTitleMatch(queryTitle: string, candidateTitle: string): number {
  const qClean = cleanKomikIndoTitle(queryTitle).toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const cClean = cleanKomikIndoTitle(candidateTitle).toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (!qClean || !cClean) return 0;
  if (qClean === cClean) return 1000;
  const qTokens = normalizeTitleTokens(qClean);
  const cTokens = normalizeTitleTokens(cClean);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;
  const overlap = qTokens.filter((t) => cTokens.includes(t)).length;
  const precision = overlap / cTokens.length;
  const recall = overlap / qTokens.length;
  // Penalize spinoffs when exact base title exists
  const spinoffPenalty =
    !qClean.includes('special') &&
    !qClean.includes('ragnarok') &&
    !qClean.includes('arise') &&
    !qClean.includes('gaiden') &&
    (cClean.includes('special') || cClean.includes('ragnarok') || cClean.includes('arise') || cClean.includes('gaiden'))
      ? -0.25
      : 0;
  return (precision * 0.55 + recall * 0.45 + spinoffPenalty) * 100;
}

// ---------------- KOMIKINDO LIVE INDONESIAN PROVIDER ----------------

interface LiveUpdateServerEntry {
  id: string;
  manga: NormalizedManga;
  latestChapterId: string;
  latestChapterNumber: string;
  latestChapterTitle: string;
  updatedAgo: string;
  publishedAt: string;
}

function normalizeGenreSlug(genre: string): string {
  return genre
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

async function browseKomikIndo(
  mode: 'popular' | 'latest' | 'search',
  q: string,
  format: MangaFormat | 'all' = 'all',
  page = 1,
  genre = '',
): Promise<NormalizedManga[]> {
  const cleanGenre = normalizeGenreSlug(genre);
  let url: string;
  if (q.trim()) {
    url =
      page > 1
        ? `${KOMIKINDO_BASE}/page/${page}/?s=${encodeURIComponent(q.trim())}`
        : `${KOMIKINDO_BASE}/?s=${encodeURIComponent(q.trim())}`;
  } else {
    const sp = new URLSearchParams();
    sp.set('order', mode === 'latest' ? 'update' : 'popular');
    if (format === 'manhwa') sp.set('type', 'Manhwa');
    else if (format === 'manhua') sp.set('type', 'Manhua');
    else if (format === 'manga') sp.set('type', 'Manga');
    if (cleanGenre && cleanGenre !== 'all') {
      sp.append('genre[]', cleanGenre);
    }
    const pageSegment = page > 1 ? `page/${page}/` : '';
    url = `${KOMIKINDO_BASE}/daftar-manga/${pageSegment}?${sp.toString()}`;
  }

  const html = await fetchTextWithTimeout(url, 6_000, 'komikindo', 1);
  const $ = cheerio.load(html);
  const results: NormalizedManga[] = [];
  const seenUrls = new Set<string>();

  $('.animepost').each((_, el) => {
    const href = $(el).find('a').first().attr('href') || '';
    if (!href || !href.startsWith(KOMIKINDO_BASE) || seenUrls.has(href)) return;
    seenUrls.add(href);

    const rawTitle = $(el).find('.tt h4, .tt h3 a').first().text().trim() || $(el).find('a').first().attr('title') || '';
    const title = cleanKomikIndoTitle(rawTitle);
    if (!title) return;

    const img =
      $(el).find('img').first().attr('data-src') ||
      $(el).find('img').first().attr('data-lazy-src') ||
      $(el).find('img').first().attr('src') ||
      '';
    const typeClass = $(el).find('.typeflag').attr('class') || '';
    const detectedFmt = detectFormat(undefined, [], typeClass);

    const genreList = [detectedFmt.toUpperCase()];
    if (cleanGenre && cleanGenre !== 'all') {
      const pretty = cleanGenre
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      genreList.push(pretty);
    }
    genreList.push('Bahasa Indonesia');

    const encoded = encodeIdToken(href, KOMIKINDO_BASE);
    results.push({
      id: `ki_${encoded}`,
      remoteId: encoded,
      sourceId: 'komikindo_id',
      sourceName: 'Xheaven ID',
      title,
      author: 'Xheaven ID',
      format: detectedFmt,
      status: 'ongoing',
      coverUrl: img.startsWith('https://') ? proxyImageUrl(img, 'ki') : '',
      description: `Baca ${title} Bahasa Indonesia lengkap di Xheaven.`,
      lang: 'id',
      genres: genreList,
    });
  });

  if (results.length === 0 && !q.trim()) {
    throw new Error('KomikIndo empty list');
  }
  return results;
}

async function fetchLiveKomikIndoUpdates(
  format: MangaFormat | 'all' = 'all',
  page = 1,
): Promise<LiveUpdateServerEntry[]> {
  const pagesToFetch = format === 'all' ? [page] : [page, page + 1];
  const htmlList = await Promise.all(
    pagesToFetch.map((p) => {
      const u = p > 1 ? `${KOMIKINDO_BASE}/komik-terbaru/page/${p}/` : `${KOMIKINDO_BASE}/komik-terbaru/`;
      return fetchTextWithTimeout(u, 6_000, 'komikindo', 1);
    }),
  );

  const entries: LiveUpdateServerEntry[] = [];
  const seen = new Set<string>();

  for (const html of htmlList) {
    const $ = cheerio.load(html);
    $('.animepost').each((_, el) => {
      const href = $(el).find('a').first().attr('href') || '';
      if (!href || !href.startsWith(KOMIKINDO_BASE) || seen.has(href)) return;

      const rawTitle =
        $(el).find('.tt h3 a, .tt h4').first().text().trim() ||
        $(el).find('a').first().attr('title') ||
        '';
      const title = cleanKomikIndoTitle(rawTitle);
      if (!title) return;

      const typeClass = $(el).find('.typeflag').attr('class') || '';
      const detectedFmt = detectFormat(undefined, [], typeClass);
      if (format !== 'all' && detectedFmt !== format) return;

      seen.add(href);

      const img =
        $(el).find('img').first().attr('data-src') ||
        $(el).find('img').first().attr('data-lazy-src') ||
        $(el).find('img').first().attr('src') ||
        '';

      const chAnchor = $(el).find('.lsch a').first();
      const chHref = chAnchor.attr('href') || '';
      const chLabel = chAnchor.text().replace(/\s+/g, ' ').trim();
      const { chapterNumber, extraTitle } = parseIndoChapterLabel(chLabel);
      const updatedAgo = $(el).find('.lsch .datech').first().text().replace(/\s+/g, ' ').trim() || 'Baru saja';

      const encManga = encodeIdToken(href, KOMIKINDO_BASE);
      const encCh = chHref.startsWith(KOMIKINDO_BASE) ? encodeIdToken(chHref, KOMIKINDO_BASE) : '';
      const mangaId = `ki_${encManga}`;
      const latestChapterId = encCh ? `kich_${encCh}` : `${mangaId}_latest`;

      const mangaObj: NormalizedManga = {
        id: mangaId,
        remoteId: encManga,
        sourceId: 'komikindo_id',
        sourceName: 'Xheaven ID',
        title,
        author: 'Xheaven ID',
        format: detectedFmt,
        status: 'ongoing',
        coverUrl: img.startsWith('https://') ? proxyImageUrl(img, 'ki') : '',
        description: `Baca ${title} Bahasa Indonesia terbaru di Xheaven.`,
        lang: 'id',
        genres: [detectedFmt.toUpperCase(), 'Bahasa Indonesia'],
      };

      entries.push({
        id: `upd_${mangaId}_${chapterNumber}`,
        manga: mangaObj,
        latestChapterId,
        latestChapterNumber: chapterNumber,
        latestChapterTitle: extraTitle || `Chapter ${chapterNumber}`,
        updatedAgo,
        publishedAt: new Date().toISOString().slice(0, 10),
      });
    });
  }

  return entries;
}

async function fetchKomikIndoDetail(
  targetUrl: string,
  titleHint = '',
): Promise<{ manga: NormalizedManga; suggestions: NormalizedManga[] }> {
  if (!targetUrl.startsWith(KOMIKINDO_BASE)) {
    throw new Error('Invalid KomikIndo URL');
  }
  const html = await fetchTextWithTimeout(targetUrl, 6_000, 'komikindo', 1);
  const $ = cheerio.load(html);

  const rawH1 = $('h1.entry-title').first().text().trim();
  const title = cleanKomikIndoTitle(rawH1) || titleHint || 'Tanpa Judul';
  const cover =
    $('.thumb img').first().attr('data-src') || $('.thumb img').first().attr('src') || '';

  let status: NormalizedManga['status'] = 'ongoing';
  let author = 'Tim Xheaven';
  let artist = '';
  let formatHint = '';

  $('.spe span').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    const lower = text.toLowerCase();
    if (lower.startsWith('status:')) {
      status = lower.includes('tamat') || lower.includes('completed') ? 'completed' : 'ongoing';
    } else if (lower.startsWith('pengarang:')) {
      author = text.replace(/^pengarang:\s*/i, '').trim() || author;
    } else if (lower.startsWith('ilustrator:')) {
      artist = text.replace(/^ilustrator:\s*/i, '').trim();
    } else if (lower.startsWith('jenis komik:')) {
      formatHint = text.replace(/^jenis komik:\s*/i, '').trim();
    }
  });

  const genres = $('.genre-info a')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean)
    .slice(0, 15);

  const descParagraphs = $('.entry-content p')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter((p) => p.length > 20);
  const description =
    descParagraphs.join('\n\n') || `Terjemahan Bahasa Indonesia untuk ${title}.`;

  const encoded = encodeIdToken(targetUrl, KOMIKINDO_BASE);
  const manga: NormalizedManga = {
    id: `ki_${encoded}`,
    remoteId: encoded,
    sourceId: 'komikindo_id',
    sourceName: 'Xheaven ID',
    title,
    author,
    artist: artist || author,
    format: detectFormat(undefined, genres, formatHint),
    status,
    coverUrl: cover.startsWith('https://') ? proxyImageUrl(cover, 'ki') : '',
    description,
    lang: 'id',
    genres: genres.length ? genres : ['Bahasa Indonesia'],
  };

  const suggestions: NormalizedManga[] = [];
  const seenSug = new Set<string>([targetUrl]);
  $('.relat .animepost, .serieslist li').each((_, el) => {
    if (suggestions.length >= 6) return;
    const href = $(el).find('a').first().attr('href') || '';
    if (!href || !href.startsWith(KOMIKINDO_BASE) || seenSug.has(href)) return;
    seenSug.add(href);
    const sTitle = cleanKomikIndoTitle(
      $(el).find('.tt h4, .leftseries h4, a').first().text().trim() ||
        $(el).find('a').first().attr('title') ||
        '',
    );
    const sImg = $(el).find('img').first().attr('data-src') || $(el).find('img').first().attr('src') || '';
    if (!sTitle) return;
    const sEnc = encodeIdToken(href, KOMIKINDO_BASE);
    suggestions.push({
      id: `ki_${sEnc}`,
      remoteId: sEnc,
      sourceId: 'komikindo_id',
      sourceName: 'Xheaven ID',
      title: sTitle,
      author: 'Tim Xheaven',
      format: manga.format,
      status: 'ongoing',
      coverUrl: sImg.startsWith('https://') ? proxyImageUrl(sImg, 'ki') : '',
      description: 'Rekomendasi Bahasa Indonesia dari Xheaven.',
      lang: 'id',
      genres: manga.genres,
    });
  });

  return { manga, suggestions };
}

async function fetchKomikIndoChapters(targetUrl: string, mangaId: string): Promise<NormalizedChapter[]> {
  if (!targetUrl.startsWith(KOMIKINDO_BASE)) {
    throw new Error('Invalid KomikIndo chapter list URL');
  }
  const html = await fetchTextWithTimeout(targetUrl, 7_000, 'komikindo', 1);
  const $ = cheerio.load(html);
  const chapters: NormalizedChapter[] = [];
  const seenHref = new Set<string>();

  $('#chapter_list .lchx a, .eps_lst .lchx a, .lchx a').each((_, el) => {
    const href = $(el).attr('href') || '';
    if (!href || !href.startsWith(KOMIKINDO_BASE) || seenHref.has(href)) return;
    seenHref.add(href);

    const label = $(el).text().replace(/\s+/g, ' ').trim();
    const { chapterNumber, extraTitle } = parseIndoChapterLabel(label);
    const parentLi = $(el).closest('li');
    const dateText = parentLi.find('.dt').text().replace(/\s+/g, ' ').trim();

    const enc = encodeIdToken(href, KOMIKINDO_BASE);
    chapters.push({
      id: `kich_${enc}`,
      remoteId: enc,
      mangaId,
      sourceId: 'komikindo_id',
      sourceName: 'Xheaven ID',
      chapterNumber,
      title: extraTitle,
      lang: 'id',
      scanlator: 'Xheaven ID',
      pageCount: 20,
      publishedAt: dateText || new Date().toISOString().slice(0, 10),
    });
  });

  return chapters;
}

async function fetchKomikIndoPages(
  chapterUrl: string,
): Promise<Array<{ index: number; url: string; rawUrl: string }>> {
  if (!chapterUrl.startsWith(KOMIKINDO_BASE)) {
    throw new Error('Invalid KomikIndo chapter URL');
  }
  const html = await fetchTextWithTimeout(chapterUrl, 7_000, 'komikindo', 1);
  const $ = cheerio.load(html);
  const pages: Array<{ index: number; url: string; rawUrl: string }> = [];
  const seenSrc = new Set<string>();

  $('#chimg-auh img, .img-landmine img, #readerarea img').each((_, el) => {
    const raw =
      $(el).attr('data-src') || $(el).attr('data-lazy-src') || $(el).attr('src') || '';
    const src = raw.trim();
    if (!src.startsWith('https://') || seenSrc.has(src)) return;
    seenSrc.add(src);
    pages.push({
      index: pages.length,
      url: proxyImageUrl(src, 'ki'),
      rawUrl: src,
    });
  });

  return pages;
}

async function resolveKomikIndoChaptersByTitle(
  candidateTitles: string[],
  mangaIdForChapters: string,
): Promise<NormalizedChapter[]> {
  const uniqueTitles = Array.from(
    new Set(
      candidateTitles
        .map((t) => cleanKomikIndoTitle(t))
        .filter((t) => t.length >= 2),
    ),
  );

  const searchQueries: string[] = [];
  for (const queryTitle of uniqueTitles.slice(0, 3)) {
    searchQueries.push(queryTitle);
    const basePart = queryTitle.split(/[:|(]/)[0].trim();
    if (basePart && basePart !== queryTitle && basePart.length >= 3) {
      searchQueries.push(basePart);
    }
  }
  const dedupedQueries = Array.from(new Set(searchQueries)).slice(0, 3);
  if (dedupedQueries.length === 0) return [];

  // Search candidate title variants concurrently for sub-second chapter rescue
  const searchRuns = await Promise.allSettled(
    dedupedQueries.map(async (q) => {
      const hits = await browseKomikIndo('search', q, 'all', 1);
      if (hits.length === 0) return null;
      const ranked = [...hits]
        .map((item) => ({ item, score: scoreTitleMatch(q, item.title) }))
        .sort((a, b) => b.score - a.score);
      const best = ranked[0];
      if (!best || best.score < 32) return null;
      return best;
    }),
  );

  const bestCandidate = searchRuns
    .filter((r): r is PromiseFulfilledResult<{ item: NormalizedManga; score: number } | null> => r.status === 'fulfilled')
    .map((r) => r.value)
    .filter((v): v is { item: NormalizedManga; score: number } => Boolean(v))
    .sort((a, b) => b.score - a.score)[0];

  if (!bestCandidate) return [];
  try {
    const targetUrl = decodeIdToken(bestCandidate.item.remoteId, KOMIKINDO_BASE);
    return await fetchKomikIndoChapters(targetUrl, mangaIdForChapters);
  } catch {
    return [];
  }
}

// ---------------- MANGADEX STRICT INDONESIAN PROVIDER ----------------

interface MangaDexRelationship {
  id: string;
  type: string;
  attributes?: { fileName?: string; name?: string };
}

interface MangaDexMangaRaw {
  id: string;
  attributes: {
    title: Record<string, string>;
    altTitles?: Array<Record<string, string>>;
    description?: Record<string, string>;
    originalLanguage?: string;
    status?: string;
    contentRating?: string;
    year?: number | null;
    tags?: Array<{ id: string; attributes: { name: Record<string, string>; group?: string } }>;
  };
  relationships: MangaDexRelationship[];
}

function collectMangaDexSearchTitles(raw: MangaDexMangaRaw): string[] {
  const titles: string[] = [];
  const attrs = raw.attributes;
  for (const key of ['en', 'id', 'ja-ro', 'ko-ro', 'zh-ro']) {
    if (attrs.title?.[key]) titles.push(attrs.title[key]);
  }
  for (const v of Object.values(attrs.title || {})) {
    if (v) titles.push(v);
  }
  for (const alt of attrs.altTitles || []) {
    if (alt.en) titles.push(alt.en);
    if (alt.id) titles.push(alt.id);
    if (alt['ja-ro']) titles.push(alt['ja-ro']);
    if (alt['ko-ro']) titles.push(alt['ko-ro']);
  }
  return Array.from(new Set(titles));
}

function pickIndonesianPreferredText(
  map?: Record<string, string>,
  altTitles?: Array<Record<string, string>>,
  fallback = '',
): string {
  if (altTitles) {
    const idAlt = altTitles.find((t) => Boolean(t.id))?.id;
    if (idAlt) return idAlt;
  }
  if (!map) return fallback;
  return (
    map.id ||
    map.en ||
    map['en-us'] ||
    map['ja-ro'] ||
    map['ko-ro'] ||
    map.ja ||
    map.ko ||
    map.zh ||
    Object.values(map)[0] ||
    fallback
  );
}

function normalizeMangaDexIndonesian(raw: MangaDexMangaRaw, sourceTag = 'mangadex_id'): NormalizedManga {
  const attrs = raw.attributes;
  const title = pickIndonesianPreferredText(attrs.title, attrs.altTitles, 'Tanpa Judul');
  const description =
    attrs.description?.id ||
    attrs.description?.en ||
    pickIndonesianPreferredText(attrs.description, undefined, 'Terjemahan Bahasa Indonesia tersedia di Xheaven.');
  const coverRel = raw.relationships.find((r) => r.type === 'cover_art');
  const authorRel = raw.relationships.find((r) => r.type === 'author');
  const artistRel = raw.relationships.find((r) => r.type === 'artist');
  const fileName = coverRel?.attributes?.fileName;
  const coverUrl = fileName
    ? proxyImageUrl(`https://uploads.mangadex.org/covers/${raw.id}/${fileName}.512.jpg`)
    : '';
  const genres = (attrs.tags || [])
    .map((t) => t.attributes?.name?.id || t.attributes?.name?.en || Object.values(t.attributes?.name || {})[0])
    .filter((v): v is string => Boolean(v))
    .slice(0, 12);

  return {
    id: `md_${raw.id}`,
    remoteId: raw.id,
    sourceId: sourceTag,
    sourceName: 'Xheaven ID',
    title,
    author: authorRel?.attributes?.name || artistRel?.attributes?.name || 'Tim Xheaven',
    artist: artistRel?.attributes?.name || authorRel?.attributes?.name || 'Ilustrator',
    format: detectFormat(attrs.originalLanguage, genres),
    status: (attrs.status as NormalizedManga['status']) || 'ongoing',
    coverUrl,
    description,
    lang: 'id',
    genres,
    nsfw: attrs.contentRating === 'erotica' || attrs.contentRating === 'pornographic',
    year: attrs.year || null,
  };
}

let cachedMangaDexTagMap: { expiresAt: number; map: Record<string, string> } | null = null;
async function getMangaDexTagMap(): Promise<Record<string, string>> {
  if (cachedMangaDexTagMap && Date.now() < cachedMangaDexTagMap.expiresAt) {
    return cachedMangaDexTagMap.map;
  }
  try {
    const data = (await fetchJsonWithTimeout(`${MANGADEX_BASE}/manga/tag`, undefined, 5_000, 1)) as {
      data?: Array<{ id: string; attributes?: { name?: Record<string, string> } }>;
    };
    const map: Record<string, string> = {};
    for (const t of data.data || []) {
      const en = (t.attributes?.name?.en || '').trim().toLowerCase();
      if (en && t.id) {
        map[normalizeGenreSlug(en)] = t.id;
      }
    }
    cachedMangaDexTagMap = { expiresAt: Date.now() + 86_400_000, map };
    return map;
  } catch {
    return {};
  }
}

async function browseMangaDexIndonesian(params: {
  mode: 'popular' | 'latest' | 'search';
  q: string;
  format: MangaFormat | 'all';
  genre?: string;
  nsfw: boolean;
  limit: number;
  offset: number;
}): Promise<{ items: NormalizedManga[]; total: number }> {
  const sp = new URLSearchParams();
  sp.set('limit', String(params.limit));
  sp.set('offset', String(params.offset));
  sp.append('availableTranslatedLanguage[]', 'id');
  sp.append('includes[]', 'cover_art');
  sp.append('includes[]', 'author');
  sp.append('includes[]', 'artist');
  sp.append('contentRating[]', 'safe');
  sp.append('contentRating[]', 'suggestive');
  if (params.nsfw) sp.append('contentRating[]', 'erotica');
  sp.set('hasAvailableChapters', 'true');

  if (params.format === 'manga') {
    sp.append('originalLanguage[]', 'ja');
  } else if (params.format === 'manhwa') {
    sp.append('originalLanguage[]', 'ko');
  } else if (params.format === 'manhua') {
    sp.append('originalLanguage[]', 'zh');
    sp.append('originalLanguage[]', 'zh-hk');
  }

  const cleanGenre = normalizeGenreSlug(params.genre || '');
  if (cleanGenre && cleanGenre !== 'all') {
    const tagMap = await getMangaDexTagMap();
    const tagUuid = tagMap[cleanGenre];
    if (tagUuid) {
      sp.append('includedTags[]', tagUuid);
    }
  }

  if (params.q) {
    sp.set('title', params.q);
    sp.set('order[relevance]', 'desc');
  } else if (params.mode === 'latest') {
    sp.set('order[latestUploadedChapter]', 'desc');
  } else {
    sp.set('order[followedCount]', 'desc');
  }

  const url = `${MANGADEX_BASE}/manga?${sp.toString()}`;
  const data = (await fetchJsonWithTimeout(url, undefined, 5_500, 1)) as { data?: MangaDexMangaRaw[]; total?: number };
  const items = (data.data || []).map((item) => normalizeMangaDexIndonesian(item));
  return { items, total: data.total || items.length };
}

async function fetchAllMangaDexIndonesianChapters(mdId: string): Promise<NormalizedChapter[]> {
  const allChapters: NormalizedChapter[] = [];
  const pageLimit = 500;
  let offset = 0;
  let total = Infinity;

  while (offset < total && offset < 5000) {
    const params = new URLSearchParams();
    params.set('limit', String(pageLimit));
    params.set('offset', String(offset));
    params.set('order[chapter]', 'desc');
    params.append('includes[]', 'scanlation_group');
    params.append('translatedLanguage[]', 'id');
    params.append('contentRating[]', 'safe');
    params.append('contentRating[]', 'suggestive');
    params.append('contentRating[]', 'erotica');

    const data = (await fetchJsonWithTimeout(
      `${MANGADEX_BASE}/manga/${encodeURIComponent(mdId)}/feed?${params.toString()}`,
      undefined,
      6_000,
      1,
    )) as {
      total?: number;
      data?: Array<{
        id: string;
        attributes: {
          chapter: string | null;
          volume: string | null;
          title: string | null;
          translatedLanguage: string;
          pages: number;
          publishAt: string;
          externalUrl?: string | null;
        };
        relationships: Array<{ id: string; type: string; attributes?: { name?: string } }>;
      }>;
    };

    const batch = data.data || [];
    total = typeof data.total === 'number' ? data.total : batch.length;

    for (const ch of batch) {
      if (ch.attributes.pages > 0 && !ch.attributes.externalUrl) {
        allChapters.push({
          id: `mdch_${ch.id}`,
          remoteId: ch.id,
          mangaId: `md_${mdId}`,
          sourceId: 'mangadex_id',
          sourceName: 'Xheaven ID',
          chapterNumber: ch.attributes.chapter || '0',
          volume: ch.attributes.volume || '',
          title: ch.attributes.title || '',
          lang: 'id',
          scanlator: 'Xheaven ID',
          pageCount: ch.attributes.pages,
          publishedAt: ch.attributes.publishAt,
        });
      }
    }

    if (batch.length < pageLimit) break;
    offset += pageLimit;
  }

  return allChapters;
}

// ---------------- KANEKICRAYNET / API-MANGA PROVIDERS ----------------

async function fetchCustomApiManga(
  baseUrl: string,
  provider: string,
  mode: string,
  q: string,
): Promise<NormalizedManga[]> {
  if (!isAllowedExternalApiUrl(baseUrl)) throw new Error('Invalid custom api-manga URL');
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const endpoint = q
    ? `${cleanBase}/search?q=${encodeURIComponent(q)}&provider=${encodeURIComponent(provider)}`
    : `${cleanBase}/${mode === 'latest' ? 'terbaru' : 'popular'}?provider=${encodeURIComponent(provider)}`;
  const raw = (await fetchJsonWithTimeout(endpoint)) as
    | Array<{
        title?: string;
        judul?: string;
        url?: string;
        slug?: string;
        img?: string;
        image?: string;
        type?: string;
        jenis?: string;
      }>
    | {
        data?: Array<{
          title?: string;
          judul?: string;
          url?: string;
          slug?: string;
          img?: string;
          image?: string;
          type?: string;
          jenis?: string;
        }>;
      };

  const list = Array.isArray(raw) ? raw : raw.data || [];
  return list
    .filter((entry) => entry.title || entry.judul)
    .map((entry, idx) => {
      const targetUrl = String(entry.url || entry.slug || `${provider}_${idx}`);
      const encoded = encodeIdToken(targetUrl);
      const format = detectFormat(undefined, [], entry.type || entry.jenis || '');
      const coverRaw = String(entry.img || entry.image || '');
      return {
        id: `kc_${encoded}`,
        remoteId: encoded,
        sourceId: `${provider}_id`,
        sourceName: 'Xheaven ID',
        title: String(entry.title || entry.judul || 'Tanpa Judul'),
        author: 'Tim Xheaven',
        format,
        status: 'ongoing' as const,
        coverUrl: coverRaw.startsWith('https://') ? proxyImageUrl(coverRaw) : '',
        description: `Baca ${String(entry.title || entry.judul)} Bahasa Indonesia di Xheaven.`,
        lang: 'id' as const,
        genres: [format.toUpperCase(), 'Bahasa Indonesia'],
      };
    });
}

// Provider 1: Komikcast
async function browseKomikcast(mode: 'popular' | 'latest' | 'search', q: string): Promise<NormalizedManga[]> {
  const url = q
    ? `${KOMIKCAST_BASE}/?s=${encodeURIComponent(q)}`
    : mode === 'latest'
      ? `${KOMIKCAST_BASE}/daftar-komik/?orderby=update`
      : `${KOMIKCAST_BASE}/daftar-komik/?orderby=popular`;

  const html = await fetchTextWithTimeout(url, 3_500, 'komikcast', 0);
  const $ = cheerio.load(html);
  const results: NormalizedManga[] = [];

  $('.list-update_item').each((_, el) => {
    const link = $(el).find('a.data-tooltip, a').first().attr('href') || '';
    const title = $(el).find('h3.title, .title').first().text().trim();
    const img = $(el).find('img').first().attr('data-src') || $(el).find('img').first().attr('src') || '';
    const typeText = $(el).find('.type').first().text().trim();
    if (!title || !link || !link.startsWith(KOMIKCAST_BASE)) return;
    const encoded = encodeIdToken(link, KOMIKCAST_BASE);
    results.push({
      id: `kc_${encoded}`,
      remoteId: encoded,
      sourceId: 'komikcast_id',
      sourceName: 'Xheaven ID',
      title,
      author: 'Tim Xheaven',
      format: detectFormat(undefined, [], typeText),
      status: 'ongoing',
      coverUrl: img.startsWith('https://') ? proxyImageUrl(img) : '',
      description: `Baca ${title} Bahasa Indonesia di Xheaven.`,
      lang: 'id',
      genres: [typeText || 'Komik', 'Bahasa Indonesia'],
    });
  });

  if (results.length === 0) {
    throw new Error('Komikcast empty / challenge page');
  }
  return results;
}

// Provider 2: Shinigami
async function browseShinigami(mode: 'popular' | 'latest' | 'search', q: string): Promise<NormalizedManga[]> {
  const sp = new URLSearchParams({
    page: '1',
    page_size: '24',
    is_update: mode === 'latest' ? 'true' : 'false',
    sort: mode === 'latest' ? 'latest' : 'popularity',
    sort_order: 'desc',
  });
  if (q) sp.set('q', q);

  const data = (await fetchJsonWithTimeout(`${SHINIGAMI_BASE}/manga/list?${sp.toString()}`, undefined, 3_500, 0)) as {
    data?: Array<{
      manga_id?: string;
      title?: string;
      cover_image_url?: string;
      description?: string;
      status?: number;
      country_id?: string;
      taxonomy?: { Genre?: Array<{ name?: string }> };
    }>;
  };

  const list = data.data || [];
  if (list.length === 0) throw new Error('Shinigami empty list');

  return list.map((item) => {
    const id = String(item.manga_id || '');
    const fmt: MangaFormat =
      item.country_id === 'KR' ? 'manhwa' : item.country_id === 'CN' ? 'manhua' : 'manga';
    const cover = String(item.cover_image_url || '');
    return {
      id: `sh_${id}`,
      remoteId: id,
      sourceId: 'shinigami_id',
      sourceName: 'Xheaven ID',
      title: String(item.title || 'Tanpa Judul'),
      author: 'Tim Xheaven',
      format: fmt,
      status: item.status === 2 ? 'completed' : 'ongoing',
      coverUrl: cover.startsWith('https://') ? proxyImageUrl(cover) : '',
      description: String(item.description || 'Terjemahan Bahasa Indonesia di Xheaven.'),
      lang: 'id',
      genres: (item.taxonomy?.Genre || []).map((g) => g.name || '').filter(Boolean).slice(0, 8),
    };
  });
}

async function fetchAllShinigamiChapters(shId: string, rawId: string): Promise<NormalizedChapter[]> {
  const chapters: NormalizedChapter[] = [];
  const pageSize = 100;
  let page = 1;

  while (page <= 30) {
    const data = (await fetchJsonWithTimeout(
      `${SHINIGAMI_BASE}/chapter/${encodeURIComponent(shId)}/list?page=${page}&page_size=${pageSize}`,
      undefined,
      4_500,
      0,
    )) as {
      data?: Array<{
        chapter_id?: string;
        chapter_number?: number | string;
        chapter_title?: string;
        created_at?: string;
      }>;
    };
    const batch = data.data || [];
    for (const c of batch) {
      chapters.push({
        id: `shch_${c.chapter_id}`,
        remoteId: String(c.chapter_id || ''),
        mangaId: rawId,
        sourceId: 'shinigami_id',
        sourceName: 'Xheaven ID',
        chapterNumber: String(c.chapter_number ?? '0'),
        title: String(c.chapter_title || ''),
        lang: 'id',
        scanlator: 'Xheaven ID',
        pageCount: 20,
        publishedAt: c.created_at || new Date().toISOString().slice(0, 10),
      });
    }
    if (batch.length < pageSize) break;
    page += 1;
  }

  return chapters;
}

// Provider 3: AquaReader
async function browseAquaReader(mode: 'popular' | 'latest' | 'search', q: string): Promise<NormalizedManga[]> {
  const url = q
    ? `${AQUAREADER_BASE}/?s=${encodeURIComponent(q)}&post_type=wp-manga`
    : mode === 'latest'
      ? `${AQUAREADER_BASE}/manga/?m_orderby=latest`
      : `${AQUAREADER_BASE}/manga/?m_orderby=views`;

  const html = await fetchTextWithTimeout(url, 3_500, 'aquareader', 0);
  const $ = cheerio.load(html);
  const results: NormalizedManga[] = [];

  $('.page-item-detail, .c-tabs-item__content').each((_, el) => {
    const link = $(el).find('h3 a, h4 a, .post-title a').first().attr('href') || '';
    const title = $(el).find('h3 a, h4 a, .post-title a').first().text().trim();
    const img = $(el).find('img').first().attr('data-src') || $(el).find('img').first().attr('src') || '';
    if (!title || !link || !link.startsWith(AQUAREADER_BASE)) return;
    const encoded = encodeIdToken(link, AQUAREADER_BASE);
    results.push({
      id: `aq_${encoded}`,
      remoteId: encoded,
      sourceId: 'aquareader_id',
      sourceName: 'Xheaven ID',
      title,
      author: 'Tim Xheaven',
      format: 'manhwa',
      status: 'ongoing',
      coverUrl: img.startsWith('https://') ? proxyImageUrl(img) : '',
      description: `Baca ${title} Bahasa Indonesia di Xheaven.`,
      lang: 'id',
      genres: ['Bahasa Indonesia'],
    });
  });

  if (results.length === 0) {
    throw new Error('AquaReader empty / challenge page');
  }
  return results;
}

async function browseIndonesianWithFailover(params: {
  sourceId: string;
  mode: 'popular' | 'latest' | 'search';
  q: string;
  format: MangaFormat | 'all';
  genre?: string;
  nsfw: boolean;
  offset: number;
}): Promise<{
  items: NormalizedManga[];
  total: number;
  providerUsed: string;
  fallbackUsed: boolean;
}> {
  const requested = params.sourceId.replace(/_id$/, '');
  const tryCustom = Boolean(adminConfig.customApiMangaUrl);
  const cleanGenre = normalizeGenreSlug(params.genre || '');

  const attemptProvider = async (prov: ProviderId): Promise<NormalizedManga[]> => {
    if (tryCustom && prov !== 'mangadex_id' && prov !== 'komikindo') {
      try {
        const customItems = await fetchCustomApiManga(
          adminConfig.customApiMangaUrl,
          prov,
          params.mode,
          params.q,
        );
        if (customItems.length > 0) return customItems;
      } catch {
        // fall through to direct scraper/API
      }
    }
    if (prov === 'komikindo') {
      const page = Math.floor(params.offset / 24) + 1;
      return browseKomikIndo(params.mode, params.q, params.format, page, cleanGenre);
    }
    if (prov === 'komikcast') return browseKomikcast(params.mode, params.q);
    if (prov === 'shinigami') return browseShinigami(params.mode, params.q);
    if (prov === 'aquareader') return browseAquaReader(params.mode, params.q);
    const md = await browseMangaDexIndonesian({
      mode: params.mode,
      q: params.q,
      format: params.format,
      genre: cleanGenre,
      nsfw: params.nsfw,
      limit: 24,
      offset: params.offset,
    });
    return md.items;
  };

  // For generic/xheaven requests, always use fastest healthy chain (KomikIndo -> MangaDex ID)
  const preferred: ProviderId =
    requested === 'komikindo' ||
    requested === 'komikcast' ||
    requested === 'shinigami' ||
    requested === 'aquareader' ||
    requested === 'mangadex'
      ? requested === 'mangadex'
        ? 'mangadex_id'
        : requested
      : requested === 'xheaven' || requested === 'all'
        ? 'komikindo'
        : adminConfig.primaryProvider;

  // 1. Try requested primary Indonesian provider first
  try {
    const items = await attemptProvider(preferred);
    const filtered =
      params.format === 'all' ? items : items.filter((item) => item.format === params.format);
    if (filtered.length > 0) {
      return { items: filtered, total: filtered.length, providerUsed: preferred, fallbackUsed: false };
    }
  } catch {
    // Primary blocked / Cloudflare / redirected / 502 — continue directly to healthy backup chain
  }

  // 2. Fast failover directly to KomikIndo + MangaDex ID (skip Cloudflare-blocked endpoints in emergency failover)
  const backupOrder: ProviderId[] = (['komikindo', 'mangadex_id'] as ProviderId[]).filter(
    (p) => p !== preferred,
  );

  for (const backupProv of backupOrder) {
    try {
      if (backupProv === 'mangadex_id') {
        const md = await browseMangaDexIndonesian({
          mode: params.mode,
          q: params.q,
          format: params.format,
          genre: cleanGenre,
          nsfw: params.nsfw,
          limit: 24,
          offset: params.offset,
        });
        if (md.items.length > 0) {
          return {
            items: md.items,
            total: md.total,
            providerUsed: 'mangadex_id',
            fallbackUsed: preferred !== 'mangadex_id',
          };
        }
      } else {
        const items = await attemptProvider(backupProv);
        const filtered =
          params.format === 'all' ? items : items.filter((item) => item.format === params.format);
        if (filtered.length > 0) {
          return {
            items: filtered,
            total: filtered.length,
            providerUsed: backupProv,
            fallbackUsed: true,
          };
        }
      }
    } catch {
      // try next backup provider
    }
  }

  return { items: [], total: 0, providerUsed: 'offline_fallback', fallbackUsed: true };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'xheaven-api', timestamp: Date.now() });
  });

  // Public non-sensitive announcement & active provider label
  app.get('/api/public-config', (_req, res) => {
    res.json({
      primaryProvider: adminConfig.primaryProvider,
      backupApiEnabled: adminConfig.backupApiEnabled,
      announcement: adminConfig.announcement,
      featuredTopIds: adminConfig.featuredTopIds,
    });
  });

  // Verified login audit endpoint (records login method, verified identity, device & real IP)
  app.post('/api/auth/record-login', async (req, res) => {
    const session = await verifyFirebaseSession(req);
    if (!session.ok || !session.uid || !session.idToken) {
      res.status(401).json({ error: 'Sesi login tidak valid.' });
      return;
    }

    const body = (req.body || {}) as { clientMethod?: string };
    const loginMethod: 'google' | 'email' =
      session.signInProvider === 'google.com'
        ? 'google'
        : session.signInProvider === 'password'
          ? 'email'
          : body.clientMethod === 'google'
            ? 'google'
            : 'email';

    const ipAddress = extractClientIp(req);
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
    const deviceLabel = deriveDeviceLabel(userAgent);
    const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const entry: ServerLoginLog = {
      logId,
      uid: session.uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
      email: (session.email || '').slice(0, 160),
      displayName: (session.displayName || 'Pembaca Xheaven').slice(0, 80),
      loginMethod,
      emailVerified: Boolean(session.emailVerified),
      ipAddress,
      deviceLabel,
      userAgent,
      createdAt: new Date().toISOString(),
    };

    // Deduplicate bursts from exact same UID + IP + method within 15 seconds
    const recentSame = loginLogs[0];
    const nowMs = Date.now();
    if (
      recentSame &&
      recentSame.uid === entry.uid &&
      recentSame.ipAddress === entry.ipAddress &&
      recentSame.loginMethod === entry.loginMethod &&
      nowMs - Date.parse(recentSame.createdAt) < 15_000
    ) {
      res.json({ ok: true, deduplicated: true });
      return;
    }

    saveLoginLogs([entry, ...loginLogs]);
    void writeLoginLogToFirestore(entry, session.idToken);
    res.json({ ok: true, recorded: true });
  });

  // Owner-only endpoints (strictly Google Sign-In meowchii.tryhackme@gmail.com)
  app.get('/api/admin/config', async (req, res) => {
    const authCheck = await verifyAdminToken(req);
    if (!authCheck.ok) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    res.json({
      config: adminConfig,
      cacheEntries: apiCache.size,
      providers: ['komikindo', 'komikcast', 'shinigami', 'aquareader', 'mangadex_id'],
    });
  });

  app.get('/api/admin/login-logs', async (req, res) => {
    const authCheck = await verifyAdminToken(req);
    if (!authCheck.ok) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    res.json({ logs: loginLogs });
  });

  app.delete('/api/admin/login-logs', async (req, res) => {
    const authCheck = await verifyAdminToken(req);
    if (!authCheck.ok) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    saveLoginLogs([]);
    res.json({ ok: true });
  });

  app.put('/api/admin/config', async (req, res) => {
    const authCheck = await verifyAdminToken(req);
    if (!authCheck.ok) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const body = req.body as Partial<AdminRuntimeConfig>;
    const allowedProviders: ProviderId[] = [
      'komikindo',
      'komikcast',
      'shinigami',
      'aquareader',
      'mangadex_id',
    ];
    const nextPrimary = allowedProviders.includes(body.primaryProvider as ProviderId)
      ? (body.primaryProvider as ProviderId)
      : adminConfig.primaryProvider;

    const customUrl = String(body.customApiMangaUrl || '').trim().slice(0, 512);
    if (customUrl && !isAllowedExternalApiUrl(customUrl)) {
      res.status(400).json({ error: 'URL API KanekiCraynet harus menggunakan HTTPS publik yang valid.' });
      return;
    }

    const updated: AdminRuntimeConfig = {
      primaryProvider: nextPrimary,
      customApiMangaUrl: customUrl,
      backupApiEnabled:
        typeof body.backupApiEnabled === 'boolean' ? body.backupApiEnabled : adminConfig.backupApiEnabled,
      announcement: String(body.announcement ?? adminConfig.announcement).slice(0, 500),
      featuredTopIds: Array.isArray(body.featuredTopIds)
        ? body.featuredTopIds.map((x) => String(x).slice(0, 120)).slice(0, 24)
        : adminConfig.featuredTopIds,
      updatedAt: new Date().toISOString(),
    };
    saveAdminConfig(updated);
    apiCache.clear();
    res.json({ config: updated });
  });

  // SSRF-guarded, HMAC-signed & LRU-cached Image Proxy
  app.get('/api/image-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    const providerKey = String(req.query.p || '').trim();
    const sig = String(req.query.sig || '').trim();
    if (!targetUrl) {
      res.status(400).send('Missing url');
      return;
    }
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== 'https:' || isPrivateOrUnsafeHost(parsed.hostname)) {
        res.status(403).send('Forbidden image host');
        return;
      }

      const staticOk = isAllowedStaticImageHost(parsed.hostname);
      const sigOk = verifyProxySignature(parsed.toString(), providerKey, sig);
      if (!staticOk && !sigOk) {
        res.status(403).send('Forbidden image host');
        return;
      }

      const cachedImg = getCachedImage(parsed.toString());
      if (cachedImg) {
        res.setHeader('Content-Type', cachedImg.contentType);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(cachedImg.buf);
        return;
      }

      const referer =
        providerKey === 'ki' || parsed.hostname.includes('komikindo')
          ? `${KOMIKINDO_BASE}/`
          : `${parsed.origin}/`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      const upstream = await fetch(parsed.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          Referer: referer,
        },
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        res.status(upstream.status).send('Image fetch failed');
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.toLowerCase().startsWith('image/')) {
        res.status(502).send('Upstream did not return an image');
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const buf = Buffer.from(await upstream.arrayBuffer());
      setCachedImage(parsed.toString(), contentType, buf);
      res.send(buf);
    } catch {
      res.status(502).send('Image proxy error');
    }
  });

  // Indonesian-Only Browse & Genre Search Endpoint
  app.get('/api/sources/id/browse', async (req, res) => {
    try {
      const sourceId = String(req.query.sourceId || 'komikindo_id');
      const mode = String(req.query.mode || 'popular') as 'popular' | 'latest' | 'search';
      const q = String(req.query.q || '').trim();
      const format = String(req.query.format || 'all') as MangaFormat | 'all';
      const genre = String(req.query.genre || '').trim();
      const nsfw = req.query.nsfw === 'true';
      const offset = Math.max(Number(req.query.offset || 0), 0);

      const cacheKey = `id_browse_v3:${sourceId}:${mode}:${q}:${format}:${genre}:${nsfw}:${offset}`;
      const result = await withStaleWhileRevalidate(cacheKey, 180_000, 900_000, () =>
        browseIndonesianWithFailover({
          sourceId,
          mode,
          q,
          format,
          genre,
          nsfw,
          offset,
        }),
      );
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memuat katalog Bahasa Indonesia.',
        items: [],
        providerUsed: 'error',
        fallbackUsed: true,
      });
    }
  });

  // Live Newly Updated Manhwa, Manhua & Manga Feed
  app.get('/api/sources/id/updates', async (req, res) => {
    const format = String(req.query.format || 'all') as MangaFormat | 'all';
    const page = Math.max(1, Number(req.query.page || 1));
    const cacheKey = `id_live_updates_v1:${format}:${page}`;
    try {
      const updates = await withStaleWhileRevalidate(cacheKey, 120_000, 600_000, async () => {
        try {
          const kiUpdates = await fetchLiveKomikIndoUpdates(format, page);
          if (kiUpdates.length > 0) return kiUpdates;
        } catch {
          // fallback to MangaDex latest
        }
        const md = await browseMangaDexIndonesian({
          mode: 'latest',
          q: '',
          format,
          nsfw: false,
          limit: 24,
          offset: (page - 1) * 24,
        });
        return md.items.map((m) => ({
          id: `upd_${m.id}`,
          manga: m,
          latestChapterId: '',
          latestChapterNumber: 'Terbaru',
          latestChapterTitle: 'Bab Terbaru Bahasa Indonesia',
          updatedAgo: 'Baru diperbarui',
          publishedAt: new Date().toISOString().slice(0, 10),
        }));
      });
      res.json({ updates });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memuat pembaruan terbaru.',
        updates: [],
      });
    }
  });

  // Top Manhwa, Top Manhua & Top Manga (Instant SWR cached + Genre optional)
  const buildTopCatalog = async (genre = '') => {
    const cleanGenre = normalizeGenreSlug(genre);
    const fetchTopForFormat = async (fmt: 'manhwa' | 'manhua' | 'manga'): Promise<NormalizedManga[]> => {
      try {
        const ki = await browseKomikIndo('popular', '', fmt, 1, cleanGenre);
        if (ki.length > 0) return ki.slice(0, 16);
      } catch {
        // fallback to MangaDex ID below
      }
      const md = await browseMangaDexIndonesian({
        mode: 'popular',
        q: '',
        format: fmt,
        genre: cleanGenre,
        nsfw: false,
        limit: 16,
        offset: 0,
      });
      return md.items;
    };

    const [manhwaRes, manhuaRes, mangaRes] = await Promise.allSettled([
      fetchTopForFormat('manhwa'),
      fetchTopForFormat('manhua'),
      fetchTopForFormat('manga'),
    ]);

    return {
      topManhwa: manhwaRes.status === 'fulfilled' ? manhwaRes.value : [],
      topManhua: manhuaRes.status === 'fulfilled' ? manhuaRes.value : [],
      topManga: mangaRes.status === 'fulfilled' ? mangaRes.value : [],
    };
  };

  app.get('/api/sources/id/top', async (req, res) => {
    const genre = String(req.query.genre || '').trim();
    const cacheKey = `id_top_catalog_v3:${normalizeGenreSlug(genre) || 'all'}`;
    try {
      const payload = await withStaleWhileRevalidate(cacheKey, 240_000, 1_200_000, () =>
        buildTopCatalog(genre),
      );
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memuat Top Katalog.',
        topManhwa: [],
        topManhua: [],
        topManga: [],
      });
    }
  });

  // Indonesian Detail + Suggestions (supports ki_, md_, kc_, sh_, aq_)
  app.get('/api/sources/id/manga/:id', async (req, res) => {
    const rawId = String(req.params.id || '');
    const titleHint = String(req.query.title || '').trim();
    const cacheKey = `id_detail_v3:${rawId}:${titleHint}`;
    const hit = getCached<unknown>(cacheKey);
    if (hit && !hit.isStale) {
      res.json(hit.data);
      return;
    }

    try {
      // KomikIndo detail (primary complete Indonesian source)
      if (rawId.startsWith('ki_')) {
        const targetUrl = decodeIdToken(rawId.replace(/^ki_/, ''), KOMIKINDO_BASE);
        if (targetUrl.startsWith(KOMIKINDO_BASE)) {
          const payload = await fetchKomikIndoDetail(targetUrl, titleHint);
          setCached(cacheKey, payload, 180_000);
          res.json(payload);
          return;
        }
      }

      // Shinigami detail
      if (rawId.startsWith('sh_')) {
        const shId = rawId.replace(/^sh_/, '');
        const data = (await fetchJsonWithTimeout(`${SHINIGAMI_BASE}/manga/detail/${encodeURIComponent(shId)}`)) as {
          data?: {
            manga_id?: string;
            title?: string;
            cover_image_url?: string;
            description?: string;
            country_id?: string;
            taxonomy?: { Genre?: Array<{ name?: string }> };
          };
        };
        if (data.data) {
          const item = data.data;
          const fmt: MangaFormat =
            item.country_id === 'KR' ? 'manhwa' : item.country_id === 'CN' ? 'manhua' : 'manga';
          const manga: NormalizedManga = {
            id: rawId,
            remoteId: shId,
            sourceId: 'shinigami_id',
            sourceName: 'Xheaven ID',
            title: item.title || titleHint || 'Tanpa Judul',
            author: 'Tim Xheaven',
            format: fmt,
            status: 'ongoing',
            coverUrl: item.cover_image_url ? proxyImageUrl(item.cover_image_url) : '',
            description: item.description || 'Terjemahan Bahasa Indonesia.',
            lang: 'id',
            genres: (item.taxonomy?.Genre || []).map((g) => g.name || '').filter(Boolean),
          };
          const payload = { manga, suggestions: [] };
          setCached(cacheKey, payload, 180_000);
          res.json(payload);
          return;
        }
      }

      // Komikcast HTML detail (with off-domain guard)
      if (rawId.startsWith('kc_')) {
        try {
          const targetUrl = decodeIdToken(rawId.replace(/^kc_/, ''), KOMIKCAST_BASE);
          if (targetUrl.startsWith(KOMIKCAST_BASE)) {
            const html = await fetchTextWithTimeout(targetUrl, 4_500, 'komikcast', 0);
            const $ = cheerio.load(html);
            const title = $('.komik_info-content-body-title').text().trim() || titleHint || 'Tanpa Judul';
            const description =
              $('.komik_info-description-sinopsis p').text().trim() || 'Terjemahan Bahasa Indonesia.';
            const cover = $('.komik_info-content-thumbnail img').attr('src') || '';
            const genres = $('.komik_info-content-genre a')
              .map((_, el) => $(el).text().trim())
              .get()
              .filter(Boolean);
            const manga: NormalizedManga = {
              id: rawId,
              remoteId: rawId.replace(/^kc_/, ''),
              sourceId: 'komikcast_id',
              sourceName: 'Xheaven ID',
              title,
              author: 'Tim Xheaven',
              format: detectFormat(undefined, genres),
              status: 'ongoing',
              coverUrl: cover.startsWith('https://') ? proxyImageUrl(cover) : '',
              description,
              lang: 'id',
              genres,
            };
            const payload = { manga, suggestions: [] };
            setCached(cacheKey, payload, 180_000);
            res.json(payload);
            return;
          }
        } catch {
          // fall through to KomikIndo / MangaDex lookup by titleHint
        }
      }

      // If non-MangaDex ID failed above and titleHint is available, try KomikIndo first
      if (!rawId.startsWith('md_') && titleHint) {
        try {
          const hits = await browseKomikIndo('search', titleHint, 'all', 1);
          const best = hits.sort((a, b) => scoreTitleMatch(titleHint, b.title) - scoreTitleMatch(titleHint, a.title))[0];
          if (best && scoreTitleMatch(titleHint, best.title) >= 40) {
            const targetUrl = decodeIdToken(best.remoteId, KOMIKINDO_BASE);
            const payload = await fetchKomikIndoDetail(targetUrl, titleHint);
            setCached(cacheKey, payload, 180_000);
            res.json(payload);
            return;
          }
        } catch {
          // continue to MangaDex fallback
        }
      }

      // MangaDex ID detail (primary for md_ or backup failover via titleHint)
      let mdId = rawId.replace(/^md_/, '');
      if (!/^[a-zA-Z0-9-]+$/.test(mdId) && titleHint) {
        const searchFallback = await browseMangaDexIndonesian({
          mode: 'search',
          q: titleHint,
          format: 'all',
          nsfw: false,
          limit: 1,
          offset: 0,
        });
        if (searchFallback.items[0]) {
          mdId = searchFallback.items[0].remoteId;
        }
      }

      if (!/^[a-zA-Z0-9-]+$/.test(mdId)) {
        res.status(404).json({ error: 'Detail judul tidak ditemukan' });
        return;
      }

      const detailData = (await fetchJsonWithTimeout(
        `${MANGADEX_BASE}/manga/${mdId}?includes[]=cover_art&includes[]=author&includes[]=artist`,
      )) as { data?: MangaDexMangaRaw };
      if (!detailData.data) {
        res.status(404).json({ error: 'Manga tidak ditemukan' });
        return;
      }
      const manga = normalizeMangaDexIndonesian(detailData.data);

      let suggestions: NormalizedManga[] = [];
      try {
        const kiSug = await browseKomikIndo('popular', '', manga.format, 1);
        suggestions = kiSug
          .filter((item) => item.title.toLowerCase() !== manga.title.toLowerCase())
          .slice(0, 6);
      } catch {
        suggestions = [];
      }

      const payload = { manga, suggestions };
      setCached(cacheKey, payload, 180_000);
      res.json(payload);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat detail judul' });
    }
  });

  // Indonesian Chapters Feed — complete pagination + automatic fast cross-provider rescue when 0 or incomplete!
  app.get('/api/sources/id/manga/:id/chapters', async (req, res) => {
    const rawId = String(req.params.id || '');
    const titleHint = String(req.query.title || '').trim();
    const cacheKey = `id_ch_v3:${rawId}:${titleHint}`;
    const hit = getCached<unknown>(cacheKey);
    if (hit && !hit.isStale) {
      res.json(hit.data);
      return;
    }

    try {
      // 1. KomikIndo primary (always complete chapter list from Bab 0/1 to latest)
      if (rawId.startsWith('ki_')) {
        const targetUrl = decodeIdToken(rawId.replace(/^ki_/, ''), KOMIKINDO_BASE);
        if (targetUrl.startsWith(KOMIKINDO_BASE)) {
          const chapters = await fetchKomikIndoChapters(targetUrl, rawId);
          if (chapters.length > 0) {
            const payload = { chapters };
            setCached(cacheKey, payload, 120_000);
            res.json(payload);
            return;
          }
        }
      }

      // 2. Shinigami paginated full chapter list (with rescue if 502/0)
      if (rawId.startsWith('sh_')) {
        try {
          const shId = rawId.replace(/^sh_/, '');
          const chapters = await fetchAllShinigamiChapters(shId, rawId);
          if (chapters.length > 0) {
            const payload = { chapters };
            setCached(cacheKey, payload, 120_000);
            res.json(payload);
            return;
          }
        } catch {
          // fall through to KomikIndo / MangaDex rescue
        }
      }

      // 3. Komikcast HTML full chapter list (with off-domain guard & rescue)
      if (rawId.startsWith('kc_')) {
        try {
          const targetUrl = decodeIdToken(rawId.replace(/^kc_/, ''), KOMIKCAST_BASE);
          if (targetUrl.startsWith(KOMIKCAST_BASE)) {
            const html = await fetchTextWithTimeout(targetUrl, 4_500, 'komikcast', 0);
            const $ = cheerio.load(html);
            const chapters: NormalizedChapter[] = [];
            $('.komik_info-chapters-item').each((_, el) => {
              const href = $(el).find('a.chapter-link-item').attr('href') || '';
              const label = $(el).find('a.chapter-link-item').text().trim();
              const { chapterNumber, extraTitle } = parseIndoChapterLabel(label);
              if (!href || !href.startsWith(KOMIKCAST_BASE)) return;
              const enc = encodeIdToken(href, KOMIKCAST_BASE);
              chapters.push({
                id: `kcch_${enc}`,
                remoteId: enc,
                mangaId: rawId,
                sourceId: 'komikcast_id',
                sourceName: 'Xheaven ID',
                chapterNumber,
                title: extraTitle,
                lang: 'id',
                scanlator: 'Xheaven ID',
                pageCount: 20,
                publishedAt: new Date().toISOString().slice(0, 10),
              });
            });
            if (chapters.length > 0) {
              const payload = { chapters };
              setCached(cacheKey, payload, 120_000);
              res.json(payload);
              return;
            }
          }
        } catch {
          // fall through to KomikIndo / MangaDex rescue
        }
      }

      // 4. If non-md ID failed (e.g. kc_, aq_, sh_), try KomikIndo rescue directly by titleHint
      if (!rawId.startsWith('md_') && titleHint) {
        const rescued = await resolveKomikIndoChaptersByTitle([titleHint], rawId);
        if (rescued.length > 0) {
          const payload = { chapters: rescued };
          setCached(cacheKey, payload, 120_000);
          res.json(payload);
          return;
        }
      }

      // 5. MangaDex paginated chapters (limit=500 loop) + automatic KomikIndo rescue when DMCA-empty or incomplete
      let mdId = rawId.replace(/^md_/, '');
      const isUuid = /^[a-zA-Z0-9-]{20,}$/.test(mdId);

      if (!isUuid && titleHint && adminConfig.backupApiEnabled) {
        const searchFallback = await browseMangaDexIndonesian({
          mode: 'search',
          q: titleHint,
          format: 'all',
          nsfw: false,
          limit: 1,
          offset: 0,
        });
        if (searchFallback.items[0]) {
          mdId = searchFallback.items[0].remoteId;
        }
      }

      let mdChapters: NormalizedChapter[] = [];
      let altTitleCandidates: string[] = titleHint ? [titleHint] : [];

      if (/^[a-zA-Z0-9-]+$/.test(mdId)) {
        const [chsRes, metaRes] = await Promise.allSettled([
          fetchAllMangaDexIndonesianChapters(mdId),
          fetchJsonWithTimeout(`${MANGADEX_BASE}/manga/${encodeURIComponent(mdId)}`),
        ]);
        if (chsRes.status === 'fulfilled') {
          mdChapters = chsRes.value;
        }
        if (metaRes.status === 'fulfilled') {
          const rawMeta = (metaRes.value as { data?: MangaDexMangaRaw }).data;
          if (rawMeta) {
            altTitleCandidates = Array.from(
              new Set([...collectMangaDexSearchTitles(rawMeta), ...altTitleCandidates]),
            );
          }
        }
      }

      // Check completeness: if MangaDex has 0 chapters (DMCA) OR misses early chapters (e.g. starts at ch 47+),
      // look up complete Indonesian chapters on KomikIndo and prefer the fuller list!
      const minMdCh =
        mdChapters.length > 0
          ? Math.min(...mdChapters.map((c) => parseFloat(c.chapterNumber) || 999))
          : 999;
      const mdLooksIncomplete = mdChapters.length === 0 || (minMdCh > 3 && mdChapters.length < 300);

      if (mdLooksIncomplete && altTitleCandidates.length > 0) {
        const kiRescued = await resolveKomikIndoChaptersByTitle(
          altTitleCandidates,
          rawId.startsWith('md_') ? rawId : `md_${mdId}`,
        );
        if (kiRescued.length > mdChapters.length) {
          const payload = { chapters: kiRescued };
          setCached(cacheKey, payload, 120_000);
          res.json(payload);
          return;
        }
      }

      const payload = { chapters: mdChapters };
      setCached(cacheKey, payload, 90_000);
      res.json(payload);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat chapter', chapters: [] });
    }
  });

  // Indonesian Chapter Pages Loader (supports kich_, shch_, kcch_, mdch_)
  app.get('/api/sources/id/pages/:chapterId', async (req, res) => {
    const rawChapterId = String(req.params.chapterId || '');
    const dataSaver = req.query.dataSaver === 'true';

    try {
      if (rawChapterId.startsWith('kich_')) {
        const chUrl = decodeIdToken(rawChapterId.replace(/^kich_/, ''), KOMIKINDO_BASE);
        const pages = await fetchKomikIndoPages(chUrl);
        if (pages.length === 0) {
          res.status(404).json({ error: 'Halaman chapter tidak ditemukan', pages: [] });
          return;
        }
        res.json({ pages });
        return;
      }

      if (rawChapterId.startsWith('shch_')) {
        const chId = rawChapterId.replace(/^shch_/, '');
        const data = (await fetchJsonWithTimeout(`${SHINIGAMI_BASE}/chapter/detail/${encodeURIComponent(chId)}`)) as {
          data?: {
            base_url?: string;
            chapter?: { path?: string; data?: string[] };
          };
        };
        const base = data.data?.base_url || '';
        const chPath = data.data?.chapter?.path || '';
        const files = data.data?.chapter?.data || [];
        const pages = files.map((file, index) => {
          const rawUrl = `${base}${chPath}${file}`;
          return { index, url: proxyImageUrl(rawUrl, 'sh'), rawUrl };
        });
        res.json({ pages });
        return;
      }

      if (rawChapterId.startsWith('kcch_')) {
        const chUrl = decodeIdToken(rawChapterId.replace(/^kcch_/, ''), KOMIKCAST_BASE);
        if (chUrl.startsWith(KOMIKCAST_BASE)) {
          const html = await fetchTextWithTimeout(chUrl, 8_500, 'komikcast');
          const $ = cheerio.load(html);
          const pages: Array<{ index: number; url: string; rawUrl: string }> = [];
          $('#chapter_body img, .main-reading-area img').each((index, el) => {
            const src = $(el).attr('src') || $(el).attr('data-src') || '';
            if (src.startsWith('https://')) {
              pages.push({ index, url: proxyImageUrl(src, 'kc'), rawUrl: src });
            }
          });
          res.json({ pages });
          return;
        }
      }

      const mdChapterId = rawChapterId.replace(/^mdch_/, '');
      if (!/^[a-zA-Z0-9-]+$/.test(mdChapterId)) {
        res.status(400).json({ error: 'ID chapter tidak valid', pages: [] });
        return;
      }

      const data = (await fetchJsonWithTimeout(`${MANGADEX_BASE}/at-home/server/${mdChapterId}`)) as {
        baseUrl?: string;
        chapter?: { hash?: string; data?: string[]; dataSaver?: string[] };
      };
      const baseUrl = data.baseUrl;
      const hash = data.chapter?.hash;
      const files = dataSaver ? data.chapter?.dataSaver || [] : data.chapter?.data || [];
      const qualityPath = dataSaver ? 'data-saver' : 'data';

      if (!baseUrl || !hash) {
        res.status(404).json({ error: 'Halaman tidak tersedia', pages: [] });
        return;
      }

      const pages = files.map((file, index) => {
        const rawUrl = `${baseUrl}/${qualityPath}/${hash}/${file}`;
        return { index, url: proxyImageUrl(rawUrl, 'md'), rawUrl };
      });
      res.json({ pages });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat halaman chapter', pages: [] });
    }
  });

  // AniList GraphQL Search for 2-Way Tracker Binding
  app.get('/api/trackers/anilist/search', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      if (!q) {
        res.json({ results: [] });
        return;
      }
      const cacheKey = `anilist:${q.toLowerCase()}`;
      const cached = getCached<unknown>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }
      const query = `
        query ($search: String) {
          Page(perPage: 8) {
            media(search: $search, type: MANGA, sort: POPULARITY_DESC) {
              id
              title { romaji english native }
              chapters
              status
              averageScore
              countryOfOrigin
              coverImage { large }
              genres
            }
          }
        }
      `;
      const data = (await fetchJsonWithTimeout(ANILIST_GQL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables: { search: q } }),
      })) as {
        data?: {
          Page?: {
            media?: Array<{
              id: number;
              title: { romaji?: string; english?: string; native?: string };
              chapters?: number | null;
              status?: string;
              averageScore?: number | null;
              coverImage?: { large?: string };
              genres?: string[];
            }>;
          };
        };
      };

      const results = (data.data?.Page?.media || []).map((m) => ({
        remoteId: String(m.id),
        title: m.title.english || m.title.romaji || m.title.native || 'Unknown',
        chapters: m.chapters || 0,
        status: m.status || 'RELEASING',
        averageScore: m.averageScore ? Math.round(m.averageScore / 10) : 0,
        coverUrl: m.coverImage?.large ? proxyImageUrl(m.coverImage.large) : '',
        genres: m.genres || [],
      }));

      const payload = { results };
      setCached(cacheKey, payload, 300_000);
      res.json(payload);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'AniList error', results: [] });
    }
  });

  // Vite Dev Middleware or Static Production Serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        ...(process.env.DISABLE_HMR === 'true' ? { hmr: false } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const warmCatalogCache = async () => {
    try {
      await Promise.allSettled([
        withStaleWhileRevalidate('id_top_catalog_v3:all', 240_000, 1_200_000, () => buildTopCatalog('')),
        withStaleWhileRevalidate('id_live_updates_v1:all:1', 120_000, 600_000, () =>
          fetchLiveKomikIndoUpdates('all', 1),
        ),
        withStaleWhileRevalidate('id_browse_v3:komikindo_id:popular::all::false:0', 180_000, 900_000, () =>
          browseIndonesianWithFailover({
            sourceId: 'komikindo_id',
            mode: 'popular',
            q: '',
            format: 'all',
            genre: '',
            nsfw: false,
            offset: 0,
          }),
        ),
        getMangaDexTagMap(),
      ]);
    } catch {
      // background warmer never crashes server
    }
  };

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Xheaven server listening on http://0.0.0.0:${PORT}`);
    void warmCatalogCache();
    setInterval(() => {
      void warmCatalogCache();
    }, 180_000);
  });
}

startServer();
