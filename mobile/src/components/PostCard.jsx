import React, { useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { HeartBurstOverlay } from './HeartBurstOverlay';
import { VideoMemePlayer } from './VideoMemePlayer';
import { FONTS } from '../theme/fonts';
import { isVideoMedia, resolveMediaUrl } from '../data/seedData';

export function PostCard({
  post,
  author,
  theme,
  apiUrl,
  isLiked = false,
  likeCount = 0,
  commentsCount = 0,
  isSaved = false,
  isFollowing = false,
  showFollow = true,
  isVideoPlaying = false,
  onPressAuthor,
  onToggleFollow,
  onPressOptions,
  onPressMedia,
  onToggleLike,
  onPressComment,
  onPressShare,
  onToggleSave,
  footerSlot = null,
}) {
  const lastTapRef = useRef(0);
  const [burstTick, setBurstTick] = useState(0);
  const mediaRaw = post?.meme || post?.meme_url || post?.url || '';
  const isVid = post?.media_type === 'video' || isVideoMedia(mediaRaw);
  const resolvedUrl = mediaRaw ? resolveMediaUrl(mediaRaw, apiUrl) : '';
  const displayName = author?.name || post?.name || post?.author_name || post?.handle || 'User';
  const displayHandle = author?.handle || post?.handle || post?.author_handle || '';
  const timeLabel = post?.time ? ` · ${post.time}` : '';

  const handleMediaPress = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      lastTapRef.current = 0;
      setBurstTick((t) => t + 1);
      if (!isLiked) {
        onToggleLike?.(post);
      }
      return;
    }
    lastTapRef.current = now;
    onPressMedia?.(post);
  };

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.line },
      ]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => onPressAuthor?.(author || post)}
          style={styles.authorTap}
        >
          <Avatar
            person={
              author
                ? {
                    ...author,
                    avatar_url: author.avatar_url || post?.avatar_url || '',
                    color: author.color || post?.author_color || '#1D9BF0',
                  }
                : {
                    id: post?.author_id,
                    name: displayName,
                    avatar_url: post?.avatar_url || '',
                    color: post?.author_color || '#1D9BF0',
                  }
            }
            size={36}
            theme={theme}
            apiUrl={apiUrl}
          />
          <View style={{ flex: 1 }}>
            <View style={styles.nameRow}>
              <Text style={[styles.name, { color: theme.ink }]} numberOfLines={1}>
                {displayName}
              </Text>
              {Boolean(author?.verified) && (
                <Ionicons name="checkmark-circle" size={14} color={theme.accent} />
              )}
            </View>
            {(Boolean(displayHandle) || Boolean(timeLabel)) && (
              <Text style={[styles.handle, { color: theme.muted }]} numberOfLines={1}>
                {displayHandle}
                {timeLabel}
              </Text>
            )}
          </View>
        </Pressable>

        {showFollow && onToggleFollow && (
          <Pressable
            onPress={() => onToggleFollow(author || post)}
            style={[
              styles.followBtn,
              {
                backgroundColor: 'transparent',
                borderColor: isFollowing ? theme.lineStrong : theme.ink,
              },
            ]}
          >
            <Text
              style={[
                styles.followText,
                { color: isFollowing ? theme.muted : theme.ink },
              ]}
            >
              {isFollowing ? 'Following' : 'Follow'}
            </Text>
          </Pressable>
        )}

        {onPressOptions && (
          <Pressable
            onPress={() => onPressOptions(post)}
            hitSlop={8}
            style={styles.moreBtn}
            accessibilityLabel="Post options"
          >
            <Ionicons name="ellipsis-vertical" size={18} color={theme.ink} />
          </Pressable>
        )}
      </View>

      {Boolean(resolvedUrl) && (
        <Pressable onPress={handleMediaPress} style={{ position: 'relative' }}>
          {isVid ? (
            <View
              style={[
                styles.mediaWrap,
                { backgroundColor: theme.mode === 'dark' ? '#000000' : theme.surface2 },
              ]}
              pointerEvents="none"
            >
              <VideoMemePlayer
                uri={resolvedUrl}
                style={{ width: '100%', height: '100%' }}
                contentFit="cover"
                surfaceType="textureView"
                autoPlay={isVideoPlaying}
                paused={!isVideoPlaying}
                loop
                muted={false}
                nativeControls={false}
              />
            </View>
          ) : (
            <Image
              source={{ uri: resolvedUrl }}
              style={styles.media}
              resizeMode="cover"
            />
          )}
          {burstTick > 0 && <HeartBurstOverlay trigger={burstTick} />}
        </Pressable>
      )}

      {Boolean(post?.caption || post?.text) && (
        <Text style={[styles.caption, { color: theme.ink }]}>
          {post.caption || post.text}
        </Text>
      )}

      <View style={styles.actionsRow}>
        <View style={styles.actionsLeft}>
          <Pressable
            onPress={() => onToggleLike?.(post)}
            hitSlop={6}
            style={styles.actionPill}
            accessibilityLabel="Like post"
          >
            <Ionicons
              name={isLiked ? 'heart' : 'heart-outline'}
              size={22}
              color={isLiked ? '#EF4444' : theme.ink}
            />
            <Text style={[styles.actionCount, { color: theme.ink }]}>
              {likeCount}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => onPressComment?.(post)}
            hitSlop={6}
            style={styles.actionPill}
            accessibilityLabel="Comments"
          >
            <Ionicons name="chatbubble-outline" size={21} color={theme.ink} />
            <Text style={[styles.actionCount, { color: theme.ink }]}>
              {commentsCount}
            </Text>
          </Pressable>

          {onPressShare && (
            <Pressable
              onPress={() => onPressShare(post)}
              hitSlop={10}
              style={styles.actionPill}
              accessibilityLabel="Share post"
            >
              <Ionicons name="paper-plane-outline" size={21} color={theme.ink} />
            </Pressable>
          )}
        </View>

        {onToggleSave && (
          <Pressable
            onPress={() => onToggleSave(post)}
            hitSlop={8}
            style={styles.saveBtn}
            accessibilityLabel={isSaved ? 'Unsave post' : 'Save post'}
          >
            <Ionicons
              name={isSaved ? 'bookmark' : 'bookmark-outline'}
              size={22}
              color={isSaved ? theme.accent : theme.ink}
            />
          </Pressable>
        )}
      </View>

      {footerSlot}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    gap: 8,
  },
  authorTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  name: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
  },
  handle: {
    fontSize: 12,
    fontFamily: FONTS.regular,
  },
  followBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  followText: {
    fontSize: 12.5,
    fontFamily: FONTS.semibold,
  },
  moreBtn: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  mediaWrap: {
    width: '100%',
    aspectRatio: 0.85,
    backgroundColor: '#000000',
  },
  media: {
    width: '100%',
    aspectRatio: 0.85,
  },
  caption: {
    fontSize: 14,
    fontFamily: FONTS.regular,
    lineHeight: 20,
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  actionsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionCount: {
    fontSize: 13.5,
    fontFamily: FONTS.medium,
  },
  saveBtn: {
    padding: 2,
  },
});
