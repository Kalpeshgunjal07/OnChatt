import { isVideoMedia, normalizeApiUrl } from '../data/seedData';

const MIME_TO_EXT = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-m4v': '.m4v',
  'video/3gpp': '.3gp',
  'video/x-matroska': '.mkv',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.jpg',
  'image/heif': '.jpg',
};

const EXT_TO_MIME = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.m4v': 'video/x-m4v',
  '.3gp': 'video/3gpp',
  '.mkv': 'video/x-matroska',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function inferExtFromUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  const clean = uri.split('?')[0].split('#')[0];
  const match = clean.match(/(\.[a-z0-9]{2,5})$/i);
  if (!match) return '';
  const ext = match[1].toLowerCase();
  return EXT_TO_MIME[ext] ? ext : '';
}

export function normalizeUploadFile(asset, { prefix = 'media', forceVideo } = {}) {
  const uri = asset?.uri || '';
  const rawName = String(asset?.fileName || asset?.filename || '').trim();
  const rawMime = String(asset?.mimeType || '').trim().toLowerCase();
  const isVid =
    typeof forceVideo === 'boolean'
      ? forceVideo
      : asset?.type === 'video' ||
        asset?.mediaType === 'video' ||
        rawMime.startsWith('video/') ||
        isVideoMedia(uri) ||
        isVideoMedia(rawName);

  const nameExtMatch = rawName.match(/(\.[a-z0-9]{2,5})$/i);
  const nameExt = nameExtMatch ? nameExtMatch[1].toLowerCase() : '';
  const safeExt =
    (EXT_TO_MIME[nameExt] ? nameExt : '') ||
    MIME_TO_EXT[rawMime] ||
    inferExtFromUri(uri) ||
    (isVid ? '.mp4' : '.jpg');

  const safeName =
    nameExt && EXT_TO_MIME[nameExt]
      ? rawName
      : `${prefix}_${Date.now()}${safeExt}`;

  const safeMime =
    rawMime && rawMime !== 'application/octet-stream' && (rawMime.startsWith('video/') || rawMime.startsWith('image/'))
      ? rawMime
      : EXT_TO_MIME[safeExt] || (isVid ? 'video/mp4' : 'image/jpeg');

  return {
    uri,
    name: safeName,
    type: safeMime,
    isVideo: isVid,
  };
}

/**
 * Upload a local image/video asset using React Native's native XMLHttpRequest.
 *
 * Why XMLHttpRequest instead of fetch():
 * In Expo SDK 58, global fetch uses Expo's WinterCG convertFormDataAsync(), which
 * throws "Unsupported FormDataPart implementation" for RN { uri, name, type } parts.
 * XMLHttpRequest delegates to React Native's native OkHttp multipart streamer, which
 * handles Android content:// and file:// URIs directly without loading large videos
 * into JS memory and reports real upload progress.
 */
export function uploadMediaFile({
  apiUrl,
  authToken = '',
  asset,
  prefix = 'media',
  forceVideo,
  onProgress,
  timeoutMs = 180000,
}) {
  return new Promise((resolve, reject) => {
    const file = normalizeUploadFile(asset, { prefix, forceVideo });
    if (!file.uri) {
      reject(new Error('No media file selected.'));
      return;
    }

    const endpoint = `${normalizeApiUrl(apiUrl)}/api/media/upload`;
    const formData = new FormData();
    formData.append('file', {
      uri: file.uri,
      name: file.name,
      type: file.type,
    });

    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);
    xhr.timeout = timeoutMs;
    if (authToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
    }

    if (typeof onProgress === 'function' && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (event && event.lengthComputable && event.total > 0) {
          onProgress(Math.min(1, Math.max(0, event.loaded / event.total)));
        }
      };
    }

    xhr.onload = () => {
      let data = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.url) {
        resolve({
          ...data,
          media_type: data.media_type || (file.isVideo ? 'video' : 'image'),
          filename: data.filename || file.name,
        });
        return;
      }
      const detail =
        data?.detail ||
        data?.message ||
        (xhr.status === 401
          ? 'Please sign in again to upload media.'
          : xhr.status === 413
            ? 'File is too large to upload.'
            : `Upload failed (${xhr.status || 'unknown'}).`);
      reject(new Error(detail));
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading media. Check your connection.'));
    };

    xhr.ontimeout = () => {
      reject(new Error('Upload timed out. Try a smaller video or stronger connection.'));
    };

    xhr.send(formData);
  });
}
