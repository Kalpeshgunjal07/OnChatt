import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../components/Avatar';
import { CircleOutlineButton } from '../components/BentoCards';
import { CommentsSheet } from '../components/CommentsSheet';
import { HeartBurstOverlay } from '../components/HeartBurstOverlay';
import { PostCard } from '../components/PostCard';
import { PostOptionsSheet } from '../components/PostOptionsSheet';
import { VideoMemePlayer } from '../components/VideoMemePlayer';
import { FONTS } from '../theme/fonts';
import { isVideoMedia, resolveMediaUrl } from '../data/seedData';
import { getModalTopInset } from '../utils/safeArea';

function formatCompactCount(val) {
  const n = Number(val) || 0;
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function DiscoverGridScreen({
  feed = [],
  contacts = [],
  currentUserId = '',
  apiUrl,
  authToken = '',
  theme,
  refreshing = false,
  onRefresh,
  onOpenPost,
  onOpenSaved,
  liked = new Set(),
  likedComments,
  onToggleLike,
  onToggleCommentLike,
  localCommentsByPost = {},
  onAddComment,
  savedPosts = [],
  onToggleSavePost,
  onRequestShare,
  followingIds,
  onToggleFollow,
  onOpenUserProfile,
  onReportPost,
}) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const topInset = getModalTopInset(insets);
  const [query, setQuery] = useState('');
  const [shuffleSeed, setShuffleSeed] = useState(() => Math.floor(Math.random() * 100000) + 1);
  const [doomState, setDoomState] = useState(null); // { mode: 'video' | 'image', index: number }
  const [activeDoomIndex, setActiveDoomIndex] = useState(0);
  const [menuPost, setMenuPost] = useState(null);
  const [commentsPost, setCommentsPost] = useState(null);
  const [heartBurst, setHeartBurst] = useState({ id: null, tick: 0 });
  const lastReelTapRef = useRef({ id: null, at: 0 });
  const imageListRef = useRef(null);
  const doomViewabilityConfig = useMemo(() => ({ itemVisiblePercentThreshold: 60 }), []);
  const onDoomViewableItemsChanged = useCallback(({ viewableItems }) => {
    if (viewableItems?.length > 0 && viewableItems[0].index != null) {
      setActiveDoomIndex(viewableItems[0].index);
    }
  }, []);

  const tileWidth = Math.floor((screenWidth - 4) / 3);
  const tileHeight = Math.round(tileWidth * 1.22);

  const items = useMemo(() => {
    const mediaPosts = (feed || []).filter(
      (p) => p && (p.meme || p.meme_url || p.thumb_url)
    );
    const q = query.trim().toLowerCase();
    const filtered = q
      ? mediaPosts.filter(
          (p) =>
            (p.caption || '').toLowerCase().includes(q) ||
            (p.name || '').toLowerCase().includes(q) ||
            (p.handle || '').toLowerCase().includes(q)
        )
      : mediaPosts;

    // Deterministic shuffle per shuffleSeed for random/suggested feel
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
  }, [feed, query, shuffleSeed]);

  const videoItems = useMemo(
    () =>
      items.filter(
        (p) => p.media_type === 'video' || isVideoMedia(p.meme || p.meme_url)
      ),
    [items]
  );

  const imageItems = useMemo(
    () =>
      items.filter(
        (p) => !(p.media_type === 'video' || isVideoMedia(p.meme || p.meme_url))
      ),
    [items]
  );

  const handleRefresh = () => {
    setShuffleSeed((prev) => prev + 1);
    onRefresh?.();
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.canvas }]}>
      <View style={[styles.topBar, { borderBottomColor: theme.line }]}>
        <View
          style={[
            styles.searchPill,
            { backgroundColor: theme.surface2, borderColor: theme.line },
          ]}
        >
          <Ionicons name="search" size={16} color={theme.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search posts, creators..."
            placeholderTextColor={theme.muted}
            style={[styles.searchInput, { color: theme.ink }]}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={8}
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={16} color={theme.muted} />
            </Pressable>
          )}
        </View>
        {onOpenSaved && (
          <Pressable
            onPress={onOpenSaved}
            hitSlop={8}
            style={styles.savedBtn}
            accessibilityLabel="Saved posts"
          >
            <Ionicons name="bookmark-outline" size={22} color={theme.ink} />
          </Pressable>
        )}
      </View>

      <FlatList
        data={items}
        keyExtractor={(item, idx) => `discover-${item.id || idx}`}
        numColumns={3}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.gridContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={theme.accent}
            colors={[theme.accent]}
            progressBackgroundColor={theme.surface}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="grid-outline" size={34} color={theme.muted} />
            <Text style={[styles.emptyText, { color: theme.muted }]}>
              {query.trim() ? 'No matching posts found' : 'No posts to discover yet'}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const mediaUrl = item.meme || item.meme_url || '';
          const isVid = item.media_type === 'video' || isVideoMedia(mediaUrl);
          let rawThumb =
            item.thumb_url ||
            item.media_items?.[0]?.thumb_url ||
            '';
          if (!rawThumb && isVid) {
            const m = String(mediaUrl).match(/\/media\/videos\/dummy_vid_(\d+)\.mp4/i);
            if (m) {
              rawThumb = `/media/uploads/dummy_vid_thumb_${m[1]}.jpg`;
            }
          }
          if (!rawThumb && !isVid) {
            rawThumb = mediaUrl;
          }
          const uri = rawThumb ? resolveMediaUrl(rawThumb, apiUrl) : '';
          const likesVal = (item.likes || 0) + (liked?.has?.(item.id) ? 1 : 0);

          return (
            <Pressable
              onPress={() => {
                if (isVid) {
                  const vIdx = Math.max(0, videoItems.findIndex((x) => x.id === item.id));
                  setActiveDoomIndex(vIdx);
                  setDoomState({ mode: 'video', index: vIdx });
                } else {
                  const iIdx = Math.max(0, imageItems.findIndex((x) => x.id === item.id));
                  setDoomState({ mode: 'image', index: iIdx });
                }
              }}
              style={({ pressed }) => [
                styles.tile,
                {
                  width: tileWidth,
                  height: tileHeight,
                  backgroundColor: theme.surface2,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              {uri ? (
                <Image
                  source={{ uri }}
                  style={styles.tileImage}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.tileFallback}>
                  <Ionicons name="image-outline" size={22} color={theme.muted} />
                </View>
              )}

              {isVid && (
                <View style={styles.videoBadge}>
                  <Ionicons name="play" size={13} color="#ffffff" />
                </View>
              )}

              <View style={styles.bottomStat}>
                <Ionicons name="heart-outline" size={12} color="#ffffff" />
                <Text style={styles.bottomStatText}>
                  {formatCompactCount(likesVal)}
                </Text>
              </View>
            </Pressable>
          );
        }}
      />

      <Modal
        visible={doomState !== null}
        animationType="slide"
        onRequestClose={() => setDoomState(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: doomState?.mode === 'video' ? '#000000' : theme.canvas,
          }}
        >
          {doomState?.mode === 'video' ? (
            <>
              <View style={[styles.doomHeader, { top: topInset + 8 }]} pointerEvents="box-none">
                <CircleOutlineButton
                  icon="arrow-back"
                  onPress={() => setDoomState(null)}
                  theme={theme}
                  accessibilityLabel="Back to Discover"
                />
              </View>
              <FlatList
                key="doom-video-list"
                data={videoItems}
                keyExtractor={(item, idx) => `doom-vid-${item.id || idx}`}
                pagingEnabled
                snapToInterval={screenHeight}
                snapToAlignment="start"
                decelerationRate="fast"
                disableIntervalMomentum
                overScrollMode="never"
                showsVerticalScrollIndicator={false}
                initialScrollIndex={Math.min(doomState.index, Math.max(0, videoItems.length - 1))}
                getItemLayout={(_, index) => ({
                  length: screenHeight,
                  offset: screenHeight * index,
                  index,
                })}
                onViewableItemsChanged={onDoomViewableItemsChanged}
                viewabilityConfig={doomViewabilityConfig}
                removeClippedSubviews={false}
                renderItem={({ item, index }) => {
                  const mediaUrl = item.meme || item.meme_url || '';
                  const resolvedUrl = resolveMediaUrl(mediaUrl, apiUrl);
                  const isLiked = liked?.has ? liked.has(item.id) : Boolean(liked?.[item.id]);
                  const likeCount = (item.likes || 0) + (isLiked ? 1 : 0);
                  const isFollowing = Boolean(followingIds?.has?.(item.author_id));

                  return (
                    <View
                      style={{
                        width: screenWidth,
                        height: screenHeight,
                        backgroundColor: '#000000',
                        justifyContent: 'center',
                      }}
                    >
                      <Pressable
                        onPress={() => {
                          const now = Date.now();
                          if (
                            lastReelTapRef.current.id === item.id &&
                            now - lastReelTapRef.current.at < 320
                          ) {
                            lastReelTapRef.current = { id: null, at: 0 };
                            setHeartBurst((prev) => ({ id: item.id, tick: prev.tick + 1 }));
                            if (!isLiked) onToggleLike?.(item.id, true);
                          } else {
                            lastReelTapRef.current = { id: item.id, at: now };
                          }
                        }}
                        style={StyleSheet.absoluteFill}
                      >
                        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                          <VideoMemePlayer
                            uri={resolvedUrl}
                            paused={index !== activeDoomIndex}
                            muted={index !== activeDoomIndex}
                            loop
                            nativeControls={false}
                            allowsFullscreen={false}
                            contentFit="cover"
                            style={{ width: screenWidth, height: screenHeight }}
                          />
                        </View>
                        {heartBurst.id === item.id && heartBurst.tick > 0 && (
                          <HeartBurstOverlay trigger={heartBurst.tick} />
                        )}
                      </Pressable>

                      <View style={styles.doomRightRail}>
                        <Pressable onPress={() => onToggleLike?.(item.id)} style={styles.doomActionBtn}>
                          <View style={styles.doomIconCircle}>
                            <Ionicons
                              name={isLiked ? 'heart' : 'heart-outline'}
                              size={24}
                              color={isLiked ? '#EF4444' : '#ffffff'}
                            />
                          </View>
                          <Text style={styles.doomActionText}>{likeCount}</Text>
                        </Pressable>

                        <Pressable
                          onPress={() => setCommentsPost(item)}
                          style={styles.doomActionBtn}
                        >
                          <View style={styles.doomIconCircle}>
                            <Ionicons name="chatbubble-outline" size={22} color="#ffffff" />
                          </View>
                          <Text style={styles.doomActionText}>
                            {(item.comments || 0) + (localCommentsByPost[item.id]?.length || 0)}
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => {
                            setDoomState(null);
                            onRequestShare?.(item);
                          }}
                          style={styles.doomActionBtn}
                        >
                          <View style={styles.doomIconCircle}>
                            <Ionicons name="paper-plane-outline" size={22} color="#ffffff" />
                          </View>
                        </Pressable>
                      </View>

                      <View style={[styles.doomBottomInfo, { bottom: Math.max(24, insets.bottom + 16) }]}>
                        <View style={styles.doomAuthorRow}>
                          <Pressable
                            onPress={() => {
                              setDoomState(null);
                              onOpenUserProfile?.({
                                id: item.author_id,
                                name: item.name,
                                handle: item.handle,
                              });
                            }}
                            style={styles.doomAuthorTap}
                          >
                            <Avatar
                              person={
                                contacts.find(
                                  (c) => String(c.id).toLowerCase() === String(item.author_id || '').toLowerCase()
                                ) || {
                                  id: item.author_id,
                                  name: item.name,
                                  avatar_url: item.avatar_url || '',
                                  color: item.author_color || '#1D9BF0',
                                }
                              }
                              size={34}
                              theme={theme}
                              apiUrl={apiUrl}
                            />
                            <Text style={styles.doomAuthorName} numberOfLines={1}>
                              {item.name || item.handle}
                            </Text>
                          </Pressable>
                          {item.author_id && (
                            <Pressable
                              onPress={() => onToggleFollow?.(item.author_id)}
                              style={styles.doomFollowPill}
                            >
                              <Text style={styles.doomFollowText}>
                                {isFollowing ? 'Following' : 'Follow'}
                              </Text>
                            </Pressable>
                          )}
                        </View>
                        {!!item.caption && (
                          <Text style={styles.doomCaption} numberOfLines={2}>
                            {item.caption}
                          </Text>
                        )}
                      </View>
                    </View>
                  );
                }}
              />
            </>
          ) : doomState?.mode === 'image' ? (
            <>
              <View
                style={[
                  styles.imageFeedHeader,
                  {
                    paddingTop: topInset + 8,
                    borderBottomColor: theme.line,
                    backgroundColor: theme.canvas,
                  },
                ]}
              >
                <CircleOutlineButton
                  icon="arrow-back"
                  onPress={() => setDoomState(null)}
                  theme={theme}
                  accessibilityLabel="Back to Discover"
                />
                <Text style={[styles.imageFeedTitle, { color: theme.ink }]}>Posts</Text>
                <View style={{ width: 38 }} />
              </View>
              <FlatList
                key="doom-image-list"
                ref={imageListRef}
                data={imageItems}
                onViewableItemsChanged={onDoomViewableItemsChanged}
                viewabilityConfig={doomViewabilityConfig}
                keyExtractor={(item, idx) => `doom-img-${item.id || idx}`}
                showsVerticalScrollIndicator={false}
                initialScrollIndex={Math.min(doomState.index, Math.max(0, imageItems.length - 1))}
                onScrollToIndexFailed={(info) => {
                  setTimeout(() => {
                    imageListRef.current?.scrollToIndex({
                      index: Math.min(info.index, Math.max(0, imageItems.length - 1)),
                      animated: false,
                    });
                  }, 60);
                }}
                contentContainerStyle={{ padding: 12, gap: 14, paddingBottom: 40 }}
                renderItem={({ item }) => {
                  const isLiked = liked?.has ? liked.has(item.id) : Boolean(liked?.[item.id]);
                  const likeCount = (item.likes || 0) + (isLiked ? 1 : 0);
                  const commentsCount =
                    (item.comments || 0) + (localCommentsByPost[item.id]?.length || 0);
                  const isFollowing = Boolean(followingIds?.has?.(item.author_id));
                  const isSaved = savedPosts.some(
                    (p) => (p.url || p.meme) === (item.meme || item.meme_url)
                  );

                  const matchedAuthor = contacts.find(
                    (c) =>
                      (item.author_id && String(c.id).toLowerCase() === String(item.author_id).toLowerCase()) ||
                      (item.handle && String(c.handle || '').toLowerCase() === String(item.handle).toLowerCase())
                  );
                  return (
                    <PostCard
                      post={item}
                      author={matchedAuthor}
                      theme={theme}
                      apiUrl={apiUrl}
                      isLiked={isLiked}
                      likeCount={likeCount}
                      commentsCount={commentsCount}
                      isSaved={isSaved}
                      isFollowing={isFollowing}
                      showFollow={
                        Boolean(item.author_id) &&
                        String(item.author_id).toLowerCase() !==
                          String(currentUserId || '').toLowerCase()
                      }
                      onPressAuthor={() => {
                        setDoomState(null);
                        onOpenUserProfile?.({
                          id: item.author_id,
                          name: item.name,
                          handle: item.handle,
                        });
                      }}
                      onToggleFollow={() => onToggleFollow?.(item.author_id)}
                      onPressOptions={() => setMenuPost(item)}
                      onToggleLike={() => onToggleLike?.(item.id)}
                      onPressComment={() => setCommentsPost(item)}
                      onPressShare={() => {
                        setDoomState(null);
                        onRequestShare?.(item);
                      }}
                      onToggleSave={() => onToggleSavePost?.(item)}
                    />
                  );
                }}
              />
            </>
          ) : null}
        </View>
      </Modal>

      <CommentsSheet
        item={
          commentsPost
            ? {
                ...commentsPost,
                key: String(commentsPost.id),
                title: commentsPost.caption || 'Post',
                author: commentsPost.name,
              }
            : null
        }
        contacts={contacts}
        likedCommentIds={likedComments}
        onToggleCommentLike={(cid) => {
          if (commentsPost) onToggleCommentLike?.(commentsPost, cid);
        }}
        comments={[
          ...(commentsPost?.sampleComments || []),
          ...(commentsPost ? localCommentsByPost[commentsPost.id] || [] : []),
        ]}
        theme={theme}
        apiUrl={apiUrl}
        onAddComment={(_item, text, replyTo) => {
          if (commentsPost) {
            onAddComment?.(commentsPost, {
              text,
              parentId: replyTo?.id ?? null,
              replyToAuthor: replyTo?.author ?? null,
            });
          }
        }}
        onClose={() => setCommentsPost(null)}
      />

      <PostOptionsSheet
        visible={Boolean(menuPost)}
        onClose={() => setMenuPost(null)}
        post={menuPost}
        theme={theme}
        apiUrl={apiUrl}
        authToken={authToken}
        entityType="post"
        isOwner={Boolean(
          menuPost &&
            String(menuPost.author_id || '').toLowerCase() ===
              String(currentUserId || '').toLowerCase()
        )}
        extraOwnerActions={
          menuPost &&
          String(menuPost.author_id || '').toLowerCase() ===
            String(currentUserId || '').toLowerCase() &&
          onOpenPost ? (
            <Pressable
              onPress={() => {
                const target = menuPost;
                setMenuPost(null);
                setDoomState(null);
                onOpenPost(target);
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
              <Text style={{ fontSize: 15, fontFamily: FONTS.semibold, color: theme.ink }}>
                Manage post (Edit / Pin / Archive)
              </Text>
            </Pressable>
          ) : null
        }
        onReported={(pid) => {
          setDoomState(null);
          onReportPost?.(pid);
        }}
        onViewProfile={(p) => {
          setDoomState(null);
          onOpenUserProfile?.({ id: p.author_id, name: p.name, handle: p.handle });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    paddingVertical: 0,
  },
  savedBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridContent: {
    paddingBottom: 90,
  },
  row: {
    gap: 2,
    marginBottom: 2,
  },
  tile: {
    position: 'relative',
    overflow: 'hidden',
  },
  tileImage: {
    width: '100%',
    height: '100%',
  },
  tileFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBadge: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomStat: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bottomStatText: {
    color: '#ffffff',
    fontSize: 11.5,
    fontFamily: FONTS.semibold,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
    gap: 10,
  },
  emptyText: {
    fontSize: 13.5,
    fontFamily: FONTS.medium,
  },
  doomHeader: {
    position: 'absolute',
    left: 14,
    zIndex: 20,
  },
  doomRightRail: {
    position: 'absolute',
    right: 12,
    bottom: 92,
    alignItems: 'center',
    gap: 14,
    zIndex: 10,
  },
  doomActionBtn: {
    alignItems: 'center',
    gap: 4,
  },
  doomIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  doomActionText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: FONTS.semibold,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  doomBottomInfo: {
    position: 'absolute',
    left: 14,
    right: 76,
    gap: 6,
    zIndex: 10,
  },
  doomAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  doomAuthorTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  doomAuthorName: {
    color: '#ffffff',
    fontSize: 14.5,
    fontFamily: FONTS.semibold,
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  doomFollowPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  doomFollowText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: FONTS.semibold,
  },
  doomCaption: {
    color: '#ffffff',
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  imageFeedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  imageFeedTitle: {
    fontSize: 16,
    fontFamily: FONTS.bold,
  },
  imageCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  imageCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    gap: 10,
  },
  imageCardAuthor: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  imageCardName: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
  },
  imageCardHandle: {
    fontSize: 12,
    fontFamily: FONTS.regular,
  },
  imageFollowBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  imageFollowText: {
    fontSize: 12.5,
    fontFamily: FONTS.semibold,
  },
  imageCardMedia: {
    width: '100%',
    aspectRatio: 0.85,
  },
  imageCardCaption: {
    fontSize: 14,
    fontFamily: FONTS.regular,
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  imageCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 12,
  },
  imageActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  imageActionCount: {
    fontSize: 13,
    fontFamily: FONTS.medium,
  },
});
