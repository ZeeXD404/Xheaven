import type { KomikkuBackupPayload } from '../domain/models';

export function exportBackupJson(payload: KomikkuBackupPayload): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `xheaven-backup-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function parseBackupFile(file: File): Promise<KomikkuBackupPayload> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<KomikkuBackupPayload>;
  if (!parsed || (parsed.app !== 'xheaven-pwa' && parsed.app !== 'komikku-pwa') || !Array.isArray(parsed.library)) {
    throw new Error('Format file cadangan Xheaven tidak valid.');
  }
  return {
    version: parsed.version || 1,
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    app: 'xheaven-pwa',
    preferences: parsed.preferences!,
    categories: Array.isArray(parsed.categories) ? parsed.categories : [],
    library: parsed.library,
    chapterStates: parsed.chapterStates || {},
    history: Array.isArray(parsed.history) ? parsed.history : [],
    trackers: Array.isArray(parsed.trackers) ? parsed.trackers : [],
    feeds: Array.isArray(parsed.feeds) ? parsed.feeds : [],
  };
}
