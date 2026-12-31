import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Easing,
  FlatList,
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import emojiGroupsData from 'unicode-emoji-json/data-by-group.json';
import { FONTS } from '../theme/fonts';

const RECENT_STORAGE_KEY = 'onchatt_recent_emojis_v1';
const MAX_RECENTS = 32;
const NUM_COLUMNS = 8;

const GROUP_ICONS = {
  recent: 'time-outline',
  smileys_emotion: 'happy-outline',
  people_body: 'hand-left-outline',
  animals_nature: 'paw-outline',
  food_drink: 'fast-food-outline',
  travel_places: 'airplane-outline',
  activities: 'football-outline',
  objects: 'bulb-outline',
  symbols: 'heart-outline',
  flags: 'flag-outline',
};

const ALL_EMOJIS = emojiGroupsData.flatMap((group) =>
  group.emojis.map((item) => ({
    emoji: item.emoji,
    name: String(item.name || '').toLowerCase(),
    key: `${group.slug}-${item.slug}`,
  }))
);

function createPickerPanResponder(slideY, backdropOpacity, sheetHeight, onClose) {
  return PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) =>
      g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.25,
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
            duration: 140,
            useNativeDriver: true,
          }),
          Animated.timing(slideY, {
            toValue: sheetHeight,
            duration: 160,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]).start(() => onClose?.());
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

