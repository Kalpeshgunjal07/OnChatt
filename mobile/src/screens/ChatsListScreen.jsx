import { useState } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../components/Avatar';
import {
  CircleOutlineButton,
  GreetingHeader,
} from '../components/BentoCards';
import { StoriesBar } from '../components/StoriesBar';
import { getChatConnectionMeta, groupStoriesByAuthor } from '../data/followUtils';
import { DEFAULT_API_URL, CURRENT_USER_ID, isVideoMedia } from '../data/seedData';
import { formatLocalPreviewTime } from '../utils/time';
import { FONTS } from '../theme/fonts';

function getPreviewSummary(messages, contact, isTyping = false) {
  if (isTyping || contact.status === 'Typing...') {
    return { text: 'Typing...', isTyping: true, time: 'Now' };
  }
  const last = messages && messages.length > 0 ? messages[messages.length - 1] : null;
  if (!last) {
    return { text: '', isTyping: false, time: '' };
  }
  const prefix = last.from === 'me' ? 'You: ' : '';
  const memeLabel = isVideoMedia(last.meme, last.media_type) ? 'Video' : 'Photo';
  const rawText = typeof last.text === 'string' ? last.text : '';
  const safeText = rawText.startsWith('e2ee:v1:') ? 'Message' : rawText;
  const body = safeText ? safeText : memeLabel;
  return {
    text: `${prefix}${body}`,
    isTyping: false,
    time: formatLocalPreviewTime(last.created_at, last.time || 'Now'),
  };
}

