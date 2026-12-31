import { useState } from 'react';
import {
  ActivityIndicator,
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
import { SkeletonBox } from './ui/SkeletonBox';
import { EmptyState } from './ui/StateViews';
import { FONTS } from '../theme/fonts';

function PostRow({ item, theme, onRestore, onUnarchive, onDelete }) {
  const url = item.media_items?.[0]?.url || item.meme;
  const isDeleted = Boolean(item.deleted_at);
  const isArchived = Boolean(item.archived_at);
  return (
    <View style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.line }]}>
      <View style={[styles.thumb, { backgroundColor: theme.surface2 }]}>
        {url ? (
          <Image source={{ uri: url }} style={styles.thumbImage} resizeMode="cover" />
        ) : (
          <Ionicons name="photo-outline" size={22} color={theme.muted} />
        )}
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[styles.postTitle, { color: theme.ink }]} numberOfLines={2}>
          {item.caption || 'Untitled post'}
        </Text>
        <Text style={[styles.meta, { color: theme.muted }]} numberOfLines={1}>
          {item.name} · {item.handle}
        </Text>
        <Text style={[styles.meta, { color: theme.muted }]}>
          {isDeleted ? 'Recently deleted · restorable for 30 days' : isArchived ? 'Archived' : 'Hidden'}
        </Text>
      </View>
      <View style={{ gap: 6 }}>
        <Pressable
          onPress={() => (isDeleted ? onRestore(item) : onUnarchive(item))}
          style={[styles.actionBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}
        >
          <Text style={[styles.actionText, { color: theme.accentInk }]}>
            {isDeleted ? 'Restore' : 'Unarchive'}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => onDelete(item)}
          style={[styles.actionBtn, { backgroundColor: 'transparent', borderColor: theme.lineStrong }]}
        >
          <Text style={[styles.actionText, { color: theme.danger }]}>Delete</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function ArchiveSheet({
  visible,
  items = [],
  loading = false,
  theme,
  onClose,
  onRefresh,
  onRestore,
  onUnarchive,
  onDelete,
}) {
  const [refreshing, setRefreshing] = useState(false);

  const runRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh?.();
    } finally {
      setRefreshing(false);
    }
  };

  const archived = items.filter((item) => !item.deleted_at && item.archived_at);
  const deleted = items.filter((item) => item.deleted_at);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.canvas, borderColor: theme.line },
          ]}
        >
          <View style={[styles.header, { borderBottomColor: theme.line }]}>
            <Text style={[styles.title, { color: theme.ink }]}>Archive & Recently Deleted</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pressable
                onPress={runRefresh}
                hitSlop={8}
                style={({ pressed }) => [styles.refreshBtn, { opacity: pressed ? 0.6 : 1 }]}
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={theme.accentInk} />
                ) : (
                  <Ionicons name="refresh" size={19} color={theme.accentInk} />
                )}
              </Pressable>
              <CircleOutlineButton
                icon="close"
                onPress={onClose}
                theme={theme}
                accessibilityLabel="Close"
              />
            </View>
          </View>

          {loading ? (
            <View style={{ padding: 16, gap: 10 }}>
              <SkeletonBox height={72} radius={16} />
              <SkeletonBox height={72} radius={16} />
              <SkeletonBox height={72} radius={16} />
            </View>
          ) : items.length === 0 ? (
            <EmptyState
              icon="archive-outline"
              title="Archive is empty"
              subtitle="Archived and recently deleted posts will appear here for 30 days."
              theme={theme}
            />
          ) : (
            <ScrollView
              contentContainerStyle={{ padding: 16, gap: 18 }}
              showsVerticalScrollIndicator={false}
            >
              {archived.length > 0 && (
                <View style={{ gap: 10 }}>
                  <Text style={[styles.section, { color: theme.muted }]}>Archived</Text>
                  {archived.map((item) => (
                    <PostRow
                      key={`archived-${item.id}`}
                      item={item}
                      theme={theme}
                      onRestore={onRestore}
                      onUnarchive={onUnarchive}
                      onDelete={onDelete}
                    />
                  ))}
                </View>
              )}
              {deleted.length > 0 && (
                <View style={{ gap: 10 }}>
                  <Text style={[styles.section, { color: theme.muted }]}>Recently Deleted</Text>
                  {deleted.map((item) => (
                    <PostRow
                      key={`deleted-${item.id}`}
                      item={item}
                      theme={theme}
                      onRestore={onRestore}
                      onUnarchive={onUnarchive}
                      onDelete={onDelete}
                    />
                  ))}
                </View>
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 17,
    fontFamily: FONTS.displayBold,
  },
  refreshBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: 16,
    gap: 18,
  },
  section: {
    fontSize: 11.5,
    fontFamily: FONTS.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderRadius: 18,
  },
  thumb: {
    width: 76,
    height: 76,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  postTitle: {
    fontSize: 14.5,
    fontFamily: FONTS.semibold,
    lineHeight: 19,
  },
  meta: {
    fontSize: 11.5,
    fontFamily: FONTS.regular,
  },
  actionBtn: {
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    fontSize: 11.5,
    fontFamily: FONTS.bold,
  },
});