import type { AppThemeId, ColorMode } from '../domain/models';

export interface KomikkuThemePalette {
  id: AppThemeId;
  name: string;
  tagline: string;
  previewSwatches: [string, string, string];
  light: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    border: string;
    text: string;
    textMuted: string;
    accent: string;
    accentFg: string;
    accentSoft: string;
    navBg: string;
  };
  dark: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    border: string;
    text: string;
    textMuted: string;
    accent: string;
    accentFg: string;
    accentSoft: string;
    navBg: string;
  };
}

export const KOMIKKU_THEMES: Record<AppThemeId, KomikkuThemePalette> = {
  tachiyomi: {
    id: 'tachiyomi',
    name: 'Tachiyomi',
    tagline: 'Klasik biru bersih',
    previewSwatches: ['#2979ff', '#f8fafc', '#0f131a'],
    light: {
      bg: '#f8fafc',
      surface: '#ffffff',
      surfaceAlt: '#f1f5f9',
      border: 'rgba(15, 23, 42, 0.1)',
      text: '#0f172a',
      textMuted: '#475569',
      accent: '#2979ff',
      accentFg: '#ffffff',
      accentSoft: 'rgba(41, 121, 255, 0.12)',
      navBg: 'rgba(255, 255, 255, 0.92)',
    },
    dark: {
      bg: '#0f131a',
      surface: '#171d27',
      surfaceAlt: '#1f2735',
      border: 'rgba(241, 245, 249, 0.1)',
      text: '#f1f5f9',
      textMuted: '#94a3b8',
      accent: '#5393ff',
      accentFg: '#071326',
      accentSoft: 'rgba(83, 147, 255, 0.16)',
      navBg: 'rgba(15, 19, 26, 0.94)',
    },
  },
  midnight_dusk: {
    id: 'midnight_dusk',
    name: 'Midnight Dusk',
    tagline: 'Biru malam & aksen magenta',
    previewSwatches: ['#f02475', '#16151d', '#242230'],
    light: {
      bg: '#fcf8fa',
      surface: '#ffffff',
      surfaceAlt: '#f7eef3',
      border: 'rgba(36, 17, 30, 0.1)',
      text: '#1c1018',
      textMuted: '#634959',
      accent: '#d81b60',
      accentFg: '#ffffff',
      accentSoft: 'rgba(216, 27, 96, 0.12)',
      navBg: 'rgba(252, 248, 250, 0.92)',
    },
    dark: {
      bg: '#16151d',
      surface: '#1f1e29',
      surfaceAlt: '#292736',
      border: 'rgba(255, 255, 255, 0.1)',
      text: '#f4eff5',
      textMuted: '#a69db3',
      accent: '#f02475',
      accentFg: '#ffffff',
      accentSoft: 'rgba(240, 36, 117, 0.18)',
      navBg: 'rgba(22, 21, 29, 0.94)',
    },
  },
  strawberry: {
    id: 'strawberry',
    name: 'Strawberry',
    tagline: 'Merah koral hangat',
    previewSwatches: ['#e11d48', '#fff5f6', '#211316'],
    light: {
      bg: '#fff8f8',
      surface: '#ffffff',
      surfaceAlt: '#fdecef',
      border: 'rgba(136, 19, 55, 0.1)',
      text: '#230d13',
      textMuted: '#6d444e',
      accent: '#e11d48',
      accentFg: '#ffffff',
      accentSoft: 'rgba(225, 29, 72, 0.12)',
      navBg: 'rgba(255, 248, 248, 0.92)',
    },
    dark: {
      bg: '#1b1114',
      surface: '#25181c',
      surfaceAlt: '#312025',
      border: 'rgba(255, 228, 232, 0.1)',
      text: '#fceef0',
      textMuted: '#b7949b',
      accent: '#fb7185',
      accentFg: '#28070f',
      accentSoft: 'rgba(251, 113, 133, 0.18)',
      navBg: 'rgba(27, 17, 20, 0.94)',
    },
  },
  tako: {
    id: 'tako',
    name: 'Tako',
    tagline: 'Ungu gelap & emas hangat',
    previewSwatches: ['#f3b375', '#21212e', '#6c5ce7'],
    light: {
      bg: '#f9f8fc',
      surface: '#ffffff',
      surfaceAlt: '#efedf7',
      border: 'rgba(33, 33, 46, 0.1)',
      text: '#1c1b29',
      textMuted: '#5e5b75',
      accent: '#6c5ce7',
      accentFg: '#ffffff',
      accentSoft: 'rgba(108, 92, 231, 0.12)',
      navBg: 'rgba(249, 248, 252, 0.92)',
    },
    dark: {
      bg: '#1b1b26',
      surface: '#242433',
      surfaceAlt: '#2e2e42',
      border: 'rgba(243, 179, 117, 0.14)',
      text: '#f5f3fa',
      textMuted: '#a6a4bd',
      accent: '#f3b375',
      accentFg: '#261807',
      accentSoft: 'rgba(243, 179, 117, 0.18)',
      navBg: 'rgba(27, 27, 38, 0.94)',
    },
  },
  yin_yang: {
    id: 'yin_yang',
    name: 'Yin Yang',
    tagline: 'Monokrom kontras tinggi',
    previewSwatches: ['#18181b', '#fafafa', '#a1a1aa'],
    light: {
      bg: '#fafafa',
      surface: '#ffffff',
      surfaceAlt: '#f4f4f5',
      border: 'rgba(24, 24, 27, 0.12)',
      text: '#09090b',
      textMuted: '#52525b',
      accent: '#18181b',
      accentFg: '#ffffff',
      accentSoft: 'rgba(24, 24, 27, 0.1)',
      navBg: 'rgba(250, 250, 250, 0.92)',
    },
    dark: {
      bg: '#111113',
      surface: '#19191d',
      surfaceAlt: '#242429',
      border: 'rgba(255, 255, 255, 0.13)',
      text: '#fafafa',
      textMuted: '#a1a1aa',
      accent: '#f4f4f5',
      accentFg: '#09090b',
      accentSoft: 'rgba(244, 244, 245, 0.14)',
      navBg: 'rgba(17, 17, 19, 0.94)',
    },
  },
  lavender: {
    id: 'lavender',
    name: 'Lavender',
    tagline: 'Pastel ungu lembut',
    previewSwatches: ['#8b5cf6', '#f7f5ff', '#1b1629'],
    light: {
      bg: '#f7f5ff',
      surface: '#ffffff',
      surfaceAlt: '#ede9fe',
      border: 'rgba(91, 33, 182, 0.12)',
      text: '#1e1435',
      textMuted: '#5e5080',
      accent: '#7c3aed',
      accentFg: '#ffffff',
      accentSoft: 'rgba(124, 58, 237, 0.12)',
      navBg: 'rgba(247, 245, 255, 0.92)',
    },
    dark: {
      bg: '#161224',
      surface: '#201b33',
      surfaceAlt: '#2b2444',
      border: 'rgba(196, 181, 253, 0.13)',
      text: '#f3f0ff',
      textMuted: '#aba0cc',
      accent: '#a78bfa',
      accentFg: '#160d2b',
      accentSoft: 'rgba(167, 139, 250, 0.18)',
      navBg: 'rgba(22, 18, 36, 0.94)',
    },
  },
  cloudburst: {
    id: 'cloudburst',
    name: 'Cloudburst',
    tagline: 'Langit badai & cyan dingin',
    previewSwatches: ['#0ea5e9', '#f2f7fa', '#0f1722'],
    light: {
      bg: '#f3f8fb',
      surface: '#ffffff',
      surfaceAlt: '#e6f0f7',
      border: 'rgba(12, 74, 110, 0.11)',
      text: '#0c2333',
      textMuted: '#47657a',
      accent: '#0284c7',
      accentFg: '#ffffff',
      accentSoft: 'rgba(2, 132, 199, 0.12)',
      navBg: 'rgba(243, 248, 251, 0.92)',
    },
    dark: {
      bg: '#0d151e',
      surface: '#14202e',
      surfaceAlt: '#1d2d3f',
      border: 'rgba(125, 211, 252, 0.12)',
      text: '#eef6fc',
      textMuted: '#8aa3b8',
      accent: '#38bdf8',
      accentFg: '#061c2c',
      accentSoft: 'rgba(56, 189, 248, 0.17)',
      navBg: 'rgba(13, 21, 30, 0.94)',
    },
  },
};

