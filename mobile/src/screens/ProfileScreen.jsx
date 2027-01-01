import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getModalTopInset } from '../utils/safeArea';
import { Avatar } from '../components/Avatar';
import { CircleOutlineButton } from '../components/BentoCards';
import { CommentsSheet } from '../components/CommentsSheet';
import { PostCard } from '../components/PostCard';
import { PostOptionsSheet } from '../components/PostOptionsSheet';
import { PostDetailModal } from '../components/PostDetailModal';
import { CreateCommunityModal } from './FriendsScreen';
import { getRelationshipMeta, mergePersonalPosts } from '../data/followUtils';
import { FONTS } from '../theme/fonts';
import {
  DEFAULT_API_URL,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';

export function ProfileScreen({
  profile,
  personalPosts = [],
  feed = [],
  liked,
  likedComments,
  localCommentsByPost = {},
  contacts = [],
  communities = [],
  currentUserId = 'kalpesh',
  followingIds,
  followerIds,
  theme,
  apiUrl = DEFAULT_API_URL,
  authToken = '',
  refreshing = false,
  onRefresh,
  onCommunityUpdated,
  onEditProfile,
  onOpenSettings,
  onToggleLike,
  onToggleCommentLike,
  savedPosts = [],
  onToggleSavePost,
  onToggleFollow,
  onOpenPost,
  onMessageFriend,
  onAddComment,
  onRequestShare,
  onShareMemeToContact,
  onExplore,
  onOpenCommunity,
  onOpenUserProfile,
  onReportPost,
}) {
  const insets = useSafeAreaInsets();
  const [profileSection, setProfileSection] = useState('Profile');
  const [profileTab, setProfileTab] = useState('Posts');
  const [activePostId, setActivePostId] = useState(null);
  const [feedStartIndex, setFeedStartIndex] = useState(null);
  const [activeFeedIdx, setActiveFeedIdx] = useState(0);
  const [commentsPost, setCommentsPost] = useState(null);
  const [menuPost, setMenuPost] = useState(null);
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
  const [connectionsModalTab, setConnectionsModalTab] = useState(null);
  const [failedBannerUri, setFailedBannerUri] = useState('');
  const [communityPosts, setCommunityPosts] = useState([]);
  const [editCommunityOpen, setEditCommunityOpen] = useState(false);
  const { width: screenWidth } = useWindowDimensions();

  const ownCommunities = useMemo(
    () =>
      (communities || []).filter(
        (c) =>
          String(c.host_id || '').toLowerCase() ===
          String(profile.user_id || currentUserId || '').toLowerCase()
      ),
    [communities, profile.user_id, currentUserId]
  );
  const primaryCommunity = ownCommunities[0] || null;

  useEffect(() => {
    if (profileSection !== 'Community' || !primaryCommunity?.id) return undefined;
    let active = true;
    fetch(`${apiUrl}/api/communities/${encodeURIComponent(primaryCommunity.id)}/posts`)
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
  }, [apiUrl, primaryCommunity?.id, profileSection]);

  const followingContacts = contacts.filter(
    (c) => getRelationshipMeta(c, followingIds, followerIds).isFollowing
  );
  const followerContacts = contacts.filter(
    (c) => getRelationshipMeta(c, followingIds, followerIds).followsViewer
  );

  const tileWidth = Math.floor((screenWidth - 6) / 3);
  const bannerColor = '#000000';
  const bannerUri = profile.banner_url
    ? resolveMediaUrl(profile.banner_url, apiUrl)
    : '';
  const showBannerImage = Boolean(bannerUri && failedBannerUri !== bannerUri);

  const ownPosts = useMemo(() => {
    const merged = mergePersonalPosts(personalPosts, feed, profile, currentUserId);
    return [...merged].sort((a, b) => {
      const aPinned = a?.pinned_at ? 1 : 0;
      const bPinned = b?.pinned_at ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      return 0;
    });
  }, [personalPosts, feed, profile, currentUserId]);

  const likedPosts = useMemo(() => {
    const seen = new Set();
    return [...ownPosts, ...feed].filter((item) => {
      if (!liked?.has(item.id) || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [ownPosts, feed, liked]);

  const taggedPosts = useMemo(() => {
    const handleLower = String(profile.handle || '').trim().toLowerCase();
    return feed.filter((item) => {
      if (!handleLower) return false;
      return String(item.caption || '').toLowerCase().includes(handleLower);
    });
  }, [feed, profile.handle]);

  const gridPosts =
    profileTab === 'Liked'
      ? likedPosts
      : profileTab === 'Tagged'
      ? taggedPosts
      : ownPosts;

  const activePost = useMemo(() => {
    if (activePostId == null) return null;
    return (
      ownPosts.find((p) => p.id === activePostId) ||
      feed.find((p) => p.id === activePostId) ||
      null
    );
  }, [activePostId, ownPosts, feed]);

  const handleNativeShare = () => {
    Share.share({
      message: `Check out ${profile.name} (${profile.handle}) on OnChatt: https://${profile.link}`,
    }).catch(() => {});
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.canvas }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: theme.canvas },
        ]}
      >
        <View style={styles.headerHandleRow}>
          <Text style={[styles.handleTitle, { color: theme.ink }]}>{profile.handle}</Text>
          <View style={[styles.vibeDot, { backgroundColor: theme.green }]} />
        </View>

        <View style={styles.headerActions}>
          <Pressable
            onPress={onOpenSettings}
            style={[
              styles.iconBtn,
              { backgroundColor: theme.surface, borderColor: theme.line, borderWidth: 1 },
            ]}
            accessibilityLabel="Open settings"
          >
            <Ionicons name="settings-outline" size={19} color={theme.ink} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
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
      >
        {ownCommunities.length > 0 && (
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

        {profileSection === 'Community' && primaryCommunity ? (
          <View style={{ paddingBottom: 24 }}>
            <View style={styles.heroCard}>
              <View
                style={[
                  styles.coverBanner,
                  { backgroundColor: theme.mode === 'dark' ? '#000000' : theme.surface2 },
                ]}
              >
                {Boolean(primaryCommunity.banner_url) && (
                  <Image
                    key={resolveMediaUrl(primaryCommunity.banner_url, apiUrl)}
                    source={{ uri: resolveMediaUrl(primaryCommunity.banner_url, apiUrl) }}
                    style={{ width: '100%', height: 130 }}
                    resizeMode="cover"
                  />
                )}
              </View>
              <View style={[styles.heroBody, { paddingTop: 14 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.bioName, { color: theme.ink }]} numberOfLines={2}>
                      {primaryCommunity.name}
                    </Text>
                  </View>
                  {onOpenCommunity && (
                    <View style={[styles.ctaRow, { paddingBottom: 0 }]}>
                      <Pressable
                        onPress={() => setEditCommunityOpen(true)}
                        style={[
                          styles.iconActionBtn,
                          { backgroundColor: theme.surface2, borderColor: theme.line },
                        ]}
                        accessibilityLabel="Edit community"
                      >
                        <Ionicons name="create-outline" size={18} color={theme.ink} />
                      </Pressable>
                      <Pressable
                        onPress={onOpenCommunity}
                        style={[
                          styles.linkChip,
                          { backgroundColor: theme.accent, borderColor: theme.accent, marginTop: 0 },
                        ]}
                      >
                        <Text style={{ color: '#fff', fontSize: 12.5, fontFamily: FONTS.bold }}>
                          Open Hub
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {Boolean(primaryCommunity.category) && (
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
                        {primaryCommunity.category}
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
                      name={primaryCommunity.privacy === 'private' ? 'lock-closed-outline' : 'earth-outline'}
                      size={12}
                      color={theme.inkSecondary}
                    />
                    <Text style={{ color: theme.inkSecondary, fontSize: 11.5, fontFamily: FONTS.semibold }}>
                      {primaryCommunity.privacy === 'private' ? 'Private' : 'Open'}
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
                      {primaryCommunity.allow_member_posts === false ? 'Owner posts only' : 'Members can post'}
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
                      {primaryCommunity.allow_comments === false ? 'Comments off' : 'Comments on'}
                    </Text>
                  </View>
                </View>

                {Boolean(primaryCommunity.description) && (
                  <Text style={[styles.bioText, { color: theme.inkSecondary, marginTop: 10 }]}>
                    {primaryCommunity.description}
                  </Text>
                )}

                <View style={styles.bentoStats}>
                  <View style={styles.bentoTile}>
                    <Text style={[styles.statVal, { color: theme.ink }]}>
                      {String(primaryCommunity.posts_count ?? communityPosts.length ?? 0)}
                    </Text>
                    <Text style={{ fontSize: 11.5, fontFamily: FONTS.medium, color: theme.muted }}>
                      Posts
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={[styles.statVal, { color: theme.ink }]}>
                      {String(primaryCommunity.members_count ?? 0)}
                    </Text>
                    <Text style={{ fontSize: 11.5, fontFamily: FONTS.medium, color: theme.muted }}>
                      Members
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            <View style={{ paddingHorizontal: 14, marginTop: 4 }}>
              {communityPosts.length === 0 ? (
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
                      <Pressable
                        key={String(cp.id)}
                        onPress={onOpenCommunity}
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
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          </View>
        ) : (
        <>
        {/* Hero Header (edge-to-edge, no box) */}
        <View style={styles.heroCard}>
          <View style={[styles.coverBanner, { backgroundColor: bannerColor }]}>
            {showBannerImage && (
              <Image
                key={bannerUri}
                source={{ uri: bannerUri }}
                style={{ width: '100%', height: 130 }}
                resizeMode="cover"
                onError={() => setFailedBannerUri(bannerUri)}
              />
            )}
          </View>

          <View style={styles.heroBody}>
            <View style={styles.heroTopRow}>
              <View style={[styles.avatarCutout, { backgroundColor: theme.canvas }]}>
                <Avatar
                  person={{
                    avatar: profile.avatar,
                    avatar_url: profile.avatar_url,
                    color: profile.color,
                  }}
                  size={82}
                  online
                  theme={theme}
                  apiUrl={apiUrl}
                />
              </View>

              <View style={styles.ctaRow}>
                <Pressable
                  onPress={onEditProfile}
                  style={[
                    styles.iconActionBtn,
                    { backgroundColor: theme.surface2, borderColor: theme.line },
                  ]}
                  accessibilityLabel="Edit profile"
                >
                  <Ionicons name="create-outline" size={18} color={theme.ink} />
                </Pressable>
                <Pressable
                  onPress={handleNativeShare}
                  style={[
                    styles.iconActionBtn,
                    { backgroundColor: theme.surface2, borderColor: theme.line },
                  ]}
                  accessibilityLabel="Share profile"
                >
                  <Ionicons name="share-outline" size={18} color={theme.ink} />
                </Pressable>
              </View>
            </View>

            <View style={styles.nameRow}>
              <Text style={[styles.bioName, { color: theme.ink }]}>{profile.name}</Text>
              {profile.verified !== false && (
                <Ionicons name="checkmark-circle" size={17} color={theme.accent} />
              )}
              {Boolean(profile.role) && String(profile.role).toLowerCase() !== 'member' && (
                <View
                  style={[
                    styles.handleBadge,
                    { backgroundColor: theme.surface2, borderColor: theme.line },
                  ]}
                >
                  <Text style={{ color: theme.inkSecondary, fontSize: 11, fontFamily: FONTS.bold }}>
                    {profile.role}
                  </Text>
                </View>
              )}
            </View>

            <Text style={[styles.bioText, { color: theme.inkSecondary }]}>
              {profile.bio}
            </Text>

            {ownCommunities.length > 0 && onOpenCommunity && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                <Pressable
                  onPress={onOpenCommunity}
                  style={[
                    styles.linkChip,
                    { backgroundColor: theme.surface2, borderColor: theme.line, marginTop: 0 },
                  ]}
                >
                  <Ionicons name="people" size={13} color={theme.accentInk} />
                  <Text style={{ color: theme.accentInk, fontSize: 12, fontFamily: FONTS.bold }}>
                    {ownCommunities[0].name}
                  </Text>
                </Pressable>
              </View>
            )}

            <View style={styles.bentoStats}>
              {[
                {
                  key: 'Posts',
                  val: String(ownPosts.length),
                  label: 'Posts',
                  onPress: () => setProfileTab('Posts'),
                },
                {
                  key: 'Following',
                  val: String(followingContacts.length),
                  label: 'Following',
                  onPress: () => setConnectionsModalTab('following'),
                },
                {
                  key: 'Followers',
                  val: String(followerContacts.length),
                  label: 'Followers',
                  onPress: () => setConnectionsModalTab('followers'),
                },
              ].map((stat) => (
                <Pressable
                  key={stat.key}
                  onPress={stat.onPress}
                  style={styles.bentoTile}
                >
                  <Text style={[styles.statVal, { color: theme.ink }]}>{stat.val}</Text>
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontFamily: FONTS.medium,
                      color: theme.muted,
                    }}
                  >
                    {stat.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>

        {/* Clean Underline Content Tabs */}
        <View
          style={[
            styles.segmentedTabs,
            { borderBottomColor: theme.line },
          ]}
        >
          {[
            { key: 'Posts', label: 'Posts' },
            { key: 'Liked', label: 'Liked' },
            { key: 'Tagged', label: 'Tagged' },
          ].map((tab) => {
            const active = profileTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setProfileTab(tab.key)}
                style={[
                  styles.segmentedTabBtn,
                  {
                    borderBottomColor: active ? theme.accent : 'transparent',
                  },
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

        {/* Media Vault Grid */}
        {gridPosts.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: theme.surface, borderColor: theme.line },
            ]}
          >
            <Ionicons name="happy-outline" size={30} color={theme.muted} />
            <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.displayBold }}>
              {profileTab === 'Liked'
                ? 'No liked posts yet'
                : profileTab === 'Tagged'
                ? 'No tagged posts yet'
                : 'No posts yet'}
            </Text>
            <Text style={{ color: theme.muted, fontSize: 13, textAlign: 'center', fontFamily: FONTS.regular }}>
              {profileTab === 'Liked'
                ? 'Double-tap or like posts in Explore to see them here.'
                : profileTab === 'Tagged'
                ? `Posts mentioning ${profile.handle} will appear here.`
                : 'Drop a photo or video meme in Explore to showcase it here.'}
            </Text>
            {onExplore && (
              <Pressable
                onPress={onExplore}
                style={[styles.emptyCta, { backgroundColor: theme.accent }]}
              >
                <Ionicons name="compass-outline" size={16} color="#ffffff" />
                <Text style={{ color: '#ffffff', fontSize: 12.5, fontFamily: FONTS.bold }}>
                  Browse Explore
                </Text>
              </Pressable>
            )}
          </View>
        ) : (
          <View style={styles.grid}>
            {gridPosts.map((item, idx) => {
              const videoTile = isVideoMedia(item.meme, item.media_type);
              const likesTotal = (item.likes || 0) + (liked?.has(item.id) ? 1 : 0);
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
                  {Boolean(item.pinned_at) && (
                    <View
                      style={{
                        position: 'absolute',
                        top: 7,
                        right: 7,
                      }}
                    >
                      <Ionicons
                        name="pin"
                        size={20}
                        color="#ffffff"
                        style={{
                          textShadowColor: 'rgba(0,0,0,0.65)',
                          textShadowOffset: { width: 0, height: 1 },
                          textShadowRadius: 4,
                        }}
                      />
                    </View>
                  )}
                  <View style={styles.tilePillsRow}>
                    <View style={styles.tileLikePill}>
                      <Ionicons name="happy-outline" size={10} color="#ffffff" />
                      <Text style={{ color: '#ffffff', fontSize: 10, fontFamily: FONTS.bold }}>
                        {likesTotal}
                      </Text>
                    </View>
                    <View style={styles.tileLikePill}>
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
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 14,
              paddingTop: getModalTopInset(insets) + 8,
              paddingBottom: 10,
              backgroundColor: theme.surface,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: theme.line,
            }}
          >
            <CircleOutlineButton
              icon="arrow-back"
              onPress={() => setFeedStartIndex(null)}
              theme={theme}
              accessibilityLabel="Back to profile"
            />
            <Text style={{ color: theme.ink, fontSize: 16, fontFamily: FONTS.displayBold }}>
              {profileTab === 'Liked' ? 'Liked Posts' : profileTab === 'Tagged' ? 'Tagged Posts' : 'Posts'}
            </Text>
            <View style={{ width: 38 }} />
          </View>
          <FlatList
            ref={feedListRef}
            data={gridPosts}
            keyExtractor={(item, i) => `myprof-post-${item.id || i}`}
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
              const isOwn =
                String(item.author_id || '').toLowerCase() === String(currentUserId || '').toLowerCase();
              const postAuthor = isOwn
                ? {
                    id: currentUserId,
                    name: profile.name,
                    handle: profile.handle,
                    avatar_url: profile.avatar_url || '',
                    color: profile.color || '#1D9BF0',
                    verified: Boolean(profile.verified),
                  }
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
                  showFollow={false}
                  isVideoPlaying={
                    isVid &&
                    index === activeFeedIdx &&
                    feedStartIndex !== null &&
                    !commentsPost &&
                    !menuPost
                  }
                  onPressAuthor={() => {
                    if (!isOwn) {
                      setFeedStartIndex(null);
                      onOpenUserProfile?.(postAuthor);
                    }
                  }}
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
            isOwner={Boolean(
              menuPost &&
                String(menuPost.author_id || '').toLowerCase() ===
                  String(currentUserId || '').toLowerCase()
            )}
            onClose={() => setMenuPost(null)}
            onViewProfile={() => {
              const target = menuPost;
              setMenuPost(null);
              if (target && String(target.author_id || '').toLowerCase() !== String(currentUserId || '').toLowerCase()) {
                setFeedStartIndex(null);
                onOpenUserProfile?.(target);
              }
            }}
            onReported={(pid) => {
              onReportPost?.(pid);
              setMenuPost(null);
            }}
            extraOwnerActions={
              menuPost && String(menuPost.author_id || '').toLowerCase() === String(currentUserId || '').toLowerCase() && onOpenPost ? (
                <Pressable
                  onPress={() => {
                    const target = menuPost;
                    setMenuPost(null);
                    setFeedStartIndex(null);
                    onOpenPost(target);
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 4 }}
                >
                  <Ionicons name="create-outline" size={21} color={theme.ink} />
                  <Text style={{ fontSize: 15, fontFamily: FONTS.semibold, color: theme.ink }}>
                    Manage post (Edit / Pin / Archive)
                  </Text>
                </Pressable>
              ) : null
            }
          />
        </View>
      </Modal>

      {!onOpenPost && (
        <PostDetailModal
          post={activePost}
          liked={liked}
          likedComments={likedComments}
          localCommentsByPost={localCommentsByPost}
          contacts={contacts}
          followingIds={followingIds}
          followerIds={followerIds}
          profileName={profile.name}
          theme={theme}
          apiUrl={apiUrl}
          onClose={() => setActivePostId(null)}
          onToggleLike={onToggleLike}
          onToggleCommentLike={onToggleCommentLike}
          onToggleFollow={onToggleFollow}
          onAddComment={onAddComment}
          onRequestShare={onRequestShare}
          onShareMemeToContact={onShareMemeToContact}
          onOpenUserProfile={onOpenUserProfile}
        />
      )}

      {/* Interactive Connections Modal (Following / Followers) */}
      <Modal
        visible={Boolean(connectionsModalTab)}
        transparent
        animationType="slide"
        onRequestClose={() => setConnectionsModalTab(null)}
      >
        <View style={[styles.connectionsOverlay, { backgroundColor: theme.overlay }]}>
          <View
            style={[
              styles.connectionsCard,
              { backgroundColor: theme.surface, borderColor: theme.line },
            ]}
          >
            <View style={[styles.connectionsHeader, { borderBottomColor: theme.line }]}>
              <CircleOutlineButton
                icon="close"
                onPress={() => setConnectionsModalTab(null)}
                theme={theme}
                accessibilityLabel="Close"
              />
              <Text style={[styles.connectionsTitle, { color: theme.ink }]}>
                {profile.handle}
              </Text>
              <View style={{ width: 40 }} />
            </View>

            <View style={[styles.connectionsTabsRow, { borderBottomColor: theme.line }]}>
              {[
                ['following', `Following (${followingContacts.length})`],
                ['followers', `Followers (${followerContacts.length})`],
              ].map(([key, label]) => {
                const active = connectionsModalTab === key;
                return (
                  <Pressable
                    key={key}
                    onPress={() => setConnectionsModalTab(key)}
                    style={[
                      styles.connectionsTabBtn,
                      {
                        borderBottomColor: active ? theme.accent : 'transparent',
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 13,
                        fontFamily: FONTS.bold,
                        color: active ? theme.accentInk : theme.muted,
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <ScrollView
              contentContainerStyle={styles.connectionsList}
              showsVerticalScrollIndicator={false}
            >
              {(connectionsModalTab === 'following'
                ? followingContacts
                : followerContacts
              ).length === 0 ? (
                <View style={styles.connectionsEmpty}>
                  <Ionicons name="people-outline" size={28} color={theme.muted} />
                  <Text
                    style={{
                      color: theme.muted,
                      fontSize: 13,
                      fontFamily: FONTS.medium,
                    }}
                  >
                    {connectionsModalTab === 'following'
                      ? 'Not following anyone yet.'
                      : 'No followers yet.'}
                  </Text>
                </View>
              ) : (
                (connectionsModalTab === 'following'
                  ? followingContacts
                  : followerContacts
                ).map((person) => {
                  const meta = getRelationshipMeta(person, followingIds, followerIds);
                  const isOnline =
                    person.status === 'Online' || person.status === 'Typing...';

                  return (
                    <View
                      key={person.id}
                      style={[
                        styles.connectionRow,
                        { backgroundColor: theme.surface2, borderColor: theme.line },
                      ]}
                    >
                      <Pressable
                        onPress={() => {
                          setConnectionsModalTab(null);
                          onOpenUserProfile?.(person);
                        }}
                        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                      >
                        <Avatar
                          person={person}
                          size={40}
                          online={isOnline}
                          theme={theme}
                        />
                        <View style={{ flex: 1 }}>
                          <View style={styles.connectionNameLine}>
                            <Text
                              style={[styles.connectionName, { color: theme.ink }]}
                              numberOfLines={1}
                            >
                              {person.name}
                            </Text>
                            {meta.isMutual ? (
                              <View
                                style={[
                                  styles.connectionBadge,
                                  {
                                    backgroundColor: theme.accentSoft,
                                    borderColor: theme.accentBorder,
                                  },
                                ]}
                              >
                                <Text
                                  style={{
                                    color: theme.accentInk,
                                    fontSize: 10,
                                    fontFamily: FONTS.bold,
                                  }}
                                >
                                  Mutuals
                                </Text>
                              </View>
                            ) : meta.followsViewer ? (
                              <View
                                style={[
                                  styles.connectionBadge,
                                  {
                                    backgroundColor: theme.surface,
                                    borderColor: theme.line,
                                  },
                                ]}
                              >
                                <Text
                                  style={{
                                    color: theme.inkSecondary,
                                    fontSize: 10,
                                    fontFamily: FONTS.bold,
                                  }}
                                >
                                  Follows you
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text
                            style={{
                              color: theme.muted,
                              fontSize: 11.5,
                              fontFamily: FONTS.regular,
                            }}
                            numberOfLines={1}
                          >
                            {`${person.handle} · ${meta.followersCount} followers`}
                          </Text>
                        </View>
                      </Pressable>

                      <Pressable
                        onPress={() => onToggleFollow?.(person)}
                        style={[
                          styles.connectionFollowBtn,
                          {
                            backgroundColor: meta.isFollowing
                              ? theme.surface
                              : theme.accent,
                            borderColor: meta.isFollowing
                              ? theme.lineStrong
                              : theme.accent,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: meta.isFollowing ? theme.ink : '#ffffff',
                            fontSize: 11.5,
                            fontFamily: FONTS.bold,
                          }}
                        >
                          {meta.label}
                        </Text>
                      </Pressable>

                      {onMessageFriend && (
                        <Pressable
                          onPress={() => {
                            setConnectionsModalTab(null);
                            onMessageFriend(person);
                          }}
                          style={[
                            styles.connectionMsgIconBtn,
                            { backgroundColor: theme.surface, borderColor: theme.line },
                          ]}
                          accessibilityLabel={`Message ${person.name}`}
                        >
                          <Ionicons
                            name="chatbubble-outline"
                            size={15}
                            color={theme.accentInk}
                          />
                        </Pressable>
                      )}
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
      <CreateCommunityModal
        key={primaryCommunity?.id || 'edit-community'}
        visible={editCommunityOpen}
        initialCommunity={primaryCommunity}
        theme={theme}
        apiUrl={apiUrl}
        authToken={authToken}
        onClose={() => setEditCommunityOpen(false)}
        onCreate={async (form) => {
          if (!primaryCommunity?.id) return null;
          const payload = {
            name: form.name,
            category: form.category,
            description: form.description,
            banner_url: form.bannerUrl,
            privacy: form.privacy,
            allow_member_posts: form.allowMemberPosts,
            allow_comments: form.allowComments,
          };
          try {
            const res = await fetch(
              `${apiUrl}/api/communities/${encodeURIComponent(primaryCommunity.id)}/settings`,
              {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
                },
                body: JSON.stringify(payload),
              }
            );
            if (res.ok) {
              const updated = {
                id: primaryCommunity.id,
                ...payload,
                color: form.bannerColor || primaryCommunity.color,
              };
              onCommunityUpdated?.(updated);
              return updated;
            }
          } catch {
            // Silent
          }
          return null;
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerHandleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  handleTitle: {
    fontSize: 20,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.4,
  },
  vibeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 0,
    gap: 10,
    paddingBottom: 104,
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
  moodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 17, 26, 0.42)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  heroBody: {
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: -42,
    marginBottom: 10,
  },
  avatarCutout: {
    padding: 4,
    borderRadius: 999,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 2,
  },
  iconActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  secondaryBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  bioName: {
    fontSize: 20,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.4,
  },
  handleBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  bioText: {
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    lineHeight: 19,
    letterSpacing: -0.1,
    marginTop: 5,
  },
  linkChip: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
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
  highlightsCard: {
    borderRadius: 16,
    borderWidth: 1,
  },
  highlightsInner: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 14,
  },
  highlightItem: {
    alignItems: 'center',
    gap: 5,
    width: 58,
  },
  highlightCircle: {
    width: 50,
    height: 50,
    borderRadius: 15,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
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
  tileLikePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 17, 26, 0.74)',
  },
  emptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyCta: {
    marginTop: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  connectionsOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  connectionsCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    maxHeight: '78%',
    paddingBottom: 14,
  },
  connectionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  connectionsTitle: {
    fontSize: 15,
    fontFamily: FONTS.displayBold,
  },
  connectionsTabsRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  connectionsTabBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 2,
  },
  connectionsList: {
    padding: 14,
    gap: 10,
  },
  connectionsEmpty: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 8,
  },
  connectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 13,
    borderWidth: 1,
  },
  connectionNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  connectionName: {
    fontSize: 13.5,
    fontFamily: FONTS.bold,
  },
  connectionBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  connectionFollowBtn: {
    paddingHorizontal: 11,
    height: 31,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectionMsgIconBtn: {
    width: 31,
    height: 31,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
