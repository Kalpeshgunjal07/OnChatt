export const GLOBAL_CHAT_THEME_KEY = 'onchatt_chat_theme_global_v1';

export const LEGACY_DIM_OPACITY_MAP = {
  subtle: 0.14,
  medium: 0.32,
  strong: 0.54,
};

export const WALLPAPER_MIN_SCALE = 1;
export const WALLPAPER_MAX_SCALE = 3;
export const WALLPAPER_MIN_OPACITY = 0.15;
export const WALLPAPER_MAX_OPACITY = 1;
export const WALLPAPER_MIN_DIM = 0;
export const WALLPAPER_MAX_DIM = 0.75;

export const DEFAULT_CHAT_THEME = {
  presetId: 'default',
  imageUri: '',
  imageScale: 1,
  imagePanX: 0,
  imagePanY: 0,
  imageOpacity: 1,
  dimLevel: 'medium',
  dimOpacity: 0.28,
  bubbleColor: '',
};

export function getChatThemeKey(contactId) {
  return `onchatt_chat_theme_v1_${String(contactId || 'default').trim().toLowerCase()}`;
}

export function clamp(value, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

/**
 * Clamp normalized pan offsets (fractions of container width/height)
 * so a zoomed cover image never reveals blank edges.
 *
 * When React Native applies transform: [{ translateX }, { translateY }, { scale }]
 * around the center, the maximum safe pixel offset is W * (scale - 1) / 2,
 * which equals (scale - 1) / 2 in normalized units.
 */
export function clampWallpaperPan(panX, panY, scale) {
  const safeScale = clamp(scale, WALLPAPER_MIN_SCALE, WALLPAPER_MAX_SCALE);
  const maxNorm = Math.max(0, (safeScale - 1) / 2);
  if (maxNorm === 0) {
    return { panX: 0, panY: 0 };
  }
  return {
    panX: clamp(panX, -maxNorm, maxNorm) || 0,
    panY: clamp(panY, -maxNorm, maxNorm) || 0,
  };
}

export function normalizeChatTheme(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CHAT_THEME };
  }
  const imageScale = clamp(
    raw.imageScale ?? DEFAULT_CHAT_THEME.imageScale,
    WALLPAPER_MIN_SCALE,
    WALLPAPER_MAX_SCALE
  );
  const { panX, panY } = clampWallpaperPan(
    raw.imagePanX ?? DEFAULT_CHAT_THEME.imagePanX,
    raw.imagePanY ?? DEFAULT_CHAT_THEME.imagePanY,
    imageScale
  );
  const imageOpacity = clamp(
    raw.imageOpacity ?? DEFAULT_CHAT_THEME.imageOpacity,
    WALLPAPER_MIN_OPACITY,
    WALLPAPER_MAX_OPACITY
  );
  const legacyDim =
    typeof raw.dimLevel === 'string' && raw.dimLevel in LEGACY_DIM_OPACITY_MAP
      ? LEGACY_DIM_OPACITY_MAP[raw.dimLevel]
      : DEFAULT_CHAT_THEME.dimOpacity;
  const dimOpacity = clamp(
    raw.dimOpacity !== undefined && raw.dimOpacity !== null ? raw.dimOpacity : legacyDim,
    WALLPAPER_MIN_DIM,
    WALLPAPER_MAX_DIM
  );
  const dimLevel = dimOpacity < 0.22 ? 'subtle' : dimOpacity < 0.44 ? 'medium' : 'strong';

  return {
    presetId: typeof raw.presetId === 'string' && raw.presetId ? raw.presetId : 'default',
    imageUri: typeof raw.imageUri === 'string' ? raw.imageUri.trim() : '',
    imageScale: Number(imageScale.toFixed(3)),
    imagePanX: Number(panX.toFixed(4)) || 0,
    imagePanY: Number(panY.toFixed(4)) || 0,
    imageOpacity: Number(imageOpacity.toFixed(3)),
    dimLevel,
    dimOpacity: Number(dimOpacity.toFixed(3)),
    bubbleColor: typeof raw.bubbleColor === 'string' ? raw.bubbleColor : '',
  };
}

export function getWallpaperTransform(settings, width, height) {
  const safeScale = clamp(
    settings?.imageScale ?? 1,
    WALLPAPER_MIN_SCALE,
    WALLPAPER_MAX_SCALE
  );
  const { panX, panY } = clampWallpaperPan(
    settings?.imagePanX ?? 0,
    settings?.imagePanY ?? 0,
    safeScale
  );
  const w = Number(width) > 0 ? Number(width) : 0;
  const h = Number(height) > 0 ? Number(height) : 0;
  return {
    scale: safeScale,
    translateX: Math.round(panX * w) || 0,
    translateY: Math.round(panY * h) || 0,
  };
}

export function isRemoteOrUploadedUri(uri) {
  const clean = String(uri || '').trim().toLowerCase();
  if (!clean) return false;
  return (
    clean.startsWith('http://') ||
    clean.startsWith('https://') ||
    clean.startsWith('/media/')
  );
}
