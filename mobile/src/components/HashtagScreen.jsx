import { useEffect, useState } from 'react';
import {
  Animated,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CircleOutlineButton } from './BentoCards';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { getModalTopInset } from '../utils/safeArea';
import { FONTS } from '../theme/fonts';
import { DEFAULT_API_URL, isVideoMedia, resolveMediaUrl } from '../data/seedData';
import { EmptyState, SkeletonBox } from './ui';

export function HashtagScreen({
  visible,
  tag,
  apiUrl = DEFAULT_API_URL,
  authToken = '',
  theme,
  onSelectPost,
  onClose,
}) {
  const [sort, setSort] = useState('top');
  const [loading, setLoading] = useState(false);
  const [following, setFollowing] = useState(false);
  const [items, setItems] = useState([]);
  const [postCount, setPostCount] = useState(0);

  useEffect(() => {
    if (!visible || !tag) return;
    let active = true;
    fetch(`${apiUrl}/api/hashtags/${encodeURIComponent(tag)}?sort=${sort}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setItems(Array.isArray(data.items) ? data.items : []);
        setPostCount(data.tag?.post_count ?? (data.items?.length || 0));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiUrl, sort, tag, visible]);

  const toggleFollow = async () => {
    const next = !following;
    setFollowing(next);
    if (!authToken || !tag) return;
    fetch(`${apiUrl}/api/hashtags/${encodeURIComponent(tag)}/follow?following=${next}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    }).catch(() => {});
  };

  const swipeBack = useSwipeBack(onClose, visible);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <Animated.View
        style={[
          styles.root,
          {
            backgroundColor: theme.canvas,
            paddingTop: getModalTopInset(null),
            transform: [{ translateX: swipeBack.translateX }],
          },
        ]}
        {...swipeBack.panHandlers}
      >
        <View style={[styles.header, { borderBottomColor: theme.line, backgroundColor: theme.surface }]}>
          <CircleOutlineButton
            icon="arrow-back"
            onPress={onClose}
            theme={theme}
            accessibilityLabel="Back"
          />
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: theme.ink }]} numberOfLines={1}>
              {`#${tag || ''}`}
            </Text>
            <Text style={[styles.sub, { color: theme.muted }]}>
              {`${postCount} ${postCount === 1 ? 'post' : 'posts'}`}
            </Text>
          </View>
          <Pressable
            onPress={toggleFollow}
            style={[
              styles.followBtn,
              {
                backgroundColor: following ? theme.surface2 : theme.accent,
                borderColor: following ? theme.line : theme.accent,
              },
            ]}
          >
            <Text style={{ color: following ? theme.ink : '#ffffff', fontSize: 12.5, fontFamily: FONTS.bold }}>
              {following ? 'Following' : 'Follow'}
            </Text>
          </Pressable>
        </View>

        <View style={[styles.tabRow, { borderBottomColor: theme.line }]}>
          {['top', 'recent'].map((mode) => (
            <Pressable
              key={mode}
              onPress={() => setSort(mode)}
              style={[
                styles.tabBtn,
                sort === mode && { borderBottomColor: theme.ink, borderBottomWidth: 2 },
              ]}
            >
              <Text
                style={{
                  color: sort === mode ? theme.ink : theme.muted,
                  fontSize: 13.5,
                  fontFamily: FONTS.bold,
                  textTransform: 'capitalize',
                }}
              >
                {mode}
              </Text>
            </Pressable>
          ))}
        </View>

        {loading ? (
          <View style={{ padding: 14, gap: 10 }}>
            <SkeletonBox height={120} theme={theme} />
            <SkeletonBox height={120} theme={theme} />
          </View>
        ) : items.length === 0 ? (
          <EmptyState
            icon="pricetag-outline"
            title={`No posts for #${tag}`}
            subtitle="Posts using this hashtag will appear here."
            theme={theme}
          />
        ) : (
          <ScrollView contentContainerStyle={styles.grid}>
            {items.map((p) => {
              const isVid = p.media_type === 'video' || isVideoMedia(p.meme);
              return (
                <Pressable
                  key={String(p.id)}
                  onPress={() => onSelectPost?.(p)}
                  style={styles.tile}
                >
                  <View style={[styles.tileInner, { backgroundColor: theme.surface2 }]}>
                    {isVid ? (
                      <Ionicons name="videocam" size={24} color={theme.ink} />
                    ) : (
                      <Image
                        source={{ uri: resolveMediaUrl(p.meme, apiUrl) }}
                        style={StyleSheet.absoluteFill}
                        resizeMode="cover"
                      />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </Animated.View>
    </Modal>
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
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { padding: 4 },
  title: { fontSize: 17, fontFamily: FONTS.displayExtrabold },
  sub: { fontSize: 12, fontFamily: FONTS.regular },
  followBtn: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  tabRow: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 2,
  },
  tile: {
    width: '33.3333%',
    aspectRatio: 1,
    padding: 1.5,
  },
  tileInner: {
    flex: 1,
    borderRadius: 4,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
