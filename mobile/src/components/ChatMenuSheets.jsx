import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { FONTS } from '../theme/fonts';
import { isVideoMedia, resolveMediaUrl } from '../data/seedData';
import { formatLocalMessageTime, parseUtcMs } from '../utils/time';

export const CHAT_THEME_PRESETS = [
  { id: 'default', label: 'Default', lightBg: null, darkBg: null, swatch: '#E5E7EB' },
  { id: 'sky', label: 'Sky', lightBg: '#EDF6FF', darkBg: '#0B1726', swatch: '#7DD3FC' },
  { id: 'mint', label: 'Mint', lightBg: '#ECF8F3', darkBg: '#0A1F1B', swatch: '#6EE7B7' },
  { id: 'peach', label: 'Peach', lightBg: '#FFF3EC', darkBg: '#241411', swatch: '#FDBA74' },
  { id: 'lavender', label: 'Lavender', lightBg: '#F3F0FF', darkBg: '#19122B', swatch: '#C4B5FD' },
  { id: 'midnight', label: 'Midnight', lightBg: '#111827', darkBg: '#090C12', swatch: '#1F2937' },
];

export const BUBBLE_ACCENT_PRESETS = [
  { id: 'blue', label: 'Blue', color: '#1D9BF0' },
  { id: 'indigo', label: 'Indigo', color: '#6366F1' },
  { id: 'emerald', label: 'Emerald', color: '#0F766E' },
  { id: 'rose', label: 'Rose', color: '#E11D48' },
  { id: 'slate', label: 'Slate', color: '#334155' },
];

export const WALLPAPER_DIM_LEVELS = [
  { id: 'subtle', label: 'Subtle', opacity: 0.14 },
  { id: 'medium', label: 'Medium', opacity: 0.34 },
  { id: 'strong', label: 'Strong', opacity: 0.56 },
];

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+|www\.[^\s<>"{}|\\^`[\]]+/gi;
const DOC_EXT_REGEX = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|zip|csv|json)(\?|$)/i;

function formatYmd(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isValidYmd(str) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(str || '').trim());
}

