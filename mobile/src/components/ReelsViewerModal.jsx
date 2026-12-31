import { useMemo, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getModalTopInset } from '../utils/safeArea';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { Avatar } from './Avatar';
import { HeartBurstOverlay } from './HeartBurstOverlay';
import { VideoMemePlayer } from './VideoMemePlayer';
import { FONTS } from '../theme/fonts';
import { DEFAULT_API_URL, resolveMediaUrl } from '../data/seedData';

function getTapTimestamp() {
  return Date.now();
}

function ReelsViewerBody({
  videos = [],
  initialVideoId = null,
  liked,
  savedPosts = [],
  followingIds,
  contacts = [],
  theme,
  apiUrl = DEFAULT_API_URL,
  onToggleLike,
  onToggleFollow,
  onToggleSavePost,
  onOpenComments,
  onRequestShare,
  onOpenUserProfile,
  onClose,
}) {
  const { height: screenHeight, width: screenWidth } = useWindowDimensions();
  const [listHeight, setListHeight] = useState(screenHeight);
  const insets = useSafeAreaInsets();
  const swipeBack = useSwipeBack(onClose);

  const initialIndex = useMemo(() => {
    if (initialVideoId == null) return 0;
    const idx = videos.findIndex((v) => String(v.id) === String(initialVideoId));
    return idx >= 0 ? idx : 0;
  }, [initialVideoId, videos]);

  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const [pausedIds, setPausedIds] = useState(() => new Set());
  const [muted, setMuted] = useState(false);
  const [heartBurst, setHeartBurst] = useState({ id: null, tick: 0 });
  const lastTapRef = useRef({ id: null, at: 0 });
  const singleTapTimerRef = useRef(null);

  const [viewabilityConfig] = useState(() => ({ itemVisiblePercentThreshold: 60 }));
  const [onViewableItemsChanged] = useState(() => ({ viewableItems }) => {
    const first = viewableItems?.[0];
    if (first && typeof first.index === 'number') {
      setActiveIndex(first.index);
    }
  });

  const handleReelTap = (item) => {
    const now = getTapTimestamp();
    if (lastTapRef.current.id === item.id && now - lastTapRef.current.at < 260) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = { id: null, at: 0 };
      if (!liked?.has(item.id)) {
        onToggleLike?.(item.id);
      }
      setHeartBurst((prev) => ({ id: item.id, tick: prev.tick + 1 }));
      return;
    }
    lastTapRef.current = { id: item.id, at: now };
    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
    }
    singleTapTimerRef.current = setTimeout(() => {
      singleTapTimerRef.current = null;
      setPausedIds((prev) => {
        const next = new Set(prev);
        if (next.has(item.id)) next.delete(item.id);
        else next.add(item.id);
        return next;
      });
    }, 240);
  };

  return (
    <Animated.View
      style={[
        styles.root,
        { transform: [{ translateX: swipeBack.translateX }] },
      ]}
      {...swipeBack.panHandlers}
    >
      <View style={[styles.topBar, { top: getModalTopInset(insets) + 10 }]}>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          style={styles.topBackBtn}
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={22} color="#ffffff" />
        </Pressable>
        <Text style={styles.topTitle}>Videos</Text>
        <Pressable
          onPress={() => setMuted((m) => !m)}
          hitSlop={10}
          style={styles.topBackBtn}
          accessibilityLabel={muted ? 'Unmute' : 'Mute'}
        >
          <Ionicons
            name={muted ? 'volume-mute' : 'volume-high'}
            size={20}
            color="#ffffff"
          />
        </Pressable>
      </View>

      <FlatList
        data={videos}
        keyExtractor={(item) => String(item.id)}
        style={{ flex: 1 }}
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          if (h > 0 && h !== listHeight) setListHeight(h);
        }}
        pagingEnabled
        disableIntervalMomentum
        showsVerticalScrollIndicator={false}
        snapToInterval={listHeight}
        snapToAlignment="start"
        decelerationRate="fast"
        initialScrollIndex={initialIndex}
        getItemLayout={(_, index) => ({
          length: listHeight,
          offset: listHeight * index,
          index,
        })}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        renderItem={({ item, index }) => {
          const isActive = index === activeIndex;
          const isPaused = pausedIds.has(item.id);
          const isLiked = Boolean(liked?.has(item.id));
          const isSaved = savedPosts.some((p) => (p.url || p.meme) === item.meme);
          const authorId = item.author_id || item.handle?.replace('@', '') || '';
          const isFollowing = Boolean(followingIds?.has(authorId));
          const authorContact =
            contacts.find((c) => c.id === authorId) || {
              id: authorId,
              name: item.name || 'Creator',
              handle: item.handle || '',
            };
          const mediaUrl = resolveMediaUrl(item.meme, apiUrl);

          return (
            <View style={{ width: screenWidth, height: listHeight, backgroundColor: '#000000' }}>
              <Pressable
                onPress={() => handleReelTap(item)}
                style={StyleSheet.absoluteFill}
              >
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <VideoMemePlayer
                    uri={mediaUrl}
                    style={{ width: screenWidth, height: listHeight }}
                    surfaceType="textureView"
                    autoPlay={isActive && !isPaused}
                    paused={!isActive || isPaused}
                    loop
                    muted={muted}
                    nativeControls={false}
                  />
                </View>

                {isPaused && (
                  <View pointerEvents="none" style={styles.pausedCenter}>
                    <View style={styles.playCircle}>
                      <Ionicons name="play" size={28} color="#ffffff" style={{ marginLeft: 3 }} />
                    </View>
                  </View>
                )}

                <HeartBurstOverlay
                  trigger={heartBurst.id === item.id ? heartBurst.tick : 0}
                />
              </Pressable>

              {/* Top & Bottom subtle overlays */}
              <View pointerEvents="none" style={styles.topScrim} />
              <View pointerEvents="none" style={styles.bottomScrim} />

              {/* Right vertical action rail */}
              <View style={[styles.rightRail, { bottom: Math.max(28, insets.bottom + 24) }]}>
                <Pressable
                  onPress={() => onToggleLike?.(item.id)}
                  style={styles.railBtn}
                  hitSlop={8}
                >
                  <Ionicons
                    name={isLiked ? 'heart' : 'heart-outline'}
                    size={28}
                    color={isLiked ? '#F43F5E' : '#ffffff'}
                  />
                  <Text style={styles.railCount}>
                    {(item.likes || 0) + (isLiked ? 1 : 0)}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => onOpenComments?.(item)}
                  style={styles.railBtn}
                  hitSlop={8}
                >
                  <Ionicons name="chatbubble-outline" size={26} color="#ffffff" />
                  <Text style={styles.railCount}>{item.comments || 0}</Text>
                </Pressable>

                <Pressable
                  onPress={() => onRequestShare?.(item)}
                  style={styles.railBtn}
                  hitSlop={8}
                >
                  <Ionicons name="paper-plane-outline" size={25} color="#ffffff" />
                  <Text style={styles.railCount}>Share</Text>
                </Pressable>

                <Pressable
                  onPress={() =>
                    onToggleSavePost?.({
                      key: `reel-${item.id}`,
                      url: item.meme,
                      media_type: 'video',
                      title: item.caption || 'Reel',
                      author: item.name,
                      handle: item.handle,
                      sampleComments: item.sampleComments,
                    })
                  }
                  style={styles.railBtn}
                  hitSlop={8}
                >
                  <Ionicons
                    name={isSaved ? 'bookmark' : 'bookmark-outline'}
                    size={25}
                    color={isSaved ? '#1D9BF0' : '#ffffff'}
                  />
                </Pressable>
              </View>

              {/* Bottom-left author + caption */}
              <View style={[styles.bottomInfo, { bottom: Math.max(26, insets.bottom + 20) }]}>
                <View style={styles.authorRow}>
                  <Pressable
                    onPress={() => {
                      onClose?.();
                      onOpenUserProfile?.(authorContact);
                    }}
                    style={styles.authorTap}
                  >
                    <Avatar
                      person={authorContact}
                      size={36}
                      theme={{ ...theme, surface: '#111111' }}
                      apiUrl={apiUrl}
                    />
                    <Text style={styles.authorName} numberOfLines={1}>
                      {item.name || 'Creator'}
                    </Text>
                  </Pressable>
                  {authorId ? (
                    <Pressable
                      onPress={() => onToggleFollow?.(authorId)}
                      style={styles.followBtn}
                    >
                      <Text style={styles.followText}>
                        {isFollowing ? 'Following' : 'Follow'}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                {Boolean(item.caption) && (
                  <Text style={styles.captionText} numberOfLines={2}>
                    {item.caption}
                  </Text>
                )}
              </View>
            </View>
          );
        }}
      />
    </Animated.View>
  );
}

export function ReelsViewerModal({ visible, onClose, ...rest }) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {visible && <ReelsViewerBody onClose={onClose} {...rest} />}
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 110,
    backgroundColor: 'rgba(0, 0, 0, 0.34)',
    zIndex: 10,
  },
  bottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 190,
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
    zIndex: 10,
  },
  topBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.3,
  },
  pausedCenter: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightRail: {
    position: 'absolute',
    right: 14,
    zIndex: 15,
    alignItems: 'center',
    gap: 18,
  },
  railBtn: {
    alignItems: 'center',
    gap: 4,
  },
  railCount: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: FONTS.semibold,
  },
  bottomInfo: {
    position: 'absolute',
    left: 14,
    right: 76,
    zIndex: 15,
    gap: 8,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  authorTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  authorName: {
    color: '#ffffff',
    fontSize: 14.5,
    fontFamily: FONTS.bold,
  },
  followBtn: {
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.65)',
  },
  followText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: FONTS.bold,
  },
  captionText: {
    color: 'rgba(255, 255, 255, 0.92)',
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    lineHeight: 19,
  },
});
