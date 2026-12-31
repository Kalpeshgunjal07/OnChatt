let cachedLiveMemes = null;

export async function fetchLiveMemeCatalog() {
  if (cachedLiveMemes && cachedLiveMemes.length > 0) {
    return cachedLiveMemes;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const response = await fetch('https://api.imgflip.com/get_memes', {
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      return [];
    }

    const json = await response.json();
    const rawMemes = json?.data?.memes;
    if (!Array.isArray(rawMemes) || rawMemes.length === 0) {
      return [];
    }

    const liveItems = rawMemes.slice(0, 60).map((item) => ({
      url: item.url,
      title: item.name || 'Meme',
      tag: 'Image',
      media_type: 'image',
    }));

    cachedLiveMemes = liveItems;
    return cachedLiveMemes;
  } catch {
    return [];
  }
}

export function buildMemePickerBatch(existingList, templates, count = 10) {
  const pool = Array.isArray(templates) ? templates.filter((t) => Boolean(t?.url)) : [];
  if (pool.length === 0) return [];

  const startIndex = existingList.length;
  const remaining = Math.max(0, pool.length - startIndex);
  if (remaining === 0) return [];

  const take = Math.min(count, remaining);
  const items = [];
  for (let i = 0; i < take; i += 1) {
    const idx = startIndex + i;
    const template = pool[idx];
    const mediaType = template.media_type || 'image';
    items.push({
      key: `meme-pick-${idx}-${template.url}`,
      url: template.url,
      media_type: mediaType,
      title: template.title || 'Meme',
      tag: mediaType === 'video' ? 'Video' : 'Image',
      subtitle: template.caption || '',
      author_id: template.author_id || '',
      author: template.author || template.name || '',
      handle: template.handle || '',
      sampleComments: Array.isArray(template.sampleComments) ? template.sampleComments : [],
    });
  }

  return items;
}
