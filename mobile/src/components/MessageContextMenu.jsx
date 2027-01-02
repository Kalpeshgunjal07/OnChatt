import { useEffect, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { FONTS } from '../theme/fonts';
import { getModalTopInset } from '../utils/safeArea';
import { computeMessageMenuPosition } from '../utils/messageMenu';

function MessageContextMenuInner({
  message,
  anchor,
  theme,
  reactions,
  actions,
  keyboardBottomOffset = 0,
  onReact,
  onOpenMoreReactions,
  onClose,
}) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [anim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(anim, {
      toValue: 1,
      friction: 8,
      tension: 120,
      useNativeDriver: true,
    }).start();
  }, [anim]);

  const isMe = message?.from === 'me';
  const isDarkSurface = String(theme.canvas || '').toLowerCase() < '#888888';
  const safeTop = getModalTopInset(insets) + 56;
  const safeBottom = Math.max(
    safeTop + 260,
    screenHeight - Math.max(insets.bottom || 0, 12) - 74 - keyboardBottomOffset
  );
  const hasAddButton = Boolean(onOpenMoreReactions);

  const pos = computeMessageMenuPosition({
    anchor,
    isMe,
    screenWidth,
    screenHeight,
    safeTop,
    safeBottom,
    emojiCount: reactions.length,
    hasAddButton,
    actionCount: actions.length,
  });

  const handleClose = () => {
    Animated.timing(anim, {
      toValue: 0,
      duration: 110,
      useNativeDriver: true,
    }).start(() => onClose?.());
  };

  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
  });
  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [pos.mode === 'below' ? -6 : 6, 0],
  });

  return (
    <Pressable
      onPress={handleClose}
      style={[
        styles.backdrop,
        {
          backgroundColor: isDarkSurface
            ? 'rgba(0,0,0,0.48)'
            : 'rgba(15,23,42,0.18)',
        },
      ]}
    >
      {/* Floating Emoji Reaction Pill (Tightly stacked on top) */}
      <Animated.View
        onStartShouldSetResponder={() => true}
        style={[
          styles.emojiPill,
          {
            left: pos.emojiLeft,
            top: pos.emojiTop,
            width: pos.emojiBarWidth,
            height: pos.emojiBarHeight,
            backgroundColor: theme.surface,
            borderColor: theme.lineStrong || theme.line,
            opacity: anim,
            transform: [{ translateY }, { scale }],
          },
        ]}
      >
        {reactions.map((emoji) => {
          const active = message?.reaction === emoji;
          return (
            <Pressable
              key={emoji}
              onPress={() => onReact?.(emoji)}
              style={({ pressed }) => [
                styles.emojiBtn,
                active && {
                  backgroundColor: theme.reactionSoft || theme.accentSoft,
                  borderColor: theme.reactionBorder || theme.accentBorder,
                  borderWidth: 1,
                },
                pressed && { transform: [{ scale: 1.22 }] },
              ]}
              hitSlop={3}
              accessibilityLabel={`React with ${emoji}`}
            >
              <Text style={styles.emojiText}>{emoji}</Text>
            </Pressable>
          );
        })}
        {hasAddButton && (
          <Pressable
            onPress={() => onOpenMoreReactions?.()}
            style={({ pressed }) => [
              styles.addEmojiBtn,
              {
                backgroundColor: theme.surface2,
                borderColor: theme.line,
              },
              pressed && { opacity: 0.72, transform: [{ scale: 0.94 }] },
            ]}
            hitSlop={4}
            accessibilityLabel="More reaction emojis"
          >
            <Ionicons name="add" size={18} color={theme.inkSecondary || theme.ink} />
          </Pressable>
        )}
      </Animated.View>

      {/* Vertical Single-Column Action Menu Card */}
      <Animated.View
        onStartShouldSetResponder={() => true}
        style={[
          styles.menuCard,
          {
            left: pos.menuLeft,
            top: pos.menuTop,
            width: pos.menuWidth,
            backgroundColor: theme.surface,
            borderColor: theme.lineStrong || theme.line,
            opacity: anim,
            transform: [{ translateY }, { scale }],
          },
        ]}
      >
        {actions.map((action, index) => {
          const isLast = index === actions.length - 1;
          const color = action.danger ? '#EF4444' : theme.ink;
          const iconColor = action.danger ? '#EF4444' : theme.inkSecondary || theme.ink;
          return (
            <Pressable
              key={action.id}
              onPress={() => action.onPress?.()}
              style={({ pressed }) => [
                styles.menuRow,
                !isLast && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: theme.line,
                },
                pressed && {
                  backgroundColor: action.danger
                    ? 'rgba(239,68,68,0.08)'
                    : theme.surface2,
                },
              ]}
              accessibilityLabel={action.label}
            >
              <Text
                style={[
                  styles.menuLabel,
                  { color, fontFamily: action.danger ? FONTS.semibold : FONTS.medium },
                ]}
              >
                {action.label}
              </Text>
              <Ionicons name={action.icon} size={18} color={iconColor} />
            </Pressable>
          );
        })}
      </Animated.View>
    </Pressable>
  );
}

export function MessageContextMenu({
  visible,
  message,
  anchor,
  theme,
  reactions = [],
  actions = [],
  keyboardBottomOffset = 0,
  onReact,
  onOpenMoreReactions,
  onClose,
}) {
  return (
    <Modal
      visible={visible && Boolean(message)}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {visible && message ? (
        <MessageContextMenuInner
          key={String(message.localKey || message.id)}
          message={message}
          anchor={anchor}
          theme={theme}
          reactions={reactions}
          actions={actions}
          keyboardBottomOffset={keyboardBottomOffset}
          onReact={onReact}
          onOpenMoreReactions={onOpenMoreReactions}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    position: 'relative',
  },
  emojiPill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 7,
    borderRadius: 999,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 8,
  },
  emojiBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addEmojiBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 19,
  },
  menuCard: {
    position: 'absolute',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 4,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 10,
  },
  menuRow: {
    height: 44,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  menuLabel: {
    fontSize: 14,
  },
});
