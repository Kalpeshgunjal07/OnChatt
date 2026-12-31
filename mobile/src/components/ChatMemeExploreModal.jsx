import { useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getModalTopInset } from '../utils/safeArea';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';
import { PostOptionsSheet } from './PostOptionsSheet';
import { CommentsSheet } from './CommentsSheet';
import { ShareMemeSheet } from './ShareMemeSheet';
import { VideoMemePlayer } from './VideoMemePlayer';
import { FONTS } from '../theme/fonts';
import {
  DEFAULT_API_URL,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';
import { buildMemePickerBatch } from '../data/memeService';

const FILTER_TABS = ['All', 'Images', 'Video'];

function buildInitialCards(initialItem, memes) {
  const base = buildMemePickerBatch([], memes, Math.max(60, (memes || []).length));
  if (!initialItem?.url) return base;
  const isVid = isVideoMedia(initialItem.url, initialItem.media_type);
  const lead = {
    key: `chat-initial-${initialItem.url}`,
    url: initialItem.url,
    media_type: isVid ? 'video' : 'image',
    title:
      initialItem.title ||
      (initialItem.author ? `Shared by ${initialItem.author}` : 'Shared post'),
    subtitle:
      initialItem.subtitle ||
      (initialItem.time ? `From chat · ${initialItem.time}` : 'From chat'),
    author: initialItem.author || '',
    sampleComments: Array.isArray(initialItem.sampleComments)
      ? initialItem.sampleComments
      : [],
    isFromChat: true,
  };
  return [lead, ...base.filter((item) => item.url !== initialItem.url)];
}

function ChatMemeExploreBody({
  activeContact,
  contacts = [],
  memes,
  initialItem = null,
  apiUrl = DEFAULT_API_URL,
  theme,
  onSendMeme,
  onSendMemeToContact,
  onOpenUserProfile,
  savedPosts = [],
  onToggleSavePost,
  onClose,
}) {
  const insets = useSafeAreaInsets();
  const swipeBack = useSwipeBack(onClose);
  const isViewerMode = Boolean(initialItem?.url);

  const [searchQuery, setSearchQuery] = useState('');
  const [mediaFilter, setMediaFilter] = useState('All');
  const [cards, setCards] = useState(() => buildInitialCards(initialItem, memes));
  const [loadingMore, setLoadingMore] = useState(false);
  const [shareItem, setShareItem] = useState(null);
  const [commentsItemKey, setCommentsItemKey] = useState(null);
  const [commentsByKey, setCommentsByKey] = useState({});
  const [likedCommentIds, setLikedCommentIds] = useState(() => new Set());
  const [sentKeys, setSentKeys] = useState(() => new Set());
  const [likedKeys, setLikedKeys] = useState(() => new Set());
  const [followedAuthorIds, setFollowedAuthorIds] = useState(() => new Set());
  const [pausedKeys, setPausedKeys] = useState(() => new Set());
  const [mutedKeys, setMutedKeys] = useState(() => new Set());
  const [reportedKeys, setReportedKeys] = useState(() => new Set());
  const [menuPost, setMenuPost] = useState(null);
  const [viewableKeys, setViewableKeys] = useState(() =>
    initialItem?.url ? new Set([`chat-initial-${initialItem.url}`]) : new Set()
  );
  const [viewabilityConfig] = useState(() => ({ itemVisiblePercentThreshold: 45 }));
  const [handleViewableItemsChanged] = useState(() => ({ viewableItems }) => {
    setViewableKeys((prev) => {
      const next = new Set();
      viewableItems.forEach((v) => {
        if (v?.item?.key) next.add(v.item.key);
      });
      if (prev.size === next.size) {
        let same = true;
        next.forEach((k) => {
          if (!prev.has(k)) same = false;
        });
        if (same) return prev;
      }
      return next;
    });
  });

  const isDark = theme.mode === 'dark';
  const pillBg = isDark ? '#1D1F24' : theme.surface;
  const pillBorder = isDark ? 'rgba(255,255,255,0.14)' : theme.lineStrong;
  const otherContacts = contacts.filter((c) => c.id !== activeContact?.id);
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const sheetOpen = Boolean(shareItem || commentsItemKey);

  const videoPoolCards = (memes || [])
    .filter(
      (m) =>
        m?.url &&
        isVideoMedia(m.url, m.media_type) &&
        !cards.some((c) => c.url === m.url)
    )
    .map((m, i) => ({
      key: `vid-pool-${m.id || i}-${m.url}`,
      url: m.url,
      media_type: 'video',
      title: m.title || m.caption || 'Short video',
      subtitle: m.subtitle || '',
      authorName: m.authorName || m.name || '',
      authorHandle: m.authorHandle || m.handle || '',
      author_id: m.author_id || '',
      sampleComments: m.sampleComments || [],
    }));

  const sourceCards = mediaFilter === 'Video' ? [...cards, ...videoPoolCards] : cards;
  const visibleCards = sourceCards.filter((item) => {
    const isVid = isVideoMedia(item.url, item.media_type);
    if (mediaFilter === 'Video' && !isVid) return false;
    if (mediaFilter === 'Images' && isVid) return false;
    if (!normalizedQuery) return true;
    return (
      String(item.title || '').toLowerCase().includes(normalizedQuery) ||
      String(item.subtitle || '').toLowerCase().includes(normalizedQuery)
    );
  });

  const firstVisibleVideoKey =
    visibleCards.find(
      (item) => isVideoMedia(item.url, item.media_type) && viewableKeys.has(item.key)
    )?.key || null;

  const getCommentsForItem = (item) => {
    if (!item) return [];
    const base = Array.isArray(item.sampleComments) ? item.sampleComments : [];
    const extra = commentsByKey[item.key] || [];
    return [...extra, ...base];
  };

  const activeCommentsItem = commentsItemKey
    ? cards.find((c) => c.key === commentsItemKey) || null
    : null;

  const handleAddComment = (item, text, replyTo) => {
    if (!item || !text) return;
    const newComment = {
      id: `local-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      parent_id: replyTo ? replyTo.parent_id || replyTo.id : null,
      reply_to_author: replyTo ? replyTo.author : null,
      author: 'You',
      time: 'Just now',
      created_at: new Date().toISOString(),
      likes: 0,
      text,
    };
    setCommentsByKey((prev) => ({
      ...prev,
      [item.key]: [newComment, ...(prev[item.key] || [])],
    }));
  };

  const handleToggleCommentLike = (commentId) => {
    setLikedCommentIds((prev) => {
      const next = new Set(prev);
      if (next.has(commentId)) {
        next.delete(commentId);
      } else {
        next.add(commentId);
      }
      return next;
    });
  };

  const toggleLikeItem = (key) => {
    if (!key) return;
    setLikedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleFollowAuthor = (authorKey) => {
    if (!authorKey) return;
    setFollowedAuthorIds((prev) => {
      const next = new Set(prev);
      if (next.has(authorKey)) {
        next.delete(authorKey);
      } else {
        next.add(authorKey);
      }
      return next;
    });
  };

  const handleLoadMore = () => {
    if (loadingMore || normalizedQuery) return;
    const nextBatch = buildMemePickerBatch(cards, memes, 10);
    if (nextBatch.length === 0) return;
    setLoadingMore(true);
    setTimeout(() => {
      setCards((prev) => [...prev, ...nextBatch]);
      setLoadingMore(false);
    }, 120);
  };

  const handleSendToChat = (item) => {
    if (!item || sentKeys.has(item.key)) return;
    onSendMeme(item.url, item.media_type);
    setSentKeys((prev) => {
      const next = new Set(prev);
      next.add(item.key);
      return next;
    });
  };

  const toggleVideoPaused = (key) => {
    setPausedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleVideoMuted = (key) => {
    setMutedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleShareSheetSend = ({ targets, mediaUrl, mediaType, caption }) => {
    if (!Array.isArray(targets) || targets.length === 0) return;
    targets.forEach((person) => {
      onSendMemeToContact?.(person, mediaUrl, mediaType, caption);
    });
  };

  return (
    <Animated.View
      style={[
        styles.root,
        {
          backgroundColor: theme.canvas,
          paddingTop: getModalTopInset(insets),
          paddingBottom: insets.bottom || 0,
          transform: [{ translateX: swipeBack.translateX }],
        },
      ]}
      {...swipeBack.panHandlers}
    >
      <View
        style={[
          styles.header,
          { backgroundColor: theme.canvas, borderBottomColor: theme.line },
        ]}
      >
        <Pressable
          onPress={onClose}
          hitSlop={10}
          style={[
            styles.headerIconBtn,
            { backgroundColor: pillBg, borderColor: pillBorder },
          ]}
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={19} color={theme.ink} />
        </Pressable>

        <Text style={[styles.title, { color: theme.ink }]} numberOfLines={1}>
          {isViewerMode ? 'Post' : 'Explore Memes'}
        </Text>

        <Pressable
          onPress={onClose}
          hitSlop={10}
          style={[
            styles.headerIconBtn,
            { backgroundColor: pillBg, borderColor: pillBorder },
          ]}
          accessibilityLabel="Close"
        >
          <Ionicons name="close" size={19} color={theme.ink} />
        </Pressable>
      </View>

      {!isViewerMode && (
        <View style={[styles.controlsWrap, { backgroundColor: theme.canvas }]}>
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: isDark ? '#181A1F' : theme.surface,
                borderColor: theme.line,
              },
            ]}
          >
            <Ionicons name="search" size={16} color={theme.muted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search memes..."
              placeholderTextColor={theme.muted}
              style={[styles.searchInput, { color: theme.ink }]}
            />
            {Boolean(searchQuery) && (
              <Pressable onPress={() => setSearchQuery('')} hitSlop={6}>
                <Ionicons name="close-circle" size={17} color={theme.muted} />
              </Pressable>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterScroll}
          >
            {FILTER_TABS.map((tab) => {
              const active = mediaFilter === tab;
              return (
                <Pressable
                  key={tab}
                  onPress={() => setMediaFilter(tab)}
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: active
                        ? theme.ink
                        : isDark
                        ? '#181A1F'
                        : theme.surface,
                      borderColor: active ? theme.ink : theme.line,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      { color: active ? theme.canvas : theme.muted },
                    ]}
                  >
                    {tab}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      <FlatList
        data={visibleCards.filter(
          (c) => !reportedKeys.has(c.url || c.meme || String(c.id))
        )}
        keyExtractor={(item) => item.key}
        style={styles.list}
        scrollEnabled={!sheetOpen}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(32, insets.bottom + 24) },
        ]}
        onEndReachedThreshold={0.45}
        onEndReached={handleLoadMore}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={handleViewableItemsChanged}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="images-outline" size={32} color={theme.muted} />
            <Text style={[styles.emptyText, { color: theme.muted }]}>
              {searchQuery
                ? `No memes matching "${searchQuery}".`
                : 'No memes found.'}
            </Text>
          </View>
        }
        ListFooterComponent={
          normalizedQuery ? null : (
            <View style={styles.footerLoader}>
              <ActivityIndicator size="small" color={theme.muted} />
              <Text style={{ color: theme.muted, fontSize: 12, fontFamily: FONTS.medium }}>
                {loadingMore ? 'Loading more...' : 'Scroll for more'}
              </Text>
            </View>
          )
        }
        renderItem={({ item, index }) => {
          const isVideo = isVideoMedia(item.url, item.media_type);
          const mediaUrl = resolveMediaUrl(item.url, apiUrl);
          const isSent = sentKeys.has(item.key);
          const isManuallyPaused = pausedKeys.has(item.key);
          const isActiveVideo =
            isVideo &&
            !sheetOpen &&
            firstVisibleVideoKey === item.key &&
            !isManuallyPaused;
          const itemComments = getCommentsForItem(item);
          const previewComments = itemComments.slice(0, 3);

          const isVideoMuted = mutedKeys.has(item.key);
          const authorName = item.author || activeContact?.name || 'Creator';
          const authorKey = String(item.author_id || authorName).toLowerCase();
          const authorContact =
            contacts.find(
              (c) =>
                String(c.id).toLowerCase() === authorKey ||
                String(c.name).toLowerCase() === authorName.toLowerCase()
            ) || {
              id: authorKey,
              name: authorName,
              handle: item.handle || `@${authorName.toLowerCase().replace(/\s+/g, '')}`,
            };
          const isFollowingAuthor = followedAuthorIds.has(authorKey);

          return (
            <PostCard
              post={{
                ...item,
                meme: item.url,
                caption: item.title || item.caption || '',
                name: authorContact?.name || item.authorName || 'Creator',
                handle: authorContact?.handle || item.authorHandle || '@creator',
                time: item.subtitle || '',
              }}
              author={authorContact}
              theme={theme}
              apiUrl={apiUrl}
              isLiked={likedKeys.has(item.key)}
              likeCount={120 + (likedKeys.has(item.key) ? 1 : 0)}
              commentsCount={previewComments.length}
              isSaved={savedPosts.some((p) => (p.url || p.meme) === item.url)}
              isFollowing={isFollowingAuthor}
              showFollow={Boolean(authorKey)}
              isVideoPlaying={isActiveVideo}
              onPressAuthor={() =>
                onOpenUserProfile?.(
                  authorContact || {
                    id: authorKey,
                    name: item.authorName,
                    handle: item.authorHandle,
                  }
                )
              }
              onToggleFollow={() => toggleFollowAuthor(authorKey)}
              onPressOptions={() => setMenuPost(item)}
              onPressMedia={() => {
                if (isVideo) toggleVideoPaused(item.key);
              }}
              onToggleLike={() => toggleLikeItem(item.key)}
              onPressComment={() => setCommentsItemKey(item.key)}
              onPressShare={() => setShareItem(item)}
              onToggleSave={() => onToggleSavePost?.(item)}
            />
          );
        }}
      />

      <CommentsSheet
        item={activeCommentsItem}
        comments={getCommentsForItem(activeCommentsItem)}
        likedCommentIds={likedCommentIds}
        theme={theme}
        apiUrl={apiUrl}
        onAddComment={handleAddComment}
        onToggleCommentLike={handleToggleCommentLike}
        onClose={() => setCommentsItemKey(null)}
      />

      <PostOptionsSheet
        visible={Boolean(menuPost)}
        onClose={() => setMenuPost(null)}
        post={menuPost}
        theme={theme}
        apiUrl={apiUrl}
        onReported={(pid) => {
          const targetKey = menuPost?.url || menuPost?.meme || String(pid);
          setReportedKeys((prev) => new Set([...prev, targetKey]));
        }}
        onViewProfile={(p) => {
          onClose?.();
          onOpenUserProfile?.({ id: p.author_id, name: p.name, handle: p.handle });
        }}
      />
    </Animated.View>
  );
}

export function ChatMemeExploreModal({ visible, onClose, initialItem = null, ...rest }) {
  const modalKey = initialItem?.url ? `viewer-${initialItem.url}` : 'explore-picker';
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      {visible && (
        <ChatMemeExploreBody
          key={modalKey}
          initialItem={initialItem}
          onClose={onClose}
          {...rest}
        />
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    zIndex: 2,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.3,
  },
  controlsWrap: {
    paddingTop: 10,
    paddingBottom: 6,
    zIndex: 2,
  },
  list: {
    flex: 1,
    overflow: 'hidden',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    paddingHorizontal: 14,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: FONTS.regular,
    paddingVertical: 0,
  },
  filterScroll: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 8,
  },
  filterPill: {
    paddingVertical: 6,
    paddingHorizontal: 15,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 12.5,
    fontFamily: FONTS.semibold,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 14,
  },
  card: {
    padding: 12,
    gap: 10,
    borderRadius: 20,
    borderWidth: 1,
  },
  moreDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 8,
  },
  moreDividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  moreDividerLabel: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
  },
  authorHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 2,
  },
  authorLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  authorMeta: {
    flex: 1,
    justifyContent: 'center',
  },
  authorName: {
    fontSize: 13.5,
    fontFamily: FONTS.bold,
  },
  authorHandle: {
    fontSize: 11.5,
    fontFamily: FONTS.regular,
  },
  followPill: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  followPillText: {
    fontSize: 12,
    fontFamily: FONTS.bold,
  },
  mediaWrap: {
    borderRadius: 18,
    overflow: 'hidden',
  },
  imageMedia: {
    width: '100%',
    height: 300,
  },
  videoCardFrame: {
    width: '100%',
    height: 480,
    position: 'relative',
  },
  videoMediaFill: {
    width: '100%',
    height: 480,
  },
  videoBottomBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  playCircleMinimal: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playSpacer: {
    width: 38,
    height: 38,
  },
  videoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  videoBadgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontFamily: FONTS.semibold,
  },
  muteBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playRing: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.5)',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 2,
  },
  metaTextCol: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontSize: 14.5,
    fontFamily: FONTS.regular,
    lineHeight: 20,
    letterSpacing: -0.1,
  },
  cardSub: {
    fontSize: 12.5,
    fontFamily: FONTS.regular,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 2,
  },
  sendChatPill: {
    height: 42,
    paddingLeft: 8,
    paddingRight: 18,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  sendChatText: {
    fontSize: 13.5,
    fontFamily: FONTS.semibold,
  },
  commentIconPill: {
    height: 42,
    paddingHorizontal: 14,
    borderRadius: 21,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  commentCountText: {
    fontSize: 13,
    fontFamily: FONTS.semibold,
  },
  shareIconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  commentsPreviewWrap: {
    gap: 4,
    paddingHorizontal: 2,
    paddingTop: 2,
  },
  commentsHeading: {
    fontSize: 12.5,
    fontFamily: FONTS.bold,
    marginBottom: 2,
  },
  noCommentHint: {
    fontSize: 12.5,
    fontFamily: FONTS.regular,
  },
  commentPreviewLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  commentPreviewAuthor: {
    fontSize: 12.5,
    fontFamily: FONTS.bold,
  },
  commentPreviewText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: FONTS.regular,
  },
  commentPreviewLikes: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
  },
  emptyBox: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: {
    fontSize: 13.5,
    fontFamily: FONTS.medium,
  },
});