function SheetBackdrop({ visible, onClose, theme, children, maxHeight = '82%' }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={[styles.backdrop, { backgroundColor: theme.overlay || 'rgba(0,0,0,0.45)' }]}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surface,
              borderColor: theme.line,
              maxHeight,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.lineStrong || theme.line }]} />
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function ChatOptionsSheet({
  visible,
  theme,
  isSavedMessages = false,
  isMuted = false,
  isBlocked = false,
  contactName = '',
  onClose,
  onSearch,
  onViewProfile,
  onOpenMedia,
  onOpenTheme,
  onOpenDelete,
  onExportChat,
  onToggleMute,
  onToggleBlock,
}) {
  const rows = [
    {
      key: 'search',
      icon: 'search-outline',
      label: 'Search messages',
      sub: 'Find text in this conversation',
      onPress: onSearch,
    },
    ...(!isSavedMessages
      ? [
          {
            key: 'profile',
            icon: 'person-outline',
            label: contactName ? `View ${contactName}` : 'Contact info',
            sub: 'Profile, bio & shared stats',
            onPress: onViewProfile,
          },
        ]
      : []),
    {
      key: 'media',
      icon: 'images-outline',
      label: 'Media, links & docs',
      sub: 'Photos, videos, URLs & files',
      onPress: onOpenMedia,
    },
    {
      key: 'theme',
      icon: 'color-palette-outline',
      label: 'Chat theme & wallpaper',
      sub: 'Background colors, photo & bubbles',
      onPress: onOpenTheme,
    },
    {
      key: 'export',
      icon: 'share-outline',
      label: 'Export chat',
      sub: 'Share or save chat transcript',
      onPress: onExportChat,
    },
    ...(!isSavedMessages
      ? [
          {
            key: 'mute',
            icon: isMuted ? 'notifications-outline' : 'notifications-off-outline',
            label: isMuted ? 'Unmute notifications' : 'Mute notifications',
            sub: isMuted ? 'Alerts are currently silenced' : 'Stop alerts from this chat',
            onPress: onToggleMute,
          },
        ]
      : []),
    {
      key: 'delete',
      icon: 'trash-outline',
      label: 'Delete messages',
      sub: '1 hour, 1 month, custom date or select',
      danger: true,
      onPress: onOpenDelete,
    },
    ...(!isSavedMessages
      ? [
          {
            key: 'block',
            icon: isBlocked ? 'checkmark-circle-outline' : 'ban-outline',
            label: isBlocked ? `Unblock ${contactName || 'user'}` : `Block ${contactName || 'user'}`,
            sub: isBlocked ? 'Allow messages again' : 'Stop receiving messages from this user',
            danger: !isBlocked,
            onPress: onToggleBlock,
          },
        ]
      : []),
  ];

  return (
    <SheetBackdrop visible={visible} onClose={onClose} theme={theme}>
      <View style={[styles.sheetHeader, { borderBottomColor: theme.line }]}>
        <Text style={[styles.sheetTitle, { color: theme.ink }]}>Chat options</Text>
        <Pressable onPress={onClose} hitSlop={8}>
          <Ionicons name="close" size={21} color={theme.muted} />
        </Pressable>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 6 }}>
        {rows.map((row) => (
          <Pressable
            key={row.key}
            onPress={() => {
              onClose();
              row.onPress?.();
            }}
            style={({ pressed }) => [
              styles.menuRow,
              pressed && { backgroundColor: theme.surface2 },
            ]}
          >
            <View
              style={[
                styles.menuIconWrap,
                {
                  backgroundColor: row.danger ? 'rgba(239,68,68,0.10)' : theme.surface2,
                  borderColor: row.danger ? 'rgba(239,68,68,0.22)' : theme.line,
                },
              ]}
            >
              <Ionicons
                name={row.icon}
                size={18}
                color={row.danger ? '#EF4444' : theme.ink}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.menuLabel,
                  { color: row.danger ? '#EF4444' : theme.ink },
                ]}
              >
                {row.label}
              </Text>
              <Text style={[styles.menuSub, { color: theme.muted }]} numberOfLines={1}>
                {row.sub}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.muted} />
          </Pressable>
        ))}
      </ScrollView>
    </SheetBackdrop>
  );
}