export function ChatsListScreen({
  contacts,
  conversationsMap,
  activeContactId,
  mutedIds,
  typingByPeer = {},
  followingIds,
  followerIds,
  profile,
  currentUserId,
  stories = [],
  apiUrl = DEFAULT_API_URL,
  theme,
  refreshing = false,
  onRefresh,
  onSelectContact,
  onOpenNewChat,
  onOpenSavedMessages,
  onOpenNotifications,
  unreadNotifications = 0,
  onOpenAddStory,
  onOpenStoryGroup,
  onOpenUserProfile,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState('All');

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const storyViewerId = currentUserId || profile?.id || CURRENT_USER_ID;
  const { ownGroup, otherGroups } = groupStoriesByAuthor(stories, storyViewerId);

  const connectedContacts = contacts.filter((person) => {
    const meta = getChatConnectionMeta(person, followingIds, followerIds, storyViewerId);
    if (meta.isSelf) return false;
    const hasMessages = (conversationsMap[person.id] || []).length > 0;
    return meta.isConnected || Boolean(person.blocked_by_me) || (hasMessages && !person.blocked_me);
  });
  const unreadTotal = connectedContacts.filter((c) => {
    const meta = getChatConnectionMeta(c, followingIds, followerIds, storyViewerId);
    return meta.isConnected && !c.blocked_by_me && !c.is_blocked && (c.unread || 0) > 0;
  }).length;
  const savedThread = conversationsMap[storyViewerId] || [];
  const hasSavedItems = savedThread.length > 0;

  const visibleContacts = connectedContacts
    .filter((person) => {
      const thread = conversationsMap[person.id] || [];
      const hasMessages = thread.length > 0;
      const meta = getChatConnectionMeta(person, followingIds, followerIds, storyViewerId);
      if (
        filterMode === 'Unread' &&
        (!meta.isConnected || person.blocked_by_me || person.is_blocked || !(person.unread > 0))
      ) {
        return false;
      }
      if (!normalizedQuery && !hasMessages && !person.blocked_by_me) {
        return false;
      }
      if (!normalizedQuery) return true;
      const lastText = thread[thread.length - 1]?.text || '';
      return (
        String(person.name || '').toLowerCase().includes(normalizedQuery) ||
        String(person.handle || '').toLowerCase().includes(normalizedQuery) ||
        String(lastText).toLowerCase().includes(normalizedQuery)
      );
    })
    .sort((a, b) => {
      const aUnread = (a.unread || 0) > 0 ? 1 : 0;
      const bUnread = (b.unread || 0) > 0 ? 1 : 0;
      if (aUnread !== bUnread) return bUnread - aUnread;
      const aThread = conversationsMap[a.id];
      const bThread = conversationsMap[b.id];
      const aLast = aThread && aThread.length > 0 ? aThread[aThread.length - 1] : null;
      const bLast = bThread && bThread.length > 0 ? bThread[bThread.length - 1] : null;
      const getMsgTs = (msg) => {
        if (!msg) return 0;
        if (msg.created_at) {
          const parsed = Date.parse(msg.created_at);
          if (!Number.isNaN(parsed) && parsed > 0) return parsed;
        }
        const localMatch = String(msg.id || '').match(/^local-(\d+)/);
        if (localMatch) return Number(localMatch[1]) || 0;
        return Number(msg.id) || 0;
      };
      const aTs = getMsgTs(aLast);
      const bTs = getMsgTs(bLast);
      if (aLast && !bLast) return -1;
      if (!aLast && bLast) return 1;
      if (aTs !== bTs) return bTs - aTs;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

  return (
    <View style={[styles.container, { backgroundColor: theme.canvas }]}>
      <GreetingHeader
        profile={profile}
        theme={theme}
        rightAction={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ position: 'relative' }}>
              <CircleOutlineButton
                icon={hasSavedItems ? 'bookmark' : 'bookmark-outline'}
                onPress={onOpenSavedMessages}
                theme={theme}
                accessibilityLabel="Saved messages"
              />
            </View>
            <View style={{ position: 'relative' }}>
              <CircleOutlineButton
                icon="notifications-outline"
                onPress={onOpenNotifications}
                theme={theme}
                accessibilityLabel="Notifications"
              />
              {unreadNotifications > 0 && (
                <View
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 6,
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: '#EF4444',
                    borderWidth: 1.5,
                    borderColor: theme.canvas,
                  }}
                />
              )}
            </View>
            <CircleOutlineButton
              icon="create-outline"
              onPress={onOpenNewChat}
              theme={theme}
              accessibilityLabel="New chat"
            />
          </View>
        }
      />

      <View
        style={[
          styles.searchBox,
          { backgroundColor: theme.surface2 },
        ]}
      >
        <Ionicons name="search" size={17} color={theme.muted} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search friends, handles, messages..."
          placeholderTextColor={theme.muted}
          style={[styles.searchInput, { color: theme.ink }]}
        />
        {Boolean(searchQuery) && (
          <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
            <Ionicons name="close-circle" size={17} color={theme.muted} />
          </Pressable>
        )}
      </View>

      {!normalizedQuery && (
        <StoriesBar
          profile={profile}
          ownGroup={ownGroup}
          otherGroups={otherGroups}
          theme={theme}
          onOpenAddStory={onOpenAddStory}
          onOpenStoryGroup={onOpenStoryGroup}
        />
      )}

      <View style={styles.filterRow}>
        {[
          { key: 'All', count: connectedContacts.length },
          { key: 'Unread', count: unreadTotal },
        ].map((tab) => {
            const active = filterMode === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setFilterMode(tab.key)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: 'transparent',
                    borderColor: active ? theme.ink : theme.line,
                    borderWidth: 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? theme.ink : theme.muted },
                  ]}
                >
                  {tab.key}
                </Text>
                {tab.count > 0 && tab.key === 'Unread' && (
                  <View
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: active
                          ? theme.accentSoft
                          : theme.surface2,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 10,
                        fontFamily: FONTS.bold,
                        color: active ? theme.accentInk : theme.inkSecondary,
                      }}
                    >
                      {tab.count}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
      </View>

      <FlatList
        data={visibleContacts}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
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
            <Ionicons
              name={normalizedQuery || filterMode === 'Unread' ? 'search-outline' : 'chatbubbles-outline'}
              size={30}
              color={theme.muted}
            />
            <Text style={[styles.emptyTitle, { color: theme.ink }]}>
              {normalizedQuery || filterMode === 'Unread'
                ? 'No chats found'
                : 'No chats yet'}
            </Text>
            <Text style={[styles.emptyText, { color: theme.muted }]}>
              {normalizedQuery || filterMode === 'Unread'
                ? 'Try clearing your search or filter.'
                : 'Only your followers and people you follow can chat with you here.'}
            </Text>
            <Pressable
              onPress={() => {
                if (normalizedQuery || filterMode === 'Unread') {
                  setFilterMode('All');
                  setSearchQuery('');
                } else {
                  onOpenNewChat?.();
                }
              }}
              style={[
                styles.resetBtn,
                { backgroundColor: 'transparent', borderColor: theme.accentBorder },
              ]}
            >
              <Text style={{ color: theme.accentInk, fontSize: 12.5, fontFamily: FONTS.bold }}>
                {normalizedQuery || filterMode === 'Unread' ? 'Reset' : 'Start a chat'}
              </Text>
            </Pressable>
          </View>
        }
        renderItem={({ item }) => {
          const isTyping = Boolean(typingByPeer[item.id]);
          const isOnline = isTyping || item.status === 'Online' || item.status === 'Typing...';
          const preview = getPreviewSummary(conversationsMap[item.id], item, isTyping);

          return (
            <Pressable
              onPress={() => onSelectContact(item)}
              style={({ pressed }) => [
                styles.contactRow,
                pressed && { backgroundColor: theme.surface2 },
              ]}
            >
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  onOpenUserProfile?.(item);
                }}
                hitSlop={4}
                accessibilityLabel={`View ${item.name}'s profile`}
              >
                <Avatar
                  person={item}
                  size={48}
                  online={isOnline && !item.blocked_by_me}
                  theme={theme}
                  apiUrl={apiUrl}
                />
              </Pressable>
              <View style={styles.contactCopy}>
                <View style={styles.contactTop}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                    <Text style={[styles.contactName, { color: theme.ink }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                    {item.blocked_by_me && (
                      <Ionicons name="ban-outline" size={12} color="#EF4444" />
                    )}
                    {mutedIds?.has(item.id) && (
                      <Ionicons name="notifications-off" size={12} color={theme.muted} />
                    )}
                  </View>
                  <Text style={[styles.timeText, { color: theme.muted }]}>
                    {preview.time}
                  </Text>
                </View>

                <View style={styles.contactBottom}>
                  <Text
                    style={[
                      styles.previewText,
                      {
                        color: item.blocked_by_me
                          ? '#EF4444'
                          : preview.isTyping
                            ? theme.accentInk
                            : theme.muted,
                        fontFamily: preview.isTyping ? FONTS.semibold : FONTS.regular,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {item.blocked_by_me ? 'You blocked this user' : preview.text}
                  </Text>
                  {!item.blocked_by_me && item.unread > 0 && (
                    <View
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: 4.5,
                        backgroundColor: theme.accent,
                        marginLeft: 6,
                      }}
                    />
                  )}
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 2,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 16,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: FONTS.regular,
    paddingVertical: 0,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 13,
    borderRadius: 999,
  },
  filterText: {
    fontSize: 12.5,
    fontFamily: FONTS.bold,
  },
  filterPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
  listContent: {
    paddingTop: 6,
    paddingBottom: 104,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 76,
    marginRight: 16,
  },
  contactCopy: {
    flex: 1,
    gap: 4,
  },
  contactTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  contactName: {
    fontSize: 15,
    fontFamily: FONTS.displayBold,
    letterSpacing: -0.2,
    flex: 1,
  },
  timeText: {
    fontSize: 11.5,
    fontFamily: FONTS.medium,
  },
  contactBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  previewText: {
    fontSize: 13,
    fontFamily: FONTS.regular,
    flex: 1,
  },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: {
    color: '#ffffff',
    fontSize: 11,
    fontFamily: FONTS.bold,
  },
  emptyBox: {
    padding: 40,
    alignItems: 'center',
    gap: 12,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: FONTS.displayBold,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 13,
    fontFamily: FONTS.regular,
    textAlign: 'center',
    maxWidth: 260,
  },
  resetBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
});
