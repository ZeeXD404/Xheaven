import JSZip from 'jszip';
import type { ChapterItem, MangaEntry, MangaFormat, ReaderPage } from '../domain/models';
import { toSafeDocId } from '../domain/interactors';
import { saveLocalImportedManga } from '../core/offlineDb';

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function guessMime(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function importCbzOrImagesToLocalSource(
  files: FileList | File[],
  options: { title: string; format: MangaFormat; author?: string },
): Promise<{ manga: MangaEntry; chapters: ChapterItem[]; pagesByChapter: Record<string, ReaderPage[]> }> {
  const fileArray = Array.from(files);
  if (fileArray.length === 0) {
    throw new Error('Tidak ada file yang dipilih.');
  }

  const mangaId = toSafeDocId(`local_import_${Date.now()}_${options.title.slice(0, 24)}`);
  const chapters: ChapterItem[] = [];
  const pagesByChapter: Record<string, ReaderPage[]> = {};

  const archiveFiles = fileArray.filter((f) => /\.(cbz|zip)$/i.test(f.name)).sort((a, b) => naturalCompare(a.name, b.name));
  const imageFiles = fileArray.filter((f) => IMAGE_EXT_REGEX.test(f.name)).sort((a, b) => naturalCompare(a.name, b.name));

  let firstCoverUrl = '/assets/aistudio/file_000000001bf08211bb464368ca83c415_57ab2e29.png';

  if (archiveFiles.length > 0) {
    for (let idx = 0; idx < archiveFiles.length; idx++) {
      const archive = archiveFiles[idx];
      const zip = await JSZip.loadAsync(archive);
      const imageEntries = Object.values(zip.files)
        .filter((entry) => !entry.dir && IMAGE_EXT_REGEX.test(entry.name) && !entry.name.startsWith('__MACOSX'))
        .sort((a, b) => naturalCompare(a.name, b.name));

      const pages: ReaderPage[] = [];
      for (let p = 0; p < imageEntries.length; p++) {
        const entry = imageEntries[p];
        const rawBytes = await entry.async('uint8array');
        const blob = new Blob([rawBytes.buffer as ArrayBuffer], { type: guessMime(entry.name) });
        const dataUrl = await blobToDataUrl(blob);
        pages.push({ index: p, url: dataUrl });
      }

      if (pages.length > 0) {
        if (idx === 0) firstCoverUrl = pages[0].url;
        const chId = toSafeDocId(`${mangaId}_ch_${idx + 1}`);
        const cleanName = archive.name.replace(/\.(cbz|zip)$/i, '');
        chapters.push({
          id: chId,
          remoteId: chId,
          mangaId,
          sourceId: 'local',
          sourceName: 'Local CBZ',
          chapterNumber: String(idx + 1),
          title: cleanName,
          lang: 'id',
          scanlator: 'Local Archive',
          pageCount: pages.length,
          publishedAt: new Date().toISOString(),
          downloaded: true,
        });
        pagesByChapter[chId] = pages;
      }
    }
  } else if (imageFiles.length > 0) {
    const pages: ReaderPage[] = [];
    for (let p = 0; p < imageFiles.length; p++) {
      const dataUrl = await blobToDataUrl(imageFiles[p]);
      pages.push({ index: p, url: dataUrl });
    }
    firstCoverUrl = pages[0].url;
    const chId = toSafeDocId(`${mangaId}_ch_1`);
    chapters.push({
      id: chId,
      remoteId: chId,
      mangaId,
      sourceId: 'local',
      sourceName: 'Local Images',
      chapterNumber: '1',
      title: 'Chapter 1',
      lang: 'id',
      scanlator: 'Local Folder',
      pageCount: pages.length,
      publishedAt: new Date().toISOString(),
      downloaded: true,
    });
    pagesByChapter[chId] = pages;
  }

  if (chapters.length === 0) {
    throw new Error('Tidak ditemukan halaman gambar valid di dalam file CBZ/ZIP atau folder.');
  }

  const manga: MangaEntry = {
    id: mangaId,
    remoteId: mangaId,
    sourceId: 'local',
    sourceName: 'Local Source',
    title: options.title.trim() || 'Komik Lokal',
    author: options.author?.trim() || 'Arsip Lokal',
    format: options.format,
    status: 'completed',
    coverUrl: firstCoverUrl,
    description: `Diimpor dari perangkat (${chapters.length} chapter, ${Object.values(pagesByChapter).reduce((s, p) => s + p.length, 0)} halaman).`,
    lang: 'id',
    genres: ['Local', options.format === 'manhwa' ? 'Webtoon' : options.format === 'manhua' ? 'Manhua' : 'Manga'],
    categoryIds: ['cat_default'],
    readerModeOverride: options.format === 'manhwa' || options.format === 'manhua' ? 'long_strip' : 'rtl',
    unreadCount: chapters.length,
    lastChapterTitle: chapters[chapters.length - 1]?.title,
  };

  await saveLocalImportedManga({
    id: mangaId,
    manga,
    chapters: chapters.reverse(),
    pagesByChapter,
    createdAt: Date.now(),
  });

  return { manga, chapters, pagesByChapter };
}
