import Constants from 'expo-constants';

export const CURRENT_USER_ID = 'kalpesh';

export const DEFAULT_API_URL =
  Constants.expoConfig?.extra?.apiUrl ||
  Constants.manifest2?.extra?.expoClient?.extra?.apiUrl ||
  'https://onchatt.onrender.com';

export function normalizeApiUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_API_URL;
}

export function toWsUrl(apiUrl) {
  const clean = normalizeApiUrl(apiUrl);
  if (clean.startsWith('https://')) {
    return `wss://${clean.slice(8)}`;
  }
  if (clean.startsWith('http://')) {
    return `ws://${clean.slice(7)}`;
  }
  return clean;
}

export function resolveMediaUrl(url, apiBase = DEFAULT_API_URL) {
  if (!url || typeof url !== 'string') return '';
  if (url.startsWith('/media/')) {
    return `${normalizeApiUrl(apiBase)}${url}`;
  }
  return url;
}

export function isVideoMedia(url, mediaType) {
  if (mediaType === 'video') return true;
  if (!url || typeof url !== 'string') return false;
  const clean = url.toLowerCase().split('?')[0];
  return (
    clean.startsWith('data:video/') ||
    clean.endsWith('.mp4') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.mov') ||
    clean.endsWith('.m4v') ||
    clean.endsWith('.3gp') ||
    clean.endsWith('.mkv') ||
    clean.includes('/media/videos/')
  );
}

export const COMMUNITY_ROLES = ['Creator', 'Influencer', 'Actor', 'Member'];
export const COMMUNITY_CATEGORIES = ['All', 'Joined', 'Creator', 'Influencer', 'Actor', 'Open'];
export const COMMUNITY_POST_KINDS = ['Update', 'Collab', 'Drop', 'Question'];

export const emojiPresets = [
  '😂', '😭', '🔥', '💀', '✨', '🙌', '👀', '💯',
  '😎', '🤝', '🫶', '☕', '🎮', '🚀', '🎉', '😅',
  '🫡', '🤯', '🥳', '❤️', '👏', '🤔', '😴', '⚡',
];

export const STORY_SWATCHES = ['#1D9BF0', '#0A0B0E', '#F97316', '#0F766E', '#E11D48'];
