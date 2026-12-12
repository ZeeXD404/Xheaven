const paletteCache = new Map<string, string>();

/**
 * Komikku Dynamic Cover Theme extractor:
 * Samples pixels from the cover image via canvas and computes a vibrant, high-contrast accent hex.
 */
export async function extractCoverAccent(coverUrl: string, fallbackHex = '#5393ff'): Promise<string> {
  if (!coverUrl) return fallbackHex;
  const cached = paletteCache.get(coverUrl);
  if (cached) return cached;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 32;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(fallbackHex);
          return;
        }
        ctx.drawImage(img, 0, 0, 24, 32);
        const data = ctx.getImageData(0, 0, 24, 32).data;

        let bestR = 83;
        let bestG = 147;
        let bestB = 255;
        let bestScore = -1;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          // Prefer saturated mid-luminance colors so buttons and highlights remain legible
          if (lum > 0.22 && lum < 0.78) {
            const score = sat * 2.2 + (1 - Math.abs(lum - 0.52));
            if (score > bestScore) {
              bestScore = score;
              bestR = r;
              bestG = g;
              bestB = b;
            }
          }
        }

        const hex =
          '#' +
          [bestR, bestG, bestB]
            .map((v) => Math.max(30, Math.min(235, v)).toString(16).padStart(2, '0'))
            .join('');
        paletteCache.set(coverUrl, hex);
        resolve(hex);
      } catch {
        resolve(fallbackHex);
      }
    };
    img.onerror = () => resolve(fallbackHex);
    img.src = coverUrl;
  });
}
