import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getModalTopInset } from '../utils/safeArea';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { CircleOutlineButton } from './BentoCards';
import { CommentsSheet } from './CommentsSheet';
import { PostCard } from './PostCard';
import { PostOptionsSheet } from './PostOptionsSheet';
import { PostDetailModal } from './PostDetailModal';
import { getRelationshipMeta, mergePersonalPosts } from '../data/followUtils';
import { FONTS } from '../theme/fonts';
import {
  CURRENT_USER_ID,
  DEFAULT_API_URL,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';

function UserProfileBody({
  user,
  contacts = [],
  communities = [],
  feed = [],
  liked,
  likedComments,
  localCommentsByPost = {},
  followingIds,
  followerIds,
  currentUserId = CURRENT_USER_ID,
  theme,
  apiUrl = DEFAULT_API_URL,
  onClose,
  onToggleFollow,
  onMessageFriend,
  onToggleLike,
  onToggleCommentLike,
  onAddComment,
  onUpdatePost,
  onDeletePost,
  onReportPost,
  savedPosts = [],
  onToggleSavePost,
  onRequestShare,
  onOpenUserProfile,
}) {
  const [remoteUser, setRemoteUser] = useState(null);
  const [remotePosts, setRemotePosts] = useState([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [profileSection, setProfileSection] = useState('Profile');
  const [profileTab, setProfileTab] = useState('Posts');
  const [communityPosts, setCommunityPosts] = useState([]);
  const [activePostId, setActivePostId] = useState(null);
  const [feedStartIndex, setFeedStartIndex] = useState(null);
  const [commentsPost, setCommentsPost] = useState(null);
  const [menuPost, setMenuPost] = useState(null);
  const [activeFeedIdx, setActiveFeedIdx] = useState(0);
  const feedListRef = useRef(null);
  const viewabilityConfig = useMemo(() => ({ itemVisiblePercentThreshold: 55 }), []);
  const onViewableItemsChanged = useMemo(
    () => ({ viewableItems }) => {
      if (viewableItems?.length > 0 && viewableItems[0].index != null) {
        setActiveFeedIdx(viewableItems[0].index);
      }
    },
    []
  );
  const [connectionsTab, setConnectionsTab] = useState(null); // 'followers' | 'following' | 'mutuals' | null
  const [connectionsUsers, setConnectionsUsers] = useState([]);
  const [loadingConnections, setLoadingConnections] = useState(false);
  const [mutualUsers, setMutualUsers] = useState([]);
  const { width: screenWidth } = useWindowDimensions();
  const swipeCloseResponder = useSwipeBack(onClose);
  const insets = useSafeAreaInsets();

  const userId = user.id || user.author_id || user.user_id || '';
  const contactMatch = contacts.find(
    (c) =>
      (userId && c.id?.toLowerCase() === userId.toLowerCase()) ||
      (user.handle && c.handle?.toLowerCase() === user.handle.toLowerCase())
  );
  const baseUser = contactMatch || user;
  const displayUser = useMemo(
    () => (remoteUser ? { ...baseUser, ...remoteUser } : baseUser),
    [baseUser, remoteUser]
  );

  const userCommunity = useMemo(
    () =>
      (communities || []).find(
        (c) =>
          String(c.host_id || '').toLowerCase() ===
          String(displayUser.id || '').toLowerCase()
      ) || null,
    [communities, displayUser.id]
  );
  const isPrivateLocked =
    Boolean(userCommunity) &&
    userCommunity.privacy === 'private' &&
    !userCommunity.is_joined;

  useEffect(() => {
    if (profileSection !== 'Community' || !userCommunity?.id || isPrivateLocked) {
      return undefined;
    }
    let active = true;
    fetch(`${apiUrl}/api/communities/${encodeURIComponent(userCommunity.id)}/posts`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data)) {
          setCommunityPosts(data);
        } else if (Array.isArray(data?.posts)) {
          setCommunityPosts(data.posts);
        } else if (Array.isArray(data?.items)) {
          setCommunityPosts(data.items);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [apiUrl, isPrivateLocked, profileSection, userCommunity?.id]);

  useEffect(() => {
    let active = true;
    const targetId = displayUser.id;
    if (!targetId) {
      return undefined;
    }

    Promise.all([
      fetch(`${apiUrl}/api/users/${encodeURIComponent(targetId)}?viewer_id=${currentUserId}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`${apiUrl}/api/profile/${encodeURIComponent(targetId)}/posts?limit=60`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      currentUserId && String(targetId).toLowerCase() !== String(currentUserId).toLowerCase()
        ? fetch(
            `${apiUrl}/api/users/${encodeURIComponent(targetId)}/connections?kind=mutuals&viewer_id=${encodeURIComponent(currentUserId)}&limit=50`
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
    ]).then(([uData, pData, mData]) => {
      if (!active) return;
      if (uData && uData.id) {
        setRemoteUser(uData);
      }
      if (mData && Array.isArray(mData.users)) {
        setMutualUsers(mData.users);
      } else {
        setMutualUsers([]);
      }
      if (Array.isArray(pData)) {
        setRemotePosts(
          pData.map((p) => ({
            ...p,
            author_id: p.author_id || targetId,
            isBackend: true,
            media_type: p.media_type || (isVideoMedia(p.meme) ? 'video' : 'image'),
            category:
              p.category && !['trending', 'relatable'].includes(String(p.category).toLowerCase())
                ? p.category
                : p.media_type === 'video'
                ? 'Video'
                : 'Image',
            sampleComments: Array.isArray(p.sampleComments) ? p.sampleComments : [],
          }))
        );
      }
      setLoadingPosts(false);
      setRefreshing(false);
    });

    return () => {
      active = false;
    };
  }, [apiUrl, currentUserId, displayUser.id, refreshTick]);

  useEffect(() => {
    if (!connectionsTab || !displayUser.id) return undefined;
    let active = true;
    fetch(
      `${apiUrl}/api/users/${encodeURIComponent(displayUser.id)}/connections?kind=${connectionsTab}&viewer_id=${encodeURIComponent(currentUserId)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        if (data && Array.isArray(data.users)) {
          setConnectionsUsers(data.users);
        } else {
          setConnectionsUsers([]);
        }
        setLoadingConnections(false);
      })
      .catch(() => {
        if (!active) return;
        setConnectionsUsers([]);
        setLoadingConnections(false);
      });
    return () => {
      active = false;
    };
  }, [apiUrl, connectionsTab, currentUserId, displayUser.id]);

  const ownPosts = useMemo(
    () => mergePersonalPosts(remotePosts, feed, displayUser, displayUser.id),
    [remotePosts, feed, displayUser]
  );

  const taggedPosts = useMemo(() => {
    const handleLower = String(displayUser.handle || '').trim().toLowerCase();
    return feed.filter((item) => {
      if (!handleLower) return false;
      return String(item.caption || '').toLowerCase().includes(handleLower);
    });
  }, [feed, displayUser.handle]);

  const gridPosts = profileTab === 'Tagged' ? taggedPosts : ownPosts;

  const activePost = useMemo(() => {
    if (activePostId == null) return null;
    return (
      gridPosts.find((p) => p.id === activePostId) ||
      ownPosts.find((p) => p.id === activePostId) ||
      feed.find((p) => p.id === activePostId) ||
      null
    );
  }, [activePostId, gridPosts, ownPosts, feed]);

  const isOnline =
    displayUser.status === 'Online' || displayUser.status === 'Typing...';
  const meta = getRelationshipMeta(displayUser, followingIds, followerIds);
  const bannerBg = '#000000';
  const tileWidth = Math.floor((screenWidth - 6) / 3);

  return (
    <Animated.View
      style={[
        styles.container,
        {
          backgroundColor: theme.canvas,
          transform: [{ translateX: swipeCloseResponder.translateX }],
        },
      ]}
      {...swipeCloseResponder.panHandlers}
    >
      <View
        style={[
          styles.header,
          {
            backgroundColor: theme.surface,
            borderBottomColor: theme.line,
            paddingTop: getModalTopInset(insets) + 8,
          },
        ]}
      >
        <CircleOutlineButton
          icon="arrow-back"
          onPress={onClose}
          theme={theme}
          accessibilityLabel="Back"
        />
        <View style={styles.headerCenter}>
          <Text style={[styles.headerName, { color: theme.ink }]} numberOfLines={1}>
            {displayUser.handle || displayUser.name}
          </Text>
          {Boolean(displayUser.verified) && (
            <Ionicons name="checkmark-circle" size={15} color={theme.accent} />
          )}
        </View>
        {onMessageFriend ? (
          <Pressable
            onPress={() => {
              onClose?.();
              onMessageFriend(displayUser);
            }}
            style={styles.iconBtn}
            accessibilityLabel={`Message ${displayUser.name}`}
          >
            <Ionicons name="chatbubble-outline" size={19} color={theme.ink} />
          </Pressable>
        ) : (
          <View style={styles.iconBtn} />
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              setRefreshTick((t) => t + 1);
            }}
            tintColor={theme.accent}
            colors={[theme.accent]}
            progressBackgroundColor={theme.surface}
          />
        }
      >
        {Boolean(userCommunity) && (
          <View style={[styles.segmentedTabs, { borderBottomColor: theme.line, marginTop: 0 }]}>
            {[
              { key: 'Profile', label: 'Profile' },
              { key: 'Community', label: 'Community' },
            ].map((sec) => {
              const active = profileSection === sec.key;
              return (
                <Pressable
                  key={sec.key}
                  onPress={() => setProfileSection(sec.key)}
                  style={[
                    styles.segmentedTabBtn,
                    { borderBottomColor: active ? theme.accent : 'transparent' },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 13.5,
                      fontFamily: active ? FONTS.bold : FONTS.medium,
                      color: active ? theme.ink : theme.muted,
                    }}
                  >
                    {sec.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {profileSection === 'Community' && userCommunity ? (
          <View style={{ paddingBottom: 24 }}>
            <View style={styles.heroCard}>
              <View
                style={[
                  styles.coverBanner,
                  { backgroundColor: theme.mode === 'dark' ? '#000000' : theme.surface2 },
                ]}
              >
                {Boolean(userCommunity.banner_url) && (
                  <Image
                    key={resolveMediaUrl(userCommunity.banner_url, apiUrl)}
                    source={{ uri: resolveMediaUrl(userCommunity.banner_url, apiUrl) }}
                    style={{ width: '100%', height: 130 }}
                    resizeMode="cover"
                  />
                )}
              </View>
              <View style={[styles.heroBody, { paddingTop: 14 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[styles.bioName, { color: theme.ink }]}>{userCommunity.name}</Text>
                  {isPrivateLocked && (
                    <Ionicons name="lock-closed" size={16} color={theme.muted} />
                  )}
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {Boolean(userCommunity.category) && (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 999,
                        backgroundColor: theme.accentSoft,
                      }}
                    >
                      <Ionicons name="grid-outline" size={12} color={theme.accent} />
                      <Text style={{ color: theme.accent, fontSize: 11.5, fontFamily: FONTS.bold }}>
                        {userCommunity.category}
                      </Text>
                    </View>
                  )}
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 999,
                      backgroundColor: theme.surface2,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: theme.line,
                    }}
                  >
                    <Ionicons
                      name={userCommunity.privacy === 'private' ? 'lock-closed-outline' : 'earth-outline'}
                      size={12}
                      color={theme.inkSecondary}
                    />
                    <Text style={{ color: theme.inkSecondary, fontSize: 11.5, fontFamily: FONTS.semibold }}>
                      {userCommunity.privacy === 'private' ? 'Private' : 'Open'}
                    </Text>
                  </View>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 999,
                      backgroundColor: theme.surface2,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: theme.line,
                    }}
                  >
                    <Ionicons name="create-outline" size={12} color={theme.inkSecondary} />
                    <Text style={{ color: theme.inkSecondary, fontSize: 11.5, fontFamily: FONTS.semibold }}>
                      {userCommunity.allow_member_posts === false ? 'Owner posts only' : 'Members can post'}
                    </Text>
                  </View>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 999,
                      backgroundColor: theme.surface2,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: theme.line,
                    }}
                  >
                    <Ionicons name="chatbubble-outline" size={11} color={theme.inkSecondary} />
                    <Text style={{ color: theme.inkSecondary, fontSize: 11.5, fontFamily: FONTS.semibold }}>
                      {userCommunity.allow_comments === false ? 'Comments off' : 'Comments on'}
                    </Text>
                  </View>
                </View>

                {Boolean(userCommunity.description) && (
                  <Text style={[styles.bioText, { color: theme.inkSecondary, marginTop: 10 }]}>
                    {userCommunity.description}
                  </Text>
                )}

                <View style={styles.bentoStats}>
                  <View style={styles.bentoTile}>
                    <Text style={[styles.statVal, { color: theme.ink }]}>
                      {String(userCommunity.posts_count ?? communityPosts.length ?? 0)}
                    </Text>
                    <Text style={{ fontSize: 11.5, fontFamily: FONTS.medium, color: theme.muted }}>
                      Posts
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={[styles.statVal, { color: theme.ink }]}>
                      {String(userCommunity.members_count ?? 0)}
                    </Text>
                    <Text style={{ fontSize: 11.5, fontFamily: FONTS.medium, color: theme.muted }}>
                      Members
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {isPrivateLocked ? (
              <View style={{ alignItems: 'center', paddingVertical: 42, paddingHorizontal: 24, gap: 8 }}>
                <View
                  style={{
                    width: 60,
                    height: 60,
                    borderRadius: 30,
                    borderWidth: 1.5,
                    borderColor: theme.lineStrong,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="lock-closed-outline" size={26} color={theme.ink} />
                </View>
                <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.displayBold }}>
                  Private community
                </Text>
                <Text style={{ color: theme.muted, fontSize: 12.5, fontFamily: FONTS.medium, textAlign: 'center' }}>
                  Join this community to see posts and discussions.
                </Text>
              </View>
            ) : communityPosts.length === 0 ? (
              <View style={{ alignItems: 'center', paddingVertical: 36, gap: 6 }}>
                <Ionicons name="images-outline" size={28} color={theme.muted} />
                <Text style={{ color: theme.muted, fontSize: 13.5, fontFamily: FONTS.medium }}>
                  No community posts yet.
                </Text>
              </View>
            ) : (
              <View style={styles.grid}>
                {communityPosts.map((cp) => {
                  const mediaSrc = cp.media_url || cp.image_url || cp.meme || '';
                  const isVid = isVideoMedia(mediaSrc, cp.media_type);
                  return (
                    <View
                      key={String(cp.id)}
                      style={[
                        styles.gridTile,
                        {
                          width: tileWidth,
                          height: tileWidth,
                          backgroundColor: theme.surface,
                          borderColor: theme.line,
                        },
                      ]}
                    >
                      {mediaSrc ? (
                        isVid ? (
                          <View
                            style={{
                              flex: 1,
                              backgroundColor: theme.accentSoft,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Ionicons name="videocam" size={26} color={theme.accent} />
                          </View>
                        ) : (
                          <Image
                            source={{ uri: resolveMediaUrl(mediaSrc, apiUrl) }}
                            style={{ width: '100%', height: '100%' }}
                            resizeMode="cover"
                          />
                        )
                      ) : (
                        <View
                          style={{
                            flex: 1,
                            padding: 8,
                            justifyContent: 'center',
                            backgroundColor: theme.surface2,
                          }}
                        >
                          <Text
                            numberOfLines={4}
                            style={{ color: theme.ink, fontSize: 11, fontFamily: FONTS.medium }}
                          >
                            {cp.text || 'Post'}
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        ) : (
        <>
        <View style={styles.heroCard}>
          <View style={[styles.coverBanner, { backgroundColor: bannerBg }]}>
            {Boolean(displayUser.banner_url) && (
              <Image
                key={resolveMediaUrl(displayUser.banner_url, apiUrl)}
                source={{ uri: resolveMediaUrl(displayUser.banner_url, apiUrl) }}
                style={{ width: '100%', height: 130 }}
                resizeMode="cover"
              />
            )}
          </View>

          <View style={styles.heroBody}>
            <View style={styles.heroTopRow}>
              <View style={[styles.avatarCutout, { backgroundColor: theme.surface }]}>
                <Avatar
                  person={displayUser}
                  size={80}
                  online={isOnline}
                  theme={theme}
                  apiUrl={apiUrl}
                />
              </View>

              <View style={styles.ctaRow}>
                {meta.canFollow && onToggleFollow && (
                  <Pressable
                    onPress={() => onToggleFollow(displayUser)}
                    style={[
                      styles.primaryBtn,
                      {
                        backgroundColor: meta.isFollowing ? theme.surface2 : theme.accent,
                        borderColor: meta.isFollowing ? theme.lineStrong : theme.accent,
                      },
                    ]}
                  >
                    <Ionicons
                      name={meta.isFollowing ? 'checkmark' : 'person-add-outline'}
                      size={14}
                      color={meta.isFollowing ? theme.ink : '#ffffff'}
                    />
                    <Text
                      style={{
                        color: meta.isFollowing ? theme.ink : '#ffffff',
                        fontSize: 12.5,
                        fontFamily: FONTS.bold,
                      }}
                    >
                      {meta.isFollowing ? 'Following' : meta.label}
                    </Text>
                  </Pressable>
                )}
                {onMessageFriend && (
                  <Pressable
                    onPress={() => {
                      onClose?.();
                      onMessageFriend(displayUser);
                    }}
                    style={[
                      styles.secondaryBtn,
                      { backgroundColor: theme.surface2, borderColor: theme.lineStrong },
                    ]}
                  >
                    <Ionicons name="paper-plane-outline" size={15} color={theme.ink} />
                    <Text style={{ color: theme.ink, fontSize: 12.5, fontFamily: FONTS.bold }}>
                      Message
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>

            <View style={styles.nameRow}>
              <Text style={[styles.bioName, { color: theme.ink }]}>{displayUser.name}</Text>
              {Boolean(displayUser.verified) && (
                <Ionicons name="checkmark-circle" size={17} color={theme.accent} />
              )}
              {Boolean(displayUser.role) && String(displayUser.role).toLowerCase() !== 'member' && (
                <View
                  style={[
                    styles.badgePill,
                    { backgroundColor: theme.surface2, borderColor: theme.line },
                  ]}
                >
                  <Text style={{ color: theme.inkSecondary, fontSize: 11, fontFamily: FONTS.bold }}>
                    {displayUser.role}
                  </Text>
                </View>
              )}
            </View>

            {Boolean(displayUser.bio) && (
              <Text style={[styles.bioText, { color: theme.inkSecondary }]}>
                {displayUser.bio}
              </Text>
            )}

            {(Boolean(displayUser.specialty) || meta.isMutual || meta.followsViewer) && (
              <View style={styles.metaPillsRow}>
                {Boolean(displayUser.specialty) && (
                  <View
                    style={[
                      styles.badgePill,
                      { backgroundColor: theme.surface2, borderColor: theme.line },
                    ]}
                  >
                    <Text style={{ color: theme.muted, fontSize: 11, fontFamily: FONTS.semibold }}>
                      {displayUser.specialty}
                    </Text>
                  </View>
                )}
                {meta.isMutual ? (
                  <View
                    style={[
                      styles.badgePill,
                      { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
                    ]}
                  >
                    <Text style={{ color: theme.accentInk, fontSize: 11, fontFamily: FONTS.bold }}>
                      Mutuals
                    </Text>
                  </View>
                ) : meta.followsViewer ? (
                  <View
                    style={[
                      styles.badgePill,
                      { backgroundColor: theme.surface2, borderColor: theme.line },
                    ]}
                  >
                    <Text style={{ color: theme.inkSecondary, fontSize: 11, fontFamily: FONTS.bold }}>
                      Follows you
                    </Text>
                  </View>
                ) : null}
              </View>
            )}

            <View style={styles.bentoStats}>
              {[
                {
                  label: 'Posts',
                  val: String(displayUser.posts_count ?? ownPosts.length),
                  onPress: () => setProfileTab('Posts'),
                },
                {
                  label: 'Following',
                  val: String(displayUser.following_count ?? 0),
                  onPress: () => {
                    setConnectionsUsers([]);
                    setLoadingConnections(true);
                    setConnectionsTab('following');
                  },
                },
                {
                  label: 'Followers',
                  val: String(meta.followersCount),
                  onPress: () => {
                    setConnectionsUsers([]);
                    setLoadingConnections(true);
                    setConnectionsTab('followers');
                  },
                },
              ].map((stat) => (
                <Pressable key={stat.label} onPress={stat.onPress} style={styles.bentoTile}>
                  <Text style={[styles.statVal, { color: theme.ink }]}>{stat.val}</Text>
                  <Text style={{ fontSize: 11.5, fontFamily: FONTS.medium, color: theme.muted }}>
                    {stat.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {mutualUsers.length > 0 && (
              <Pressable
                onPress={() => {
                  setConnectionsUsers(mutualUsers);
                  setLoadingConnections(false);
                  setConnectionsTab('mutuals');
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  marginTop: 10,
                  paddingVertical: 4,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  {mutualUsers.slice(0, 3).map((m, idx) => (
                    <View
                      key={m.id}
                      style={{
                        marginLeft: idx === 0 ? 0 : -8,
                        borderRadius: 12,
                        borderWidth: 1.5,
                        borderColor: theme.surface,
                      }}
                    >
                      <Avatar person={m} size={22} theme={theme} apiUrl={apiUrl} />
                    </View>
                  ))}
                </View>
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontSize: 12, fontFamily: FONTS.medium, color: theme.muted }}
                >
                  {'Followed by '}
                  <Text style={{ fontFamily: FONTS.bold, color: theme.ink }}>
                    {mutualUsers[0].name}
                  </Text>
                  {mutualUsers.length === 2 ? (
                    <>
                      {' and '}
                      <Text style={{ fontFamily: FONTS.bold, color: theme.ink }}>
                        {mutualUsers[1].name}
                      </Text>
                    </>
                  ) : mutualUsers.length > 2 ? (
                    <>
                      {`, `}
                      <Text style={{ fontFamily: FONTS.bold, color: theme.ink }}>
                        {mutualUsers[1].name}
                      </Text>
                      {` +${mutualUsers.length - 2} more`}
                    </>
                  ) : null}
                </Text>
                <Ionicons name="chevron-forward" size={14} color={theme.muted} />
              </Pressable>
            )}
          </View>
        </View>

        <View style={[styles.segmentedTabs, { borderBottomColor: theme.line }]}>
          {[
            { key: 'Posts', label: 'Posts' },
            { key: 'Tagged', label: 'Tagged' },
          ].map((tab) => {
            const active = profileTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setProfileTab(tab.key)}
                style={[
                  styles.segmentedTabBtn,
                  { borderBottomColor: active ? theme.accent : 'transparent' },
                ]}
              >
                <Text
                  style={{
                    fontSize: 13.5,
                    fontFamily: active ? FONTS.bold : FONTS.medium,
                    color: active ? theme.ink : theme.muted,
                  }}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {loadingPosts && Boolean(displayUser.id) && gridPosts.length === 0 ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator size="small" color={theme.accent} />
          </View>
        ) : gridPosts.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: theme.surface, borderColor: theme.line },
            ]}
          >
            <Ionicons name="images-outline" size={28} color={theme.muted} />
            <Text style={{ color: theme.ink, fontSize: 14.5, fontFamily: FONTS.displayBold }}>
              {profileTab === 'Tagged' ? 'No tagged posts yet' : 'No posts yet'}
            </Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {gridPosts.map((item, idx) => {
              const videoTile = isVideoMedia(item.meme, item.media_type);
              const isLiked = Boolean(liked?.has(item.id));
              const likesTotal = (item.likes || 0) + (isLiked ? 1 : 0);
              const commentsTotal =
                (item.comments || 0) + (localCommentsByPost[item.id]?.length || 0);

              return (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    setActiveFeedIdx(idx);
                    setFeedStartIndex(idx);
                  }}
                  style={[
                    styles.gridTile,
                    {
                      width: tileWidth,
                      height: tileWidth,
                      backgroundColor: theme.surface,
                      borderColor: theme.line,
                    },
                  ]}
                >
                  {videoTile ? (
                    <View
                      style={[
                        styles.gridImg,
                        {
                          backgroundColor: theme.accentSoft,
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 4,
                        },
                      ]}
                    >
                      <Ionicons name="videocam" size={24} color={theme.accentInk} />
                      <Text style={{ color: theme.accentInk, fontSize: 10.5, fontFamily: FONTS.bold }}>
                        VIDEO
                      </Text>
                    </View>
                  ) : (
                    <Image
                      source={{ uri: resolveMediaUrl(item.meme, apiUrl) }}
                      style={styles.gridImg}
                    />
                  )}
                  <View style={styles.tilePillsRow}>
                    <View
                      style={[
                        styles.tilePill,
                        isLiked && { backgroundColor: theme.like },
                      ]}
                    >
                      <Ionicons name={isLiked ? 'heart' : 'heart-outline'} size={10} color="#ffffff" />
                      <Text style={{ color: '#ffffff', fontSize: 10, fontFamily: FONTS.bold }}>
                        {likesTotal}
                      </Text>
                    </View>
                    <View style={styles.tilePill}>
                      <Ionicons name="chatbubble-outline" size={9.5} color="#ffffff" />
                      <Text style={{ color: '#ffffff', fontSize: 10, fontFamily: FONTS.bold }}>
                        {commentsTotal}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
        </>
        )}
      </ScrollView>

      <Modal
        visible={feedStartIndex !== null}
        animationType="slide"
        onRequestClose={() => setFeedStartIndex(null)}
      >
        <View style={{ flex: 1, backgroundColor: theme.canvas }}>
          <View
            style={[
              styles.header,
              {
                backgroundColor: theme.surface,
                borderBottomColor: theme.line,
                paddingTop: getModalTopInset(insets) + 8,
              },
            ]}
          >
            <CircleOutlineButton
              icon="arrow-back"
              onPress={() => setFeedStartIndex(null)}
              theme={theme}
              accessibilityLabel="Back to profile"
            />
            <Text style={[styles.headerName, { color: theme.ink }]} numberOfLines={1}>
              {`${displayUser.name}'s Posts`}
            </Text>
            <View style={{ width: 38 }} />
          </View>
          <FlatList
            ref={feedListRef}
            data={gridPosts}
            keyExtractor={(item, i) => `uprof-post-${item.id || i}`}
            initialScrollIndex={
              feedStartIndex != null
                ? Math.min(feedStartIndex, Math.max(0, gridPosts.length - 1))
                : 0
            }
            onScrollToIndexFailed={(info) => {
              setTimeout(() => {
                feedListRef.current?.scrollToIndex({
                  index: Math.min(info.index, Math.max(0, gridPosts.length - 1)),
                  animated: false,
                });
              }, 60);
            }}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            contentContainerStyle={{ padding: 12, gap: 14, paddingBottom: 40 }}
            showsVerticalScrollIndicator={false}
            renderItem={({ item, index }) => {
              const isLiked = Boolean(liked?.has?.(item.id));
              const commentsCount =
                (item.comments || 0) + (localCommentsByPost[item.id]?.length || 0);
              const isSaved = savedPosts.some(
                (p) => (p.url || p.meme) === (item.meme || item.meme_url)
              );
              const isVid = isVideoMedia(item.meme, item.media_type);
              const postAuthor =
                String(item.author_id || '').toLowerCase() === String(displayUser.id || '').toLowerCase()
                  ? displayUser
                  : contacts.find(
                      (c) => String(c.id).toLowerCase() === String(item.author_id || '').toLowerCase()
                    ) || {
                      id: item.author_id,
                      name: item.name,
                      handle: item.handle,
                      avatar_url: item.avatar_url || '',
                    };
              return (
                <PostCard
                  post={item}
                  author={postAuthor}
                  theme={theme}
                  apiUrl={apiUrl}
                  isLiked={isLiked}
                  likeCount={(item.likes || 0) + (isLiked ? 1 : 0)}
                  commentsCount={commentsCount}
                  isSaved={isSaved}
                  isFollowing={meta.isFollowing}
                  showFollow={Boolean(meta.canFollow && onToggleFollow)}
                  isVideoPlaying={
                    isVid &&
                    index === activeFeedIdx &&
                    feedStartIndex !== null &&
                    !commentsPost &&
                    !menuPost
                  }
                  onPressAuthor={() => setFeedStartIndex(null)}
                  onToggleFollow={() => onToggleFollow?.(postAuthor)}
                  onPressOptions={() => setMenuPost(item)}
                  onToggleLike={() => onToggleLike?.(item.id)}
                  onPressComment={() => setCommentsPost(item)}
                  onPressShare={() => {
                    setFeedStartIndex(null);
                    onRequestShare?.(item);
                  }}
                  onToggleSave={onToggleSavePost ? () => onToggleSavePost(item) : undefined}
                />
              );
            }}
          />
          <CommentsSheet
            item={
              commentsPost
                ? {
                    ...commentsPost,
                    key: String(commentsPost.id),
                    title: commentsPost.caption || 'Post',
                    author: commentsPost.name,
                  }
                : null
            }
            contacts={contacts}
            comments={[
              ...(commentsPost ? localCommentsByPost[commentsPost.id] || [] : []),
              ...(commentsPost?.sampleComments || []),
            ]}
            likedCommentIds={likedComments}
            theme={theme}
            apiUrl={apiUrl}
            onAddComment={(pItem, text, replyTo) => {
              onAddComment?.(commentsPost || pItem, {
                text,
                parentId: replyTo ? replyTo.parent_id || replyTo.id : null,
                replyToAuthor: replyTo ? replyTo.author : null,
              });
            }}
            onToggleCommentLike={(cid) => onToggleCommentLike?.(commentsPost, cid)}
            onClose={() => setCommentsPost(null)}
          />
          <PostOptionsSheet
            visible={Boolean(menuPost)}
            post={menuPost}
            theme={theme}
            apiUrl={apiUrl}
            entityType="post"
            onClose={() => setMenuPost(null)}
            onViewProfile={() => {
              setMenuPost(null);
              setFeedStartIndex(null);
            }}
            onReported={(pid) => {
              onReportPost?.(pid);
              setRemotePosts((prev) => prev.filter((p) => p.id !== pid));
              setMenuPost(null);
            }}
          />
        </View>
      </Modal>

      <Modal
        visible={Boolean(activePost)}
        transparent
        animationType="slide"
        onRequestClose={() => setActivePostId(null)}
      >
        {activePost && (
          <View style={{ flex: 1 }}>
            <PostDetailModal
              post={activePost}
              liked={liked}
              likedComments={likedComments}
              localCommentsByPost={localCommentsByPost}
              contacts={contacts}
              followingIds={followingIds}
              followerIds={followerIds}
              currentUserId={currentUserId}
              theme={theme}
              apiUrl={apiUrl}
              onClose={() => setActivePostId(null)}
              onToggleLike={onToggleLike}
              onToggleCommentLike={onToggleCommentLike}
              onToggleFollow={onToggleFollow}
              onAddComment={onAddComment}
              onUpdatePost={onUpdatePost}
              onDeletePost={
                onDeletePost
                  ? async (id) => {
                      const ok = await onDeletePost(id);
                      if (ok) {
                        setRemotePosts((prev) => prev.filter((p) => p.id !== id));
                        setActivePostId(null);
                      }
                      return ok;
                    }
                  : undefined
              }
              onRequestShare={onRequestShare}
              onOpenUserProfile={(target) => {
                setActivePostId(null);
                if (target?.id !== displayUser.id) {
                  onOpenUserProfile?.(target);
                }
              }}
            />
          </View>
        )}
      </Modal>
      <Modal
        visible={Boolean(connectionsTab)}
        transparent
        animationType="slide"
        onRequestClose={() => setConnectionsTab(null)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <Pressable
            style={{ flex: 1 }}
            onPress={() => setConnectionsTab(null)}
            accessibilityLabel="Close connections"
          />
          <View
            style={{
              backgroundColor: theme.surface,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingHorizontal: 16,
              paddingTop: 10,
              paddingBottom: 26,
              maxHeight: '65%',
              borderTopWidth: 1,
              borderColor: theme.line,
            }}
          >
            <View
              style={{
                width: 40,
                height: 4,
                borderRadius: 2,
                backgroundColor: theme.lineStrong,
                alignSelf: 'center',
                marginBottom: 12,
              }}
            />
            <Text style={{ color: theme.ink, fontSize: 16, fontFamily: FONTS.displayBold, marginBottom: 10 }}>
              {connectionsTab === 'mutuals'
                ? 'Mutual followers'
                : connectionsTab === 'following'
                  ? 'Following'
                  : 'Followers'}
            </Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {loadingConnections ? (
                <View style={styles.emptyBox}>
                  <ActivityIndicator size="small" color={theme.accent} />
                </View>
              ) : connectionsUsers.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={{ color: theme.muted, fontSize: 13.5, fontFamily: FONTS.medium }}>
                    {connectionsTab === 'mutuals'
                      ? 'No mutual followers yet.'
                      : connectionsTab === 'following'
                        ? 'Not following anyone yet.'
                        : 'No followers yet.'}
                  </Text>
                </View>
              ) : (
                connectionsUsers.map((person) => (
                  <Pressable
                    key={person.id}
                    onPress={() => {
                      setConnectionsTab(null);
                      onOpenUserProfile?.(person);
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingVertical: 10,
                      borderBottomWidth: 1,
                      borderBottomColor: theme.line,
                    }}
                  >
                    <Avatar person={person} size={40} theme={theme} apiUrl={apiUrl} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.ink, fontSize: 14, fontFamily: FONTS.bold }}>
                        {person.name}
                      </Text>
                      <Text style={{ color: theme.muted, fontSize: 12, fontFamily: FONTS.medium }}>
                        {person.handle}
                      </Text>
                    </View>
                  </Pressable>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </Animated.View>
  );
}

export function UserProfileModal({
  user,
  contacts,
  communities = [],
  feed,
  liked,
  likedComments,
  localCommentsByPost,
  followingIds,
  followerIds,
  currentUserId = CURRENT_USER_ID,
  theme,
  apiUrl,
  onClose,
  onToggleFollow,
  onMessageFriend,
  onToggleLike,
  onToggleCommentLike,
  onAddComment,
  onUpdatePost,
  onDeletePost,
  onReportPost,
  savedPosts = [],
  onToggleSavePost,
  onRequestShare,
  onOpenUserProfile,
}) {
  return (
    <Modal
      visible={Boolean(user)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      {user && (
        <UserProfileBody
          key={user.id || user.handle || user.name}
          user={user}
          contacts={contacts}
          communities={communities}
          feed={feed}
          liked={liked}
          likedComments={likedComments}
          localCommentsByPost={localCommentsByPost}
          followingIds={followingIds}
          followerIds={followerIds}
          currentUserId={currentUserId}
          theme={theme}
          apiUrl={apiUrl}
          onClose={onClose}
          onToggleFollow={onToggleFollow}
          onMessageFriend={onMessageFriend}
          onToggleLike={onToggleLike}
          onToggleCommentLike={onToggleCommentLike}
          onAddComment={onAddComment}
          onUpdatePost={onUpdatePost}
          onDeletePost={onDeletePost}
          onRequestShare={onRequestShare}
          onOpenUserProfile={onOpenUserProfile}
        />
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
  },
  headerName: {
    fontSize: 16,
    fontFamily: FONTS.displayBold,
  },
  scrollContent: {
    padding: 0,
    paddingBottom: 32,
    gap: 10,
  },
  heroCard: {
    borderRadius: 0,
    borderWidth: 0,
    overflow: 'hidden',
  },
  coverBanner: {
    height: 130,
    width: '100%',
    position: 'relative',
    padding: 0,
    backgroundColor: '#000000',
    overflow: 'hidden',
  },
  coverGlow: {
    position: 'absolute',
    right: -24,
    bottom: -36,
    width: 140,
    height: 140,
    borderRadius: 70,
    opacity: 0.32,
  },
  heroBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: -38,
    marginBottom: 10,
    gap: 10,
  },
  avatarCutout: {
    padding: 4,
    borderRadius: 999,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 42,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  bioName: {
    fontSize: 19,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.35,
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  bioText: {
    fontSize: 13.5,
    lineHeight: 19.5,
    fontFamily: FONTS.regular,
    marginTop: 6,
  },
  metaPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 8,
  },
  bentoStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148,163,184,0.18)',
  },
  bentoTile: {
    flexDirection: 'row',
    alignItems: 'baseline',
    paddingVertical: 2,
    gap: 5,
  },
  statVal: {
    fontSize: 15,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.2,
  },
  segmentedTabs: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    marginTop: 2,
  },
  segmentedTabBtn: {
    flex: 1,
    height: 40,
    borderBottomWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    paddingVertical: 30,
    alignItems: 'center',
  },
  emptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 3,
  },
  gridTile: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  gridImg: {
    width: '100%',
    height: '100%',
  },
  tilePillsRow: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tilePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(10, 11, 14, 0.78)',
  },
  detailOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
    elevation: 50,
  },
});