function EmojiPickerContent({
  theme,
  height,
  onSelectEmoji,
  onBackspace,
  onSwitchToKeyboard,
  inline = false,
  panHandlers,
}) {
  const [activeGroup, setActiveGroup] = useState('smileys_emotion');
  const [query, setQuery] = useState('');
  const [recents, setRecents] = useState([]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(RECENT_STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecents(parsed.filter((e) => typeof e === 'string').slice(0, MAX_RECENTS));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handlePick = useCallback(
    (emoji) => {
      if (!emoji) return;
      onSelectEmoji?.(emoji);
      setRecents((prev) => {
        const next = [emoji, ...prev.filter((e) => e !== emoji)].slice(0, MAX_RECENTS);
        AsyncStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [onSelectEmoji]
  );

  const normalizedQuery = query.trim().toLowerCase();

  const displayedItems = useMemo(() => {
    if (normalizedQuery) {
      return ALL_EMOJIS.filter((item) => item.name.includes(normalizedQuery));
    }
    if (activeGroup === 'recent') {
      return recents.map((emoji, idx) => ({ emoji, key: `recent-${idx}-${emoji}` }));
    }
    const found = emojiGroupsData.find((g) => g.slug === activeGroup) || emojiGroupsData[0];
    return found.emojis.map((item) => ({
      emoji: item.emoji,
      key: `${found.slug}-${item.slug}`,
    }));
  }, [activeGroup, normalizedQuery, recents]);

  const tabs = useMemo(
    () => [
      { slug: 'recent', label: 'Recent' },
      ...emojiGroupsData.map((g) => ({ slug: g.slug, label: g.name })),
    ],
    []
  );

  return (
    <View
      style={[
        inline ? styles.inlinePanel : styles.sheetInner,
        {
          height,
          backgroundColor: theme.surface,
          borderTopColor: theme.line,
        },
      ]}
    >
      <View {...(panHandlers || {})}>
        {!inline && (
          <View style={styles.handleRow}>
            <View style={[styles.handleBar, { backgroundColor: theme.lineStrong }]} />
          </View>
        )}

        <View
          style={[
            styles.topToolbar,
            inline && { paddingTop: 8 },
          ]}
        >
          <View
            style={[
              styles.searchRow,
              {
                flex: 1,
                marginHorizontal: 0,
                backgroundColor: theme.surface2,
                borderColor: theme.line,
              },
            ]}
          >
            <Ionicons name="search" size={15} color={theme.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search emojis..."
              placeholderTextColor={theme.muted}
              style={[styles.searchInput, { color: theme.ink }]}
            />
            {Boolean(query) && (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={theme.muted} />
              </Pressable>
            )}
          </View>

          {Boolean(onSwitchToKeyboard) && (
            <Pressable
              onPress={onSwitchToKeyboard}
              hitSlop={6}
              style={({ pressed }) => [
                styles.actionIconBtn,
                { backgroundColor: theme.surface2, borderColor: theme.line },
                pressed && { opacity: 0.72 },
              ]}
              accessibilityLabel="Back to keyboard"
            >
              <Ionicons name="keypad-outline" size={18} color={theme.ink} />
            </Pressable>
          )}

          {Boolean(onBackspace) && (
            <Pressable
              onPress={onBackspace}
              hitSlop={6}
              style={({ pressed }) => [
                styles.actionIconBtn,
                { backgroundColor: theme.surface2, borderColor: theme.line },
                pressed && { opacity: 0.72 },
              ]}
              accessibilityLabel="Delete"
            >
              <Ionicons name="backspace-outline" size={18} color={theme.ink} />
            </Pressable>
          )}
        </View>

        {!normalizedQuery && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabsRow}
            keyboardShouldPersistTaps="handled"
          >
            {tabs.map((tab) => {
              const active = activeGroup === tab.slug;
              return (
                <Pressable
                  key={tab.slug}
                  onPress={() => setActiveGroup(tab.slug)}
                  style={[
                    styles.tabBtn,
                    {
                      backgroundColor: active ? theme.accent : theme.surface2,
                    },
                  ]}
                  accessibilityLabel={tab.label}
                >
                  <Ionicons
                    name={GROUP_ICONS[tab.slug] || 'happy-outline'}
                    size={17}
                    color={active ? '#ffffff' : theme.muted}
                  />
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      <FlatList
        data={displayedItems}
        keyExtractor={(item) => item.key}
        numColumns={NUM_COLUMNS}
        initialNumToRender={48}
        maxToRenderPerBatch={32}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.gridContent}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={{ color: theme.muted, fontSize: 13, fontFamily: FONTS.medium }}>
              {normalizedQuery ? 'No matching emojis' : 'Tap any emoji to add it to Recents'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => handlePick(item.emoji)}
            style={({ pressed }) => [
              styles.emojiCell,
              pressed && { backgroundColor: theme.surface2, borderRadius: 10 },
            ]}
          >
            <Text style={styles.emojiGlyph}>{item.emoji}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

function EmojiPickerBody({ theme, onSelectEmoji, onBackspace, onClose }) {
  const { height: screenHeight } = useWindowDimensions();
  const sheetHeight = Math.round(Math.min(440, Math.max(340, screenHeight * 0.52)));
  const [closing, setClosing] = useState(false);

  const [slideY] = useState(() => new Animated.Value(sheetHeight));
  const [backdropOpacity] = useState(() => new Animated.Value(0));
  const [panResponder] = useState(() =>
    createPickerPanResponder(slideY, backdropOpacity, sheetHeight, onClose)
  );

  useEffect(() => {
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 150,
        useNativeDriver: true,
      }),
      Animated.timing(slideY, {
        toValue: 0,
        duration: 190,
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
        duration: 140,
        useNativeDriver: true,
      }),
      Animated.timing(slideY, {
        toValue: sheetHeight,
        duration: 160,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(() => onClose?.());
  }, [backdropOpacity, closing, onClose, sheetHeight, slideY]);

  return (
    <View style={styles.overlayWrap}>
      <Animated.View
        style={[
          styles.backdrop,
          { backgroundColor: theme.overlay || 'rgba(0,0,0,0.4)', opacity: backdropOpacity },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={requestClose} />
      </Animated.View>

      <Animated.View
        style={[
          styles.sheet,
          {
            height: sheetHeight,
            backgroundColor: theme.surface,
            borderColor: theme.line,
            transform: [{ translateY: slideY }],
          },
        ]}
      >
        <EmojiPickerContent
          theme={theme}
          height={sheetHeight}
          onSelectEmoji={onSelectEmoji}
          onBackspace={onBackspace}
          panHandlers={panResponder.panHandlers}
        />
      </Animated.View>
    </View>
  );
}

export function FullEmojiPicker({
  open,
  inline = false,
  height = 290,
  theme,
  onSelectEmoji,
  onBackspace,
  onSwitchToKeyboard,
  onClose,
}) {
  if (inline) {
    if (!open) return null;
    return (
      <EmojiPickerContent
        inline
        theme={theme}
        height={height}
        onSelectEmoji={onSelectEmoji}
        onBackspace={onBackspace}
        onSwitchToKeyboard={onSwitchToKeyboard}
      />
    );
  }
  return (
    <Modal visible={Boolean(open)} transparent animationType="none" onRequestClose={onClose}>
      {open && (
        <EmojiPickerBody
          theme={theme}
          onSelectEmoji={onSelectEmoji}
          onBackspace={onBackspace}
          onClose={onClose}
        />
      )}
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
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  sheetInner: {
    width: '100%',
  },
  inlinePanel: {
    width: '100%',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  topToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  actionIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 8,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    paddingVertical: 0,
  },
  tabsRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  tabBtn: {
    width: 36,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridContent: {
    paddingHorizontal: 10,
    paddingBottom: 20,
  },
  emojiCell: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiGlyph: {
    fontSize: 25,
  },
  emptyWrap: {
    paddingVertical: 32,
    alignItems: 'center',
  },
});
