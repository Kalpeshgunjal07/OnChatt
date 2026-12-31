import { useEffect, useState } from 'react';
import {
  Animated,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { CircleOutlineButton } from './BentoCards';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { getModalTopInset } from '../utils/safeArea';
import { EmptyState, VerifiedBadge } from './ui';
import { FONTS } from '../theme/fonts';
import { DEFAULT_API_URL, resolveMediaUrl } from '../data/seedData';

const TABS = [
  { id: 'all', label: 'Top' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'tags', label: 'Tags' },
  { id: 'posts', label: 'Posts' },
  { id: 'communities', label: 'Communities' },
];

export function SearchScreen({
  visible,
  apiUrl = DEFAULT_API_URL,
  theme,
  onSelectUser,
  onSelectTag,
  onSelectPost,
  onClose,
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [results, setResults] = useState({ accounts: [], tags: [], posts: [], communities: [] });

  useEffect(() => {
    if (!visible) return;
    let active = true;
    const timer = setTimeout(() => {
      fetch(`${apiUrl}/api/search?q=${encodeURIComponent(query)}&tab=${tab}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (active && data) setResults(data);
        })
        .catch(() => {});
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [apiUrl, query, tab, visible]);

  const isEmpty =
    results.accounts.length === 0 &&
    results.tags.length === 0 &&
    results.posts.length === 0 &&
    results.communities.length === 0;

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
          <View style={[styles.searchBox, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
            <Ionicons name="search" size={16} color={theme.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              autoFocus
              placeholder="Search accounts, #tags, posts..."
              placeholderTextColor={theme.muted}
              style={[styles.input, { color: theme.ink }]}
            />
            {Boolean(query) && (
              <Pressable onPress={() => setQuery('')}>
                <Ionicons name="close-circle" size={16} color={theme.muted} />
              </Pressable>
            )}
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 46 }} contentContainerStyle={styles.tabs}>
          {TABS.map((tItem) => {
            const active = tab === tItem.id;
            return (
              <Pressable
                key={tItem.id}
                onPress={() => setTab(tItem.id)}
                style={[
                  styles.tabPill,
                  {
                    backgroundColor: active ? theme.ink : theme.surface2,
                    borderColor: active ? theme.ink : theme.line,
                  },
                ]}
              >
                <Text style={{ color: active ? theme.canvas : theme.muted, fontSize: 12.5, fontFamily: FONTS.semibold }}>
                  {tItem.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView contentContainerStyle={styles.body}>
          {isEmpty ? (
            <EmptyState icon="search-outline" title="No results" subtitle="Try searching a name, @handle, or #hashtag." theme={theme} />
          ) : (
            <>
              {results.accounts.map((u) => (
                <Pressable key={u.id} onPress={() => onSelectUser?.(u)} style={styles.row}>
                  <Avatar person={u} size={42} theme={theme} apiUrl={apiUrl} />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text style={[styles.rowTitle, { color: theme.ink }]}>{u.name}</Text>
                      {Boolean(u.verified) && <VerifiedBadge size={14} />}
                    </View>
                    <Text style={{ color: theme.muted, fontSize: 12 }}>{u.handle}</Text>
                  </View>
                </Pressable>
              ))}
              {results.tags.map((tg) => (
                <Pressable key={tg.id} onPress={() => onSelectTag?.(tg.display)} style={styles.row}>
                  <View style={[styles.tagIcon, { backgroundColor: theme.surface2 }]}>
                    <Text style={{ color: theme.ink, fontSize: 16, fontFamily: FONTS.bold }}>#</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: theme.ink }]}>{`#${tg.display}`}</Text>
                    <Text style={{ color: theme.muted, fontSize: 12 }}>{`${tg.post_count} posts`}</Text>
                  </View>
                </Pressable>
              ))}
              {results.posts.map((p) => (
                <Pressable key={String(p.id)} onPress={() => onSelectPost?.(p)} style={styles.row}>
                  <Image source={{ uri: resolveMediaUrl(p.meme, apiUrl) }} style={styles.thumb} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: theme.ink }]} numberOfLines={1}>{p.caption || p.name}</Text>
                    <Text style={{ color: theme.muted, fontSize: 12 }}>{p.handle}</Text>
                  </View>
                </Pressable>
              ))}
            </>
          )}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12 },
  input: { flex: 1, fontSize: 14, paddingVertical: 0 },
  tabs: { paddingHorizontal: 12, paddingVertical: 8, gap: 8 },
  tabPill: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1 },
  body: { padding: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  rowTitle: { fontSize: 14, fontFamily: FONTS.bold },
  tagIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  thumb: { width: 44, height: 44, borderRadius: 8 },
});
