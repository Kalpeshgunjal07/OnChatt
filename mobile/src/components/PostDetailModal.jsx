import { useMemo, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getModalTopInset } from '../utils/safeArea';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { Avatar } from './Avatar';
import { CircleOutlineButton } from './BentoCards';
import { HeartBurstOverlay } from './HeartBurstOverlay';
import { VideoMemePlayer } from './VideoMemePlayer';
import { getRelationshipMeta, resolveCreatorUser } from '../data/followUtils';
import {
  CURRENT_USER_ID,
  DEFAULT_API_URL,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';
import { buildCommentThreads } from '../data/threadUtils';
import { FONTS } from '../theme/fonts';

export function PostDetailModal({
  post,
  liked,
  likedComments,
  localCommentsByPost = {},
  contacts = [],
  followingIds,
  followerIds,
  profileName = 'You',
  profileAvatarUrl = '',
  currentUserId = CURRENT_USER_ID,
  theme,
  apiUrl = DEFAULT_API_URL,
  onClose,
  onToggleLike,
  onToggleCommentLike,
  savedPosts = [],
  onToggleSavePost,
  onToggleFollow,
  onAddComment,
  onUpdatePost,
  onDeletePost,
  onReportPost,
  onArchivePost,
  onOpenArchive,
  onRequestShare,
  onOpenUserProfile,
}) {
  const [commentSort, setCommentSort] = useState('top');
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState(null);
  const [collapsedThreads, setCollapsedThreads] = useState(() => new Set());
  const [burstState, setBurstState] = useState({ postId: null, tick: 0 });
  const [editingCaption, setEditingCaption] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);
  const [activePostId, setActivePostId] = useState(post?.id);
  const { width: windowWidth } = useWindowDimensions();
  if (post?.id !== activePostId) {
    setActivePostId(post.id);
    setActiveMediaIndex(0);
  }
  const mediaItems =
    Array.isArray(post.media_items) && post.media_items.length > 0
      ? post.media_items
      : post.meme
        ? [
            {
              url: post.meme,
              media_type: post.media_type,
              thumb_url: null,
            },
          ]
        : [];

  const detailListRef = useRef(null);
  const composerInputRef = useRef(null);
  const lastMediaTapRef = useRef({ id: null, at: 0 });
  const swipeCloseResponder = useSwipeBack(onClose);
  const insets = useSafeAreaInsets();

  const activePostThreads = useMemo(() => {
    if (!post) return [];
    return buildCommentThreads(
      post.sampleComments || [],
      localCommentsByPost[post.id] || [],
      likedComments,
      commentSort
    );
  }, [post, localCommentsByPost, likedComments, commentSort]);

  if (!post) return null;

  const isLiked = Boolean(liked?.has(post.id));
  const totalLikes = (post.likes || 0) + (isLiked ? 1 : 0);

  const handleClose = () => {
    lastMediaTapRef.current = { id: null, at: 0 };
    setBurstState({ postId: null, tick: 0 });
    setReplyTarget(null);
    setDraft('');
    onClose?.();
  };

  const handleSubmit = async () => {
    const text = draft.trim();
    if (!text) return;
    const activeReply = replyTarget?.postId === post.id ? replyTarget : null;
    setDraft('');
    setReplyTarget(null);

    if (activeReply) {
      setCollapsedThreads((prev) => {
        const rootKey = String(activeReply.rootId ?? activeReply.parentId);
        if (!prev.has(rootKey)) return prev;
        const next = new Set(prev);
        next.delete(rootKey);
        return next;
      });
    } else {
      setCommentSort('recent');
      setTimeout(() => {
        detailListRef.current?.scrollToOffset({ offset: 0, animated: true });
      }, 60);
    }

    await onAddComment?.(post, {
      text,
      parentId: activeReply?.parentId ?? null,
      replyToAuthor: activeReply?.author ?? null,
    });
  };

  const handleStartReply = (targetComment, rootId) => {
    setReplyTarget({
      postId: post.id,
      parentId: targetComment.id,
      rootId: rootId ?? targetComment.id,
      author: targetComment.author,
    });
    setTimeout(() => composerInputRef.current?.focus(), 40);
  };

  const toggleThreadCollapsed = (threadId) => {
    const key = String(threadId);
    setCollapsedThreads((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  return (
    <Animated.View
      style={{
        flex: 1,
        transform: [{ translateX: swipeCloseResponder.translateX }],
      }}
      {...swipeCloseResponder.panHandlers}
    >
      <KeyboardAvoidingView
        style={[styles.root, { backgroundColor: theme.surface }]}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? 6 : 24}
      >
      {/* Full-screen Top Header */}
        <View
          style={[
            styles.header,
            {
              backgroundColor: theme.surface,
              borderBottomColor: theme.line,
              paddingTop: getModalTopInset(insets) + 8,
            },
          ]}
        >
          <CircleOutlineButton
            icon="arrow-back"
            onPress={handleClose}
            theme={theme}
            accessibilityLabel="Back"
          />

          {(() => {
            const creator = resolveCreatorUser(post, contacts);
            const creatorMeta = getRelationshipMeta(
              creator,
              followingIds,
              followerIds,
              currentUserId
            );
            const myId = String(currentUserId || CURRENT_USER_ID || '').toLowerCase();
            const isSelfPost =
              Boolean(myId) &&
              (String(post.author_id || '').toLowerCase() === myId ||
                String(creator?.id || '').toLowerCase() === myId);
            return (
              <>
                <Pressable
                  onPress={() => {
                    onClose?.();
                    onOpenUserProfile?.(creator || post);
                  }}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                  accessibilityLabel={`View ${post.name}'s profile`}
                >
                  <Avatar
                    person={{
                      avatar: (post.name || profileName || 'U')[0],
                      avatar_url:
                        creator?.avatar_url ||
                        (isSelfPost ? profileAvatarUrl : ''),
                      color: creator?.color || '#1D9BF0',
                    }}
                    size={36}
                    theme={theme}
                    apiUrl={apiUrl}
                  />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                      <Text style={[styles.authorName, { color: theme.ink }]} numberOfLines={1}>
                        {post.name}
                      </Text>
                      {Boolean(creator?.verified) && (
                        <Ionicons name="checkmark-circle" size={14} color={theme.accent} />
                      )}
                      {Boolean(creator?.role) && String(creator.role).toLowerCase() !== 'member' && (
                        <View
                          style={{
                            paddingHorizontal: 6,
                            paddingVertical: 1,
                            borderRadius: 999,
                            backgroundColor: theme.surface2,
                            borderWidth: 1,
                            borderColor: theme.line,
                          }}
                        >
                          <Text
                            style={{
                              color: theme.inkSecondary,
                              fontSize: 10,
                              fontFamily: FONTS.bold,
                            }}
                          >
                            {creator.role}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.authorMeta, { color: theme.muted }]} numberOfLines={1}>
                      {post.handle} · {post.time || 'Now'}
                    </Text>
                  </View>
                </Pressable>

                {!isSelfPost && creatorMeta.canFollow && onToggleFollow && (
                  <Pressable
                    onPress={() => onToggleFollow(creator)}
                    style={[
                      styles.inlineFollowBtn,
                      {
                        backgroundColor: creatorMeta.isFollowing
                          ? theme.surface2
                          : theme.mode === 'dark'
                            ? '#FFFFFF'
                            : theme.ink,
                        borderColor: creatorMeta.isFollowing
                          ? theme.lineStrong
                          : 'transparent',
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: creatorMeta.isFollowing
                          ? theme.ink
                          : theme.mode === 'dark'
                            ? '#0B0C0E'
                            : '#FFFFFF',
                        fontSize: 12,
                        fontFamily: FONTS.bold,
                      }}
                    >
                      {creatorMeta.isFollowing ? 'Following' : creatorMeta.label}
                    </Text>
                  </Pressable>
                )}

                <Pressable
                  onPress={() => setMenuOpen(true)}
                  hitSlop={8}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  accessibilityLabel="Post options"
                >
                  <Ionicons name="ellipsis-vertical" size={20} color={theme.ink} />
                </Pressable>
              </>
            );
          })()}
        </View>

        {editingCaption && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 14,
              paddingVertical: 10,
              backgroundColor: theme.surface2,
              borderBottomWidth: 1,
              borderBottomColor: theme.line,
            }}
          >
            <TextInput
              value={editDraft}
              onChangeText={setEditDraft}
              placeholder="Update caption..."
              placeholderTextColor={theme.muted}
              style={{
                flex: 1,
                color: theme.ink,
                fontSize: 13.5,
                fontFamily: FONTS.regular,
                paddingHorizontal: 10,
                paddingVertical: 7,
                borderRadius: 10,
                backgroundColor: theme.surface,
                borderWidth: 1,
                borderColor: theme.line,
              }}
              autoFocus
            />
            <Pressable
              onPress={async () => {
                const ok = await onUpdatePost?.(post.id, { caption: editDraft });
                if (ok) setEditingCaption(false);
              }}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 10,
                backgroundColor: theme.accent,
              }}
            >
              <Text style={{ color: '#ffffff', fontSize: 12, fontFamily: FONTS.bold }}>
                Save
              </Text>
            </Pressable>
            <Pressable onPress={() => setEditingCaption(false)} hitSlop={6}>
              <Ionicons name="close" size={20} color={theme.muted} />
            </Pressable>
          </View>
        )}

        <FlatList
          ref={detailListRef}
          data={activePostThreads}
          keyExtractor={(t) => String(t.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
          ListHeaderComponent={
            <View>
              {(() => {
                const isDark = theme.mode === 'dark';
                const pillBg = isDark ? '#1D1F24' : theme.surface;
                const pillBorder = isDark ? 'rgba(255,255,255,0.14)' : theme.lineStrong;
                const isSaved = savedPosts.some(
                  (p) => (p.url || p.meme) === post.meme
                );
                const pageWidth = Math.max(280, windowWidth - 44);
                const postMedia =
                  mediaItems.length > 0
                        ? mediaItems
                        : [{ url: post.meme, media_type: post.media_type, thumb_url: null }];
                return (
                  <View
                    style={[
                      styles.unifiedCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : theme.surface,
                        borderColor: isDark ? 'rgba(255,255,255,0.12)' : theme.line,
                      },
                    ]}
                  >
                    <FlatList
                      horizontal
                      pagingEnabled
                      data={postMedia}
                      keyExtractor={(item, index) => `${post.id}-media-${index}`}
                      showsHorizontalScrollIndicator={false}
                      bounces={false}
                      snapToInterval={pageWidth}
                      decelerationRate="fast"
                      scrollEventThrottle={16}
                      onScroll={(event) => {
                        const offset = event.nativeEvent.contentOffset.x;
                        setActiveMediaIndex(Math.max(0, Math.round(offset / pageWidth)));
                      }}
                      renderItem={({ item, index }) => {
                        const isVideo = isVideoMedia(item.url, item.media_type);
                        return (
                          <View style={{ width: pageWidth }}>
                            <View
                              style={[
                                styles.mediaWrap,
                                isVideo ? styles.mediaWrapVideo : styles.mediaWrapImage,
                              ]}
                            >
                              {isVideo ? (
                                <VideoMemePlayer
                                  uri={resolveMediaUrl(item.url, apiUrl)}
                                  style={[styles.mediaBox, { backgroundColor: '#0c0d12' }]}
                                  contentFit="cover"
                                  autoPlay={index === activeMediaIndex}
                                  loop
                                  nativeControls={index === activeMediaIndex}
                                />
                              ) : (
                                <Pressable
                                  onPress={() => {
                                    const now = Date.now();
                                    if (
                                      lastMediaTapRef.current.id === post.id &&
                                      now - lastMediaTapRef.current.at < 340
                                    ) {
                                      lastMediaTapRef.current = { id: null, at: 0 };
                                      onToggleLike?.(post.id, true);
                                      setBurstState((prev) => ({
                                        postId: post.id,
                                        tick: prev.tick + 1,
                                      }));
                                      return;
                                    }
                                    lastMediaTapRef.current = { id: post.id, at: now };
                                  }}
                                  style={StyleSheet.absoluteFill}
                                >
                                  <Image
                                    source={{
                                    uri: resolveMediaUrl(
                                      item.thumb_url || item.url,
                                      apiUrl
                                    ),
                                  }}
                                    style={[styles.mediaBox, { backgroundColor: theme.surface2 }]}
                                    resizeMode="cover"
                                  />
                                </Pressable>
                              )}
                              {burstState.postId === post.id && burstState.tick > 0 && (
                                <HeartBurstOverlay
                                  key={`detail-burst-${post.id}-${burstState.tick}`}
                                  color={theme.like}
                                  onComplete={() =>
                                    setBurstState((prev) =>
                                      prev.postId === post.id && prev.tick === burstState.tick
                                        ? { postId: null, tick: prev.tick }
                                        : prev
                                    )
                                  }
                                />
                              )}
                            </View>
                          </View>
                        );
                      }}
                    />
                    {postMedia.length > 1 && (
                      <View style={styles.carouselDots}>
                        {postMedia.map((_, index) => (
                          <View
                            key={`dot-${index}`}
                            style={[
                              styles.carouselDot,
                              index === activeMediaIndex && styles.carouselDotActive,
                            ]}
                          />
                        ))}
                      </View>
                    )}

                    <View style={styles.captionSaveRow}>
                      <Text style={[styles.caption, { color: theme.ink }]} numberOfLines={3}>
                        {post.caption}
                        {post.is_edited ? ' (edited)' : ''}
                      </Text>
                      {onToggleSavePost && (
                        <Pressable
                          onPress={() =>
                            onToggleSavePost({
                              key: `post-${post.id}`,
                              url: post.meme,
                              media_type: post.media_type,
                              title: post.caption || 'Post',
                              author: post.name,
                              handle: post.handle,
                              sampleComments: post.sampleComments,
                            })
                          }
                          style={({ pressed }) => [
                            styles.captionSaveBtn,
                            {
                              backgroundColor: pillBg,
                              borderColor: pillBorder,
                              opacity: pressed ? 0.8 : 1,
                            },
                          ]}
                          accessibilityLabel={isSaved ? 'Remove from saved' : 'Save post'}
                          hitSlop={6}
                        >
                          <Ionicons
                            name={isSaved ? 'bookmark' : 'bookmark-outline'}
                            size={18}
                            color={isSaved ? '#1D9BF0' : theme.ink}
                          />
                        </Pressable>
                      )}
                    </View>

                    <View style={styles.actionsBar}>
                      <Pressable
                        onPress={() => onToggleLike?.(post.id)}
                        style={({ pressed }) => [
                          styles.pillActionBtn,
                          {
                            backgroundColor: pillBg,
                            borderColor: pillBorder,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name={isLiked ? 'heart' : 'heart-outline'}
                          size={18}
                          color={isLiked ? theme.like : theme.ink}
                        />
                        <Text
                          style={{
                            fontSize: 13,
                            fontFamily: FONTS.semibold,
                            color: isLiked ? theme.like : theme.ink,
                          }}
                        >
                          {totalLikes}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => onRequestShare?.(post)}
                        style={({ pressed }) => [
                          styles.pillCircleBtn,
                          {
                            backgroundColor: pillBg,
                            borderColor: pillBorder,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                        accessibilityLabel="Share post"
                      >
                        <Ionicons name="paper-plane-outline" size={18} color={theme.ink} />
                      </Pressable>
                    </View>
                  </View>
                );
              })()}

              {/* Comments header (compact, matches Explore memes) */}
              <View style={styles.commentsToolbarRow}>
                <Text style={[styles.sectionTitle, { color: theme.muted }]}>Comments</Text>
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyThreadsBox}>
              <Text style={{ color: theme.muted, fontSize: 13.5, fontFamily: FONTS.medium }}>
                No comments yet — start the thread below!
              </Text>
            </View>
          }
          renderItem={({ item: thread }) => {
            const isCollapsed = collapsedThreads.has(String(thread.id));
            return (
              <View style={styles.threadGroupWrap}>
                <View style={styles.commentRow}>
                  <Pressable
                    onPress={() => {
                      onClose?.();
                      onOpenUserProfile?.(thread.author);
                    }}
                  >
                    <Avatar
                      person={{ avatar: thread.author[0], color: '#1D9BF0' }}
                      size={30}
                      theme={theme}
                    />
                  </Pressable>
                  <View style={{ flex: 1 }}>
                    <View style={styles.commentCard}>
                      <View style={styles.commentMeta}>
                        <Pressable
                          onPress={() => {
                            onClose?.();
                            onOpenUserProfile?.(thread.author);
                          }}
                        >
                          <Text
                            style={{
                              color: theme.ink,
                              fontFamily: FONTS.displayBold,
                              fontSize: 13,
                            }}
                          >
                            {thread.author}
                          </Text>
                        </Pressable>
                        <Text style={{ color: theme.muted, fontSize: 11, fontFamily: FONTS.medium }}>
                          {thread.time || 'Just now'}
                        </Text>
                      </View>
                      <Text
                        style={{
                          color: theme.inkSecondary,
                          fontSize: 13.5,
                          fontFamily: FONTS.regular,
                          lineHeight: 19,
                        }}
                      >
                        {thread.text}
                      </Text>
                    </View>

                    <View style={styles.commentActionsRow}>
                      <Pressable
                        onPress={() => onToggleCommentLike?.(post, thread.id)}
                        style={[
                          styles.commentActionChip,
                          thread.isLiked && {
                            backgroundColor: theme.likeSoft,
                            paddingHorizontal: 7,
                            borderRadius: 999,
                          },
                        ]}
                      >
                        <Ionicons
                          name={thread.isLiked ? 'heart' : 'heart-outline'}
                          size={13}
                          color={thread.isLiked ? theme.like : theme.muted}
                        />
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontFamily: FONTS.bold,
                            color: thread.isLiked ? theme.like : theme.muted,
                          }}
                        >
                          {thread.likeCount}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => handleStartReply(thread, thread.id)}
                        style={styles.commentActionChip}
                      >
                        <Ionicons
                          name="return-down-forward-outline"
                          size={13}
                          color={theme.muted}
                        />
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontFamily: FONTS.bold,
                            color: theme.muted,
                          }}
                        >
                          Reply
                        </Text>
                      </Pressable>

                      {thread.replies.length > 0 && (
                        <Pressable
                          onPress={() => toggleThreadCollapsed(thread.id)}
                          style={[styles.commentActionChip, { marginLeft: 'auto' }]}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontFamily: FONTS.bold,
                              color: theme.accentInk,
                            }}
                          >
                            {isCollapsed
                              ? `View ${thread.replies.length} ${
                                  thread.replies.length === 1 ? 'reply' : 'replies'
                                }`
                              : `Hide replies (${thread.replies.length})`}
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                </View>

                {!isCollapsed && thread.replies.length > 0 && (
                  <View
                    style={[
                      styles.threadRepliesBranch,
                      { borderLeftColor: theme.accentBorder },
                    ]}
                  >
                    {thread.replies.map((reply) => (
                      <View key={reply.id} style={styles.commentRow}>
                        <Pressable
                          onPress={() => {
                            onClose?.();
                            onOpenUserProfile?.(reply.author);
                          }}
                        >
                          <Avatar
                            person={{ avatar: reply.author[0], color: '#0f766e' }}
                            size={26}
                            theme={theme}
                          />
                        </Pressable>
                        <View style={{ flex: 1 }}>
                          <View style={styles.commentCard}>
                            <View style={styles.commentMeta}>
                              <View style={styles.replyAuthorLine}>
                                <Pressable
                                  onPress={() => {
                                    onClose?.();
                                    onOpenUserProfile?.(reply.author);
                                  }}
                                >
                                  <Text
                                    style={{
                                      color: theme.ink,
                                      fontFamily: FONTS.displayBold,
                                      fontSize: 12.5,
                                    }}
                                  >
                                    {reply.author}
                                  </Text>
                                </Pressable>
                                {Boolean(reply.reply_to_author) && (
                                  <Text
                                    style={{
                                      color: theme.accentInk,
                                      fontFamily: FONTS.bold,
                                      fontSize: 11,
                                    }}
                                  >
                                    @{reply.reply_to_author}
                                  </Text>
                                )}
                              </View>
                              <Text
                                style={{
                                  color: theme.muted,
                                  fontSize: 10.5,
                                  fontFamily: FONTS.medium,
                                }}
                              >
                                {reply.time || 'Just now'}
                              </Text>
                            </View>
                            <Text
                              style={{
                                color: theme.inkSecondary,
                                fontSize: 13,
                                fontFamily: FONTS.regular,
                                lineHeight: 18,
                              }}
                            >
                              {reply.text}
                            </Text>
                          </View>

                          <View style={styles.commentActionsRow}>
                            <Pressable
                              onPress={() => onToggleCommentLike?.(post, reply.id)}
                              style={[
                                styles.commentActionChip,
                                reply.isLiked && {
                                  backgroundColor: theme.likeSoft,
                                  paddingHorizontal: 7,
                                  borderRadius: 999,
                                },
                              ]}
                            >
                              <Ionicons
                                name={reply.isLiked ? 'heart' : 'heart-outline'}
                                size={12.5}
                                color={reply.isLiked ? theme.like : theme.muted}
                              />
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontFamily: FONTS.bold,
                                  color: reply.isLiked ? theme.like : theme.muted,
                                }}
                              >
                                {reply.likeCount}
                              </Text>
                            </Pressable>

                            <Pressable
                              onPress={() => handleStartReply(reply, thread.id)}
                              style={styles.commentActionChip}
                            >
                              <Ionicons
                                name="return-down-forward-outline"
                                size={12.5}
                                color={theme.muted}
                              />
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontFamily: FONTS.bold,
                                  color: theme.muted,
                                }}
                              >
                                Reply
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          }}
        />

        {replyTarget?.postId === post.id && (
          <View
            style={[
              styles.replyingBanner,
              { backgroundColor: theme.accentSoft, borderTopColor: theme.accentBorder },
            ]}
          >
            <Text style={{ color: theme.accentInk, fontSize: 12, fontFamily: FONTS.semibold }}>
              Replying to{' '}
              <Text style={{ fontFamily: FONTS.displayBold }}>@{replyTarget.author}</Text>
            </Text>
            <Pressable onPress={() => setReplyTarget(null)} hitSlop={8}>
              <Ionicons name="close" size={16} color={theme.accentInk} />
            </Pressable>
          </View>
        )}

        <View
          style={[
            styles.composer,
            { backgroundColor: theme.surface, borderTopColor: theme.line },
          ]}
        >
          <TextInput
            ref={composerInputRef}
            value={draft}
            onChangeText={setDraft}
            placeholder={
              replyTarget?.postId === post.id
                ? `Reply to @${replyTarget.author}...`
                : 'Add a comment...'
            }
            placeholderTextColor={theme.muted}
            onSubmitEditing={handleSubmit}
            returnKeyType="send"
            style={[
              styles.composerInput,
              {
                backgroundColor: theme.surface2,
                borderColor: theme.line,
                color: theme.ink,
              },
            ]}
          />
          <Pressable
            onPress={handleSubmit}
            style={[styles.postBtn, { backgroundColor: theme.accent }]}
          >
            <Text style={{ color: '#ffffff', fontSize: 13, fontFamily: FONTS.bold }}>
              Post
            </Text>
          </Pressable>
        </View>
    </KeyboardAvoidingView>

      <Modal
        visible={menuOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMenuOpen(false)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <Pressable
            style={{ flex: 1 }}
            onPress={() => setMenuOpen(false)}
            accessibilityLabel="Close post options"
          />
          <View
            style={{
              backgroundColor: theme.surface,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingHorizontal: 16,
              paddingTop: 10,
              paddingBottom: Platform.OS === 'ios' ? 30 : 20,
              borderTopWidth: 1,
              borderColor: theme.line,
              gap: 14,
            }}
          >
            <View
              style={{
                width: 40,
                height: 4,
                borderRadius: 2,
                backgroundColor: theme.lineStrong,
                alignSelf: 'center',
              }}
            />

            {/* Quick Action Tiles (Profile & Report) */}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => {
                  setMenuOpen(false);
                  onClose?.();
                  onOpenUserProfile?.(resolveCreatorUser(post, contacts) || post);
                }}
                style={{
                  flex: 1,
                  height: 68,
                  borderRadius: 16,
                  backgroundColor: theme.surface2,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Ionicons name="person-circle-outline" size={22} color={theme.ink} />
                <Text style={{ color: theme.ink, fontSize: 12, fontFamily: FONTS.semibold }}>
                  View Profile
                </Text>
              </Pressable>
              {String(post.author_id || '').trim().toLowerCase() !==
                String(currentUserId || '').trim().toLowerCase() && (
                <Pressable
                  onPress={() => {
                    setMenuOpen(false);
                    onClose?.();
                    if (onReportPost) {
                      onReportPost(post.id);
                    } else {
                      Alert.alert('Post reported', 'This post has been hidden from your feed.');
                    }
                  }}
                  style={{
                    flex: 1,
                    height: 68,
                    borderRadius: 16,
                    backgroundColor: theme.surface2,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <Ionicons name="flag-outline" size={21} color="#EF4444" />
                  <Text style={{ color: '#EF4444', fontSize: 12, fontFamily: FONTS.semibold }}>
                    Report this post
                  </Text>
                </Pressable>
              )}
            </View>

            {/* Clean Option Rows */}
            <View style={{ borderTopWidth: 1, borderTopColor: theme.line, paddingTop: 6 }}>
              {(() => {
                const postAuthor = String(post.author_id || '').trim().toLowerCase();
                const meId = String(currentUserId || '').trim().toLowerCase();
                const isMine = Boolean(postAuthor && meId && postAuthor === meId);
                if (!isMine) return null;
                return (
                  <>
                    {onUpdatePost && (
                      <Pressable
                        onPress={() => {
                          setMenuOpen(false);
                          setEditDraft(post.caption || '');
                          setEditingCaption(true);
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 14,
                          paddingVertical: 14,
                          paddingHorizontal: 4,
                        }}
                      >
                        <Ionicons name="create-outline" size={21} color={theme.ink} />
                        <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.medium }}>
                          Edit post
                        </Text>
                      </Pressable>
                    )}
                    {onUpdatePost && (
                      <Pressable
                        onPress={() => {
                          setMenuOpen(false);
                          onUpdatePost(post.id, { pinned: !post.pinned_at });
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 14,
                          paddingVertical: 14,
                          paddingHorizontal: 4,
                        }}
                      >
                        <Ionicons
                          name={post.pinned_at ? 'pin' : 'pin-outline'}
                          size={21}
                          color={theme.ink}
                        />
                        <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.medium }}>
                          {post.pinned_at ? 'Unpin post' : 'Pin post'}
                        </Text>
                      </Pressable>
                    )}
                    {onArchivePost && (
                      <Pressable
                        onPress={() => {
                          setMenuOpen(false);
                          onArchivePost(post.id, post.archived_at ? 'unarchive' : 'archive');
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 14,
                          paddingVertical: 14,
                          paddingHorizontal: 4,
                        }}
                      >
                        <Ionicons
                          name={post.archived_at ? 'folder-open-outline' : 'archive-outline'}
                          size={21}
                          color={theme.ink}
                        />
                        <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.medium }}>
                          {post.archived_at ? 'Unarchive post' : 'Archive post'}
                        </Text>
                      </Pressable>
                    )}
                    {onOpenArchive && (
                      <Pressable
                        onPress={() => {
                          setMenuOpen(false);
                          onOpenArchive();
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 14,
                          paddingVertical: 14,
                          paddingHorizontal: 4,
                        }}
                      >
                        <Ionicons name="folder-open-outline" size={21} color={theme.ink} />
                        <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.medium }}>
                          Archive & Recently Deleted
                        </Text>
                      </Pressable>
                    )}
                    {onDeletePost && (
                      <Pressable
                        onPress={() => {
                          setMenuOpen(false);
                          Alert.alert(
                            'Delete post?',
                            'It will move to Recently Deleted and can be restored for 30 days.',
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Delete',
                                style: 'destructive',
                                onPress: () => onDeletePost(post.id),
                              },
                            ]
                          );
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 14,
                          paddingVertical: 14,
                          paddingHorizontal: 4,
                        }}
                      >
                        <Ionicons name="trash-outline" size={21} color="#ef4444" />
                        <Text style={{ color: '#ef4444', fontSize: 15, fontFamily: FONTS.semibold }}>
                          Delete post
                        </Text>
                      </Pressable>
                    )}
                  </>
                );
              })()}
            </View>
          </View>
        </View>
      </Modal>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backBtn: { padding: 4 },
  authorName: {
    fontSize: 15,
    fontFamily: FONTS.displayBold,
    letterSpacing: -0.2,
  },
  authorMeta: {
    fontSize: 11.5,
    fontFamily: FONTS.medium,
  },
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
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  unifiedCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 12,
    gap: 10,
    marginBottom: 8,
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
    flex: 1,
    fontSize: 14.5,
    fontFamily: FONTS.regular,
    lineHeight: 20,
    letterSpacing: -0.1,
  },
  mediaWrap: {
    width: '100%',
    position: 'relative',
    borderRadius: 16,
    overflow: 'hidden',
  },
  mediaWrapImage: {
    height: 300,
  },
  mediaWrapVideo: {
    height: 460,
  },
  mediaBox: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
  },
  carouselDots: {
    flexDirection: 'row',
    alignSelf: 'center',
    gap: 5,
    paddingTop: 2,
  },
  carouselDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(120, 124, 130, 0.45)',
  },
  carouselDotActive: {
    width: 16,
    backgroundColor: '#1D9BF0',
  },
  actionsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 2,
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
  inlineShareStrip: {
    padding: 12,
    borderBottomWidth: 1,
    borderRadius: 12,
    marginTop: 8,
  },
  inlineShareChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  commentsToolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 12,
    gap: 10,
  },
  sectionTitle: {
    fontSize: 11.5,
    fontFamily: FONTS.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  commentSortGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 2,
    borderRadius: 9,
    borderWidth: 1,
    gap: 2,
  },
  commentSortBtn: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 7,
  },
  emptyThreadsBox: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  threadGroupWrap: {
    marginBottom: 12,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  commentCard: {
    paddingVertical: 2,
    paddingHorizontal: 0,
    gap: 2,
  },
  commentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  replyAuthorLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  commentActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 4,
    paddingBottom: 4,
    paddingLeft: 4,
  },
  commentActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  threadRepliesBranch: {
    marginLeft: 14,
    paddingLeft: 12,
    marginTop: 6,
    gap: 8,
  },
  replyingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderTopWidth: 1,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  composerInput: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    fontSize: 14,
    fontFamily: FONTS.regular,
  },
  postBtn: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
