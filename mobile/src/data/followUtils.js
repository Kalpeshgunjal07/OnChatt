import { CURRENT_USER_ID } from './seedData';

export function resolveCreatorUser(author, contacts = []) {
  if (!author) return null;
  const authorId =
    typeof author === 'string'
      ? author.toLowerCase()
      : String(author.author_id || author.user_id || author.id || '').toLowerCase();
  const authorHandle =
    typeof author === 'object'
      ? String(author.handle || author.author_handle || '').toLowerCase()
      : '';

  if (Array.isArray(contacts)) {
    const found = contacts.find(
      (c) =>
        (authorId && c.id?.toLowerCase() === authorId) ||
        (authorHandle && c.handle?.toLowerCase() === authorHandle)
    );
    if (found) return found;
  }

  if (typeof author === 'object' && (author.author_id || author.user_id)) {
    return {
      id: String(author.author_id || author.user_id),
      name: author.name || author.author_name || 'User',
      handle: author.handle || author.author_handle || '',
      avatar: author.avatar || (author.name || author.author_name || 'U')[0],
      avatar_url: author.avatar_url || '',
      color: author.color || '#1D9BF0',
      role: author.role || author.author_role || '',
      verified: Boolean(author.verified),
    };
  }
  return null;
}

export function getRelationshipMeta(
  person,
  followingIds,
  followerIds,
  viewerId = CURRENT_USER_ID
) {
  if (
    !person ||
    !person.id ||
    (viewerId && String(person.id).trim().toLowerCase() === String(viewerId).trim().toLowerCase())
  ) {
    return {
      canFollow: false,
      isFollowing: false,
      followsViewer: false,
      isMutual: false,
      followersCount: 0,
      label: '',
    };
  }

  const isFollowing = followingIds
    ? followingIds.has(person.id)
    : Boolean(person.is_following);
  const followsViewer = followerIds
    ? followerIds.has(person.id)
    : Boolean(person.follows_viewer);
  const isMutual = isFollowing && followsViewer;
  const label = isFollowing
    ? 'Following'
    : followsViewer
      ? 'Follow back'
      : 'Follow';

  return {
    canFollow: true,
    isFollowing,
    followsViewer,
    isMutual,
    followersCount: Number(person.followers_count || 0),
    label,
  };
}

export function getChatConnectionMeta(
  person,
  followingIds,
  followerIds,
  viewerId = CURRENT_USER_ID
) {
  if (!person || !person.id) {
    return {
      isSelf: false,
      isConnected: false,
      isFollowing: false,
      followsViewer: false,
      isMutual: false,
      isBlocked: false,
      relationLabel: '',
    };
  }
  const pidLow = String(person.id).trim().toLowerCase();
  const vidLow = viewerId ? String(viewerId).trim().toLowerCase() : '';
  const isSelf = Boolean(vidLow && pidLow === vidLow);
  const isBlocked = Boolean(person.is_blocked);
  const hasInSet = (setObj) => {
    if (!setObj) return false;
    if (setObj.has(person.id)) return true;
    for (const val of setObj) {
      if (String(val).trim().toLowerCase() === pidLow) return true;
    }
    return false;
  };
  const isFollowing = followingIds ? hasInSet(followingIds) : Boolean(person.is_following);
  const followsViewer = followerIds ? hasInSet(followerIds) : Boolean(person.follows_viewer);
  const isMutual = isFollowing && followsViewer;
  const isConnected = !isSelf && !isBlocked && (isFollowing || followsViewer);
  const relationLabel = isMutual
    ? 'Mutual'
    : followsViewer
      ? 'Follows you'
      : isFollowing
        ? 'Following'
        : '';

  return {
    isSelf,
    isConnected,
    isFollowing,
    followsViewer,
    isMutual,
    isBlocked,
    relationLabel,
  };
}

export function isPersonalPost(post, profile, viewerId = CURRENT_USER_ID) {
  if (!post) return false;
  const targetId = String(profile?.user_id || viewerId || CURRENT_USER_ID)
    .trim()
    .toLowerCase();
  if (post.author_id) {
    return String(post.author_id).trim().toLowerCase() === targetId;
  }
  const targetHandle = String(profile?.handle || '')
    .trim()
    .toLowerCase();
  const postHandle = String(post.handle || '')
    .trim()
    .toLowerCase();
  if (targetHandle && postHandle) {
    return postHandle === targetHandle;
  }
  const targetName = String(profile?.name || '')
    .trim()
    .toLowerCase();
  const postName = String(post.name || '')
    .trim()
    .toLowerCase();
  return Boolean(targetName && postName && postName === targetName);
}

