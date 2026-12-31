import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../components/Avatar';
import { CircleOutlineButton } from '../components/BentoCards';
import { HeartBurstOverlay } from '../components/HeartBurstOverlay';
import { PostCard } from '../components/PostCard';
import { PostDetailModal } from '../components/PostDetailModal';
import { CommentsSheet } from '../components/CommentsSheet';
import { HashtagScreen } from '../components/HashtagScreen';
import { SearchScreen } from '../components/SearchScreen';
import { VideoMemePlayer } from '../components/VideoMemePlayer';
import { getRelationshipMeta, resolveCreatorUser } from '../data/followUtils';
import { FONTS } from '../theme/fonts';
import {
  CURRENT_USER_ID,
  DEFAULT_API_URL,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';
import { buildCommentThreads, sortExploreFeed } from '../data/threadUtils';

function getTapTimestamp() {
  return Date.now();
}

export function ExploreScreen({
  feed,
  liked,
  likedComments,
  localCommentsByPost = {},
  contacts,
  followingIds,
  followerIds,
  memes = [],
  profileName = 'You',
  profileAvatarUrl = '',
  theme,
  apiUrl = DEFAULT_API_URL,
  authToken = '',
  loadingMore = false,
  refreshing = false,
  isScreenFocused = true,
  onToggleLike,
  onToggleCommentLike,
  savedPosts = [],
  onToggleSavePost,
  onToggleFollow,
  onOpenPost,
  onRequestShare,
  onLoadMore,
  onRefresh,
  onCreatePost,
  onOpenDrop,
  onAddComment,
  onShareMemeToContact,
  onOpenUserProfile,
  onUpdatePost,
  onDeletePost,
  onReportPost,
}) {
  const [searchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [feedSort, setFeedSort] = useState('top');
  const [shuffleSeed, setShuffleSeed] = useState(() => Math.floor(Math.random() * 100000) + 1);
  const [activePostId, setActivePostId] = useState(null);
  const [commentsPostId, setCommentsPostId] = useState(null);
  const [postMenuId, setPostMenuId] = useState(null);
  const [activeHashtag, setActiveHashtag] = useState(null);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [listHeight, setListHeight] = useState(520);
  const [pausedVideos, setPausedVideos] = useState(() => new Set());
  const isVideoFeedMode = category === 'Video';
  const [viewableIds, setViewableIds] = useState(() => new Set());
  const [viewabilityConfig] = useState(() => ({ itemVisiblePercentThreshold: 40 }));
  const [handleViewableItemsChanged] = useState(() => ({ viewableItems }) => {
    setViewableIds((prev) => {
      const next = new Set();
      viewableItems.forEach((v) => {
        if (v?.item?.id != null) next.add(v.item.id);
      });
      if (prev.size === next.size) {
        let same = true;
        next.forEach((id) => {
          if (!prev.has(id)) same = false;
        });
        if (same) return prev;
      }
      return next;
    });
  });

  const [followingServerFeed, setFollowingServerFeed] = useState(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeMediaUrl, setComposeMediaUrl] = useState(memes[0]?.url || '');
  const [composePreviewUri, setComposePreviewUri] = useState('');
  const [composeMediaType, setComposeMediaType] = useState(memes[0]?.media_type || 'video');
  const [composeCaption, setComposeCaption] = useState('');
  const [composeCategory, setComposeCategory] = useState('Video');
  const [composeUploading, setComposeUploading] = useState(false);
  const [composeUploadText, setComposeUploadText] = useState('');
  const [composeMediaItems, setComposeMediaItems] = useState([]);
  const [composeLocation, setComposeLocation] = useState('');
  const [composeHideLike, setComposeHideLike] = useState(false);
  const [composeCommentsOff, setComposeCommentsOff] = useState(false);
  const [composeError, setComposeError] = useState('');

  const feedListRef = useRef(null);
  const detailOpenLockRef = useRef(false);
  const singleTapTimerRef = useRef(null);
  const lastTapRef = useRef({ id: null, at: 0 });
  const [heartBurst, setHeartBurst] = useState({ postId: null, tick: 0 });

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  const clearPendingMediaTap = () => {
    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    lastTapRef.current = { id: null, at: 0 };
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const activePost = feed.find((item) => item.id === activePostId) || null;

  const mentionSuggestions = useMemo(() => {
    const match = composeCaption.match(/([#@])([^\s#@]*)$/);
    if (!match) return [];
    const query = match[2].toLowerCase();
    if (!query) return [];
    const people = [
      ...(contacts || []).map((contact) => ({
        key: `@${contact.handle || contact.name}`,
        label: contact.name || contact.handle,
        sub: contact.handle || 'Account',
        search: `@${(contact.handle || '').toLowerCase()} ${(contact.name || '').toLowerCase()}`.trim(),
      })),
      ...feed
        .filter((post) => post.handle)
        .map((post) => ({
          key: `@${post.handle}`,
          label: post.name,
          sub: post.handle,
          search: `@${post.handle.toLowerCase()} ${post.name.toLowerCase()}`.trim(),
        })),
    ];
    const tags = new Set();
    [...feed, ...memes].forEach((post) => {
      const text = post.caption || '';
      const found = text.match(/#([^\s#@]+)/g) || [];
      found.forEach((token) => tags.add(token.slice(1).toLowerCase()));
    });
    const tagSuggestions = [...tags]
      .filter((tag) => tag.startsWith(query))
      .slice(0, 6)
      .map((tag) => ({
        key: `#${tag}`,
        label: `#${tag}`,
        sub: 'Hashtag',
        search: `#${tag}`,
      }));
    const userSuggestions = people
      .filter((person) => person.search.includes(query))
      .slice(0, 8)
      .map((person) => ({ ...person, type: 'user' }));
    return [...tagSuggestions, ...userSuggestions].slice(0, 10);
  }, [composeCaption, contacts, feed, memes]);

  const applyMentionSuggestion = (item) => {
    const match = composeCaption.match(/([#@])([^\s#@]*)$/);
    if (!match) return;
    const before = composeCaption.slice(0, composeCaption.length - match[0].length);
    setComposeCaption(`${before}${item.key} `);
  };

  const likedFilterIds = category === 'Liked' ? liked : null;

  // Fast server-scoped Following feed fetch (multi-tenant safe at scale)
  useEffect(() => {
    if (category !== 'Following') return undefined;
    let active = true;
    fetch(`${apiUrl}/api/feed?mode=following&limit=30`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        setFollowingServerFeed(
          rows.map((post) => ({
            ...post,
            isBackend: true,
            media_type: post.media_type || (isVideoMedia(post.meme) ? 'video' : 'image'),
            sampleComments: Array.isArray(post.sampleComments) ? post.sampleComments : [],
          }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [category, apiUrl, authToken, followingIds]);

  const filteredFeed = useMemo(() => {
    const sourceList =
      category === 'Following' && Array.isArray(followingServerFeed)
        ? followingServerFeed
        : feed;
    const filtered = sourceList.filter((item) => {
      if (category === 'Liked' && !likedFilterIds?.has(item.id)) return false;
      if (category === 'Following') {
        const creator = resolveCreatorUser(item, contacts);
        if (!creator || !getRelationshipMeta(creator, followingIds, followerIds).isFollowing) {
          return false;
        }
      }
      if (category === 'Video') {
        if (!isVideoMedia(item.meme, item.media_type)) return false;
      } else if (
        category !== 'All' &&
        category !== 'Liked' &&
        category !== 'Following' &&
        item.category !== category
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        item.caption.toLowerCase().includes(normalizedQuery) ||
        item.name.toLowerCase().includes(normalizedQuery) ||
        item.handle.toLowerCase().includes(normalizedQuery)
      );
    });
    // Deterministic shuffle per session/refresh seed so posts & videos appear in fresh random order
    const arr = [...filtered];
    let s = shuffleSeed * 9301 + 49297;
    for (let i = arr.length - 1; i > 0; i -= 1) {
      s = (s * 9301 + 49297) % 233280;
      const j = s % (i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }, [feed, followingServerFeed, likedFilterIds, category, normalizedQuery, shuffleSeed, contacts, followingIds, followerIds]);

  const openPostDetail = (postId) => {
    clearPendingMediaTap();
    if (onOpenPost) {
      const targetPost = feed.find((item) => item.id === postId);
      if (targetPost) onOpenPost(targetPost);
      return;
    }
    // Fallback standalone mode: open immediately on single tap; ignore repeated taps
    if (detailOpenLockRef.current || activePostId !== null) return;
    detailOpenLockRef.current = true;
    setActivePostId(postId);
  };

  const handleMediaTap = (postId, isVideo = false) => {
    const now = getTapTimestamp();
    if (lastTapRef.current.id === postId && now - lastTapRef.current.at < 340) {
      clearPendingMediaTap();
      onToggleLike?.(postId, true);
      setHeartBurst((prev) => ({ postId, tick: prev.tick + 1 }));
      return;
    }

    clearPendingMediaTap();
    lastTapRef.current = { id: postId, at: now };
    singleTapTimerRef.current = setTimeout(() => {
      singleTapTimerRef.current = null;
      lastTapRef.current = { id: null, at: 0 };
      if (isVideo) {
        setPausedVideos((prev) => {
          const next = new Set(prev);
          if (next.has(postId)) next.delete(postId);
          else next.add(postId);
          return next;
        });
      } else {
        openPostDetail(postId);
      }
    }, 240);
  };

  const closePostDetail = () => {
    detailOpenLockRef.current = false;
    setActivePostId(null);
  };

  const appendComposeItems = (incoming) => {
    const merged = [...composeMediaItems, ...incoming].slice(0, 10);
    setComposeMediaItems(merged);
    if (composeMediaItems.length === 0 && incoming.length > 0) {
      const first = incoming[0];
      setComposeMediaUrl(first.url);
      setComposePreviewUri(first.preview_uri || '');
      setComposeMediaType(first.media_type);
      setComposeCategory(first.media_type === 'video' ? 'Video' : 'Image');
    }
    if (composeMediaItems.length + incoming.length > 10) {
      setComposeError('You can add up to 10 photos or videos.');
    }
  };

  const handlePickComposeMedia = async () => {
    setComposeError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        quality: 0.8,
        base64: true,
        multiple: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const assets = result.assets.slice(0, 10 - composeMediaItems.length);
      if (!assets.length) {
        setComposeError('You can add up to 10 photos or videos.');
        return;
      }

      const added = [];
      setComposeUploading(true);
      setComposeUploadText(`Uploading 0/${assets.length}`);
      for (let index = 0; index < assets.length; index += 1) {
        const asset = assets[index];
        const isVid = asset.type === 'video' || isVideoMedia(asset.uri);
        let uploaded = null;
        let uploadErrorDetail = '';
        try {
          const formData = new FormData();
          const rawName = asset.fileName || '';
          const safeName =
            rawName && /\.[a-z0-9]+$/i.test(rawName)
              ? rawName
              : `${isVid ? 'video' : 'meme'}_${Date.now()}${isVid ? '.mp4' : '.jpg'}`;
          formData.append('file', {
            uri: asset.uri,
            name: safeName,
            type: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
          });
          const res = await fetch(`${apiUrl}/api/media/upload`, {
            method: 'POST',
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
            body: formData,
          });
          if (res.ok) {
            uploaded = await res.json();
          } else {
            const errJson = await res.json().catch(() => null);
            uploadErrorDetail = errJson?.detail || `Upload failed (${res.status}).`;
          }
        } catch (err) {
          uploadErrorDetail = err?.message || 'Could not reach server.';
        }

        if (!uploaded) {
          if (isVid) {
            setComposeError(uploadErrorDetail || 'Video upload failed. Check server connection.');
            continue;
          }
          uploaded = {
            url: asset.base64
              ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
              : asset.uri,
            media_type: 'image',
            thumb_url: null,
          };
        }

        added.push({
          url: uploaded.url,
          preview_uri: asset.uri,
          media_type: uploaded.media_type || (isVid ? 'video' : 'image'),
          thumb_url: uploaded.thumb_url || null,
          width: asset.width,
          height: asset.height,
          duration: asset.duration,
        });
        setComposeUploadText(`Uploading ${index + 1}/${assets.length}`);
      }
      setComposeUploading(false);
      if (added.length) {
        appendComposeItems(added);
        setComposeError('');
      }
    } catch {
      setComposeUploading(false);
      setComposeError('Could not open gallery.');
    }
  };

  const handleRemoveComposeItem = (index) => {
    const next = composeMediaItems.filter((_, itemIndex) => itemIndex !== index);
    setComposeMediaItems(next);
    if (next.length > 0) {
      const first = next[0];
      setComposeMediaUrl(first.url);
      setComposePreviewUri(first.preview_uri || '');
      setComposeMediaType(first.media_type);
      setComposeCategory(first.media_type === 'video' ? 'Video' : 'Image');
    } else {
      setComposeMediaUrl('');
      setComposePreviewUri('');
    }
  };

  const handleMoveComposeItem = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= composeMediaItems.length) return;
    const next = [...composeMediaItems];
    [next[index], next[target]] = [next[target], next[index]];
    setComposeMediaItems(next);
    const first = next[0];
    setComposeMediaUrl(first.url);
    setComposePreviewUri(first.preview_uri || '');
    setComposeMediaType(first.media_type);
    setComposeCategory(first.media_type === 'video' ? 'Video' : 'Image');
  };

  const handlePublishMeme = async () => {
    const cleanCaption = composeCaption.trim();
    const items =
      composeMediaItems.length > 0
        ? composeMediaItems
        : composeMediaUrl
          ? [
              {
                url: composeMediaUrl,
                preview_uri: composePreviewUri,
                media_type: composeMediaType,
              },
            ]
          : [];
    if (!cleanCaption || items.length === 0 || composeUploading) return;
    const created = await onCreatePost?.({
      memeUrl: items[0].url,
      mediaType: items[0].media_type,
      caption: cleanCaption,
      category: items[0].media_type === 'video' ? 'Video' : composeCategory,
      mediaItems: items,
      location: composeLocation || null,
      hideLikeCount: composeHideLike,
      commentsDisabled: composeCommentsOff,
    });
    if (created) {
      setComposeOpen(false);
      setComposeCaption('');
      setComposePreviewUri('');
      setComposeMediaUrl('');
      setComposeMediaItems([]);
      setComposeLocation('');
      setComposeHideLike(false);
      setComposeCommentsOff(false);
      setComposeUploadText('');
      setComposeError('');
      setCategory('All');
      setFeedSort('recent');
      setTimeout(() => {
        feedListRef.current?.scrollToOffset({ offset: 0, animated: true });
      }, 60);
    }
  };

  const renderFeedPreview = (item) => {
    const threads = buildCommentThreads(
      item.sampleComments || [],
      localCommentsByPost[item.id] || [],
      likedComments,
      'recent'
    );
    const previewList = threads.slice(0, 3);

    return (
      <Pressable
        onPress={() => setCommentsPostId(item.id)}
        style={styles.threadPreviewPlain}
      >
        <Text style={[styles.commentsHeading, { color: theme.ink }]}>Comments</Text>
        {previewList.length === 0 ? (
          <Text style={{ color: theme.muted, fontSize: 12.5, fontFamily: FONTS.regular }}>
            Add a comment...
          </Text>
        ) : (
          previewList.map((c) => (
            <View key={c.id} style={styles.threadPreviewLine}>
              <Text style={[styles.threadPreviewAuthor, { color: theme.ink }]}>
                {c.author}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.threadPreviewText, { color: theme.inkSecondary }]}
              >
                {c.text}
              </Text>
              <View style={styles.threadPreviewLikes}>
                <Ionicons name="heart" size={11} color={theme.like} />
                <Text style={{ color: theme.muted, fontSize: 11, fontFamily: FONTS.bold }}>
                  {c.likeCount}
                </Text>
              </View>
            </View>
          ))
        )}
      </Pressable>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.canvas }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: theme.canvas },
        ]}
      >
        <View>
          <Text style={[styles.title, { color: theme.ink }]}>Explore</Text>
        </View>
        <View style={styles.headerRight}>
          {(onOpenDrop || onCreatePost) && (
            <Pressable
              onPress={() => {
                if (onOpenDrop) {
                  onOpenDrop();
                  return;
                }
                setComposeError('');
                setComposeOpen(true);
              }}
              style={[styles.dropCtaBtn, { backgroundColor: theme.accent }]}
              accessibilityLabel="Drop new post"
            >
              <Ionicons name="add" size={16} color="#ffffff" />
              <Text style={{ color: '#ffffff', fontSize: 12.5, fontFamily: FONTS.bold }}>
                Drop
              </Text>
            </Pressable>
          )}

          <CircleOutlineButton
            icon="search"
            onPress={() => setSearchModalOpen(true)}
            theme={theme}
            accessibilityLabel="Search"
          />
        </View>
      </View>

      {searchOpen && (
        <View
          style={[
            styles.searchBar,
            { backgroundColor: theme.surface2 },
          ]}
        >
          <Ionicons name="search" size={16} color={theme.muted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoFocus
            placeholder="Search captions or creators..."
            placeholderTextColor={theme.muted}
            style={[styles.searchInput, { color: theme.ink }]}
          />
          {Boolean(searchQuery) && (
            <Pressable onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={17} color={theme.muted} />
            </Pressable>
          )}
        </View>
      )}

      <View style={styles.catRow}>
        <ScrollView
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.catScroll}
        >
          {['All', 'Following', 'Video'].map((cat) => {
            const active = category === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setCategory(cat)}
                style={[
                  styles.catChip,
                  {
                    backgroundColor: active ? theme.heroBg || '#141517' : theme.surface,
                    borderColor: active ? theme.heroBg || '#141517' : theme.line,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 12.5,
                    fontFamily: FONTS.bold,
                    color: active ? theme.heroInk || '#FFFFFF' : theme.muted,
                  }}
                >
                  {cat}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        key={isVideoFeedMode ? 'explore-video-reels' : `explore-feed-${category}`}
        ref={feedListRef}
        data={filteredFeed}
        keyExtractor={(item) => String(item.id)}
        overScrollMode="never"
        style={{
          flex: 1,
          marginBottom: isVideoFeedMode ? 76 : 0,
        }}
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          if (h > 0 && h !== listHeight) setListHeight(h);
        }}
        pagingEnabled={isVideoFeedMode}
        disableIntervalMomentum={isVideoFeedMode}
        snapToInterval={isVideoFeedMode && listHeight > 0 ? listHeight : undefined}
        snapToAlignment={isVideoFeedMode ? 'start' : undefined}
        decelerationRate={isVideoFeedMode ? 'fast' : 'normal'}
        scrollEventThrottle={16}
        getItemLayout={
          isVideoFeedMode && listHeight > 0
            ? (_data, index) => ({
                length: listHeight,
                offset: listHeight * index,
                index,
              })
            : undefined
        }
        showsVerticalScrollIndicator={false}
        contentContainerStyle={
          isVideoFeedMode ? { padding: 0 } : styles.listContent
        }
        onScrollBeginDrag={clearPendingMediaTap}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={handleViewableItemsChanged}
        initialNumToRender={isVideoFeedMode ? 2 : 3}
        maxToRenderPerBatch={isVideoFeedMode ? 2 : 3}
        windowSize={isVideoFeedMode ? 3 : 5}
        removeClippedSubviews={false}
        refreshing={refreshing}
        onRefresh={() => {
          setShuffleSeed((prev) => prev + 1);
          onRefresh?.();
        }}
        onEndReachedThreshold={0.45}
        onEndReached={() => {
          if (category !== 'Liked' && category !== 'Following' && !normalizedQuery) {
            onLoadMore?.();
          }
        }}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={{ color: theme.muted, fontSize: 13.5, fontFamily: FONTS.medium }}>
              {category === 'Liked'
                ? 'You have not liked any memes yet.'
                : category === 'Following'
                  ? 'Follow friends to see their memes in this feed.'
                  : 'No memes match your filter.'}
            </Text>
          </View>
        }
        ListFooterComponent={
          loadingMore && category !== 'Liked' && category !== 'Following' && !normalizedQuery ? (
            <View style={styles.autoFooter}>
              <ActivityIndicator size="small" color={theme.accent} />
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const isLiked = liked.has(item.id);
          const commentsCount = item.comments + (localCommentsByPost[item.id]?.length || 0);
          const isVideo = isVideoMedia(item.meme, item.media_type);
          const isPaused = pausedVideos.has(item.id);
          const mediaUrl = resolveMediaUrl(item.meme, apiUrl);
          const creator = resolveCreatorUser(item, contacts);
          const creatorMeta = getRelationshipMeta(creator, followingIds, followerIds);

          if (isVideoFeedMode) {
            const isReelPlaying =
              isScreenFocused &&
              !activePostId &&
              !isPaused &&
              viewableIds.has(item.id);
            const isSaved = savedPosts.some(
              (p) => (p.url || p.meme) === item.meme
            );
            return (
              <View
                style={{
                  width: '100%',
                  height: listHeight,
                  backgroundColor: '#000000',
                  position: 'relative',
                }}
              >
                <Pressable
                  onPress={() => handleMediaTap(item.id, true)}
                  style={StyleSheet.absoluteFill}
                >
                  <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                    {isVideo ? (
                      <VideoMemePlayer
                        uri={mediaUrl}
                        style={{ width: '100%', height: listHeight }}
                        surfaceType="textureView"
                        autoPlay={isReelPlaying}
                        paused={!isReelPlaying}
                        loop
                        muted={false}
                        nativeControls={false}
                      />
                    ) : (
                      <Image
                        source={{ uri: mediaUrl }}
                        style={{ width: '100%', height: listHeight }}
                        resizeMode="cover"
                      />
                    )}
                  </View>
                  {heartBurst.postId === item.id && heartBurst.tick > 0 && (
                    <HeartBurstOverlay trigger={heartBurst.tick} />
                  )}
                </Pressable>

                <View
                  style={{
                    position: 'absolute',
                    right: 14,
                    bottom: 24,
                    zIndex: 15,
                    alignItems: 'center',
                    gap: 16,
                  }}
                >
                  <Pressable
                    onPress={() => onToggleLike(item.id)}
                    style={{ alignItems: 'center', gap: 3 }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        backgroundColor: 'rgba(0,0,0,0.42)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons
                        name={isLiked ? 'heart' : 'heart-outline'}
                        size={26}
                        color={isLiked ? theme.like : '#ffffff'}
                      />
                    </View>
                    <Text
                      style={{
                        color: '#ffffff',
                        fontSize: 12.5,
                        fontFamily: FONTS.bold,
                        textShadowColor: 'rgba(0, 0, 0, 0.92)',
                        textShadowOffset: { width: 0, height: 1 },
                        textShadowRadius: 6,
                      }}
                    >
                      {item.likes + (isLiked ? 1 : 0)}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => setCommentsPostId(item.id)}
                    style={{ alignItems: 'center', gap: 3 }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        backgroundColor: 'rgba(0,0,0,0.42)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons
                        name="chatbubble-outline"
                        size={24}
                        color="#ffffff"
                      />
                    </View>
                    <Text
                      style={{
                        color: '#ffffff',
                        fontSize: 12.5,
                        fontFamily: FONTS.bold,
                        textShadowColor: 'rgba(0, 0, 0, 0.92)',
                        textShadowOffset: { width: 0, height: 1 },
                        textShadowRadius: 6,
                      }}
                    >
                      {commentsCount}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => onRequestShare?.(item)}
                    style={{ alignItems: 'center', gap: 3 }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        backgroundColor: 'rgba(0,0,0,0.42)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons
                        name="paper-plane-outline"
                        size={23}
                        color="#ffffff"
                      />
                    </View>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      onToggleSavePost?.({
                        key: `explore-vid-${item.id}`,
                        url: item.meme,
                        media_type: 'video',
                        title: item.caption || 'Video',
                        author: item.name,
                        handle: item.handle,
                        sampleComments: item.sampleComments,
                      })
                    }
                    style={{ alignItems: 'center', gap: 3 }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        backgroundColor: 'rgba(0,0,0,0.42)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons
                        name={isSaved ? 'bookmark' : 'bookmark-outline'}
                        size={23}
                        color={isSaved ? '#1D9BF0' : '#ffffff'}
                      />
                    </View>
                  </Pressable>
                </View>

                <View
                  style={{
                    position: 'absolute',
                    left: 14,
                    right: 76,
                    bottom: 24,
                    zIndex: 15,
                    gap: 6,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Pressable
                      onPress={() => onOpenUserProfile?.(creator || item)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                    >
                      <View
                        style={{
                          borderRadius: 20,
                          borderWidth: 1.5,
                          borderColor: '#ffffff',
                        }}
                      >
                        <Avatar
                          person={creator || item}
                          size={34}
                          theme={{ ...theme, surface: '#111111' }}
                          apiUrl={apiUrl}
                        />
                      </View>
                      <Text
                        style={{
                          color: '#ffffff',
                          fontSize: 14.5,
                          fontFamily: FONTS.bold,
                          textShadowColor: 'rgba(0, 0, 0, 0.92)',
                          textShadowOffset: { width: 0, height: 1 },
                          textShadowRadius: 6,
                        }}
                      >
                        {item.name}
                      </Text>
                    </Pressable>
                    {Boolean(creator?.id) && (
                      <Pressable
                        onPress={() => onToggleFollow?.(creator.id)}
                        style={{
                          paddingVertical: 4,
                          paddingHorizontal: 12,
                          borderRadius: 999,
                          backgroundColor: creatorMeta.isFollowing
                            ? 'rgba(0,0,0,0.55)'
                            : 'rgba(0,0,0,0.48)',
                          borderWidth: 1,
                          borderColor: 'rgba(255,255,255,0.88)',
                        }}
                      >
                        <Text style={{ color: '#ffffff', fontSize: 11.5, fontFamily: FONTS.bold }}>
                          {creatorMeta.isFollowing ? 'Following' : 'Follow'}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                  {Boolean(item.caption) && (
                    <Text
                      style={{
                        color: '#ffffff',
                        fontSize: 13.5,
                        fontFamily: FONTS.regular,
                        textShadowColor: 'rgba(0, 0, 0, 0.92)',
                        textShadowOffset: { width: 0, height: 1 },
                        textShadowRadius: 6,
                      }}
                      numberOfLines={2}
                    >
                      {item.caption}
                    </Text>
                  )}
                </View>
              </View>
            );
          }

          const isVideoPlaying =
            !isPaused &&
            isScreenFocused &&
            activePostId === null &&
            commentsPostId === null &&
            postMenuId === null &&
            !composeOpen &&
            (viewableIds.size === 0 || viewableIds.has(item.id));
          const isSaved = savedPosts.some((p) => (p.url || p.meme) === item.meme);

          return (
            <PostCard
              post={item}
              author={creator}
              theme={theme}
              apiUrl={apiUrl}
              isLiked={isLiked}
              likeCount={item.likes + (isLiked ? 1 : 0)}
              commentsCount={commentsCount}
              isSaved={isSaved}
              isFollowing={creatorMeta.isFollowing}
              showFollow={Boolean(creatorMeta.canFollow && onToggleFollow)}
              isVideoPlaying={isVideoPlaying}
              onPressAuthor={() => onOpenUserProfile?.(creator || item)}
              onToggleFollow={() => onToggleFollow?.(creator)}
              onPressOptions={() => setPostMenuId(item.id)}
              onPressMedia={() => {
                if (isVideo) handleMediaTap(item.id, true);
              }}
              onToggleLike={() => onToggleLike?.(item.id)}
              onPressComment={() => setCommentsPostId(item.id)}
              onPressShare={() => onRequestShare?.(item)}
              onToggleSave={() => onToggleSavePost?.(item)}
              footerSlot={renderFeedPreview(item)}
            />
          );
        }}
      />

      <CommentsSheet
        item={(() => {
          const cp = feed.find((p) => p.id === commentsPostId);
          return cp
            ? {
                ...cp,
                key: String(cp.id),
                title: cp.caption || 'Post',
                author: cp.name,
              }
            : null;
        })()}
        contacts={contacts}
        likedCommentIds={likedComments}
        comments={(() => {
          const cp = feed.find((p) => p.id === commentsPostId);
          if (!cp) return [];
          const seen = new Set();
          const merged = [];
          [...(localCommentsByPost[cp.id] || []), ...(cp.sampleComments || [])].forEach((c) => {
            const k = String(c.id);
            if (!seen.has(k)) {
              seen.add(k);
              merged.push(c);
            }
          });
          return merged;
        })()}
        theme={theme}
        apiUrl={apiUrl}
        onAddComment={(_item, text, replyTo) => {
          const cp = feed.find((p) => p.id === commentsPostId);
          if (cp) {
            onAddComment?.(cp, {
              text,
              parentId: replyTo ? replyTo.parent_id || replyTo.id : null,
              replyToAuthor: replyTo?.author ?? null,
            });
          }
        }}
        onToggleCommentLike={(cid) => {
          const cp = feed.find((p) => p.id === commentsPostId);
          if (cp) onToggleCommentLike?.(cp, cid);
        }}
        onClose={() => setCommentsPostId(null)}
      />

      <HashtagScreen
        visible={Boolean(activeHashtag)}
        tag={activeHashtag}
        apiUrl={apiUrl}
        authToken={authToken}
        theme={theme}
        onSelectPost={(post) => {
          setActiveHashtag(null);
          openPostDetail(post.id);
        }}
        onClose={() => setActiveHashtag(null)}
      />

      <SearchScreen
        visible={searchModalOpen}
        apiUrl={apiUrl}
        theme={theme}
        onSelectUser={(user) => {
          setSearchModalOpen(false);
          onOpenUserProfile?.(user);
        }}
        onSelectTag={(tag) => {
          setSearchModalOpen(false);
          setActiveHashtag(tag);
        }}
        onSelectPost={(post) => {
          setSearchModalOpen(false);
          openPostDetail(post.id);
        }}
        onClose={() => setSearchModalOpen(false)}
      />

      {!onOpenPost && (
        <PostDetailModal
          post={activePost}
          liked={liked}
          likedComments={likedComments}
          localCommentsByPost={localCommentsByPost}
          contacts={contacts}
          followingIds={followingIds}
          followerIds={followerIds}
          profileName={profileName}
          theme={theme}
          apiUrl={apiUrl}
          onClose={closePostDetail}
          onToggleLike={onToggleLike}
          onToggleCommentLike={onToggleCommentLike}
          onToggleFollow={onToggleFollow}
          onAddComment={onAddComment}
          onRequestShare={onRequestShare}
          onShareMemeToContact={onShareMemeToContact}
          onOpenUserProfile={onOpenUserProfile}
        />
      )}

      {/* Drop New Meme Modal */}
      <Modal
        visible={composeOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setComposeOpen(false)}
      >
        <KeyboardAvoidingView
          style={[styles.shareOverlay, { backgroundColor: theme.overlay }]}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View
            style={[
              styles.dropModalCard,
              { backgroundColor: theme.surface, borderColor: theme.line },
            ]}
          >
            <View style={[styles.detailHeader, { borderBottomColor: theme.line }]}>
              <CircleOutlineButton
                icon="close"
                onPress={() => setComposeOpen(false)}
                theme={theme}
                accessibilityLabel="Close"
              />
              <Text style={[styles.authorName, { color: theme.ink, flex: 1, textAlign: 'center' }]}>
                Drop Meme
              </Text>
              <View style={{ width: 40 }} />
            </View>

            <ScrollView
              contentContainerStyle={styles.dropModalBody}
              keyboardShouldPersistTaps="handled"
            >
              <Pressable
                onPress={handlePickComposeMedia}
                style={[
                  styles.dropPickBox,
                  { backgroundColor: theme.surface2, borderColor: theme.lineStrong },
                ]}
              >
                {composeUploading ? (
                  <>
                    <ActivityIndicator size="small" color={theme.accent} />
                    <Text style={{ color: theme.muted, fontSize: 12.5, fontWeight: '600' }}>
                      Uploading media...
                    </Text>
                  </>
                ) : composeMediaUrl ? (
                  isVideoMedia(composePreviewUri || composeMediaUrl, composeMediaType) ? (
                    <VideoMemePlayer
                      uri={composePreviewUri || resolveMediaUrl(composeMediaUrl, apiUrl)}
                      style={styles.dropPreviewMedia}
                      autoPlay
                      paused={!composeOpen}
                      loop
                      muted
                      nativeControls={false}
                    />
                  ) : (
                    <Image
                      source={{ uri: composePreviewUri || resolveMediaUrl(composeMediaUrl, apiUrl) }}
                      style={styles.dropPreviewMedia}
                      resizeMode="cover"
                    />
                  )
                ) : (
                  <>
                    <Ionicons name="cloud-upload-outline" size={24} color={theme.accentInk} />
                    <Text style={{ color: theme.inkSecondary, fontSize: 13, fontWeight: '600' }}>
                      Pick photo or video meme
                    </Text>
                  </>
                )}
              </Pressable>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {memes.slice(0, 8).map((tpl, idx) => {
                  const isVid = tpl.media_type === 'video' || isVideoMedia(tpl.url);
                  const active = composeMediaUrl === tpl.url;
                  return (
                    <Pressable
                      key={`${tpl.url}-${idx}`}
                      onPress={() => {
                          appendComposeItems([
                            {
                              url: tpl.url,
                              preview_uri: '',
                              media_type: isVid ? 'video' : 'image',
                            },
                          ]);
                          setComposeError('');
                        }}
                      style={[
                        styles.dropTemplateChip,
                        {
                          backgroundColor: theme.surface2,
                          borderColor: active ? theme.accent : theme.line,
                        },
                      ]}
                    >
                      {isVid ? (
                        <Ionicons name="videocam" size={20} color={theme.accentInk} />
                      ) : (
                        <Image
                          source={{ uri: resolveMediaUrl(tpl.url, apiUrl) }}
                          style={styles.dropTemplateImg}
                        />
                      )}
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                {['Image', 'Video'].map((cat) => {
                  const active = composeCategory === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setComposeCategory(cat)}
                      style={[
                        styles.catChip,
                        {
                          backgroundColor: active ? theme.accentSoft : theme.surface2,
                          borderColor: active ? theme.accentBorder : theme.line,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: active ? theme.accentInk : theme.muted,
                        }}
                      >
                        {cat}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {composeMediaItems.length > 1 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {composeMediaItems.map((item, index) => (
                    <View key={`${item.url}-${index}`} style={styles.composeThumbWrap}>
                      <Image
                        source={{ uri: item.preview_uri || resolveMediaUrl(item.url, apiUrl) }}
                        style={styles.composeThumb}
                        resizeMode="cover"
                      />
                      <Pressable
                        onPress={() => handleRemoveComposeItem(index)}
                        style={styles.composeThumbRemove}
                        hitSlop={4}
                      >
                        <Ionicons name="close" size={12} color="#fff" />
                      </Pressable>
                      <View style={styles.composeMoveRow}>
                        <Pressable
                          onPress={() => handleMoveComposeItem(index, -1)}
                          disabled={index === 0}
                          style={[styles.composeMoveBtn, index === 0 && { opacity: 0.3 }]}
                        >
                          <Ionicons name="chevron-back" size={14} color={theme.ink} />
                        </Pressable>
                        <Pressable
                          onPress={() => handleMoveComposeItem(index, 1)}
                          disabled={index === composeMediaItems.length - 1}
                          style={[
                            styles.composeMoveBtn,
                            index === composeMediaItems.length - 1 && { opacity: 0.3 },
                          ]}
                        >
                          <Ionicons name="chevron-forward" size={14} color={theme.ink} />
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </ScrollView>
              )}

              <TextInput
                value={composeLocation}
                onChangeText={setComposeLocation}
                placeholder="Add location (optional)"
                placeholderTextColor={theme.muted}
                style={[
                  styles.dropCaptionInput,
                  {
                    minHeight: 44,
                    paddingVertical: 10,
                    backgroundColor: theme.surface2,
                    borderColor: theme.line,
                    color: theme.ink,
                  },
                ]}
              />

              <View style={{ gap: 8 }}>
                <Pressable
                  onPress={() => setComposeHideLike((value) => !value)}
                  style={[styles.toggleRow, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                >
                  <Text style={{ color: theme.ink, fontSize: 13, fontFamily: FONTS.medium }}>
                    Hide like count
                  </Text>
                  <View
                    style={[
                      styles.toggle,
                      { borderColor: theme.lineStrong },
                      composeHideLike && { backgroundColor: theme.accent, borderColor: theme.accent },
                    ]}
                  >
                    <View
                      style={[
                        styles.toggleDot,
                        composeHideLike && { transform: [{ translateX: 13 }] },
                      ]}
                    />
                  </View>
                </Pressable>
                <Pressable
                  onPress={() => setComposeCommentsOff((value) => !value)}
                  style={[styles.toggleRow, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                >
                  <Text style={{ color: theme.ink, fontSize: 13, fontFamily: FONTS.medium }}>
                    Turn off comments
                  </Text>
                  <View
                    style={[
                      styles.toggle,
                      { borderColor: theme.lineStrong },
                      composeCommentsOff && { backgroundColor: theme.accent, borderColor: theme.accent },
                    ]}
                  >
                    <View
                      style={[
                        styles.toggleDot,
                        composeCommentsOff && { transform: [{ translateX: 13 }] },
                      ]}
                    />
                  </View>
                </Pressable>
              </View>

              <TextInput
                value={composeCaption}
                onChangeText={setComposeCaption}
                multiline
                placeholder="Write a witty caption..."
                placeholderTextColor={theme.muted}
                style={[
                  styles.dropCaptionInput,
                  {
                    backgroundColor: theme.surface2,
                    borderColor: theme.line,
                    color: theme.ink,
                  },
                ]}
              />

              {mentionSuggestions.length > 0 && (
                <View
                  style={[
                    styles.mentionBox,
                    { backgroundColor: theme.surface, borderColor: theme.line },
                  ]}
                >
                  {mentionSuggestions.map((item) => (
                    <Pressable
                      key={item.key}
                      onPress={() => applyMentionSuggestion(item)}
                      style={[styles.mentionRow, { borderBottomColor: theme.line }]}
                    >
                      <Text style={{ color: theme.accentInk, fontSize: 13, fontFamily: FONTS.bold }}>
                        {item.key}
                      </Text>
                      <Text style={{ color: theme.ink, fontSize: 13, fontFamily: FONTS.medium }}>
                        {item.label}
                      </Text>
                      <Text style={{ color: theme.muted, fontSize: 11.5, fontFamily: FONTS.regular }}>
                        {item.sub}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}

              {composeUploading && (
                <Text style={{ color: theme.muted, fontSize: 12, fontFamily: FONTS.regular }}>
                  {composeUploadText}
                </Text>
              )}

              {Boolean(composeError) && (
                <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '600' }}>
                  {composeError}
                </Text>
              )}

              <Pressable
                onPress={handlePublishMeme}
                disabled={!composeCaption.trim() || !composeMediaUrl || composeUploading}
                style={[
                  styles.dropSubmitBtn,
                  {
                    backgroundColor: theme.accent,
                    opacity:
                      !composeCaption.trim() || !composeMediaUrl || composeUploading ? 0.45 : 1,
                  },
                ]}
              >
                <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>
                  Post to Explore
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
<Modal
        visible={postMenuId !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPostMenuId(null)}
      >
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }}
          onPress={() => setPostMenuId(null)}
        >
          <View
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              backgroundColor: theme.surface,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              padding: 16,
              gap: 4,
              paddingBottom: Platform.OS === 'ios' ? 34 : 20,
            }}
          >
            <View
              style={{
                width: 40,
                height: 4,
                borderRadius: 2,
                backgroundColor: theme.lineStrong,
                alignSelf: 'center',
                marginBottom: 8,
              }}
            />
            {(() => {
              const menuPost = feed.find((p) => p.id === postMenuId);
              if (!menuPost) return null;
              const isOwner = menuPost.author_id === CURRENT_USER_ID;
              return (
                <>
                  <Pressable
                    onPress={() => {
                      setPostMenuId(null);
                      onOpenUserProfile?.(menuPost);
                    }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 4 }}
                  >
                    <Ionicons name="person-circle-outline" size={22} color={theme.ink} />
                    <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.semibold }}>View Profile</Text>
                  </Pressable>
                  {!isOwner && (
                    <Pressable
                      onPress={() => {
                        setPostMenuId(null);
                        if (onReportPost) {
                          onReportPost(menuPost.id);
                        } else {
                          Alert.alert('Post reported', 'This post has been hidden from your feed.');
                        }
                      }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 4 }}
                    >
                      <Ionicons name="flag-outline" size={21} color="#EF4444" />
                      <Text style={{ color: '#EF4444', fontSize: 15, fontFamily: FONTS.semibold }}>Report this post</Text>
                    </Pressable>
                  )}
                  {isOwner && onUpdatePost && (
                    <Pressable
                      onPress={() => {
                        setPostMenuId(null);
                        openPostDetail(menuPost.id);
                      }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 4 }}
                    >
                      <Ionicons name="create-outline" size={21} color={theme.ink} />
                      <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.medium }}>Edit post</Text>
                    </Pressable>
                  )}
                  {isOwner && onDeletePost && (
                    <Pressable
                      onPress={() => {
                        setPostMenuId(null);
                        onDeletePost(menuPost.id);
                      }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 4 }}
                    >
                      <Ionicons name="trash-outline" size={21} color="#ef4444" />
                      <Text style={{ color: '#ef4444', fontSize: 15, fontFamily: FONTS.semibold }}>Delete post</Text>
                    </Pressable>
                  )}
                </>
              );
            })()}
          </View>
        </Pressable>
      </Modal>

    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dropCtaBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dropModalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    maxHeight: '88%',
  },
  dropModalBody: {
    padding: 16,
    gap: 12,
    paddingBottom: 24,
  },
  dropPickBox: {
    height: 160,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    gap: 6,
  },
  dropPreviewMedia: {
    width: '100%',
    height: '100%',
  },
  dropTemplateChip: {
    width: 58,
    height: 58,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  composeThumbWrap: {
    width: 54,
    height: 54,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#d9d9d9',
  },
  composeThumb: {
    width: '100%',
    height: '100%',
  },
  composeThumbRemove: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  composeMoveRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 3,
    paddingBottom: 3,
  },
  composeMoveBtn: {
    width: 24,
    height: 22,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mentionBox: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  mentionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  toggle: {
    width: 38,
    height: 22,
    borderRadius: 999,
    padding: 2,
    justifyContent: 'center',
  },
  toggleDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#ffffff',
  },
  dropTemplateImg: {
    width: '100%',
    height: '100%',
  },
  dropCaptionInput: {
    minHeight: 72,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  dropSubmitBtn: {
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedSortGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 2,
    borderRadius: 10,
    borderWidth: 1,
    gap: 2,
  },
  feedSortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  eyebrow: { fontSize: 10.5, fontFamily: FONTS.bold, letterSpacing: 0.7 },
  title: { fontSize: 22, fontFamily: FONTS.displayExtrabold, letterSpacing: -0.5 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 4,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 16,
  },
  searchInput: { flex: 1, fontSize: 14, fontFamily: FONTS.regular, paddingVertical: 0 },
  catRow: {
    paddingTop: 2,
  },
  catScroll: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
  },
  catChip: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  listContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 104,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  authorName: { fontSize: 14.5, fontFamily: FONTS.displayBold, letterSpacing: -0.2 },
  catBadge: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 999,
  },
  inlineFollowBtn: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  captionSaveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 2,
  },
  captionSaveBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  caption: {
    fontSize: 14.5,
    fontFamily: FONTS.regular,
    lineHeight: 20,
    letterSpacing: -0.1,
  },
  cardImgWrap: {
    width: '100%',
    position: 'relative',
    borderRadius: 16,
    overflow: 'hidden',
  },
  cardPhotoWrap: {
    height: 300,
  },
  cardVideoWrap: {
    height: 460,
  },
  cardImg: {
    width: '100%',
    height: 300,
    borderRadius: 16,
  },
  cardVideo: {
    width: '100%',
    height: 460,
    borderRadius: 16,
  },
  pausedBadgeOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.22)',
  },
  pausedCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoCardPoster: {
    width: '100%',
    height: 240,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    gap: 12,
  },
  videoBadgePill: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  playCircleBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
  pillActionBtn: {
    height: 42,
    paddingHorizontal: 14,
    borderRadius: 21,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 9,
    borderRadius: 9,
  },
  threadPreviewPlain: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 2,
    gap: 5,
  },
  commentsHeading: {
    fontSize: 12,
    fontFamily: FONTS.bold,
    marginBottom: 2,
  },
  threadPreviewLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  threadPreviewAuthor: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  threadPreviewText: {
    flex: 1,
    fontSize: 12.5,
  },
  threadPreviewLikes: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  postBtn: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
  },
  emptyBox: {
    padding: 32,
    alignItems: 'center',
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  shareOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  shareSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 6,
  },
  shareTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 8,
  },
  sharePersonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
  },
});
