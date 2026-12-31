import { FlatList, Platform, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../components/Avatar';
import { DEFAULT_API_URL } from '../data/seedData';
import { FONTS } from '../theme/fonts';

const TYPE_META = {
  like: { icon: 'heart', bg: '#DC2626' },
  comment: { icon: 'chatbubble', bg: '#1D9BF0' },
  follow: { icon: 'person-add', bg: '#22c55e' },
  follow_accept: { icon: 'checkmark', bg: '#22c55e' },
  message: { icon: 'mail', bg: '#6366f1' },
  reaction: { icon: 'happy', bg: '#f59e0b' },
  story_view: { icon: 'eye', bg: '#0ea5e9' },
  community_join_request: { icon: 'people', bg: '#8b5cf6' },
  community_join_response: { icon: 'checkmark-circle', bg: '#22c55e' },
};

export function NotificationsScreen({
  hideHeader = false,
  notifications,
  contacts = [],
  apiUrl = DEFAULT_API_URL,
  theme,
  refreshing = false,
  onRefresh,
  onMarkAllRead,
  onOpenNotification,
  onOpenUserProfile,
  onReviewCommunityRequest,
}) {
  const unreadCount = notifications.filter((n) => n.unread).length;

  return (
    <View style={[styles.container, { backgroundColor: theme.canvas }]}>
      {!hideHeader && (
        <View
          style={[
            styles.header,
            { backgroundColor: theme.canvas, borderBottomColor: theme.line },
          ]}
        >
          <Text style={[styles.title, { color: theme.ink }]}>Activity</Text>
          {unreadCount > 0 && (
            <Pressable
              onPress={onMarkAllRead}
              style={({ pressed }) => [
                styles.markAllBtn,
                { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Ionicons name="checkmark-done" size={15} color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontFamily: FONTS.bold }}>
                Mark all read
              </Text>
            </Pressable>
          )}
        </View>
      )}

      <FlatList
        data={notifications}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.listContent}
        initialNumToRender={14}
        maxToRenderPerBatch={14}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={theme.accent}
              colors={[theme.accent]}
              progressBackgroundColor={theme.surface}
            />
          ) : undefined
        }
        ItemSeparatorComponent={() => (
          <View style={[styles.rowSeparator, { backgroundColor: theme.line }]} />
        )}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="notifications-outline" size={34} color={theme.muted} />
            <Text style={{ color: theme.muted, fontSize: 13.5, fontFamily: FONTS.medium }}>
              No notifications yet.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const matched = contacts.find(
            (c) =>
              (item.actor_id && c.id?.toLowerCase() === String(item.actor_id).toLowerCase()) ||
              c.name?.toLowerCase() === String(item.actor || '').toLowerCase()
          );
          const profileTarget = matched || {
            id: item.actor_id,
            name: item.actor,
            avatar: item.avatar,
            avatar_url: item.avatar_url,
            color: item.color,
          };
          const meta = TYPE_META[item.type] || null;

          return (
            <Pressable
              onPress={() => onOpenNotification(item)}
              style={({ pressed }) => [
                styles.row,
                item.unread && { backgroundColor: theme.accentSoft },
                pressed && { backgroundColor: theme.surface2 },
              ]}
            >
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  onOpenUserProfile?.(profileTarget);
                }}
                hitSlop={4}
                style={styles.avatarWrap}
                accessibilityLabel={`View ${item.actor}'s profile`}
              >
                <Avatar
                  person={profileTarget}
                  size={44}
                  theme={theme}
                  apiUrl={apiUrl}
                />
                {meta && (
                  <View
                    style={[
                      styles.typeBadge,
                      { backgroundColor: meta.bg, borderColor: theme.canvas },
                    ]}
                  >
                    <Ionicons name={meta.icon} size={9} color="#ffffff" />
                  </View>
                )}
              </Pressable>

              <View style={styles.copyCol}>
                <Text style={[styles.bodyText, { color: theme.ink }]} numberOfLines={2}>
                  <Text style={{ fontFamily: FONTS.bold }}>{item.actor} </Text>
                  {item.action || item.text}
                </Text>
                <Text style={[styles.timeText, { color: theme.muted }]}>
                  {item.time || 'Now'}
                </Text>

                {item.type === 'community_join_request' && (
                  <View style={styles.reqActionRow}>
                    {item.requestStatus === 'approved' ? (
                      <View style={[styles.statusBadge, { backgroundColor: 'rgba(34,197,94,0.16)' }]}>
                        <Text style={{ color: '#22c55e', fontSize: 11.5, fontFamily: FONTS.bold }}>
                          Approved
                        </Text>
                      </View>
                    ) : item.requestStatus === 'rejected' ? (
                      <View style={[styles.statusBadge, { backgroundColor: theme.surface2 }]}>
                        <Text style={{ color: theme.muted, fontSize: 11.5, fontFamily: FONTS.bold }}>
                          Rejected
                        </Text>
                      </View>
                    ) : (
                      <>
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            onReviewCommunityRequest?.(item, 'approve');
                          }}
                          style={[styles.reqBtn, { backgroundColor: theme.accent }]}
                        >
                          <Text style={{ color: '#ffffff', fontSize: 12, fontFamily: FONTS.bold }}>
                            Approve
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            onReviewCommunityRequest?.(item, 'reject');
                          }}
                          style={[
                            styles.reqBtn,
                            { backgroundColor: theme.surface2, borderWidth: 1, borderColor: theme.lineStrong },
                          ]}
                        >
                          <Text style={{ color: theme.ink, fontSize: 12, fontFamily: FONTS.bold }}>
                            Reject
                          </Text>
                        </Pressable>
                      </>
                    )}
                  </View>
                )}
              </View>

              {item.unread && (
                <View style={[styles.dot, { backgroundColor: theme.accent }]} />
              )}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 22, fontFamily: FONTS.displayExtrabold, letterSpacing: -0.5 },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  listContent: {
    paddingTop: 2,
    paddingBottom: 104,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 72,
    marginRight: 16,
  },
  avatarWrap: {
    position: 'relative',
  },
  typeBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyCol: {
    flex: 1,
    gap: 2,
  },
  bodyText: {
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    lineHeight: 19,
  },
  timeText: {
    fontSize: 11.5,
    fontFamily: FONTS.medium,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  emptyBox: {
    padding: 48,
    alignItems: 'center',
    gap: 10,
  },
  reqActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  reqBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
});