export function mergePersonalPosts(
  personalPosts = [],
  feed = [],
  profile,
  viewerId = CURRENT_USER_ID
) {
  const byId = new Map();
  const appendIfPersonal = (post) => {
    if (!post || !isPersonalPost(post, profile, viewerId)) return;
    const existing = byId.get(post.id);
    byId.set(post.id, existing ? { ...existing, ...post } : post);
  };
  if (Array.isArray(feed)) {
    feed.forEach(appendIfPersonal);
  }
  if (Array.isArray(personalPosts)) {
    personalPosts.forEach(appendIfPersonal);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const tA = Date.parse(a.created_at || '') || 0;
    const tB = Date.parse(b.created_at || '') || 0;
    return tB - tA;
  });
}

export function groupStoriesByAuthor(stories = [], viewerId = CURRENT_USER_ID) {
  const byAuthor = new Map();
  if (Array.isArray(stories)) {
    stories.forEach((story) => {
      if (!story || !story.author_id) return;
      const key = String(story.author_id);
      if (!byAuthor.has(key)) {
        byAuthor.set(key, {
          author_id: key,
          author_name: story.author_name || key,
          author_handle: story.author_handle || '',
          author_avatar: story.author_avatar || key[0]?.toUpperCase() || '?',
          author_color: story.author_color || '#6258e8',
          stories: [],
        });
      }
      byAuthor.get(key).stories.push(story);
    });
  }

  let ownGroup = null;
  const others = [];
  const normalizedViewer = String(viewerId || CURRENT_USER_ID).trim().toLowerCase();
  byAuthor.forEach((group) => {
    const chronological = [...group.stories].reverse();
    const hasUnviewed = chronological.some((s) => !s.viewed_by_me);
    const enriched = { ...group, stories: chronological, hasUnviewed };
    if (String(group.author_id || '').trim().toLowerCase() === normalizedViewer) {
      ownGroup = enriched;
    } else {
      others.push(enriched);
    }
  });

  others.sort((a, b) => Number(b.hasUnviewed) - Number(a.hasUnviewed));
  return { ownGroup, otherGroups: others };
}

export function resolveProfileTarget(target, contacts = [], ownProfile = null) {
  if (!target) return null;
  if (typeof target === 'string') {
    const clean = target.trim();
    const matched =
      contacts.find(
        (c) =>
          c.id?.toLowerCase() === clean.toLowerCase() ||
          c.handle?.toLowerCase() === clean.toLowerCase() ||
          c.name?.toLowerCase() === clean.toLowerCase()
      ) || null;
    if (matched) return matched;
    if (
      clean.toLowerCase() === CURRENT_USER_ID ||
      (ownProfile?.name && clean.toLowerCase() === ownProfile.name.toLowerCase()) ||
      (ownProfile?.handle && clean.toLowerCase() === ownProfile.handle.toLowerCase())
    ) {
      return { id: CURRENT_USER_ID, ...ownProfile };
    }
    const slug = clean.replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    return {
      id: slug || clean.toLowerCase(),
      name: clean.replace(/^@/, ''),
      handle: clean.startsWith('@') ? clean : `@${slug || clean.toLowerCase()}`,
      avatar: (clean.replace(/^@/, '')[0] || '?').toUpperCase(),
      color: '#1D9BF0',
    };
  }

  const tid = String(target.id || target.author_id || target.user_id || target.host_id || '').trim();
  const thandle = String(target.handle || target.author_handle || '').trim();
  const tname = String(target.name || target.author_name || target.host_name || target.author || '').trim();

  if (
    tid.toLowerCase() === CURRENT_USER_ID ||
    (ownProfile?.handle && thandle.toLowerCase() === ownProfile.handle.toLowerCase()) ||
    (ownProfile?.name && tname.toLowerCase() === ownProfile.name.toLowerCase())
  ) {
    return { id: CURRENT_USER_ID, ...ownProfile };
  }

  const found =
    contacts.find(
      (c) =>
        (tid && c.id?.toLowerCase() === tid.toLowerCase()) ||
        (thandle && c.handle?.toLowerCase() === thandle.toLowerCase()) ||
        (tname && c.name?.toLowerCase() === tname.toLowerCase())
    ) || null;
  if (found) return found;

  const fallbackId =
    tid ||
    thandle.replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_]/g, '') ||
    tname.toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (!fallbackId && !tname) return null;

  return {
    id: fallbackId,
    name: tname || thandle || 'Creator',
    handle: thandle || `@${fallbackId}`,
    avatar: target.avatar || target.author_avatar || (tname[0] || '?').toUpperCase(),
    color: target.color || target.author_color || '#1D9BF0',
    role: target.role || target.author_role || target.host_role || 'Member',
    verified: Boolean(target.verified),
    bio: target.bio || '',
    specialty: target.specialty || '',
  };
}
