import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from './Avatar';
import { CircleOutlineButton } from './BentoCards';
import { buildCommentThreads } from '../data/threadUtils';
import { FONTS } from '../theme/fonts';

function createSheetPanResponder(slideY, backdropOpacity, screenHeight, onClose) {
  return PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) =>
      g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
    onPanResponderMove: (_, g) => {
      if (g.dy > 0) {
        slideY.setValue(g.dy);
      }
    },
    onPanResponderRelease: (_, g) => {
      if (g.dy > 85 || g.vy > 0.65) {
        Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 0,
            duration: 150,
            useNativeDriver: true,
          }),
          Animated.timing(slideY, {
            toValue: Math.max(640, screenHeight),
            duration: 165,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]).start(() => {
          onClose?.();
        });
      } else {
        Animated.spring(slideY, {
          toValue: 0,
          damping: 24,
          stiffness: 280,
          bounciness: 0,
          useNativeDriver: true,
        }).start();
      }
    },
    onPanResponderTerminate: () => {
      Animated.spring(slideY, {
        toValue: 0,
        damping: 24,
        stiffness: 280,
        bounciness: 0,
        useNativeDriver: true,
      }).start();
    },
  });
}

function CommentsSheetBody({
  item,
  comments = [],
  contacts = [],
  likedCommentIds,
  theme,
  apiUrl,
  onAddComment,
  onToggleCommentLike,
  onClose,
}) {
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetMaxHeight = Math.round(screenHeight * 0.85);

  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [closing, setClosing] = useState(false);
  const inputRef = useRef(null);
  const scrollRef = useRef(null);

  const [slideY] = useState(() => new Animated.Value(Math.max(620, screenHeight)));
  const [backdropOpacity] = useState(() => new Animated.Value(0));
  const [panResponder] = useState(() =>
    createSheetPanResponder(slideY, backdropOpacity, screenHeight, onClose)
  );

  useEffect(() => {
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
      }),
      Animated.timing(slideY, {
        toValue: 0,
        duration: 175,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [backdropOpacity, slideY]);

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 160,
        useNativeDriver: true,
      }),
      Animated.timing(slideY, {
        toValue: Math.max(640, screenHeight),
        duration: 170,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(() => {
      onClose?.();
    });
  }, [backdropOpacity, closing, onClose, screenHeight, slideY]);

  const threads = useMemo(
    () => buildCommentThreads(comments, [], likedCommentIds, 'recent'),
    [comments, likedCommentIds]
  );

  const handleSubmit = () => {
    const clean = draft.trim();
    if (!clean) return;
    onAddComment?.(item, clean, replyTo);
    setDraft('');
    setReplyTo(null);
    requestAnimationFrame(() => inputRef.current?.focus());
    setTimeout(() => {
      scrollRef.current?.scrollToOffset?.({ offset: 0, animated: true });
    }, 60);
  };

  const renderComment = (comment, isReply = false) => {
    const matchedAuthor = contacts.find(
      (c) =>
        (comment.author_id && String(c.id).toLowerCase() === String(comment.author_id).toLowerCase()) ||
        (comment.author && String(c.name || '').toLowerCase() === String(comment.author).toLowerCase()) ||
        (comment.handle && String(c.handle || '').toLowerCase() === String(comment.handle).toLowerCase())
    );
    return (
    <View
      key={String(comment.id)}
      style={[styles.commentRow, isReply && styles.replyRow]}
    >
      <Avatar
        person={
          matchedAuthor || {
            id: comment.author_id,
            name: comment.author || 'User',
            avatar_url: comment.avatar_url || '',
          }
        }
        size={isReply ? 28 : 34}
        theme={theme}
        apiUrl={apiUrl}
      />
      <View style={styles.commentBody}>
        <View style={styles.commentMeta}>
          <Text style={[styles.commentAuthor, { color: theme.ink }]}>
            {comment.author}
          </Text>
          {Boolean(comment.time) && (
            <Text style={[styles.commentTime, { color: theme.muted }]}>
              {comment.time}
            </Text>
          )}
        </View>
        <Text style={[styles.commentText, { color: theme.inkSecondary }]}>
          {comment.reply_to_author && isReply ? (
            <Text style={{ color: theme.accentInk, fontFamily: FONTS.semibold }}>
              {`@${comment.reply_to_author} `}
            </Text>
          ) : null}
          {comment.text}
        </Text>
        <View style={styles.commentActions}>
          <Pressable
            onPress={() => {
              setReplyTo(comment);
              setTimeout(() => inputRef.current?.focus(), 40);
            }}
            hitSlop={8}
          >
            <Text style={[styles.replyAction, { color: theme.muted }]}>Reply</Text>
          </Pressable>
        </View>
      </View>

      <Pressable
        onPress={() => onToggleCommentLike?.(comment.id)}
        hitSlop={10}
        style={styles.likeCol}
      >
        <Ionicons
          name={comment.isLiked ? 'heart' : 'heart-outline'}
          size={16}
          color={comment.isLiked ? theme.like : theme.muted}
        />
        <Text
          style={[
            styles.likeCount,
            { color: comment.isLiked ? theme.like : theme.muted },
          ]}
        >
          {comment.likeCount || 0}
        </Text>
      </Pressable>
    </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={[styles.overlayWrap, { paddingTop: insets.top + 12 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <Animated.View
        style={[
          styles.backdrop,
          {
            backgroundColor: theme.overlay,
            opacity: backdropOpacity,
          },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={requestClose} />
      </Animated.View>

      <Animated.View
        style={[
          styles.sheetCard,
          {
            backgroundColor: theme.surface,
            borderColor: theme.line,
            flex: 1,
            maxHeight: sheetMaxHeight,
            transform: [{ translateY: slideY }],
          },
        ]}
      >
        <View {...panResponder.panHandlers}>
          <View style={styles.handleRow}>
            <View style={[styles.handleBar, { backgroundColor: theme.lineStrong }]} />
          </View>

          <View style={[styles.header, { borderBottomColor: theme.line }]}>
            <View style={styles.headerTitleRow}>
              <Text style={[styles.title, { color: theme.ink }]}>Comments</Text>
              <Text style={[styles.countPill, { color: theme.muted }]}>
                {comments.length}
              </Text>
            </View>
            <CircleOutlineButton
              icon="close"
              onPress={requestClose}
              theme={theme}
              accessibilityLabel="Close comments"
            />
          </View>
        </View>

        <FlatList
          ref={scrollRef}
          data={threads}
          keyExtractor={(thread) => String(thread.id)}
          style={styles.listScroll}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="always"
          showsVerticalScrollIndicator={false}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={7}
          removeClippedSubviews
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="chatbubble-outline" size={32} color={theme.muted} />
              <Text style={[styles.emptyTitle, { color: theme.ink }]}>
                No comments yet
              </Text>
              <Text style={[styles.emptySub, { color: theme.muted }]}>
                Be the first to share a reaction.
              </Text>
            </View>
          }
          renderItem={({ item: thread }) => (
            <View style={styles.threadBlock}>
              {renderComment(thread, false)}
              {Array.isArray(thread.replies) &&
                thread.replies.map((reply) => renderComment(reply, true))}
            </View>
          )}
        />

        {replyTo && (
          <View
            style={[
              styles.replyBanner,
              { backgroundColor: theme.surface2, borderTopColor: theme.line },
            ]}
          >
            <Text style={[styles.replyBannerText, { color: theme.muted }]} numberOfLines={1}>
              {`Replying to ${replyTo.author}`}
            </Text>
            <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={theme.muted} />
            </Pressable>
          </View>
        )}

        <ScrollView
          scrollEnabled={false}
          keyboardShouldPersistTaps="always"
          style={{ flexGrow: 0 }}
          contentContainerStyle={[
            styles.footer,
            {
              backgroundColor: theme.surface,
              borderTopColor: theme.line,
              paddingBottom: Math.max(14, insets.bottom + 10),
            },
          ]}
        >
          <TextInput
            ref={inputRef}
            value={draft}
            onChangeText={setDraft}
            placeholder={replyTo ? `Reply to ${replyTo.author}...` : 'Add a comment...'}
            placeholderTextColor={theme.muted}
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={handleSubmit}
            style={[
              styles.input,
              {
                backgroundColor: theme.surface2,
                borderColor: theme.line,
                color: theme.ink,
              },
            ]}
          />
          <Pressable
            onPress={handleSubmit}
            disabled={!draft.trim()}
            style={[
              styles.postBtn,
              {
                backgroundColor: theme.accent,
                opacity: draft.trim() ? 1 : 0.45,
              },
            ]}
          >
            <Text style={styles.postBtnText}>Post</Text>
          </Pressable>
        </ScrollView>
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

export function CommentsSheet({ item, onClose, ...rest }) {
  if (!item) return null;
  return (
    <Modal
      visible={Boolean(item)}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <CommentsSheetBody key={item.key} item={item} onClose={onClose} {...rest} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlayWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  sheetCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 999,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  title: {
    fontSize: 16.5,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.2,
  },
  countPill: {
    fontSize: 13,
    fontFamily: FONTS.semibold,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 14,
  },
  threadBlock: {
    gap: 10,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  replyRow: {
    marginLeft: 42,
  },
  commentBody: {
    flex: 1,
    gap: 2,
  },
  commentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  commentAuthor: {
    fontSize: 13,
    fontFamily: FONTS.bold,
  },
  commentTime: {
    fontSize: 11.5,
    fontFamily: FONTS.regular,
  },
  commentText: {
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    lineHeight: 19,
  },
  commentActions: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 2,
  },
  replyAction: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
  },
  likeCol: {
    alignItems: 'center',
    minWidth: 28,
    paddingTop: 2,
    gap: 2,
  },
  likeCount: {
    fontSize: 11,
    fontFamily: FONTS.medium,
  },
  emptyBox: {
    paddingVertical: 56,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: FONTS.bold,
    marginTop: 4,
  },
  emptySub: {
    fontSize: 13,
    fontFamily: FONTS.regular,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  replyBannerText: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  input: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 13.5,
    fontFamily: FONTS.regular,
  },
  postBtn: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postBtnText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontFamily: FONTS.bold,
  },
});
