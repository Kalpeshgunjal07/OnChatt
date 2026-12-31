import { useCallback, useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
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
import {
  DEFAULT_API_URL,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';
import { FONTS } from '../theme/fonts';

function createSharePanResponder(slideY, backdropOpacity, screenHeight, onClose) {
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

function ShareMemeSheetBody({
  item,
  contacts = [],
  theme,
  apiUrl = DEFAULT_API_URL,
  onClose,
  onSend,
}) {
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetHeight = Math.round(screenHeight * 0.80);
  const sheetMaxHeight = Math.round(screenHeight * 0.88);

  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [message, setMessage] = useState('');
  const [closing, setClosing] = useState(false);
  const [remoteUsers, setRemoteUsers] = useState([]);

  useEffect(() => {
    let active = true;
    const trimmed = query.trim();
    const timer = setTimeout(() => {
      fetch(`${apiUrl}/api/search?q=${encodeURIComponent(trimmed)}&tab=accounts&limit=50`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!active || !data || !Array.isArray(data.accounts)) return;
          setRemoteUsers(data.accounts);
        })
        .catch(() => {});
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [apiUrl, query]);

  const [slideY] = useState(() => new Animated.Value(Math.max(620, screenHeight)));
  const [backdropOpacity] = useState(() => new Animated.Value(0));
  const [panResponder] = useState(() =>
    createSharePanResponder(slideY, backdropOpacity, screenHeight, onClose)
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

  const mediaUrl = item.meme || item.url || item.src || '';
  const resolvedType =
    item.media_type === 'video' || isVideoMedia(mediaUrl) ? 'video' : 'image';
  const defaultCaption = item.caption || item.title || '';
  const authorName = item.name || item.author || '';

  const normalizedQuery = query.trim().toLowerCase();
  const mergedContactsMap = new Map();
  (contacts || []).forEach((person) => {
    if (person?.id) mergedContactsMap.set(person.id, person);
  });
  (remoteUsers || []).forEach((u) => {
    if (u?.id && !mergedContactsMap.has(u.id)) {
      mergedContactsMap.set(u.id, {
        ...u,
        status: u.status || 'Offline',
        color: u.color || '#1D9BF0',
        avatar: u.avatar || String(u.name || 'U').slice(0, 2).toUpperCase(),
      });
    }
  });
  const allContacts = Array.from(mergedContactsMap.values());
  const visibleContacts = allContacts.filter(
    (person) =>
      !normalizedQuery ||
      String(person.name || '').toLowerCase().includes(normalizedQuery) ||
      String(person.handle || '').toLowerCase().includes(normalizedQuery)
  );

  const toggleContact = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectedTargets = allContacts.filter((c) => selectedIds.has(c.id));
  const selectedCount = selectedTargets.length;

  const sendLabel =
    selectedCount === 0
      ? 'Select friend'
      : selectedCount === 1
        ? `Send to ${selectedTargets[0].name}`
        : `Send (${selectedCount})`;

  const handleSubmit = () => {
    if (selectedCount === 0) return;
    const trimmed = message.trim();
    const hasMedia = Boolean(mediaUrl && String(mediaUrl).trim());
    if (!hasMedia && !defaultCaption && !trimmed) return;
    const sharedText = hasMedia
      ? trimmed || undefined
      : [
          defaultCaption
            ? authorName && !['meme', 'video', 'image'].includes(authorName.trim().toLowerCase())
              ? `${authorName}: ${defaultCaption}`
              : defaultCaption
            : '',
          trimmed,
        ]
          .filter(Boolean)
          .join('\n\n') || undefined;
    onSend?.({
      targets: selectedTargets,
      mediaUrl: hasMedia ? mediaUrl : '',
      mediaType: resolvedType,
      caption: sharedText,
      customMessage: trimmed,
    });
    requestClose();
  };

  return (
    <KeyboardAvoidingView
      style={styles.overlayWrap}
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
            height: sheetHeight,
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
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.ink }]}>Share</Text>
            </View>
            <CircleOutlineButton
              icon="close"
              onPress={requestClose}
              theme={theme}
              accessibilityLabel="Close"
            />
          </View>
        </View>

        <View
          style={[
            styles.previewBox,
            { backgroundColor: theme.surface2, borderColor: theme.line },
          ]}
        >
          <View style={styles.previewThumb}>
            {!mediaUrl ? (
              <View style={[styles.videoThumb, { backgroundColor: theme.accentSoft }]}>
                <Ionicons name="chatbubble-ellipses-outline" size={18} color={theme.accentInk} />
              </View>
            ) : resolvedType === 'video' ? (
              <View style={[styles.videoThumb, { backgroundColor: theme.accent }]}>
                <Ionicons name="videocam" size={16} color="#ffffff" />
              </View>
            ) : (
              <Image
                source={{ uri: resolveMediaUrl(mediaUrl, apiUrl) }}
                style={styles.previewImg}
                resizeMode="cover"
              />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text
              style={[styles.previewTitle, { color: theme.ink }]}
              numberOfLines={1}
            >
              {defaultCaption || 'Meme preview'}
            </Text>
            {Boolean(authorName) && (
              <Text
                style={{ color: theme.muted, fontSize: 11.5, fontFamily: FONTS.regular }}
                numberOfLines={1}
              >
                {['meme', 'video', 'image'].includes(authorName.trim().toLowerCase())
                  ? authorName
                  : `by ${authorName}`}
              </Text>
            )}
          </View>
        </View>

        <View
          style={[
            styles.searchBox,
            { backgroundColor: theme.surface2, borderColor: theme.line },
          ]}
        >
          <Ionicons name="search" size={15} color={theme.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search friends..."
            placeholderTextColor={theme.muted}
            style={[styles.searchInput, { color: theme.ink }]}
          />
          {Boolean(query) && (
            <Pressable onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={16} color={theme.muted} />
            </Pressable>
          )}
        </View>

        <ScrollView
          style={styles.gridScroll}
          contentContainerStyle={styles.gridContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {visibleContacts.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={{ color: theme.muted, fontSize: 13, fontFamily: FONTS.medium }}>
                {`No friends matching "${query}".`}
              </Text>
            </View>
          ) : (
            <View style={styles.grid}>
              {(query.trim() ? visibleContacts : visibleContacts.slice(0, 24)).map((person) => {
                const isSelected = selectedIds.has(person.id);
                const isOnline =
                  person.status === 'Online' || person.status === 'Typing...';

                return (
                  <Pressable
                    key={person.id}
                    onPress={() => toggleContact(person.id)}
                    style={styles.friendTile}
                  >
                    <View style={styles.avatarWrap}>
                      <Avatar
                        person={person}
                        size={58}
                        online={isOnline}
                        theme={theme}
                        apiUrl={apiUrl}
                      />
                      {isSelected && (
                        <View
                          style={[
                            styles.checkBadge,
                            {
                              backgroundColor: theme.accent,
                              borderColor: theme.surface,
                            },
                          ]}
                        >
                          <Ionicons name="checkmark" size={12} color="#ffffff" />
                        </View>
                      )}
                    </View>
                    <Text
                      style={[styles.friendName, { color: theme.ink }]}
                      numberOfLines={1}
                    >
                      {person.name}
                    </Text>
                    <Text
                      style={[styles.friendHandle, { color: theme.muted }]}
                      numberOfLines={1}
                    >
                      {person.handle}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </ScrollView>

        <View
          style={[
            styles.footer,
            {
              backgroundColor: theme.surface,
              borderTopColor: theme.line,
              paddingBottom: Math.max(14, insets.bottom + 10),
            },
          ]}
        >
          <TextInput
            value={message}
            onChangeText={setMessage}
            placeholder="Write a message..."
            placeholderTextColor={theme.muted}
            returnKeyType="send"
            onSubmitEditing={() => {
              if (selectedCount > 0) handleSubmit();
            }}
            style={[
              styles.msgInput,
              {
                backgroundColor: theme.surface2,
                borderColor: theme.line,
                color: theme.ink,
              },
            ]}
          />
          <Pressable
            onPress={handleSubmit}
            disabled={selectedCount === 0}
            style={[
              styles.sendBtn,
              {
                backgroundColor: theme.accent,
                opacity: selectedCount === 0 ? 0.45 : 1,
              },
            ]}
          >
            <Ionicons name="send" size={14} color="#ffffff" />
            <Text style={styles.sendBtnText} numberOfLines={1}>
              {sendLabel}
            </Text>
          </Pressable>
        </View>
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

export function ShareMemeSheet({
  item,
  contacts = [],
  theme,
  apiUrl = DEFAULT_API_URL,
  inModal = true,
  onClose,
  onSend,
}) {
  if (!item) return null;

  const itemKey = `${item.id || ''}-${item.meme || item.url || item.src || ''}`;
  const body = (
    <ShareMemeSheetBody
      key={itemKey}
      item={item}
      contacts={contacts}
      theme={theme}
      apiUrl={apiUrl}
      onClose={onClose}
      onSend={onSend}
    />
  );

  if (!inModal) {
    return <View style={styles.inlineOverlayRoot}>{body}</View>;
  }

  return (
    <Modal
      visible={Boolean(item)}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {body}
    </Modal>
  );
}

const styles = StyleSheet.create({
  inlineOverlayRoot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 60,
  },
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
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 16.5,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 11.5,
    fontFamily: FONTS.medium,
    marginTop: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 10,
    padding: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  previewThumb: {
    width: 36,
    height: 36,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: '#0d0e14',
  },
  previewImg: {
    width: '100%',
    height: '100%',
  },
  videoThumb: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewTitle: {
    fontSize: 12.5,
    fontFamily: FONTS.bold,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 11,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    paddingVertical: 0,
  },
  gridScroll: {
    flex: 1,
  },
  gridContent: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    paddingBottom: 24,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  friendTile: {
    width: '33.33%',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
    gap: 5,
  },
  avatarWrap: {
    position: 'relative',
    padding: 3,
  },
  checkBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendName: {
    fontSize: 12.5,
    fontFamily: FONTS.bold,
  },
  friendHandle: {
    fontSize: 10.5,
    fontFamily: FONTS.regular,
  },
  emptyBox: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
  },
  msgInput: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 13.5,
    fontFamily: FONTS.regular,
  },
  sendBtn: {
    height: 40,
    paddingHorizontal: 15,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    maxWidth: 150,
  },
  sendBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontFamily: FONTS.bold,
  },
});