function hexToContrastFg(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? '#0f172a' : '#ffffff';
}

export function applyThemeToDocument(
  themeId: AppThemeId,
  colorMode: ColorMode,
  dynamicAccentHex?: string | null,
): void {
  const root = document.documentElement;
  const palette = KOMIKKU_THEMES[themeId] || KOMIKKU_THEMES.tachiyomi;
  const isDark = colorMode === 'dark' || colorMode === 'amoled';

  if (isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  if (colorMode === 'amoled') {
    root.classList.add('amoled');
  } else {
    root.classList.remove('amoled');
  }

  const tokens = isDark ? palette.dark : palette.light;
  root.style.setProperty('--k-bg', colorMode === 'amoled' ? '#000000' : tokens.bg);
  root.style.setProperty('--k-surface', colorMode === 'amoled' ? '#0b0d12' : tokens.surface);
  root.style.setProperty('--k-surface-alt', colorMode === 'amoled' ? '#141821' : tokens.surfaceAlt);
  root.style.setProperty('--k-border', tokens.border);
  root.style.setProperty('--k-text', tokens.text);
  root.style.setProperty('--k-text-muted', tokens.textMuted);
  root.style.setProperty('--k-nav-bg', colorMode === 'amoled' ? 'rgba(0,0,0,0.95)' : tokens.navBg);

  const activeAccent = dynamicAccentHex || tokens.accent;
  root.style.setProperty('--k-accent', activeAccent);
  root.style.setProperty('--k-accent-fg', dynamicAccentHex ? hexToContrastFg(dynamicAccentHex) : tokens.accentFg);
  root.style.setProperty(
    '--k-accent-soft',
    dynamicAccentHex ? `${dynamicAccentHex}28` : tokens.accentSoft,
  );
}