export function DeleteMessagesSheet({
  visible,
  theme,
  messages = [],
  onClose,
  onEnterSelectMode,
  onConfirmDelete,
}) {
  const [showCustom, setShowCustom] = useState(false);
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return formatYmd(d);
  });
  const [toDate, setToDate] = useState(() => formatYmd(new Date()));
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!visible) return undefined;
    const t = setTimeout(() => setNowMs(Date.now()), 0);
    return () => clearTimeout(t);
  }, [visible]);

  const countInRange = (mode, customFrom, customTo) => {
    if (mode === 'all') return messages.length;
    let minMs = 0;
    let maxMs = Infinity;
    if (mode === '1h') minMs = nowMs - 3600 * 1000;
    else if (mode === '24h') minMs = nowMs - 24 * 3600 * 1000;
    else if (mode === '30d') minMs = nowMs - 30 * 24 * 3600 * 1000;
    else if (mode === 'custom') {
      if (isValidYmd(customFrom)) minMs = Date.parse(`${customFrom}T00:00:00Z`);
      if (isValidYmd(customTo)) maxMs = Date.parse(`${customTo}T23:59:59.999Z`);
    }
    return messages.filter((m) => {
      const ms = parseUtcMs(m.created_at);
      if (Number.isNaN(ms)) return false;
      return ms >= minMs && ms <= maxMs;
    }).length;
  };

  const triggerDelete = (mode, label) => {
    setErrorMsg('');
    if (mode === 'custom') {
      if (!isValidYmd(fromDate) || !isValidYmd(toDate)) {
        setErrorMsg('Enter valid dates as YYYY-MM-DD');
        return;
      }
      if (fromDate > toDate) {
        setErrorMsg('Start date must be on or before end date');
        return;
      }
    }
    const cnt = countInRange(mode, fromDate, toDate);
    if (cnt === 0) {
      setErrorMsg('No messages found in that timeframe.');
      return;
    }
    Alert.alert(
      `Delete ${cnt} message${cnt === 1 ? '' : 's'}?`,
      `This will remove messages from ${label} for both participants.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await onConfirmDelete?.({
                mode,
                ...(mode === 'custom' ? { from_iso: fromDate, to_iso: toDate } : {}),
              });
              setShowCustom(false);
              onClose();
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  };

  const presetOptions = [
    { mode: '1h', icon: 'time-outline', title: 'Last 1 hour', count: countInRange('1h') },
    { mode: '24h', icon: 'today-outline', title: 'Last 24 hours', count: countInRange('24h') },
    { mode: '30d', icon: 'calendar-outline', title: 'Last 1 month', count: countInRange('30d') },
  ];

  return (
    <SheetBackdrop
      visible={visible}
      onClose={() => {
        setShowCustom(false);
        setErrorMsg('');
        onClose();
      }}
      theme={theme}
    >
      <View style={[styles.sheetHeader, { borderBottomColor: theme.line }]}>
        <Text style={[styles.sheetTitle, { color: theme.ink }]}>Delete messages</Text>
        <Pressable onPress={onClose} hitSlop={8}>
          <Ionicons name="close" size={21} color={theme.muted} />
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14, gap: 8 }}>
        {presetOptions.map((opt) => (
          <Pressable
            key={opt.mode}
            disabled={busy}
            onPress={() => triggerDelete(opt.mode, opt.title.toLowerCase())}
            style={({ pressed }) => [
              styles.deleteOptionRow,
              { borderColor: theme.line, backgroundColor: pressed ? theme.surface2 : 'transparent' },
            ]}
          >
            <Ionicons name={opt.icon} size={18} color={theme.ink} />
            <Text style={[styles.deleteOptionText, { color: theme.ink }]}>{opt.title}</Text>
            <Text style={[styles.countPillText, { color: theme.muted }]}>{opt.count}</Text>
          </Pressable>
        ))}

        <Pressable
          onPress={() => {
            setErrorMsg('');
            setShowCustom((prev) => !prev);
          }}
          style={({ pressed }) => [
            styles.deleteOptionRow,
            {
              borderColor: showCustom ? theme.accentBorder : theme.line,
              backgroundColor: pressed ? theme.surface2 : 'transparent',
            },
          ]}
        >
          <Ionicons name="options-outline" size={18} color={showCustom ? theme.accentInk : theme.ink} />
          <Text style={[styles.deleteOptionText, { color: showCustom ? theme.accentInk : theme.ink }]}>
            Custom date range
          </Text>
          <Ionicons
            name={showCustom ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={theme.muted}
          />
        </Pressable>

        {showCustom && (
          <View style={[styles.customDateBox, { borderColor: theme.line, backgroundColor: theme.surface2 }]}>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {[
                { label: 'Today', days: 0 },
                { label: 'Last 7d', days: 6 },
                { label: 'Last 30d', days: 29 },
              ].map((q) => (
                <Pressable
                  key={q.label}
                  onPress={() => {
                    const end = new Date();
                    const start = new Date();
                    start.setDate(end.getDate() - q.days);
                    setFromDate(formatYmd(start));
                    setToDate(formatYmd(end));
                    setErrorMsg('');
                  }}
                  style={[styles.quickChip, { borderColor: theme.lineStrong || theme.line }]}
                >
                  <Text style={{ color: theme.ink, fontSize: 11.5, fontFamily: FONTS.semibold }}>
                    {q.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.dateLabel, { color: theme.muted }]}>From</Text>
                <TextInput
                  value={fromDate}
                  onChangeText={setFromDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={theme.muted}
                  style={[
                    styles.dateInput,
                    { color: theme.ink, backgroundColor: theme.surface, borderColor: theme.line },
                  ]}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.dateLabel, { color: theme.muted }]}>To</Text>
                <TextInput
                  value={toDate}
                  onChangeText={setToDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={theme.muted}
                  style={[
                    styles.dateInput,
                    { color: theme.ink, backgroundColor: theme.surface, borderColor: theme.line },
                  ]}
                />
              </View>
            </View>
            <Pressable
              disabled={busy}
              onPress={() => triggerDelete('custom', `${fromDate} to ${toDate}`)}
              style={[styles.primaryDangerBtn, { backgroundColor: '#EF4444' }]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={{ color: '#fff', fontSize: 13, fontFamily: FONTS.bold }}>
                  Delete {countInRange('custom', fromDate, toDate)} in range
                </Text>
              )}
            </Pressable>
          </View>
        )}

        <Pressable
          onPress={() => {
            onClose();
            onEnterSelectMode?.();
          }}
          style={({ pressed }) => [
            styles.deleteOptionRow,
            { borderColor: theme.accentBorder, backgroundColor: pressed ? theme.accentSoft : 'transparent' },
          ]}
        >
          <Ionicons name="checkmark-circle-outline" size={18} color={theme.accentInk} />
          <Text style={[styles.deleteOptionText, { color: theme.accentInk }]}>
            Select messages manually
          </Text>
          <Ionicons name="chevron-forward" size={16} color={theme.accentInk} />
        </Pressable>

        <Pressable
          disabled={busy}
          onPress={() => triggerDelete('all', 'entire chat')}
          style={({ pressed }) => [
            styles.deleteOptionRow,
            {
              borderColor: 'rgba(239,68,68,0.35)',
              backgroundColor: pressed ? 'rgba(239,68,68,0.08)' : 'transparent',
            },
          ]}
        >
          <Ionicons name="trash-outline" size={18} color="#EF4444" />
          <Text style={[styles.deleteOptionText, { color: '#EF4444' }]}>Clear entire chat</Text>
          <Text style={[styles.countPillText, { color: '#EF4444' }]}>{messages.length}</Text>
        </Pressable>

        {Boolean(errorMsg) && (
          <Text style={{ color: '#EF4444', fontSize: 12, fontFamily: FONTS.medium, textAlign: 'center', marginTop: 4 }}>
            {errorMsg}
          </Text>
        )}
      </ScrollView>
    </SheetBackdrop>
  );
}

export function MediaLinksDocsSheet({
  visible,
  theme,
  messages = [],
  apiUrl,
  onClose,
  onPressMedia,
}) {
  const [tab, setTab] = useState('Media');

  const { mediaItems, linkItems, docItems } = useMemo(() => {
    const media = [];
    const links = [];
    const docs = [];
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (!m) continue;
      if (m.meme) {
        const isDoc = DOC_EXT_REGEX.test(String(m.meme));
        if (isDoc) {
          docs.push({
            id: m.id,
            url: resolveMediaUrl(m.meme, apiUrl),
            label: String(m.meme).split('/').pop()?.split('?')[0] || 'Document',
            time: formatLocalMessageTime(m.created_at, m.time),
          });
        } else {
          media.push({
            id: m.id,
            url: m.meme,
            isVideo: isVideoMedia(m.meme, m.media_type),
            caption: m.text || '',
            time: formatLocalMessageTime(m.created_at, m.time),
          });
        }
      }
      if (typeof m.text === 'string' && !m.text.startsWith('e2ee:v1:')) {
        const matches = m.text.match(URL_REGEX);
        if (matches) {
          matches.forEach((rawUrl, idx) => {
            const href = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
            links.push({
              id: `${m.id}-l-${idx}`,
              url: href,
              label: rawUrl,
              time: formatLocalMessageTime(m.created_at, m.time),
            });
          });
        }
      }
    }
    return { mediaItems: media, linkItems: links, docItems: docs };
  }, [apiUrl, messages]);

  const counts = { Media: mediaItems.length, Links: linkItems.length, Docs: docItems.length };

  return (
    <SheetBackdrop visible={visible} onClose={onClose} theme={theme} maxHeight="84%">
      <View style={[styles.sheetHeader, { borderBottomColor: theme.line }]}>
        <Text style={[styles.sheetTitle, { color: theme.ink }]}>Media, links & docs</Text>
        <Pressable onPress={onClose} hitSlop={8}>
          <Ionicons name="close" size={21} color={theme.muted} />
        </Pressable>
      </View>

      <View style={[styles.tabRow, { borderBottomColor: theme.line }]}>
        {['Media', 'Links', 'Docs'].map((key) => {
          const active = tab === key;
          return (
            <Pressable
              key={key}
              onPress={() => setTab(key)}
              style={[
                styles.tabBtn,
                active && { borderBottomWidth: 2, borderBottomColor: theme.accent },
              ]}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontFamily: active ? FONTS.bold : FONTS.medium,
                  color: active ? theme.ink : theme.muted,
                }}
              >
                {key} ({counts[key]})
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, minHeight: 220, paddingBottom: 28 }}>
        {tab === 'Media' &&
          (mediaItems.length === 0 ? (
            <View style={styles.emptySection}>
              <Ionicons name="images-outline" size={30} color={theme.muted} />
              <Text style={{ color: theme.muted, fontSize: 13, fontFamily: FONTS.medium }}>
                No photos or videos shared yet.
              </Text>
            </View>
          ) : (
            <View style={styles.mediaGrid}>
              {mediaItems.map((item) => (
                <Pressable
                  key={String(item.id)}
                  onPress={() => {
                    onClose();
                    onPressMedia?.(item);
                  }}
                  style={[styles.mediaTile, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                >
                  {item.isVideo ? (
                    <View style={styles.videoTile}>
                      <Ionicons name="play-circle" size={30} color="#fff" />
                      <Text style={{ color: '#fff', fontSize: 10, fontFamily: FONTS.semibold }}>
                        Video
                      </Text>
                    </View>
                  ) : (
                    <Image
                      source={{ uri: resolveMediaUrl(item.url, apiUrl) }}
                      style={StyleSheet.absoluteFillObject}
                      resizeMode="cover"
                    />
                  )}
                </Pressable>
              ))}
            </View>
          ))}

        {tab === 'Links' &&
          (linkItems.length === 0 ? (
            <View style={styles.emptySection}>
              <Ionicons name="link-outline" size={30} color={theme.muted} />
              <Text style={{ color: theme.muted, fontSize: 13, fontFamily: FONTS.medium }}>
                No links shared yet.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {linkItems.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => Linking.openURL(item.url).catch(() => {})}
                  style={[styles.linkRow, { borderColor: theme.line, backgroundColor: theme.surface2 }]}
                >
                  <Ionicons name="link-outline" size={18} color={theme.accentInk} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.accentInk, fontSize: 13, fontFamily: FONTS.semibold }} numberOfLines={2}>
                      {item.label}
                    </Text>
                    <Text style={{ color: theme.muted, fontSize: 11, fontFamily: FONTS.regular }}>
                      {item.time}
                    </Text>
                  </View>
                  <Ionicons name="open-outline" size={15} color={theme.muted} />
                </Pressable>
              ))}
            </View>
          ))}

        {tab === 'Docs' &&
          (docItems.length === 0 ? (
            <View style={styles.emptySection}>
              <Ionicons name="document-text-outline" size={30} color={theme.muted} />
              <Text style={{ color: theme.muted, fontSize: 13, fontFamily: FONTS.medium }}>
                No documents shared yet.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {docItems.map((item) => (
                <Pressable
                  key={String(item.id)}
                  onPress={() => Linking.openURL(item.url).catch(() => {})}
                  style={[styles.linkRow, { borderColor: theme.line, backgroundColor: theme.surface2 }]}
                >
                  <Ionicons name="document-text-outline" size={18} color={theme.ink} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.ink, fontSize: 13, fontFamily: FONTS.semibold }} numberOfLines={1}>
                      {item.label}
                    </Text>
                    <Text style={{ color: theme.muted, fontSize: 11, fontFamily: FONTS.regular }}>
                      {item.time}
                    </Text>
                  </View>
                  <Ionicons name="download-outline" size={15} color={theme.muted} />
                </Pressable>
              ))}
            </View>
          ))}
      </ScrollView>
    </SheetBackdrop>
  );
}

export function ChatThemeSheet({
  visible,
  theme,
  apiUrl = '',
  currentSettings,
  onClose,
  onUpdateSettings,
  onOpenPreview,
  onNotify,
}) {
  const activePreset = currentSettings?.presetId || 'default';
  const activeBubble = currentSettings?.bubbleColor || '';
  const activeImage = currentSettings?.imageUri || '';
  const resolvedImage = activeImage ? resolveMediaUrl(activeImage, apiUrl) : '';
  const zoomPct = Math.round((currentSettings?.imageScale ?? 1) * 100);
  const opacityPct = Math.round((currentSettings?.imageOpacity ?? 1) * 100);
  const dimPct = Math.round((currentSettings?.dimOpacity ?? 0.28) * 100);

  const pickWallpaperImage = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm?.granted) {
        Alert.alert(
          'Photo access needed',
          'Please allow access to your photo library to set a chat wallpaper.'
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.78,
        allowsEditing: false,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const asset = result.assets[0];
      if (onOpenPreview) {
        onOpenPreview({
          ...currentSettings,
          imageUri: asset.uri,
          imageScale: 1,
          imagePanX: 0,
          imagePanY: 0,
          imageOpacity: currentSettings?.imageOpacity ?? 1,
          dimOpacity: currentSettings?.dimOpacity ?? 0.28,
          presetId: 'default',
        }, asset);
      } else {
        onUpdateSettings?.({
          ...currentSettings,
          imageUri: asset.uri,
          presetId: 'default',
        });
      }
    } catch (err) {
      const msg = err?.message || 'Could not open gallery. Please try again.';
      if (onNotify) onNotify(msg, 'error');
      else Alert.alert('Wallpaper error', msg);
    }
  };

  return (
    <SheetBackdrop visible={visible} onClose={onClose} theme={theme} maxHeight="86%">
      <View style={[styles.sheetHeader, { borderBottomColor: theme.line }]}>
        <Text style={[styles.sheetTitle, { color: theme.ink }]}>Chat theme & wallpaper</Text>
        <Pressable onPress={onClose} hitSlop={8}>
          <Ionicons name="close" size={21} color={theme.muted} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 28 }}>
        <View style={{ gap: 10 }}>
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>WALLPAPER PHOTO</Text>

          {Boolean(resolvedImage) && (
            <Pressable
              onPress={() => onOpenPreview?.({ ...currentSettings }, null)}
              style={[
                styles.wallpaperPreviewRow,
                { borderColor: theme.line, backgroundColor: theme.surface2 },
              ]}
            >
              <View style={styles.wallpaperThumbWrap}>
                <Image
                  source={{ uri: resolvedImage }}
                  style={{ width: '100%', height: '100%', opacity: currentSettings?.imageOpacity ?? 1 }}
                  resizeMode="cover"
                />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: theme.ink, fontSize: 13.5, fontFamily: FONTS.bold }}>
                  Custom wallpaper
                </Text>
                <Text style={{ color: theme.muted, fontSize: 11.5, fontFamily: FONTS.regular }}>
                  {`Zoom ${zoomPct}% · Opacity ${opacityPct}% · Tint ${dimPct}%`}
                </Text>
                <Text style={{ color: theme.accentInk, fontSize: 11.5, fontFamily: FONTS.semibold, marginTop: 2 }}>
                  Tap to preview & adjust
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.muted} />
            </Pressable>
          )}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable
              onPress={pickWallpaperImage}
              style={[styles.outlineActionBtn, { borderColor: theme.accentBorder, flex: 1 }]}
            >
              <Ionicons name="image-outline" size={17} color={theme.accentInk} />
              <Text style={{ color: theme.accentInk, fontSize: 13, fontFamily: FONTS.bold }}>
                {activeImage ? 'Change photo' : 'Choose from gallery'}
              </Text>
            </Pressable>
            {Boolean(activeImage) && (
              <Pressable
                onPress={() =>
                  onUpdateSettings?.({
                    ...currentSettings,
                    imageUri: '',
                    imageScale: 1,
                    imagePanX: 0,
                    imagePanY: 0,
                    imageOpacity: 1,
                  })
                }
                style={[styles.outlineActionBtn, { borderColor: theme.line }]}
                accessibilityLabel="Remove wallpaper photo"
              >
                <Ionicons name="trash-outline" size={17} color={theme.muted} />
              </Pressable>
            )}
          </View>

          {!activeImage && (
            <Pressable
              onPress={() => onOpenPreview?.({ ...currentSettings }, null)}
              style={[styles.outlineActionBtn, { borderColor: theme.line }]}
            >
              <Ionicons name="eye-outline" size={16} color={theme.ink} />
              <Text style={{ color: theme.ink, fontSize: 12.5, fontFamily: FONTS.semibold }}>
                Preview current theme
              </Text>
            </Pressable>
          )}
        </View>

        <View style={{ gap: 10 }}>
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>BACKGROUND THEMES</Text>
          <View style={styles.presetGrid}>
            {CHAT_THEME_PRESETS.map((preset) => {
              const selected = !activeImage && activePreset === preset.id;
              return (
                <Pressable
                  key={preset.id}
                  onPress={() =>
                    onUpdateSettings?.({
                      ...currentSettings,
                      presetId: preset.id,
                      imageUri: '',
                      imageScale: 1,
                      imagePanX: 0,
                      imagePanY: 0,
                      imageOpacity: 1,
                    })
                  }
                  style={[
                    styles.presetCard,
                    {
                      borderColor: selected ? theme.accent : theme.line,
                      borderWidth: selected ? 2 : 1,
                    },
                  ]}
                >
                  <View style={[styles.presetSwatch, { backgroundColor: preset.swatch }]} />
                  <Text style={{ fontSize: 12, fontFamily: FONTS.semibold, color: theme.ink }}>
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>MESSAGE BUBBLE COLOR</Text>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            {BUBBLE_ACCENT_PRESETS.map((sw) => {
              const selected = (activeBubble || theme.bubbleMeBg) === sw.color;
              return (
                <Pressable
                  key={sw.id}
                  onPress={() => onUpdateSettings?.({ ...currentSettings, bubbleColor: sw.color })}
                  style={[
                    styles.bubbleDot,
                    {
                      backgroundColor: sw.color,
                      borderWidth: selected ? 3 : 0,
                      borderColor: theme.ink,
                    },
                  ]}
                  accessibilityLabel={sw.label}
                >
                  {selected && <Ionicons name="checkmark" size={16} color="#fff" />}
                </Pressable>
              );
            })}
          </View>
        </View>

        <Pressable
          onPress={() => {
            onUpdateSettings?.({
              presetId: 'default',
              imageUri: '',
              imageScale: 1,
              imagePanX: 0,
              imagePanY: 0,
              imageOpacity: 1,
              dimOpacity: 0.28,
              dimLevel: 'medium',
              bubbleColor: '',
            });
            onClose();
          }}
          style={[styles.outlineActionBtn, { borderColor: theme.line }]}
        >
          <Text style={{ color: theme.muted, fontSize: 12.5, fontFamily: FONTS.semibold }}>
            Reset to default theme
          </Text>
        </Pressable>
      </ScrollView>
    </SheetBackdrop>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingBottom: 18,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetTitle: {
    fontSize: 16,
    fontFamily: FONTS.displayBold,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  menuIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuLabel: {
    fontSize: 14.5,
    fontFamily: FONTS.semibold,
  },
  menuSub: {
    fontSize: 11.5,
    fontFamily: FONTS.regular,
    marginTop: 1,
  },
  deleteOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  deleteOptionText: {
    flex: 1,
    fontSize: 14,
    fontFamily: FONTS.semibold,
  },
  countPillText: {
    fontSize: 12,
    fontFamily: FONTS.bold,
  },
  customDateBox: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  quickChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  dateLabel: {
    fontSize: 11,
    fontFamily: FONTS.semibold,
    marginBottom: 4,
  },
  dateInput: {
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 13,
    fontFamily: FONTS.medium,
  },
  primaryDangerBtn: {
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabRow: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
  },
  emptySection: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 8,
  },
  mediaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  mediaTile: {
    width: '32%',
    aspectRatio: 1,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
  },
  videoTile: {
    flex: 1,
    backgroundColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  sectionLabel: {
    fontSize: 11,
    fontFamily: FONTS.bold,
    letterSpacing: 0.6,
  },
  outlineActionBtn: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetCard: {
    width: '31%',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    gap: 6,
  },
  presetSwatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  bubbleDot: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wallpaperPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  wallpaperThumbWrap: {
    width: 48,
    height: 64,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.08)',
  },
});
