export function parseTimestampMs(value, fallback = 0) {
  if (!value) return fallback;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export function sortExploreFeed(items, likedIds, sortMode = 'top') {
  const list = Array.isArray(items) ? [...items] : [];
  if (sortMode === 'recent') {
    return list.sort((a, b) => {
      const tsA = parseTimestampMs(a.created_at, Number(a.id) || 0);
      const tsB = parseTimestampMs(b.created_at, Number(b.id) || 0);
      if (tsB !== tsA) return tsB - tsA;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });
  }

  return list.sort((a, b) => {
    const likesA = (a.likes || 0) + (likedIds?.has(a.id) ? 1 : 0);
    const likesB = (b.likes || 0) + (likedIds?.has(b.id) ? 1 : 0);
    if (likesB !== likesA) return likesB - likesA;
    const tsA = parseTimestampMs(a.created_at, Number(a.id) || 0);
    const tsB = parseTimestampMs(b.created_at, Number(b.id) || 0);
    return tsB - tsA;
  });
}

export function buildCommentThreads(
  sampleComments = [],
  localComments = [],
  likedCommentIds,
  sortMode = 'top'
) {
  const mergedMap = new Map();
  [...sampleComments, ...localComments].forEach((raw, idx) => {
    if (!raw || raw.id == null) return;
    mergedMap.set(String(raw.id), {
      ...raw,
      likes: raw.likes || 0,
      likeCount: (raw.likes || 0) + (likedCommentIds?.has(raw.id) ? 1 : 0),
      isLiked: Boolean(likedCommentIds?.has(raw.id)),
      _ts: parseTimestampMs(raw.created_at, idx),
    });
  });

  const nodes = Array.from(mergedMap.values());
  const byId = new Map(nodes.map((n) => [String(n.id), n]));

  const resolveRootId = (comment) => {
    let curr = comment;
    const seen = new Set();
    while (curr?.parent_id != null && byId.has(String(curr.parent_id))) {
      const parentKey = String(curr.parent_id);
      if (seen.has(parentKey)) break;
      seen.add(parentKey);
      curr = byId.get(parentKey);
    }
    return String(curr.id);
  };

  const rootBuckets = new Map();
  nodes.forEach((c) => {
    if (c.parent_id == null || !byId.has(String(c.parent_id))) {
      rootBuckets.set(String(c.id), { ...c, replies: [] });
    }
  });

  nodes.forEach((c) => {
    if (c.parent_id != null && byId.has(String(c.parent_id))) {
      const rootKey = resolveRootId(c);
      const bucket = rootBuckets.get(rootKey);
      if (bucket && String(bucket.id) !== String(c.id)) {
        bucket.replies.push(c);
      } else {
        rootBuckets.set(String(c.id), { ...c, replies: [] });
      }
    }
  });

  const compare = (a, b) => {
    if (sortMode === 'recent') {
      if (b._ts !== a._ts) return b._ts - a._ts;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    }
    if (b.likeCount !== a.likeCount) return b.likeCount - a.likeCount;
    if (b._ts !== a._ts) return b._ts - a._ts;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  };

  const threads = Array.from(rootBuckets.values());
  threads.forEach((thread) => {
    thread.replies.sort(compare);
  });
  threads.sort(compare);

  return threads;
}
