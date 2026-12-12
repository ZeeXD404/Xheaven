import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  CornerDownRight,
  Eye,
  EyeOff,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { ChapterCommentItem, ChapterItem, MangaEntry } from '../domain/models';
import { toSafeDocId } from '../domain/interactors';
import { db, handleFirestoreError, OperationType } from '../core/firebase';
import { useKomikku } from '../data/KomikkuStore';

interface ChapterCommentsDrawerProps {
  manga: MangaEntry;
  chapter: ChapterItem;
  onClose: () => void;
  onCountChange?: (count: number) => void;
}

function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} hr lalu`;
  return new Date(ms).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function mapDocToComment(d: QueryDocumentSnapshot): ChapterCommentItem {
  const v = d.data();
  return {
    id: d.id,
    chapterKey: String(v.chapterKey || ''),
    authorUid: String(v.authorUid || ''),
    authorName: String(v.authorName || 'Pembaca Xheaven'),
    authorIsOwner: Boolean(v.authorIsOwner),
    body: String(v.body || ''),
    isSpoiler: Boolean(v.isSpoiler),
    replyToId: v.replyToId ? String(v.replyToId) : undefined,
    replyToName: v.replyToName ? String(v.replyToName) : undefined,
    createdAtMs: v.createdAt?.toMillis?.() || Date.now(),
  };
}

const PAGE_SIZE = 25;

export const ChapterCommentsDrawer: React.FC<ChapterCommentsDrawerProps> = ({
  manga,
  chapter,
  onClose,
  onCountChange,
}) => {
  const { user, emailVerified, isAdmin } = useKomikku();

  const chapterKey = useMemo(() => toSafeDocId(chapter.id), [chapter.id]);
  const safeMangaId = useMemo(() => toSafeDocId(manga.id), [manga.id]);

  const [comments, setComments] = useState<ChapterCommentItem[]>([]);
  const [threadCount, setThreadCount] = useState<number>(0);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [isSpoiler, setIsSpoiler] = useState(false);
  const [replyTarget, setReplyTarget] = useState<{ id: string; name: string } | null>(null);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});

  const loadComments = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const threadRef = doc(db, 'chapter_threads', chapterKey);
      const commentsRef = collection(db, 'chapter_threads', chapterKey, 'comments');
      const q = query(commentsRef, orderBy('createdAt', 'desc'), limit(PAGE_SIZE));

      const [threadSnap, commentsSnap] = await Promise.all([getDoc(threadRef), getDocs(q)]);
      const loaded = commentsSnap.docs.map(mapDocToComment);
      const countFromThread = threadSnap.exists()
        ? Math.max(loaded.length, Number(threadSnap.data().commentCount || 0))
        : loaded.length;

      setComments(loaded);
      setThreadCount(countFromThread);
      onCountChange?.(countFromThread);
      setLastDoc(commentsSnap.docs[commentsSnap.docs.length - 1] || null);
      setHasMore(commentsSnap.docs.length === PAGE_SIZE);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        try {
          handleFirestoreError(err, OperationType.LIST, `chapter_threads/${chapterKey}/comments`);
        } catch {
          setErrorMsg('Sesi Anda perlu verifikasi email untuk membuka diskusi bab ini.');
        }
      } else {
        setErrorMsg('Gagal memuat komentar. Periksa koneksi lalu coba lagi.');
      }
    } finally {
      setLoading(false);
    }
  }, [chapterKey, onCountChange]);

  useEffect(() => {
    setReplyTarget(null);
    setDraft('');
    setIsSpoiler(false);
    void loadComments();
  }, [loadComments]);

  const loadMoreComments = async () => {
    if (!lastDoc || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const commentsRef = collection(db, 'chapter_threads', chapterKey, 'comments');
      const q = query(commentsRef, orderBy('createdAt', 'desc'), startAfter(lastDoc), limit(PAGE_SIZE));
      const snap = await getDocs(q);
      const older = snap.docs.map(mapDocToComment);
      setComments((prev) => {
        const seen = new Set(prev.map((c) => c.id));
        return [...prev, ...older.filter((c) => !seen.has(c.id))];
      });
      setLastDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length === PAGE_SIZE);
    } catch {
      setErrorMsg('Gagal memuat komentar sebelumnya.');
    } finally {
      setLoadingMore(false);
    }
  };

  const handlePost = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBody = draft.trim();
    if (!cleanBody || submitting) return;
    if (!user || !emailVerified) {
      setErrorMsg('Masuk dan verifikasi akun terlebih dahulu untuk mengirim komentar.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    const commentId = toSafeDocId(`c_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const authorName = (
      user.displayName?.trim() ||
      user.email?.split('@')[0] ||
      'Pembaca Xheaven'
    ).slice(0, 60);

    const commitWithMode = async (createThread: boolean) => {
      const batch = writeBatch(db);
      const threadRef = doc(db, 'chapter_threads', chapterKey);
      const commentRef = doc(db, 'chapter_threads', chapterKey, 'comments', commentId);

      if (createThread) {
        batch.set(threadRef, {
          chapterKey,
          mangaId: safeMangaId,
          mangaTitle: (manga.title || 'Komik Xheaven').slice(0, 240),
          chapterNumber: String(chapter.chapterNumber || '0').slice(0, 32),
          commentCount: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(threadRef, {
          commentCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }

      const commentPayload: Record<string, unknown> = {
        commentId,
        chapterKey,
        authorUid: user.uid,
        authorName,
        authorIsOwner: isAdmin,
        body: cleanBody.slice(0, 600),
        isSpoiler,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (replyTarget) {
        commentPayload.replyToId = toSafeDocId(replyTarget.id);
        commentPayload.replyToName = replyTarget.name.slice(0, 60);
      }

      batch.set(commentRef, commentPayload);
      await batch.commit();
    };

    try {
      const threadSnap = await getDoc(doc(db, 'chapter_threads', chapterKey));
      try {
        await commitWithMode(!threadSnap.exists());
      } catch (innerErr) {
        const innerMsg = innerErr instanceof Error ? innerErr.message : String(innerErr);
        if (!threadSnap.exists() && innerMsg.toLowerCase().includes('already')) {
          await commitWithMode(false);
        } else {
          throw innerErr;
        }
      }

      const optimistic: ChapterCommentItem = {
        id: commentId,
        chapterKey,
        authorUid: user.uid,
        authorName,
        authorIsOwner: isAdmin,
        body: cleanBody.slice(0, 600),
        isSpoiler,
        replyToId: replyTarget ? toSafeDocId(replyTarget.id) : undefined,
        replyToName: replyTarget ? replyTarget.name.slice(0, 60) : undefined,
        createdAtMs: Date.now(),
      };

      setComments((prev) => [optimistic, ...prev]);
      const nextCount = threadCount + 1;
      setThreadCount(nextCount);
      onCountChange?.(nextCount);
      setDraft('');
      setIsSpoiler(false);
      setReplyTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        try {
          handleFirestoreError(err, OperationType.CREATE, `chapter_threads/${chapterKey}/comments/${commentId}`);
        } catch {
          setErrorMsg('Gagal mengirim komentar karena izin akun tidak memenuhi syarat.');
        }
      } else {
        setErrorMsg('Komentar gagal terkirim. Coba lagi sebentar.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (comment: ChapterCommentItem) => {
    if (!user || (!isAdmin && comment.authorUid !== user.uid) || deletingId) return;
    setDeletingId(comment.id);
    setErrorMsg(null);
    const commentRef = doc(db, 'chapter_threads', chapterKey, 'comments', comment.id);
    const threadRef = doc(db, 'chapter_threads', chapterKey);

    try {
      try {
        const batch = writeBatch(db);
        batch.delete(commentRef);
        batch.update(threadRef, {
          commentCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch {
        await deleteDoc(commentRef);
      }

      setComments((prev) => prev.filter((c) => c.id !== comment.id));
      const nextCount = Math.max(0, threadCount - 1);
      setThreadCount(nextCount);
      onCountChange?.(nextCount);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        try {
          handleFirestoreError(err, OperationType.DELETE, `chapter_threads/${chapterKey}/comments/${comment.id}`);
        } catch {
          setErrorMsg('Anda tidak memiliki izin untuk menghapus komentar ini.');
        }
      } else {
        setErrorMsg('Gagal menghapus komentar.');
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-stretch sm:justify-end"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <section
        aria-label="Diskusi Bab"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md h-[84dvh] sm:h-full rounded-t-3xl sm:rounded-none bg-zinc-950 text-white border-t sm:border-t-0 sm:border-l border-white/10 flex flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <MessageSquare className="w-4 h-4 text-purple-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold truncate">
                Diskusi Ch. {chapter.chapterNumber}
              </h2>
              <p className="text-[11px] text-white/60 truncate">
                {threadCount} komentar · {manga.title}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void loadComments()}
              title="Segarkan komentar"
              className="w-9 h-9 rounded-xl hover:bg-white/10 inline-flex items-center justify-center text-white/75"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Tutup diskusi"
              className="w-9 h-9 rounded-xl hover:bg-white/10 inline-flex items-center justify-center text-white/75"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Comments List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-white/60">
              <Loader2 className="w-5 h-5 animate-spin text-purple-400" />
              <span>Memuat diskusi bab...</span>
            </div>
          ) : comments.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <MessageSquare className="w-7 h-7 mx-auto text-white/30" />
              <p className="text-sm font-semibold text-white/85">Belum ada komentar di bab ini</p>
              <p className="text-xs text-white/55">
                Jadilah yang pertama berkomentar untuk membahas adegan atau teori chapter ini!
              </p>
            </div>
          ) : (
            <>
              {comments.map((c) => {
                const canDelete = Boolean(user && (isAdmin || c.authorUid === user.uid));
                const spoilerHidden = c.isSpoiler && !revealedSpoilers[c.id];
                return (
                  <article
                    key={c.id}
                    className="rounded-2xl bg-zinc-900/90 border border-white/10 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-white truncate max-w-[180px]">
                          {c.authorName}
                        </span>
                        {c.authorIsOwner && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-purple-500/20 border border-purple-400/35 text-[10px] font-bold text-purple-300">
                            <ShieldCheck className="w-3 h-3" />
                            Owner
                          </span>
                        )}
                        <span className="text-[11px] text-white/45">
                          · {formatRelativeTime(c.createdAtMs)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setReplyTarget({ id: c.id, name: c.authorName })}
                          className="px-2 py-1 rounded-lg hover:bg-white/10 text-[11px] font-semibold text-white/65 hover:text-white"
                        >
                          Balas
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            disabled={deletingId === c.id}
                            onClick={() => void handleDelete(c)}
                            title="Hapus komentar"
                            className="p-1.5 rounded-lg hover:bg-rose-500/20 text-white/50 hover:text-rose-300 disabled:opacity-40"
                          >
                            {deletingId === c.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {c.replyToName && (
                      <div className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-300/90 bg-purple-500/10 px-2 py-0.5 rounded-md">
                        <CornerDownRight className="w-3 h-3" />
                        <span>Membalas @{c.replyToName}</span>
                      </div>
                    )}

                    {spoilerHidden ? (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedSpoilers((prev) => ({ ...prev, [c.id]: true }))
                        }
                        className="w-full py-2 px-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs font-medium text-amber-300 flex items-center justify-center gap-2"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Komentar mengandung spoiler · Ketuk untuk lihat</span>
                      </button>
                    ) : (
                      <p className="text-xs sm:text-[13px] text-white/90 leading-relaxed whitespace-pre-wrap break-words">
                        {c.body}
                      </p>
                    )}
                  </article>
                );
              })}

              {hasMore && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadMoreComments()}
                  className="w-full h-10 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white/85 inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{loadingMore ? 'Memuat...' : 'Muat komentar lainnya'}</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => void handlePost(e)}
          className="p-3 border-t border-white/10 bg-zinc-950 space-y-2 shrink-0"
        >
          {replyTarget && (
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-purple-500/15 border border-purple-400/25 text-[11px] text-purple-200">
              <span className="truncate">Membalas @{replyTarget.name}</span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="p-0.5 hover:bg-white/10 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              maxLength={600}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Tulis pendapatmu tentang chapter ini..."
              className="flex-1 px-3 py-2 rounded-xl bg-zinc-900 border border-white/15 text-xs sm:text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:border-purple-400"
            />
            <button
              type="submit"
              disabled={!draft.trim() || submitting}
              title="Kirim komentar"
              className="h-11 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-40 transition-transform active:scale-95"
              style={{ backgroundColor: 'var(--k-accent)', color: 'var(--k-accent-fg)' }}
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">Kirim</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-white/55">
            <button
              type="button"
              onClick={() => setIsSpoiler((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors ${
                isSpoiler
                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                  : 'border-white/10 bg-zinc-900 text-white/65'
              }`}
            >
              {isSpoiler ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{isSpoiler ? 'Ditandai Spoiler' : 'Tandai Spoiler'}</span>
            </button>
            {draft.length > 400 && (
              <span className="font-mono-num">{draft.length}/600</span>
            )}
          </div>
        </form>
      </section>
    </div>
  );
};
