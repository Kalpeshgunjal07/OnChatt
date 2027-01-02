import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFonts } from 'expo-font';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { getModalTopInset } from './src/utils/safeArea';
import { Ionicons } from '@expo/vector-icons';

import { darkTheme, lightTheme } from './src/theme/themes';
import {
  decryptMessageText,
  encryptMessageText,
  getOrCreateKeyPair,
} from './src/data/e2ee';
import { FONTS } from './src/theme/fonts';
import {
  DEFAULT_API_URL,
  isVideoMedia,
  normalizeApiUrl,
  toWsUrl,
} from './src/data/seedData';
import { getChatConnectionMeta, mergePersonalPosts, resolveProfileTarget } from './src/data/followUtils';
import { useSwipeBack } from './src/hooks/useSwipeBack';
import { ToastBanner } from './src/components/ToastBanner';
import { CircleOutlineButton } from './src/components/BentoCards';
import { PostDetailModal } from './src/components/PostDetailModal';
import { ArchiveSheet } from './src/components/ArchiveSheet';
import { ShareMemeSheet } from './src/components/ShareMemeSheet';
import { StoryViewerModal } from './src/components/StoryModals';
import { InstagramStoryCreator } from './src/components/InstagramStoryCreator';
import { UserProfileModal } from './src/components/UserProfileModal';
import {
  AuthModal,
  ContactDetailsModal,
  EditProfileModal,
  LightboxModal,
  NewChatModal,
  SettingsModal,
} from './src/components/Modals';
import { ChatsListScreen } from './src/screens/ChatsListScreen';
import { ChatRoomScreen } from './src/screens/ChatRoomScreen';
import { ExploreScreen } from './src/screens/ExploreScreen';
import { DiscoverGridScreen } from './src/screens/DiscoverGridScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { CommunityScreen } from './src/screens/FriendsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { AuthScreen } from './src/components/AuthScreen';

const PAGER_ORDER = ['AddStory', 'Chats', 'Explore', 'Notifications', 'Community', 'Profile'];

const STORAGE_KEYS = {
  DARK: 'onchatt_mobile_dark_mode',
  DENSITY: 'onchatt_mobile_density',
  API_URL: 'onchatt_mobile_api_url',
  MUTED: 'onchatt_mobile_muted_ids',
  FOLLOWING: 'onchatt_mobile_following_ids',
  PROFILE_COLOR: 'onchatt_mobile_profile_color',
  PROFILE_AVATAR_URL: 'onchatt_mobile_profile_avatar_url',
  PROFILE_BANNER_URL: 'onchatt_mobile_profile_banner_url',
  AUTH_TOKEN: 'onchatt_mobile_auth_token',
  AUTH_USER: 'onchatt_mobile_auth_user',
  CACHE_USERS: 'onchatt_cache_users_v1',
  CACHE_FEED: 'onchatt_cache_feed_v1',
  CACHE_STORIES: 'onchatt_cache_stories_v1',
  CACHE_COMMUNITIES: 'onchatt_cache_communities_v1',
  CACHE_PREVIEWS: 'onchatt_cache_previews_v1',
  CACHE_PROFILE: 'onchatt_cache_profile_v1',
  CACHE_PERSONAL_POSTS: 'onchatt_cache_personal_posts_v1',
};

function normalizeContacts(users) {
  return users.map((u) => {
    const id = u.id || u.name.toLowerCase();
    return {
      ...u,
      id,
      bio: u.bio || '',
      followers_count: Number(u.followers_count ?? 0),
      following_count: Number(u.following_count ?? 0),
      role: u.role || 'Member',
      verified: Boolean(u.verified),
      specialty: u.specialty || '',
      is_following: Boolean(u.is_following),
      follows_viewer: Boolean(u.follows_viewer),
    };
  });
}

function isInlineBase64(val) {
  return typeof val === 'string' && val.startsWith('data:');
}

function sanitizePostsForCache(posts) {
  if (!Array.isArray(posts)) return [];
  return posts.slice(0, 25).map((p) => ({
    ...p,
    meme: isInlineBase64(p.meme) ? '' : p.meme,
    avatar_url: isInlineBase64(p.avatar_url) ? '' : p.avatar_url,
    media_items: Array.isArray(p.media_items)
      ? p.media_items.map((m) => ({
          ...m,
          url: isInlineBase64(m.url) ? '' : m.url,
          thumb_url: isInlineBase64(m.thumb_url) ? '' : m.thumb_url,
        }))
      : [],
  }));
}

function safeCacheWrite(key, value) {
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length < 400_000) {
      AsyncStorage.setItem(key, serialized).catch(() => {});
    }
  } catch {
    // ignore serialization errors
  }
}

function normalizeFeedPost(post, currentUserId) {
  const items =
    Array.isArray(post.media_items) && post.media_items.length > 0
      ? post.media_items
      : post.meme
        ? [
            {
              url: post.meme,
              media_type:
                post.media_type || (isVideoMedia(post.meme) ? 'video' : 'image'),
              thumb_url: null,
              position: 0,
            },
          ]
        : [];
  const first = items[0] || {};
  return {
    ...post,
    author_id: post.author_id || currentUserId,
    meme: post.meme || first.url || '',
    media_type:
      post.media_type ||
      first.media_type ||
      (isVideoMedia(first.url) ? 'video' : 'image'),
    media_items: items.map((item, index) => ({
      ...item,
      position: item.position ?? index,
    })),
    isBackend: true,
    sampleComments: Array.isArray(post.sampleComments) ? post.sampleComments : [],
    hide_like_count: Boolean(post.hide_like_count),
    comments_disabled: Boolean(post.comments_disabled),
    is_edited: Boolean(post.edited_at),
  };
}

function OnChattMobileApp() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  const [activeTab, setActiveTab] = useState('Chats');
  const [currentUserId, setCurrentUserId] = useState('kalpesh');
  const [authToken, setAuthToken] = useState('');
  const [savedPosts, setSavedPosts] = useState([]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem('onchatt_saved_posts_v1')
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSavedPosts(parsed);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [authVisible, setAuthVisible] = useState(false);
  const [authHydrated, setAuthHydrated] = useState(false);
  const [contacts, setContacts] = useState([]);
  const [activeContactId, setActiveContactId] = useState('');
  const [inChatRoom, setInChatRoom] = useState(false);

  const [conversationsMap, setConversationsMap] = useState({});
  const [draft, setDraft] = useState('');
  const [memePool, setMemePool] = useState([]);
  const [feed, setFeed] = useState([]);
  const [personalFeed, setPersonalFeed] = useState([]);
  const [loadingMoreFeed, setLoadingMoreFeed] = useState(false);
  const [refreshingFeed, setRefreshingFeed] = useState(false);
  const [refreshingChats, setRefreshingChats] = useState(false);
  const [refreshingCommunity, setRefreshingCommunity] = useState(false);
  const [refreshingProfile, setRefreshingProfile] = useState(false);
  const [refreshingNotifs, setRefreshingNotifs] = useState(false);
  const [liked, setLiked] = useState(() => new Set());
  const [likedComments, setLikedComments] = useState(() => new Set());
  const [localCommentsByPost, setLocalCommentsByPost] = useState({});
  const [notifications, setNotifications] = useState([]);

  const [communities, setCommunities] = useState([]);
  const [communityPostsById, setCommunityPostsById] = useState({});
  const [likedCommunityPosts, setLikedCommunityPosts] = useState(() => new Set());
  const [stories, setStories] = useState([]);

  const [profile, setProfile] = useState({
    name: '',
    handle: '',
    bio: '',
    link: '',
    avatar: 'U',
    avatar_url: '',
    banner_url: '',
    role: 'Member',
    verified: false,
    color: '#1D9BF0',
  });

  const [darkMode, setDarkMode] = useState(false);
  const [compactDensity, setCompactDensity] = useState(false);
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);

  const [backendOnline, setBackendOnline] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [detailsVisible, setDetailsVisible] = useState(false);
  const [mutedIds, setMutedIds] = useState(() => new Set());
  const [followingIds, setFollowingIds] = useState(() => new Set());
  const [followerIds, setFollowerIds] = useState(() => new Set());

  const [editProfileVisible, setEditProfileVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [newChatVisible, setNewChatVisible] = useState(false);
  const [notificationsModalOpen, setNotificationsModalOpen] = useState(false);
  const activitySwipeBack = useSwipeBack(
    () => setNotificationsModalOpen(false),
    notificationsModalOpen
  );
  const [lightboxItem, setLightboxItem] = useState(null);
  const [openedPost, setOpenedPost] = useState(null);
  const [archiveVisible, setArchiveVisible] = useState(false);
  const [archiveItems, setArchiveItems] = useState([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [shareSheetItem, setShareSheetItem] = useState(null);
  const { width: screenWidth } = useWindowDimensions();
  const tabPagerRef = useRef(null);
  const didInitPagerRef = useRef(false);
  const lastWidthRef = useRef(screenWidth);
  const programmaticTargetIdxRef = useRef(null);
  const [currentPagerPage, setCurrentPagerPage] = useState('Chats');
  const [pagerScrollLocked, setPagerScrollLocked] = useState(false);
  const [creatorInitialMode, setCreatorInitialMode] = useState('STORY');
  const [creatorModeTick, setCreatorModeTick] = useState(0);
  const [cameraTargetCommunityId, setCameraTargetCommunityId] = useState(null);
  const [storyViewerState, setStoryViewerState] = useState(null);
  const [viewedUser, setViewedUser] = useState(null);

  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const [msgAlert, setMsgAlert] = useState(null);
  const msgAlertTimerRef = useRef(null);
  const [typingByPeer, setTypingByPeer] = useState({});
  const typingTimersRef = useRef({});
  const wsRef = useRef(null);
  const [e2eeKeyPair, setE2eeKeyPair] = useState(null);
  const e2eeKeyPairRef = useRef(null);
  const contactsRef = useRef(contacts);
  const conversationsMapRef = useRef(conversationsMap);
  const inChatRoomRef = useRef(inChatRoom);
  const activeContactIdRef = useRef(activeContactId);
  const likedRef = useRef(liked);
  const feedHasMoreRef = useRef(true);
  const loadingMoreFeedRef = useRef(false);
  const feedLengthRef = useRef(0);

  useEffect(() => {
    feedLengthRef.current = feed.length;
  }, [feed.length]);

  useEffect(() => {
    likedRef.current = liked;
  }, [liked]);

  useEffect(() => {
    e2eeKeyPairRef.current = e2eeKeyPair;
  }, [e2eeKeyPair]);

  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);

  useEffect(() => {
    conversationsMapRef.current = conversationsMap;
  }, [conversationsMap]);

  useEffect(() => {
    inChatRoomRef.current = inChatRoom;
    activeContactIdRef.current = activeContactId;
  }, [inChatRoom, activeContactId]);

  useEffect(() => {
    if (!authHydrated || !currentUserId) return undefined;
    let active = true;
    getOrCreateKeyPair(currentUserId).then((kp) => {
      if (!active || !kp) return;
      setE2eeKeyPair(kp);
      if (apiUrl && authToken) {
        fetch(`${apiUrl}/api/users/${encodeURIComponent(currentUserId)}/public-key`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ public_key: kp.publicKey }),
        }).catch(() => {});
      }
    });
    return () => {
      active = false;
    };
  }, [apiUrl, authHydrated, authToken, currentUserId]);

  // Retry decrypting any messages that arrived before the keypair or peer public_key loaded
  useEffect(() => {
    const mySecret = e2eeKeyPair?.secretKey;
    if (!mySecret || contacts.length === 0) return undefined;
    const timer = setTimeout(() => {
      setConversationsMap((prev) => {
        let changed = false;
        const next = { ...prev };
        Object.entries(prev).forEach(([peerId, list]) => {
          if (!Array.isArray(list) || list.length === 0) return;
          const isSelf =
            String(peerId).toLowerCase() === String(currentUserId || '').toLowerCase();
          if (isSelf) return;
          const hasPending = list.some(
            (m) => typeof m?.text === 'string' && m.text.startsWith('e2ee:v1:')
          );
          if (!hasPending) return;
          const peer = contacts.find(
            (c) => String(c.id).toLowerCase() === String(peerId).toLowerCase()
          );
          if (!peer?.public_key) return;
          const updatedList = list.map((m) => {
            if (typeof m?.text !== 'string' || !m.text.startsWith('e2ee:v1:')) return m;
            const decrypted = decryptMessageText(m.text, peer.public_key, mySecret);
            if (decrypted !== m.text) {
              changed = true;
              return { ...m, text: decrypted };
            }
            return m;
          });
          next[peerId] = updatedList;
        });
        return changed ? next : prev;
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [contacts, currentUserId, e2eeKeyPair]);

  const theme = darkMode ? darkTheme : lightTheme;

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3000);
  }, []);

  const showMessageAlert = useCallback((peer, previewText) => {
    if (!peer?.id) return;
    setMsgAlert({ peer, text: previewText || 'New message' });
    if (msgAlertTimerRef.current) clearTimeout(msgAlertTimerRef.current);
    msgAlertTimerRef.current = setTimeout(() => setMsgAlert(null), 4200);
  }, []);

  const authFetch = useCallback(
    (url, options = {}) => globalThis.fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    }),
    [authToken]
  );

  const refreshContacts = useCallback(() => {
    if (!apiUrl || !currentUserId) return;
    authFetch(`${apiUrl}/api/users?viewer_id=${encodeURIComponent(currentUserId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((users) => {
        if (Array.isArray(users) && users.length > 0) {
          setContacts(normalizeContacts(users));
        }
      })
      .catch(() => {});
  }, [apiUrl, authFetch, currentUserId]);

  const sendTypingEvent = useCallback(
    (peerId, isTyping) => {
      if (!peerId || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
      const convId = [currentUserId, peerId].sort().join(':');
      try {
        wsRef.current.send(
          JSON.stringify({
            type: 'typing',
            conversation_id: convId,
            is_typing: Boolean(isTyping),
          })
        );
      } catch {
        // Ignore send errors on closing socket
      }
    },
    [currentUserId]
  );

  // Load persisted mobile settings + instant stale-while-revalidate cache
  useEffect(() => {
    AsyncStorage.multiGet([
      STORAGE_KEYS.DARK,
      STORAGE_KEYS.DENSITY,
      STORAGE_KEYS.API_URL,
      STORAGE_KEYS.MUTED,
      STORAGE_KEYS.FOLLOWING,
      STORAGE_KEYS.PROFILE_COLOR,
      STORAGE_KEYS.PROFILE_AVATAR_URL,
      STORAGE_KEYS.PROFILE_BANNER_URL,
      STORAGE_KEYS.AUTH_TOKEN,
      STORAGE_KEYS.AUTH_USER,
      STORAGE_KEYS.CACHE_USERS,
      STORAGE_KEYS.CACHE_FEED,
      STORAGE_KEYS.CACHE_STORIES,
      STORAGE_KEYS.CACHE_COMMUNITIES,
      STORAGE_KEYS.CACHE_PREVIEWS,
      STORAGE_KEYS.CACHE_PROFILE,
      STORAGE_KEYS.CACHE_PERSONAL_POSTS,
    ])
      .then((entries) => {
        const map = Object.fromEntries(entries);
        if (map[STORAGE_KEYS.DARK] === 'true') setDarkMode(true);
        if (map[STORAGE_KEYS.DENSITY] === 'compact') setCompactDensity(true);
        if (map[STORAGE_KEYS.API_URL]) {
          setApiUrl(normalizeApiUrl(map[STORAGE_KEYS.API_URL]));
        }
        if (
          map[STORAGE_KEYS.PROFILE_COLOR] ||
          map[STORAGE_KEYS.PROFILE_AVATAR_URL] !== undefined ||
          map[STORAGE_KEYS.PROFILE_BANNER_URL] !== undefined
        ) {
          setProfile((prev) => ({
            ...prev,
            color: map[STORAGE_KEYS.PROFILE_COLOR] || prev.color,
            avatar_url:
              map[STORAGE_KEYS.PROFILE_AVATAR_URL] !== null &&
              map[STORAGE_KEYS.PROFILE_AVATAR_URL] !== undefined
                ? map[STORAGE_KEYS.PROFILE_AVATAR_URL]
                : prev.avatar_url,
            banner_url:
              map[STORAGE_KEYS.PROFILE_BANNER_URL] !== null &&
              map[STORAGE_KEYS.PROFILE_BANNER_URL] !== undefined
                ? map[STORAGE_KEYS.PROFILE_BANNER_URL]
                : prev.banner_url,
          }));
        }
        if (map[STORAGE_KEYS.AUTH_TOKEN]) setAuthToken(map[STORAGE_KEYS.AUTH_TOKEN]);
        if (map[STORAGE_KEYS.AUTH_USER]) {
          try {
            const savedUser = JSON.parse(map[STORAGE_KEYS.AUTH_USER]);
            if (savedUser?.id) setCurrentUserId(savedUser.id);
          } catch {
            // Ignore malformed saved account data
          }
        }
        if (map[STORAGE_KEYS.MUTED]) {
          try {
            const parsed = JSON.parse(map[STORAGE_KEYS.MUTED]);
            if (Array.isArray(parsed)) setMutedIds(new Set(parsed));
          } catch {
            // Ignore malformed muted cache
          }
        }
        if (map[STORAGE_KEYS.FOLLOWING]) {
          try {
            const parsed = JSON.parse(map[STORAGE_KEYS.FOLLOWING]);
            if (Array.isArray(parsed)) setFollowingIds(new Set(parsed));
          } catch {
            // Ignore malformed following cache
          }
        }
        // Instant paint from cached data before network responses arrive
        if (map[STORAGE_KEYS.CACHE_USERS]) {
          try {
            const parsed = JSON.parse(map[STORAGE_KEYS.CACHE_USERS]);
            if (Array.isArray(parsed) && parsed.length > 0) setContacts(normalizeContacts(parsed));
          } catch { /* ignore */ }
        }
        if (map[STORAGE_KEYS.CACHE_FEED]) {
          try {
            const parsed = JSON.parse(map[STORAGE_KEYS.CACHE_FEED]);
            if (Array.isArray(parsed) && parsed.length > 0) setFeed(parsed);
          } catch { /* ignore */ }
        }
        if (map[STORAGE_KEYS.CACHE_STORIES]) {
          try {
            const parsed = JSON.parse(map[STORAGE_KEYS.CACHE_STORIES]);
            if (Array.isArray(parsed) && parsed.length > 0) setStories(parsed);
          } catch { /* ignore */ }
        }
        if (map[STORAGE_KEYS.CACHE_COMMUNITIES]) {
          try {
            const parsed = JSON.parse(map[STORAGE_KEYS.CACHE_COMMUNITIES]);
            if (Array.isArray(parsed) && parsed.length > 0) setCommunities(parsed);
          } catch { /* ignore */ }
        }
        if (map[STORAGE_KEYS.CACHE_PREVIEWS]) {
          try {
            const parsed = JSON.parse(map[STORAGE_KEYS.CACHE_PREVIEWS]);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              setConversationsMap((prev) => (Object.keys(prev).length === 0 ? parsed : prev));
            }
          } catch { /* ignore */ }
        }
        if (map[STORAGE_KEYS.CACHE_PROFILE]) {
          try {
            const parsed = JSON.parse(map[STORAGE_KEYS.CACHE_PROFILE]);
            if (parsed && typeof parsed === 'object') {
              setProfile((prev) => ({ ...prev, ...parsed }));
            }
          } catch { /* ignore */ }
        }
        if (map[STORAGE_KEYS.CACHE_PERSONAL_POSTS]) {
          try {
            const parsed = JSON.parse(map[STORAGE_KEYS.CACHE_PERSONAL_POSTS]);
            if (Array.isArray(parsed) && parsed.length > 0) setPersonalFeed(parsed);
          } catch { /* ignore */ }
        }
      })
      .catch(() => {})
      .finally(() => setAuthHydrated(true));
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      AsyncStorage.setItem(STORAGE_KEYS.DARK, String(next)).catch(() => {});
      return next;
    });
  }, []);

  const toggleDensity = useCallback(() => {
    setCompactDensity((prev) => {
      const next = !prev;
      AsyncStorage.setItem(
        STORAGE_KEYS.DENSITY,
        next ? 'compact' : 'comfortable'
      ).catch(() => {});
      return next;
    });
  }, []);

  const saveApiUrl = useCallback(
    (nextRawUrl) => {
      const cleaned = normalizeApiUrl(nextRawUrl);
      setApiUrl(cleaned);
      AsyncStorage.setItem(STORAGE_KEYS.API_URL, cleaned).catch(() => {});
      showToast(`Server set to ${cleaned}`);
    },
    [showToast]
  );

  const handleAuthenticated = useCallback(
    (session) => {
      const user = session.user;
      const userId = user?.id;
      if (!session.access_token || !userId) return;
      setAuthToken(session.access_token);
      setCurrentUserId(userId);
      AsyncStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, session.access_token).catch(() => {});
      AsyncStorage.setItem(STORAGE_KEYS.AUTH_USER, JSON.stringify(user)).catch(() => {});
      setProfile((prev) => ({
        ...prev,
        name: user.name || prev.name,
        handle: user.handle || prev.handle,
        avatar: user.avatar || prev.avatar,
        avatar_url: user.avatar_url || '',
        banner_url: user.banner_url || '',
        color: user.color || prev.color,
        role: user.role || prev.role,
        verified: Boolean(user.verified),
      }));
      setAuthVisible(false);
      showToast('Signed in');
    },
    [showToast]
  );

  const handleLogout = useCallback(() => {
    setAuthToken('');
    setCurrentUserId('');
    setConversationsMap({});
    setNotifications([]);
    setPersonalFeed([]);
    AsyncStorage.multiRemove([
      STORAGE_KEYS.AUTH_TOKEN,
      STORAGE_KEYS.AUTH_USER,
      STORAGE_KEYS.CACHE_PREVIEWS,
      STORAGE_KEYS.CACHE_PROFILE,
      STORAGE_KEYS.CACHE_PERSONAL_POSTS,
    ]).catch(() => {});
    setSettingsVisible(false);
  }, []);

  // Hydrate initial users, feed, and profile from FastAPI backend (decoupled, non-blocking)
  useEffect(() => {
    if (!authHydrated) return undefined;
    let active = true;
    const markOnline = () => {
      if (active) setBackendOnline(true);
    };

    const normalizePost = (post) => ({
      ...post,
      isBackend: true,
      media_type: post.media_type || (isVideoMedia(post.meme) ? 'video' : 'image'),
      category:
        post.category &&
        !['trending', 'relatable'].includes(String(post.category).toLowerCase())
          ? post.category
          : post.media_type === 'video'
            ? 'Video'
            : 'Image',
      sampleComments: Array.isArray(post.sampleComments) ? post.sampleComments : [],
    });

    const usersPromise = authFetch(`${apiUrl}/api/users?viewer_id=${encodeURIComponent(currentUserId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    usersPromise.then((users) => {
      if (!active || !Array.isArray(users) || users.length === 0) return;
      markOnline();
      setContacts(normalizeContacts(users));
      safeCacheWrite(STORAGE_KEYS.CACHE_USERS, users);
    });

    authFetch(`${apiUrl}/api/stories?viewer_id=${encodeURIComponent(currentUserId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((loadedStories) => {
        if (!active || !Array.isArray(loadedStories)) return;
        markOnline();
        setStories(loadedStories);
        safeCacheWrite(STORAGE_KEYS.CACHE_STORIES, loadedStories);
      });

    authFetch(`${apiUrl}/api/communities?viewer_id=${encodeURIComponent(currentUserId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((loadedCommunities) => {
        if (!active || !Array.isArray(loadedCommunities)) return;
        markOnline();
        setCommunities(loadedCommunities);
        safeCacheWrite(STORAGE_KEYS.CACHE_COMMUNITIES, loadedCommunities);
      });

    if (currentUserId) {
      authFetch(`${apiUrl}/api/follows/${encodeURIComponent(currentUserId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((followsData) => {
          if (!active || !followsData) return;
          markOnline();
          if (Array.isArray(followsData.following_ids)) {
            setFollowingIds(new Set(followsData.following_ids));
            AsyncStorage.setItem(
              STORAGE_KEYS.FOLLOWING,
              JSON.stringify(followsData.following_ids)
            ).catch(() => {});
          }
          if (Array.isArray(followsData.follower_ids)) {
            setFollowerIds(new Set(followsData.follower_ids));
          }
        });

      authFetch(`${apiUrl}/api/profile/${encodeURIComponent(currentUserId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((loadedProfile) => {
          if (!active || !loadedProfile) return;
          markOnline();
          setProfile((prev) => {
            const next = {
              ...prev,
              name: loadedProfile.name || prev.name,
              handle: loadedProfile.handle || prev.handle,
              bio: loadedProfile.bio || prev.bio,
              link: loadedProfile.link || prev.link,
              avatar: loadedProfile.avatar || prev.avatar,
              avatar_url:
                loadedProfile.avatar_url !== undefined
                  ? loadedProfile.avatar_url
                  : prev.avatar_url,
              banner_url:
                loadedProfile.banner_url !== undefined
                  ? loadedProfile.banner_url
                  : prev.banner_url,
              color: loadedProfile.color || prev.color,
              role: loadedProfile.role || prev.role,
              verified:
                typeof loadedProfile.verified === 'boolean'
                  ? loadedProfile.verified
                  : prev.verified,
            };
            safeCacheWrite(STORAGE_KEYS.CACHE_PROFILE, next);
            return next;
          });
        });

      authFetch(`${apiUrl}/api/profile/${encodeURIComponent(currentUserId)}/posts?limit=30`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((loadedPersonalPosts) => {
          if (!active || !Array.isArray(loadedPersonalPosts)) return;
          markOnline();
          const mapped = loadedPersonalPosts.map((post) => ({
            ...normalizePost(post),
            author_id: post.author_id || currentUserId,
          }));
          setPersonalFeed(mapped);
          safeCacheWrite(STORAGE_KEYS.CACHE_PERSONAL_POSTS, sanitizePostsForCache(mapped));
        });
    }

    if (authToken) {
      authFetch(`${apiUrl}/api/notifications`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((loadedNotifs) => {
          if (!active || !loadedNotifs || !Array.isArray(loadedNotifs.items)) return;
          markOnline();
          setNotifications(loadedNotifs.items);
        });

      authFetch(`${apiUrl}/api/conversations/previews`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then(async (loadedPreviews) => {
          if (!active || !loadedPreviews || typeof loadedPreviews !== 'object') return;
          markOnline();
          const mySecret = e2eeKeyPairRef.current?.secretKey;
          const userList = (await usersPromise) || contactsRef.current;
          if (!active) return;
          const previewCache = {};
          setConversationsMap((prev) => {
            const next = { ...prev };
            Object.entries(loadedPreviews).forEach(([peerId, p]) => {
              if (!p) return;
              const isSelf =
                String(peerId).toLowerCase() === String(currentUserId || '').toLowerCase();
              const peer = !isSelf ? userList.find((u) => u.id === peerId) : null;
              const decryptedText =
                !isSelf && p.text && peer?.public_key && mySecret
                  ? decryptMessageText(p.text, peer.public_key, mySecret)
                  : p.text;
              const entry = [{ ...p, text: decryptedText }];
              previewCache[peerId] = entry;
              if (Array.isArray(next[peerId]) && next[peerId].length > 1) {
                return;
              }
              next[peerId] = entry;
            });
            return next;
          });
          safeCacheWrite(STORAGE_KEYS.CACHE_PREVIEWS, previewCache);
        });
    }

    authFetch(`${apiUrl}/api/feed?limit=30`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((posts) => {
        if (!active || !Array.isArray(posts)) return;
        markOnline();
        feedHasMoreRef.current = posts.length >= 30;
        const backendPosts = posts.map(normalizePost);
        setFeed(backendPosts);
        safeCacheWrite(STORAGE_KEYS.CACHE_FEED, sanitizePostsForCache(backendPosts));
        const feedMemes = backendPosts
          .filter((p) => p.meme)
          .map((p) => ({
            id: p.id,
            url: p.meme,
            media_type: p.media_type || (isVideoMedia(p.meme) ? 'video' : 'image'),
            title: p.caption || (p.media_type === 'video' ? 'Short video' : 'Meme drop'),
            tag: p.media_type === 'video' ? 'Video' : 'Image',
            author_id: p.author_id,
            authorName: p.name,
            authorHandle: p.handle,
            sampleComments: p.sampleComments || [],
          }));
        if (feedMemes.length > 0) {
          setMemePool((prev) => {
            const seen = new Set(feedMemes.map((m) => m.url));
            return [...feedMemes, ...prev.filter((m) => !seen.has(m.url))];
          });
        }
      });

    return () => {
      active = false;
    };
  }, [apiUrl, authFetch, authHydrated, currentUserId, authToken]);

  // Fetch conversation history when entering a chat
  useEffect(() => {
    if (!inChatRoom || !activeContactId) return undefined;
    let active = true;
    const conversationId = [currentUserId, activeContactId].sort().join(':');
    authFetch(`${apiUrl}/api/conversations/${encodeURIComponent(conversationId)}/messages`)
      .then((r) => (r.ok ? r.json() : null))
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        setBackendOnline(true);
        if (rows.length > 0) {
          const isSelfChat =
            String(activeContactId).trim().toLowerCase() ===
            String(currentUserId || '').trim().toLowerCase();
          const peer = !isSelfChat
            ? contactsRef.current.find((c) => c.id === activeContactId)
            : null;
          const mySecret = e2eeKeyPairRef.current?.secretKey;
          const decryptedRows = rows.map((row) => ({
            ...row,
            seen: isSelfChat ? true : Boolean(row.seen),
            text:
              !isSelfChat && row.text && peer?.public_key && mySecret
                ? decryptMessageText(row.text, peer.public_key, mySecret)
                : row.text,
          }));
          setConversationsMap((prev) => ({
            ...prev,
            [activeContactId]: decryptedRows,
          }));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [apiUrl, activeContactId, authFetch, currentUserId, inChatRoom]);

  // Live WebSocket listener with deduplication, heartbeat, and reconnect backoff
  useEffect(() => {
    let socket = null;
    let heartbeatTimer = null;
    let reconnectTimer = null;
    let reconnectAttempts = 0;
    let closedByCleanup = false;

    const connect = () => {
      if (closedByCleanup || !authToken) return;
      try {
        const wsUrl = `${toWsUrl(apiUrl)}/ws/${currentUserId}?token=${encodeURIComponent(authToken)}`;
        socket = new WebSocket(wsUrl);
        wsRef.current = socket;
        socket.onopen = () => {
          if (closedByCleanup) return;
          reconnectAttempts = 0;
          setWsConnected(true);
          setBackendOnline(true);
          if (heartbeatTimer) clearInterval(heartbeatTimer);
          heartbeatTimer = setInterval(() => {
            if (socket && socket.readyState === WebSocket.OPEN) {
              try {
                socket.send(JSON.stringify({ type: 'ping' }));
              } catch {
                // Ignore send errors on closing socket
              }
            }
          }, 25000);
        };
        const scheduleReconnect = () => {
          if (closedByCleanup) return;
          setWsConnected(false);
          if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
          }
          const delay = Math.min(15000, 1000 * Math.pow(2, reconnectAttempts));
          reconnectAttempts += 1;
          reconnectTimer = setTimeout(connect, delay);
        };
        socket.onclose = scheduleReconnect;
        socket.onerror = () => {
          if (!closedByCleanup) setWsConnected(false);
        };
        socket.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload.type === 'pong') return;
          if (payload.type === 'profile_updated' && payload.user?.id) {
            const pu = payload.user;
            const uidLower = String(pu.id).toLowerCase();
            setContacts((prev) =>
              prev.map((c) =>
                String(c.id).toLowerCase() === uidLower
                  ? {
                      ...c,
                      name: pu.name || c.name,
                      handle: pu.handle || c.handle,
                      bio: pu.bio ?? c.bio,
                      avatar_url: pu.avatar_url !== undefined ? pu.avatar_url : c.avatar_url,
                      banner_url: pu.banner_url !== undefined ? pu.banner_url : c.banner_url,
                      color: pu.color || c.color,
                      role: pu.role || c.role,
                    }
                  : c
              )
            );
            const patchPostAuthor = (list) =>
              list.map((p) =>
                String(p.author_id || '').toLowerCase() === uidLower
                  ? {
                      ...p,
                      name: pu.name || p.name,
                      handle: pu.handle || p.handle,
                      avatar_url: pu.avatar_url !== undefined ? pu.avatar_url : p.avatar_url,
                      author_color: pu.color || p.author_color,
                    }
                  : p
              );
            setFeed(patchPostAuthor);
            setPersonalFeed(patchPostAuthor);
            setViewedUser((prev) =>
              prev && String(prev.id).toLowerCase() === uidLower
                ? {
                    ...prev,
                    name: pu.name || prev.name,
                    handle: pu.handle || prev.handle,
                    bio: pu.bio ?? prev.bio,
                    avatar_url: pu.avatar_url !== undefined ? pu.avatar_url : prev.avatar_url,
                    banner_url: pu.banner_url !== undefined ? pu.banner_url : prev.banner_url,
                    color: pu.color || prev.color,
                  }
                : prev
            );
            return;
          }
          if (payload.type === 'user_created' && payload.user?.id) {
            setContacts((prev) =>
              prev.some((c) => c.id === payload.user.id)
                ? prev
                : [...prev, ...normalizeContacts([payload.user])]
            );
            return;
          }
          if (payload.type === 'presence_update' && payload.user_id) {
            setContacts((prev) =>
              prev.map((c) =>
                String(c.id).toLowerCase() === String(payload.user_id).toLowerCase()
                  ? {
                      ...c,
                      status: payload.status || c.status,
                      last_seen: payload.last_seen || c.last_seen,
                    }
                  : c
              )
            );
            return;
          }
          if (payload.type === 'typing' && payload.user_id) {
            const typingPeerId = payload.user_id;
            if (String(typingPeerId).toLowerCase() === String(currentUserId).toLowerCase()) {
              return;
            }
            const isTypingNow = Boolean(payload.is_typing);
            setTypingByPeer((prev) => ({ ...prev, [typingPeerId]: isTypingNow }));
            if (typingTimersRef.current[typingPeerId]) {
              clearTimeout(typingTimersRef.current[typingPeerId]);
            }
            if (isTypingNow) {
              typingTimersRef.current[typingPeerId] = setTimeout(() => {
                setTypingByPeer((prev) => ({ ...prev, [typingPeerId]: false }));
              }, 4000);
            }
            return;
          }
          if (payload.type === 'messages_seen' && payload.reader_id) {
            const readerLower = String(payload.reader_id).toLowerCase();
            if (readerLower === String(currentUserId).toLowerCase()) return;
            const rawConv = String(payload.conversation_id || '');
            const peerKey = rawConv.includes(':')
              ? rawConv.split(':').find((p) => p && p.toLowerCase() !== String(currentUserId).toLowerCase()) || payload.reader_id
              : payload.reader_id;
            setConversationsMap((prev) => ({
              ...prev,
              [peerKey]: (prev[peerKey] || []).map((m) =>
                m.from === 'me' ? { ...m, seen: true, seen_at: payload.seen_at || m.seen_at } : m
              ),
            }));
            return;
          }
          if (payload.type === 'messages_deleted' && Array.isArray(payload.ids)) {
            const meLow = String(currentUserId || '').trim().toLowerCase();
            const rawConv = String(payload.conversation_id || '');
            const parts = rawConv.split(':').map((p) => p.trim()).filter(Boolean);
            const isSelf =
              parts.length === 2 &&
              parts[0].toLowerCase() === meLow &&
              parts[1].toLowerCase() === meLow;
            const peerKey = isSelf
              ? currentUserId
              : parts.length === 2
                ? parts.find((p) => p.toLowerCase() !== meLow) || rawConv
                : rawConv;
            const idSet = new Set(payload.ids.map((x) => String(x)));
            setConversationsMap((prev) => {
              const targetKey =
                Object.keys(prev).find((k) => k.toLowerCase() === String(peerKey).toLowerCase()) ||
                peerKey;
              const existing = prev[targetKey];
              if (!Array.isArray(existing) || existing.length === 0) return prev;
              const filtered = existing.filter((m) => !idSet.has(String(m.id)));
              if (filtered.length === existing.length) return prev;
              return { ...prev, [targetKey]: filtered };
            });
            return;
          }
          if (payload.type === 'counts_update' && Array.isArray(payload.users)) {
            const byId = new Map(
              payload.users
                .filter((u) => u && u.user_id)
                .map((u) => [String(u.user_id).toLowerCase(), u])
            );
            if (byId.size > 0) {
              setContacts((prev) =>
                prev.map((c) => {
                  const stats = byId.get(String(c.id || '').toLowerCase());
                  if (!stats) return c;
                  return {
                    ...c,
                    ...(typeof stats.followers_count === 'number'
                      ? { followers_count: stats.followers_count }
                      : {}),
                    ...(typeof stats.following_count === 'number'
                      ? { following_count: stats.following_count }
                      : {}),
                    ...(typeof stats.posts_count === 'number'
                      ? { posts_count: stats.posts_count }
                      : {}),
                  };
                })
              );
            }
            return;
          }
          if (payload.type === 'user_created' && payload.user?.id) {
            setContacts((prev) =>
              prev.some(
                (c) =>
                  String(c.id || '').toLowerCase() ===
                  String(payload.user.id).toLowerCase()
              )
                ? prev
                : [...prev, payload.user]
            );
            return;
          }
          if (payload.type === 'profile_updated' && payload.user?.id) {
            const u = payload.user;
            const uidLow = String(u.id).toLowerCase();
            setContacts((prev) =>
              prev.map((c) =>
                String(c.id || '').toLowerCase() === uidLow
                  ? {
                      ...c,
                      ...(u.name ? { name: u.name } : {}),
                      ...(u.handle ? { handle: u.handle } : {}),
                      ...(u.bio !== undefined ? { bio: u.bio } : {}),
                      ...(u.avatar_url !== undefined ? { avatar_url: u.avatar_url } : {}),
                      ...(u.banner_url !== undefined ? { banner_url: u.banner_url } : {}),
                      ...(u.color ? { color: u.color } : {}),
                    }
                  : c
              )
            );
            const patchAuthor = (list) =>
              list.map((p) =>
                String(p.author_id || '').toLowerCase() === uidLow
                  ? {
                      ...p,
                      ...(u.name ? { name: u.name } : {}),
                      ...(u.handle ? { handle: u.handle } : {}),
                      ...(u.avatar_url !== undefined ? { avatar_url: u.avatar_url } : {}),
                    }
                  : p
              );
            setFeed(patchAuthor);
            setPersonalFeed(patchAuthor);
            if (uidLow === String(currentUserId || '').toLowerCase()) {
              setProfile((prev) => ({
                ...prev,
                ...(u.name ? { name: u.name } : {}),
                ...(u.handle ? { handle: u.handle } : {}),
                ...(u.bio !== undefined ? { bio: u.bio } : {}),
                ...(u.avatar_url !== undefined ? { avatar_url: u.avatar_url } : {}),
                ...(u.banner_url !== undefined ? { banner_url: u.banner_url } : {}),
                ...(u.color ? { color: u.color } : {}),
              }));
            }
            return;
          }
          if (payload.type === 'follow_update') {
            const meLow = String(currentUserId || '').toLowerCase();
            const followerLow = String(payload.follower_id || '').toLowerCase();
            const targetLow = String(payload.target_id || '').toLowerCase();
            if (followerLow === meLow) {
              setFollowingIds((prev) => {
                const next = new Set(prev);
                if (payload.is_following) {
                  next.add(payload.target_id);
                } else {
                  next.delete(payload.target_id);
                }
                AsyncStorage.setItem(
                  STORAGE_KEYS.FOLLOWING,
                  JSON.stringify(Array.from(next))
                ).catch(() => {});
                return next;
              });
            } else if (targetLow === meLow) {
              setFollowerIds((prev) => {
                const next = new Set(prev);
                if (payload.is_following) {
                  next.add(payload.follower_id);
                } else {
                  next.delete(payload.follower_id);
                }
                return next;
              });
            }

            setContacts((prev) =>
              prev.map((c) => {
                const cidLow = String(c.id || '').toLowerCase();
                if (cidLow === targetLow) {
                  return {
                    ...c,
                    followers_count: Number(payload.followers_count ?? c.followers_count ?? 0),
                    ...(typeof payload.target_following_count === 'number'
                      ? { following_count: payload.target_following_count }
                      : {}),
                    is_following:
                      followerLow === meLow
                        ? Boolean(payload.is_following)
                        : c.is_following,
                    follows_viewer:
                      followerLow === meLow &&
                      typeof payload.follows_viewer === 'boolean'
                        ? payload.follows_viewer
                        : c.follows_viewer,
                  };
                }
                if (cidLow === followerLow) {
                  return {
                    ...c,
                    ...(typeof payload.following_count === 'number'
                      ? { following_count: payload.following_count }
                      : {}),
                    ...(typeof payload.follower_followers_count === 'number'
                      ? { followers_count: payload.follower_followers_count }
                      : {}),
                    follows_viewer:
                      targetLow === meLow
                        ? Boolean(payload.is_following)
                        : c.follows_viewer,
                  };
                }
                return c;
              })
            );
            return;
          }
          if (payload.type === 'community_created' && payload.community) {
            setCommunities((prev) =>
              prev.some((c) => c.id === payload.community.id)
                ? prev
                : [payload.community, ...prev]
            );
            return;
          }
          if (payload.type === 'community_join') {
            setCommunities((prev) =>
              prev.map((c) =>
                c.id === payload.community_id
                  ? {
                      ...c,
                      members_count: Number(payload.members_count ?? c.members_count ?? 0),
                      is_joined:
                        payload.user_id === currentUserId
                          ? Boolean(payload.is_joined)
                          : c.is_joined,
                    }
                  : c
              )
            );
            return;
          }
          if (payload.type === 'community_post' && payload.post) {
            const cid = payload.community_id;
            setCommunityPostsById((prev) => {
              const curr = prev[cid] || [];
              if (curr.some((p) => p.id === payload.post.id)) return prev;
              return { ...prev, [cid]: [payload.post, ...curr] };
            });
            setCommunities((prev) =>
              prev.map((c) =>
                c.id === cid
                  ? {
                      ...c,
                      posts_count:
                        typeof payload.posts_count === 'number'
                          ? payload.posts_count
                          : (c.posts_count || 0) + 1,
                    }
                  : c
              )
            );
            return;
          }
          if (payload.type === 'community_post_like' && payload.post_id != null) {
            const cid = payload.community_id;
            setCommunityPostsById((prev) => {
              if (!cid || !prev[cid]) return prev;
              return {
                ...prev,
                [cid]: prev[cid].map((p) =>
                  String(p.id) === String(payload.post_id)
                    ? { ...p, likes: Number(payload.likes ?? p.likes ?? 0) }
                    : p
                ),
              };
            });
            return;
          }
          if (payload.type === 'community_post_updated' && payload.post) {
            const cid = payload.post.community_id;
            setCommunityPostsById((prev) => {
              if (!cid || !prev[cid]) return prev;
              return {
                ...prev,
                [cid]: prev[cid].map((p) =>
                  String(p.id) === String(payload.post.id) ? { ...p, ...payload.post } : p
                ),
              };
            });
            return;
          }
          if (payload.type === 'community_post_deleted' && payload.post_id != null) {
            const cid = payload.community_id;
            setCommunityPostsById((prev) => {
              if (!cid || !prev[cid]) return prev;
              return {
                ...prev,
                [cid]: prev[cid].filter((p) => String(p.id) !== String(payload.post_id)),
              };
            });
            setCommunities((prev) =>
              prev.map((c) =>
                c.id === cid
                  ? {
                      ...c,
                      posts_count:
                        typeof payload.posts_count === 'number'
                          ? payload.posts_count
                          : Math.max(0, (c.posts_count || 0) - 1),
                    }
                  : c
              )
            );
            return;
          }
          if (payload.type === 'message_react') {
            const rawConv = String(payload.conversation_id || '');
            const peerKey = rawConv.includes(':')
              ? rawConv.split(':').find((p) => p && p !== currentUserId) || rawConv
              : rawConv;
            setConversationsMap((prev) => ({
              ...prev,
              [peerKey]: (prev[peerKey] || []).map((m) =>
                m.id === payload.id ? { ...m, reaction: payload.reaction } : m
              ),
            }));
            return;
          }
          if (payload.type === 'notification' && payload.notification) {
            setNotifications((prev) =>
              prev.some((n) => n.id === payload.notification.id)
                ? prev
                : [payload.notification, ...prev]
            );
            return;
          }
          if (payload.type === 'story_added' && payload.story) {
            setStories((prev) =>
              prev.some((s) => s.id === payload.story.id) ? prev : [payload.story, ...prev]
            );
            return;
          }
          if (payload.type === 'story_view' && payload.story_id != null) {
            setStories((prev) =>
              prev.map((s) => {
                if (String(s.id) !== String(payload.story_id)) return s;
                const existingViewers = Array.isArray(s.viewers) ? s.viewers : [];
                const nextViewers =
                  payload.viewer &&
                  !existingViewers.some(
                    (v) =>
                      String(v.id || '').toLowerCase() ===
                      String(payload.viewer.id || '').toLowerCase()
                  )
                    ? [payload.viewer, ...existingViewers]
                    : existingViewers;
                return {
                  ...s,
                  views_count:
                    typeof payload.views_count === 'number'
                      ? payload.views_count
                      : nextViewers.length,
                  viewers: nextViewers,
                };
              })
            );
            return;
          }
          if (payload.type === 'story_deleted' && payload.story_id != null) {
            setStories((prev) => prev.filter((s) => s.id !== payload.story_id));
            return;
          }
          if (payload.type === 'feed_post_created' && payload.post) {
            const incoming = {
              ...payload.post,
              isBackend: true,
              sampleComments: payload.post.sampleComments || [],
            };
            setFeed((prev) =>
              prev.some((p) => p.id === incoming.id) ? prev : [incoming, ...prev]
            );
            if (
              String(incoming.author_id || '').toLowerCase() ===
              String(currentUserId || '').toLowerCase()
            ) {
              setPersonalFeed((prev) =>
                prev.some((p) => p.id === incoming.id) ? prev : [incoming, ...prev]
              );
            }
            return;
          }
          if (payload.type === 'feed_post_updated' && payload.post) {
            const u = payload.post;
            if (u.archived_at || u.deleted_at) {
              setFeed((prev) => prev.filter((p) => p.id !== u.id));
              setPersonalFeed((prev) => prev.filter((p) => p.id !== u.id));
              setOpenedPost((prev) => (prev && prev.id === u.id ? null : prev));
              return;
            }
            const applyPatch = (list) => {
              const exists = list.some((p) => p.id === u.id);
              if (!exists) return list;
              return list.map((p) => (p.id === u.id ? { ...p, ...u, isBackend: true } : p));
            };
            setFeed((prev) =>
              prev.some((p) => p.id === u.id)
                ? applyPatch(prev)
                : [{ ...u, isBackend: true, sampleComments: u.sampleComments || [] }, ...prev]
            );
            setPersonalFeed((prev) => {
              if (prev.some((p) => p.id === u.id)) return applyPatch(prev);
              if (
                String(u.author_id || '').toLowerCase() ===
                String(currentUserId || '').toLowerCase()
              ) {
                return [{ ...u, isBackend: true, sampleComments: u.sampleComments || [] }, ...prev];
              }
              return prev;
            });
            setOpenedPost((prev) => (prev && prev.id === u.id ? { ...prev, ...u } : prev));
            return;
          }
          if (payload.type === 'feed_post_deleted' && payload.post_id != null) {
            setFeed((prev) => prev.filter((p) => p.id !== payload.post_id));
            setPersonalFeed((prev) => prev.filter((p) => p.id !== payload.post_id));
            setOpenedPost((prev) => (prev && prev.id === payload.post_id ? null : prev));
            return;
          }
          if (payload.type === 'feed_like' && payload.post_id != null) {
            const selfLiked = likedRef.current.has(payload.post_id);
            const adjustedBase = Math.max(0, Number(payload.likes ?? 0) - (selfLiked ? 1 : 0));
            const patchLikes = (list) =>
              list.map((p) =>
                p.id === payload.post_id && typeof payload.likes === 'number'
                  ? { ...p, likes: adjustedBase }
                  : p
              );
            setFeed(patchLikes);
            setPersonalFeed(patchLikes);
            setOpenedPost((prev) =>
              prev && prev.id === payload.post_id && typeof payload.likes === 'number'
                ? { ...prev, likes: adjustedBase }
                : prev
            );
            return;
          }
          if (payload.type === 'comment_like' && payload.comment_id != null) {
            const patchCommentLikes = (list) =>
              list.map((p) => {
                if (payload.post_id != null && p.id !== payload.post_id) return p;
                const sample = Array.isArray(p.sampleComments) ? p.sampleComments : [];
                if (!sample.some((c) => String(c.id) === String(payload.comment_id))) return p;
                return {
                  ...p,
                  sampleComments: sample.map((c) =>
                    String(c.id) === String(payload.comment_id)
                      ? { ...c, likes: Number(payload.likes ?? c.likes ?? 0) }
                      : c
                  ),
                };
              });
            setFeed(patchCommentLikes);
            setPersonalFeed(patchCommentLikes);
            setLocalCommentsByPost((prev) => {
              const targetKey = payload.post_id;
              if (targetKey == null || !prev[targetKey]) return prev;
              return {
                ...prev,
                [targetKey]: prev[targetKey].map((c) =>
                  String(c.id) === String(payload.comment_id)
                    ? { ...c, likes: Number(payload.likes ?? c.likes ?? 0) }
                    : c
                ),
              };
            });
            return;
          }
          if (payload.type === 'feed_comment' && payload.post_id != null && payload.comment) {
            const incomingComment = payload.comment;
            const patchComments = (list) =>
              list.map((p) => {
                if (p.id !== payload.post_id) return p;
                const existing = Array.isArray(p.sampleComments) ? p.sampleComments : [];
                const already = existing.some((c) => String(c.id) === String(incomingComment.id));
                return {
                  ...p,
                  comments:
                    typeof incomingComment.comments_count === 'number'
                      ? incomingComment.comments_count
                      : already
                        ? p.comments || 0
                        : (p.comments || 0) + 1,
                  sampleComments: already ? existing : [incomingComment, ...existing],
                };
              });
            setFeed(patchComments);
            setPersonalFeed(patchComments);
            setLocalCommentsByPost((prev) => {
              const cur = prev[payload.post_id];
              if (!cur || !cur.length) return prev;
              const filtered = cur.filter(
                (c) =>
                  String(c.id) !== String(incomingComment.id) &&
                  !(String(c.id).startsWith('local-c-') && c.text === incomingComment.text && c.author === incomingComment.author)
              );
              return filtered.length === cur.length
                ? prev
                : { ...prev, [payload.post_id]: filtered };
            });
            return;
          }
          if (payload.type !== 'message') return;
          const meLow = String(currentUserId || '').trim().toLowerCase();
          const rawConv = String(payload.conversation_id || '');
          const parts = rawConv.split(':').map((p) => p.trim()).filter(Boolean);
          const isSelfChat =
            parts.length === 2 &&
            parts[0].toLowerCase() === meLow &&
            parts[1].toLowerCase() === meLow;
          const peerKey = isSelfChat
            ? currentUserId
            : parts.length === 2
              ? parts.find((p) => p.toLowerCase() !== meLow) || rawConv
              : rawConv;
          const peer = !isSelfChat
            ? contactsRef.current.find((c) => String(c.id).toLowerCase() === String(peerKey).toLowerCase())
            : null;
          const mySecret = e2eeKeyPairRef.current?.secretKey;
          const isFromMe =
            String(payload.sender_id || '').trim().toLowerCase() === meLow;
          const formatted = {
            id: payload.id,
            from: isFromMe ? 'me' : 'them',
            text:
              !isSelfChat && payload.text && peer?.public_key && mySecret
                ? decryptMessageText(payload.text, peer.public_key, mySecret)
                : payload.text,
            meme: payload.meme,
            media_type: payload.media_type || (isVideoMedia(payload.meme) ? 'video' : 'image'),
            reply_to_text: payload.reply_to_text,
            reply_to_sender: payload.reply_to_sender,
            reaction: payload.reaction ?? null,
            seen: isSelfChat ? true : Boolean(payload.seen),
            time: payload.time || 'Now',
            created_at: payload.created_at || new Date().toISOString(),
          };
          if (!isFromMe && !isSelfChat && String(peerKey).toLowerCase() !== meLow) {
            if (
              inChatRoomRef.current &&
              String(activeContactIdRef.current || '').toLowerCase() === String(peerKey).toLowerCase()
            ) {
              authFetch(`${apiUrl}/api/messages/seen`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ peer_id: peerKey }),
              }).catch(() => {});
            } else {
              const senderPeer = contactsRef.current.find(
                (c) => String(c.id).toLowerCase() === String(peerKey).toLowerCase()
              );
              if (senderPeer) {
                const previewMsg =
                  formatted.text && !String(formatted.text).startsWith('e2ee:v1:')
                    ? formatted.text
                    : formatted.meme
                      ? formatted.media_type === 'video'
                        ? 'Sent a video'
                        : 'Sent a photo'
                      : 'New message';
                showMessageAlert(senderPeer, previewMsg);
                setContacts((prev) =>
                  prev.map((c) =>
                    String(c.id).toLowerCase() === String(peerKey).toLowerCase()
                      ? { ...c, unread: (c.unread || 0) + 1 }
                      : c
                  )
                );
              } else {
                refreshContacts();
              }
            }
          }
          setConversationsMap((prev) => {
            const existing = prev[peerKey] || [];
            if (existing.some((m) => m.id === formatted.id)) {
              return prev;
            }
            const clientId = payload.client_id;
            if (clientId) {
              const matchIndex = existing.findIndex(
                (m) => m.id === clientId || m.localKey === clientId
              );
              if (matchIndex !== -1) {
                const updated = existing.map((m, idx) =>
                  idx === matchIndex
                    ? {
                        ...m,
                        id: formatted.id,
                        localKey: m.localKey || m.id,
                        reply_to_text: formatted.reply_to_text ?? m.reply_to_text,
                        reply_to_sender: formatted.reply_to_sender ?? m.reply_to_sender,
                        reaction: formatted.reaction ?? m.reaction ?? null,
                        time: formatted.time || m.time,
                      }
                    : m
                );
                return { ...prev, [peerKey]: updated };
              }
            }
            // Fallback when our own echo arrives without client_id while a local bubble is in-flight
            if (payload.sender_id === currentUserId) {
              const pendingIndex = existing.findIndex(
                (m) =>
                  String(m.id).startsWith('local-') &&
                  m.from === 'me' &&
                  (m.meme || null) === (formatted.meme || null) &&
                  (m.media_type || 'image') === (formatted.media_type || 'image')
              );
              if (pendingIndex !== -1) {
                const updated = existing.map((m, idx) =>
                  idx === pendingIndex
                    ? {
                        ...m,
                        id: formatted.id,
                        localKey: m.localKey || m.id,
                        reply_to_text: formatted.reply_to_text ?? m.reply_to_text,
                        reply_to_sender: formatted.reply_to_sender ?? m.reply_to_sender,
                        reaction: formatted.reaction ?? m.reaction ?? null,
                        time: formatted.time || m.time,
                      }
                    : m
                );
                return { ...prev, [peerKey]: updated };
              }
            }
            return {
              ...prev,
              [peerKey]: [...existing, formatted],
            };
          });
        } catch {
          // Ignore malformed socket frames
        }
      };
      } catch {
        setTimeout(() => setWsConnected(false), 0);
      }
    };
    connect();

    return () => {
      closedByCleanup = true;
      wsRef.current = null;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (socket && socket.readyState <= WebSocket.OPEN) {
        socket.close();
      }
    };
  }, [apiUrl, authToken, currentUserId, refreshContacts, showMessageAlert]);

  useEffect(() => {
    if (!authToken) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      authFetch(`${apiUrl}/api/notifications`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.items)) {
            setNotifications(data.items);
          }
        })
        .catch(() => {});
      authFetch(`${apiUrl}/api/users?viewer_id=${encodeURIComponent(currentUserId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((users) => {
          if (Array.isArray(users) && users.length > 0) {
            setContacts(normalizeContacts(users));
          }
        })
        .catch(() => {});
      authFetch(`${apiUrl}/api/stories?viewer_id=${encodeURIComponent(currentUserId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (Array.isArray(data)) {
            setStories(data);
          }
        })
        .catch(() => {});
      authFetch(`${apiUrl}/api/conversations/previews`)
        .then((r) => (r.ok ? r.json() : null))
        .then((previews) => {
          if (!previews || typeof previews !== 'object' || Array.isArray(previews)) return;
          const mySecret = e2eeKeyPairRef.current?.secretKey;
          setConversationsMap((prev) => {
            const next = { ...prev };
            Object.entries(previews).forEach(([peerId, p]) => {
              if (!peerId || !p) return;
              const existing = next[peerId] || [];
              if (existing.some((m) => m.id === p.id)) return;
              const peer = contactsRef.current.find((c) => c.id === peerId);
              const decryptedText =
                p.text && peer?.public_key && mySecret
                  ? decryptMessageText(p.text, peer.public_key, mySecret)
                  : p.text;
              next[peerId] = [
                ...existing,
                {
                  id: p.id,
                  from: p.from || (p.sender_id === currentUserId ? 'me' : 'them'),
                  text: decryptedText,
                  meme: p.meme,
                  media_type: p.media_type || (isVideoMedia(p.meme) ? 'video' : 'image'),
                  seen: Boolean(p.seen),
                  time: p.time || 'Now',
                  created_at: p.created_at || null,
                },
              ];
            });
            return next;
          });
        })
        .catch(() => {});
    });
    return () => sub.remove();
  }, [apiUrl, authToken, authFetch]);

  // Android hardware back button handling
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (lightboxItem) {
        setLightboxItem(null);
        return true;
      }
      if (shareSheetItem) {
        setShareSheetItem(null);
        return true;
      }
      if (storyViewerState) {
        setStoryViewerState(null);
        return true;
      }
      if (viewedUser) {
        setViewedUser(null);
        return true;
      }
      if (openedPost) {
        setOpenedPost(null);
        return true;
      }
      if (detailsVisible) {
        setDetailsVisible(false);
        return true;
      }
      if (editProfileVisible) {
        setEditProfileVisible(false);
        return true;
      }
      if (settingsVisible) {
        setSettingsVisible(false);
        return true;
      }
      if (authVisible) {
        setAuthVisible(false);
        return true;
      }
      if (newChatVisible) {
        setNewChatVisible(false);
        return true;
      }
      if (inChatRoom) {
        setInChatRoom(false);
        setChatSearchOpen(false);
        return true;
      }
      if (currentPagerPage === 'AddStory' || activeTab !== 'Chats') {
        programmaticTargetIdxRef.current = 1;
        setCurrentPagerPage('Chats');
        setActiveTab('Chats');
        tabPagerRef.current?.scrollTo({ x: 1 * screenWidth, animated: true });
        return true;
      }
      return false;
    });

    return () => subscription.remove();
  }, [
    lightboxItem,
    shareSheetItem,
    storyViewerState,
    viewedUser,
    openedPost,
    detailsVisible,
    editProfileVisible,
    settingsVisible,
    authVisible,
    newChatVisible,
    inChatRoom,
    activeTab,
    currentPagerPage,
    screenWidth,
  ]);

  const isActiveSavedMessages = useMemo(
    () =>
      Boolean(
        activeContactId &&
          currentUserId &&
          String(activeContactId).trim().toLowerCase() ===
            String(currentUserId).trim().toLowerCase()
      ),
    [activeContactId, currentUserId]
  );

  const activeContact = useMemo(() => {
    if (isActiveSavedMessages) {
      return {
        id: currentUserId,
        name: 'Saved Messages',
        handle: profile.handle || '',
        status: '',
        avatar: profile.avatar || 'ME',
        avatar_url: profile.avatar_url || '',
        color: profile.color || '#1D9BF0',
        isSavedMessages: true,
      };
    }
    return (
      contacts.find((c) => c.id === activeContactId) || {
        id: '',
        name: '',
        handle: '',
        status: '',
      }
    );
  }, [contacts, activeContactId, isActiveSavedMessages, currentUserId, profile]);

  const activeMessages = activeContact.id ? conversationsMap[activeContact.id] || [] : [];

  const unreadChatsCount = useMemo(
    () =>
      contacts.reduce((sum, c) => {
        if (
          !getChatConnectionMeta(c, followingIds, followerIds, currentUserId).isConnected
        ) {
          return sum;
        }
        return sum + (c.unread || 0);
      }, 0),
    [contacts, followingIds, followerIds, currentUserId]
  );

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => n.unread).length,
    [notifications]
  );

  const openUserProfile = useCallback(
    (target) => {
      const resolved = resolveProfileTarget(target, contacts, profile);
      if (!resolved) return;
      if (resolved.id === currentUserId) {
        setViewedUser(null);
        setOpenedPost(null);
        setDetailsVisible(false);
        setInChatRoom(false);
        setActiveTab('Profile');
        return;
      }
      setOpenedPost(null);
      setDetailsVisible(false);
      setViewedUser(resolved);
    },
    [contacts, currentUserId, profile]
  );

  const openSavedMessages = useCallback(() => {
    if (!currentUserId) return;
    const hadOverlay = Boolean(viewedUser || openedPost || detailsVisible || newChatVisible);
    setViewedUser(null);
    setOpenedPost(null);
    setDetailsVisible(false);
    setNewChatVisible(false);
    setActiveContactId(currentUserId);
    setActiveTab('Chats');
    setChatSearchOpen(false);
    if (hadOverlay) {
      setTimeout(() => setInChatRoom(true), 70);
    } else {
      setInChatRoom(true);
    }
  }, [currentUserId, detailsVisible, newChatVisible, openedPost, viewedUser]);

  const openChatWithContact = useCallback((person) => {
    if (!person?.id) return;
    const conn = getChatConnectionMeta(person, followingIds, followerIds, currentUserId);
    if (conn.isSelf) {
      openSavedMessages();
      return;
    }
    if (!conn.isConnected && !person.blocked_by_me) {
      const known = contactsRef.current.find(
        (c) => String(c.id).toLowerCase() === String(person.id).toLowerCase()
      );
      const knownConn = known
        ? getChatConnectionMeta(known, followingIds, followerIds, currentUserId)
        : conn;
      const hasHistory =
        (conversationsMapRef.current[person.id] || []).length > 0 ||
        Boolean(known?.id && (conversationsMapRef.current[known.id] || []).length > 0);
      const isBlockedByPeer = Boolean(person.blocked_me || known?.blocked_me);
      if (!knownConn.isConnected && !known?.blocked_by_me && !(hasHistory && !isBlockedByPeer)) {
        showToast('You can only chat with your followers or people you follow.', 'error');
        return;
      }
    }
    const hadOverlay = Boolean(viewedUser || openedPost || detailsVisible || newChatVisible);
    setViewedUser(null);
    setOpenedPost(null);
    setDetailsVisible(false);
    setNewChatVisible(false);
    setActiveContactId(person.id);
    setActiveTab('Chats');
    setChatSearchOpen(false);
    setContacts((prev) => {
      const exists = prev.some((c) => String(c.id).toLowerCase() === String(person.id).toLowerCase());
      if (exists) {
        return prev.map((c) =>
          String(c.id).toLowerCase() === String(person.id).toLowerCase()
            ? { ...c, unread: 0 }
            : c
        );
      }
      return [...prev, ...normalizeContacts([{ ...person, unread: 0 }])];
    });
    if (hadOverlay) {
      setTimeout(() => setInChatRoom(true), 70);
    } else {
      setInChatRoom(true);
    }
    if (authToken && person?.id) {
      authFetch(`${apiUrl}/api/messages/seen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ peer_id: person.id }),
      }).catch(() => {});
    }
  }, [
    apiUrl,
    authFetch,
    authToken,
    currentUserId,
    detailsVisible,
    followerIds,
    followingIds,
    newChatVisible,
    openSavedMessages,
    openedPost,
    showToast,
    viewedUser,
  ]);

  const persistMessageToBackend = useCallback(
    (peerId, tempId, bodyPayload) => {
      const meLow = String(currentUserId || '').trim().toLowerCase();
      const parts = peerId.includes(':')
        ? peerId.split(':').map((p) => p.trim()).filter(Boolean)
        : [];
      const isSelfChat = parts.length === 2
        ? parts[0].toLowerCase() === meLow && parts[1].toLowerCase() === meLow
        : String(peerId).trim().toLowerCase() === meLow;
      const targetKey = isSelfChat
        ? currentUserId
        : parts.length === 2
          ? parts.find((p) => p.toLowerCase() !== meLow) || peerId
          : peerId;
      const peerConversationId = isSelfChat
        ? `${currentUserId}:${currentUserId}`
        : peerId.includes(':')
          ? peerId
          : [currentUserId, peerId].sort().join(':');
      const recipient = !isSelfChat
        ? contactsRef.current.find((c) => String(c.id).toLowerCase() === String(targetKey).toLowerCase())
        : null;
      const encryptedText =
        !isSelfChat && bodyPayload.text && recipient?.public_key && e2eeKeyPairRef.current?.secretKey
          ? encryptMessageText(
              bodyPayload.text,
              recipient.public_key,
              e2eeKeyPairRef.current.secretKey
            )
          : bodyPayload.text;
      const rollbackOptimistic = (msgText) => {
        setConversationsMap((prev) => ({
          ...prev,
          [targetKey]: (prev[targetKey] || []).filter(
            (m) => m.id !== tempId && m.localKey !== tempId
          ),
        }));
        if (msgText) showToast(msgText, 'error');
      };
      authFetch(`${apiUrl}/api/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_id: peerConversationId,
          sender_id: currentUserId,
          client_id: tempId,
          ...bodyPayload,
          text: encryptedText,
        }),
      })
        .then(async (r) => {
          if (!r.ok) {
            let detail = 'Could not send message';
            try {
              const errData = await r.json();
              if (errData?.detail) detail = String(errData.detail);
            } catch {
              // ignore non-json error body
            }
            rollbackOptimistic(detail);
            return null;
          }
          return r.json();
        })
        .then((saved) => {
          if (!saved || !saved.id) return;
          setConversationsMap((prev) => {
            const list = prev[targetKey] || [];
            const alreadyReconciled = list.some(
              (m) => m.id === saved.id && m.localKey === tempId
            );
            if (alreadyReconciled) {
              return prev;
            }
            const hasSavedAlready = list.some((m) => m.id === saved.id);
            const updated = hasSavedAlready
              ? list.filter((m) => m.id !== tempId)
              : list.map((m) =>
                  m.id === tempId || m.localKey === tempId
                    ? {
                        ...m,
                        id: saved.id,
                        localKey: m.localKey || tempId,
                        reply_to_text: saved.reply_to_text ?? m.reply_to_text,
                        reply_to_sender: saved.reply_to_sender ?? m.reply_to_sender,
                        reaction: saved.reaction ?? m.reaction ?? null,
                        seen: isSelfChat ? true : Boolean(saved.seen ?? m.seen),
                        time: saved.time || m.time,
                        created_at: saved.created_at || m.created_at || new Date().toISOString(),
                      }
                    : m
                );
            return { ...prev, [targetKey]: updated };
          });
        })
        .catch(() => {
          rollbackOptimistic('Failed to send message. Check your connection.');
        });
    },
    [apiUrl, authFetch, currentUserId, showToast]
  );

  const sendMessage = (overrideText, replyContext = null, targetContactId = activeContact.id) => {
    const text = (typeof overrideText === 'string' ? overrideText : draft).trim();
    if (!text) return;
    const peerId = targetContactId || activeContact.id;
    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const timeLabel = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    setConversationsMap((prev) => ({
      ...prev,
      [peerId]: [
        ...(prev[peerId] || []),
        {
          id: tempId,
          localKey: tempId,
          from: 'me',
          text,
          reply_to_text: replyContext?.text || undefined,
          reply_to_sender: replyContext?.sender || undefined,
          reaction: null,
          time: timeLabel,
          created_at: new Date().toISOString(),
        },
      ],
    }));
    if (typeof overrideText !== 'string') setDraft('');
    persistMessageToBackend(peerId, tempId, {
      text,
      ...(replyContext?.text ? { reply_to_text: replyContext.text } : {}),
      ...(replyContext?.sender ? { reply_to_sender: replyContext.sender } : {}),
    });
  };

  const sendMeme = (
    memeUrl,
    captionText,
    targetContactId = activeContact.id,
    mediaType,
    replyContext = null
  ) => {
    const url = memeUrl;
    if (!url || !targetContactId) return;
    const resolvedType = mediaType || (isVideoMedia(url) ? 'video' : 'image');
    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const timeLabel = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    setConversationsMap((prev) => ({
      ...prev,
      [targetContactId]: [
        ...(prev[targetContactId] || []),
        {
          id: tempId,
          localKey: tempId,
          from: 'me',
          meme: url,
          media_type: resolvedType,
          text: captionText || undefined,
          reply_to_text: replyContext?.text || undefined,
          reply_to_sender: replyContext?.sender || undefined,
          reaction: null,
          time: timeLabel,
          created_at: new Date().toISOString(),
        },
      ],
    }));

    persistMessageToBackend(targetContactId, tempId, {
      meme_url: url,
      media_type: resolvedType,
      ...(captionText ? { text: captionText } : {}),
      ...(replyContext?.text ? { reply_to_text: replyContext.text } : {}),
      ...(replyContext?.sender ? { reply_to_sender: replyContext.sender } : {}),
    });
  };

  const handleReactMessage = useCallback(
    (msg, emoji = '❤️') => {
      if (!msg?.id) return;
      const convId = activeContact.id;
      const nextReaction = msg.reaction === emoji ? null : emoji;
      setConversationsMap((prev) => ({
        ...prev,
        [convId]: (prev[convId] || []).map((m) =>
          m.id === msg.id ? { ...m, reaction: nextReaction } : m
        ),
      }));
      if (Number.isInteger(msg.id)) {
        authFetch(`${apiUrl}/api/messages/${msg.id}/react`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reaction: emoji }),
        }).catch(() => {});
      }
    },
    [activeContact.id, apiUrl, authFetch]
  );

  const handleSubmitShareSheet = ({ targets, mediaUrl, mediaType, caption }) => {
    if (!Array.isArray(targets) || targets.length === 0) return;
    const hasMedia = Boolean(mediaUrl && String(mediaUrl).trim());
    const cleanText = String(caption || '').trim();
    if (!hasMedia && !cleanText) return;
    targets.forEach((person) => {
      if (hasMedia) {
        sendMeme(mediaUrl, caption, person.id, mediaType);
      } else {
        sendMessage(cleanText, null, person.id);
      }
    });
    showToast(
      targets.length === 1
        ? `Sent to ${targets[0].name}`
        : `Sent to ${targets.length} friends`
    );
  };

  const handlePersistComment = useCallback(
    async (post, commentPayload) => {
      if (!post?.id) return null;
      const text =
        typeof commentPayload === 'string'
          ? commentPayload.trim()
          : String(commentPayload?.text || '').trim();
      if (!text) return null;

      const parentId = typeof commentPayload === 'string' ? null : commentPayload?.parentId ?? null;
      const replyToAuthor =
        typeof commentPayload === 'string' ? null : commentPayload?.replyToAuthor ?? null;
      const tempId = `local-c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const nowIso = new Date().toISOString();

      const localObj = {
        id: tempId,
        post_id: post.id,
        parent_id: parentId,
        reply_to_author: replyToAuthor,
        author: profile.name || 'You',
        time: 'Just now',
        created_at: nowIso,
        likes: 0,
        text,
      };

      setLocalCommentsByPost((prev) => ({
        ...prev,
        [post.id]: [...(prev[post.id] || []), localObj],
      }));

      if (!post.isBackend) return localObj;

      try {
        const res = await authFetch(`${apiUrl}/api/feed/${post.id}/comments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            author: profile.name || 'You',
            text,
            ...(parentId != null ? { parent_id: parentId } : {}),
            ...(replyToAuthor ? { reply_to_author: replyToAuthor } : {}),
          }),
        });
        if (!res.ok) return localObj;
        const saved = await res.json();
        if (saved && saved.id != null) {
          setLocalCommentsByPost((prev) => ({
            ...prev,
            [post.id]: (prev[post.id] || []).map((c) => (c.id === tempId ? { ...c, ...saved } : c)),
          }));
        }
        return saved;
      } catch {
        return localObj;
      }
    },
    [apiUrl, authFetch, profile.name]
  );

  const handleToggleCommentLike = useCallback(
    (post, commentId) => {
      const willLike = !likedComments.has(commentId);
      setLikedComments((prev) => {
        const next = new Set(prev);
        if (willLike) {
          next.add(commentId);
        } else {
          next.delete(commentId);
        }
        return next;
      });
      if (post?.isBackend && Number.isInteger(commentId)) {
        authFetch(`${apiUrl}/api/comments/${commentId}/like`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ liked: willLike }),
        }).catch(() => {});
      }
    },
    [apiUrl, authFetch, likedComments]
  );

  const handleLoadMore = useCallback(async () => {
    if (loadingMoreFeedRef.current || !feedHasMoreRef.current) return;
    loadingMoreFeedRef.current = true;
    setLoadingMoreFeed(true);
    try {
      const offset = feedLengthRef.current;
      const res = await authFetch(`${apiUrl}/api/feed?limit=30&offset=${offset}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (Array.isArray(res)) {
        feedHasMoreRef.current = res.length >= 30;
        if (res.length > 0) {
          setFeed((prev) => {
            const existingIds = new Set(prev.map((p) => String(p.id)));
            const added = res
              .filter((p) => !existingIds.has(String(p.id)))
              .map((post) => ({
                ...post,
                isBackend: true,
                media_type: post.media_type || (isVideoMedia(post.meme) ? 'video' : 'image'),
                category:
                  post.category &&
                  !['trending', 'relatable'].includes(String(post.category).toLowerCase())
                    ? post.category
                    : post.media_type === 'video'
                      ? 'Video'
                      : 'Image',
                sampleComments: Array.isArray(post.sampleComments) ? post.sampleComments : [],
              }));
            return added.length > 0 ? [...prev, ...added] : prev;
          });
        }
      }
    } finally {
      loadingMoreFeedRef.current = false;
      setLoadingMoreFeed(false);
    }
  }, [apiUrl, authFetch]);

  const handleRefreshFeed = useCallback(async () => {
    setRefreshingFeed(true);
    try {
      const res = await authFetch(`${apiUrl}/api/feed?limit=30`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (Array.isArray(res)) {
        feedHasMoreRef.current = res.length >= 30;
        const mapped = res.map((post) => ({
          ...post,
          isBackend: true,
          media_type: post.media_type || (isVideoMedia(post.meme) ? 'video' : 'image'),
          category:
            post.category &&
            !['trending', 'relatable'].includes(String(post.category).toLowerCase())
              ? post.category
              : post.media_type === 'video'
              ? 'Video'
              : 'Image',
          sampleComments: Array.isArray(post.sampleComments) ? post.sampleComments : [],
        }));
        setFeed(mapped);
        safeCacheWrite(STORAGE_KEYS.CACHE_FEED, sanitizePostsForCache(mapped));
        setLocalCommentsByPost((prev) => {
          const next = {};
          Object.entries(prev).forEach(([pid, list]) => {
            const pending = (list || []).filter((c) => String(c.id).startsWith('local-c-'));
            if (pending.length > 0) next[pid] = pending;
          });
          return next;
        });
      }
    } finally {
      setRefreshingFeed(false);
    }
  }, [apiUrl, authFetch]);

  const handleRefreshChats = useCallback(async () => {
    setRefreshingChats(true);
    try {
      const [users, loadedStories, loadedPreviews, loadedNotifs] = await Promise.all([
        authFetch(`${apiUrl}/api/users?viewer_id=${encodeURIComponent(currentUserId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        authFetch(`${apiUrl}/api/stories?viewer_id=${encodeURIComponent(currentUserId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        authToken ? authFetch(`${apiUrl}/api/conversations/previews`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null),
        authToken ? authFetch(`${apiUrl}/api/notifications`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null),
      ]);
      if (Array.isArray(users) && users.length > 0) setContacts(normalizeContacts(users));
      if (Array.isArray(loadedStories)) setStories(loadedStories);
      if (loadedNotifs && Array.isArray(loadedNotifs.items)) setNotifications(loadedNotifs.items);
      if (loadedPreviews && typeof loadedPreviews === 'object' && !Array.isArray(loadedPreviews)) {
        const mySecret = e2eeKeyPairRef.current?.secretKey;
        const userList = Array.isArray(users) ? users : contactsRef.current;
        setConversationsMap((prev) => {
          const next = { ...prev };
          Object.entries(loadedPreviews).forEach(([peerId, p]) => {
            if (!peerId || !p) return;
            const existing = next[peerId] || [];
            if (existing.some((m) => m.id === p.id)) return;
            const peer = userList.find((u) => u.id === peerId);
            const decryptedText =
              p.text && peer?.public_key && mySecret
                ? decryptMessageText(p.text, peer.public_key, mySecret)
                : p.text;
            next[peerId] = [...existing, { ...p, text: decryptedText }];
          });
          return next;
        });
      }
    } finally {
      setRefreshingChats(false);
    }
  }, [apiUrl, authFetch, authToken, currentUserId]);

  const handleRefreshCommunity = useCallback(async () => {
    setRefreshingCommunity(true);
    try {
      const [loadedComms, users] = await Promise.all([
        authFetch(`${apiUrl}/api/communities?viewer_id=${encodeURIComponent(currentUserId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        authFetch(`${apiUrl}/api/users?viewer_id=${encodeURIComponent(currentUserId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (Array.isArray(loadedComms)) setCommunities(loadedComms);
      if (Array.isArray(users) && users.length > 0) setContacts(normalizeContacts(users));
    } finally {
      setRefreshingCommunity(false);
    }
  }, [apiUrl, authFetch, currentUserId]);

  const handleRefreshProfile = useCallback(async () => {
    setRefreshingProfile(true);
    try {
      const [loadedProfile, loadedPersonalPosts, followsData, loadedComms] = await Promise.all([
        authFetch(`${apiUrl}/api/profile/${encodeURIComponent(currentUserId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        authFetch(`${apiUrl}/api/profile/${encodeURIComponent(currentUserId)}/posts?limit=30`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        authFetch(`${apiUrl}/api/follows/${encodeURIComponent(currentUserId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        authFetch(`${apiUrl}/api/communities?viewer_id=${encodeURIComponent(currentUserId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (loadedProfile) {
        setProfile((prev) => {
          const next = {
            ...prev,
            name: loadedProfile.name || prev.name,
            handle: loadedProfile.handle || prev.handle,
            bio: loadedProfile.bio ?? prev.bio,
            link: loadedProfile.link ?? prev.link,
            avatar: loadedProfile.avatar || prev.avatar,
            avatar_url: loadedProfile.avatar_url !== undefined ? loadedProfile.avatar_url : prev.avatar_url,
            banner_url: loadedProfile.banner_url !== undefined ? loadedProfile.banner_url : prev.banner_url,
            color: loadedProfile.color || prev.color,
            role: loadedProfile.role || prev.role,
          };
          safeCacheWrite(STORAGE_KEYS.CACHE_PROFILE, next);
          return next;
        });
      }
      if (Array.isArray(loadedPersonalPosts)) {
        const mapped = loadedPersonalPosts.map((p) => normalizeFeedPost(p, currentUserId));
        setPersonalFeed(mapped);
        safeCacheWrite(STORAGE_KEYS.CACHE_PERSONAL_POSTS, sanitizePostsForCache(mapped));
      }
      if (followsData && Array.isArray(followsData.following_ids)) {
        setFollowingIds(new Set(followsData.following_ids));
      }
      if (followsData && Array.isArray(followsData.follower_ids)) {
        setFollowerIds(new Set(followsData.follower_ids));
      }
      if (Array.isArray(loadedComms)) {
        setCommunities(loadedComms);
        safeCacheWrite(STORAGE_KEYS.CACHE_COMMUNITIES, loadedComms);
      }
    } finally {
      setRefreshingProfile(false);
    }
  }, [apiUrl, authFetch, currentUserId]);

  const handleRefreshNotifications = useCallback(async () => {
    setRefreshingNotifs(true);
    try {
      const data = await authFetch(`${apiUrl}/api/notifications`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (data && Array.isArray(data.items)) setNotifications(data.items);
    } finally {
      setRefreshingNotifs(false);
    }
  }, [apiUrl, authFetch]);

  const handleToggleLike = (id, forceLike = false) => {
    const alreadyLiked = liked.has(id);
    if (forceLike && alreadyLiked) return;
    const willLike = forceLike ? true : !alreadyLiked;
    const targetPost =
      feed.find((p) => p.id === id) || personalFeed.find((p) => p.id === id);
    setLiked((prev) => {
      const next = new Set(prev);
      if (willLike) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
    if (targetPost?.isBackend) {
      authFetch(`${apiUrl}/api/feed/${id}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liked: willLike }),
      })
        .then(async (res) => {
          if (!res.ok) {
            setLiked((prev) => {
              const next = new Set(prev);
              if (alreadyLiked) next.add(id);
              else next.delete(id);
              return next;
            });
            showToast('Could not update like.');
            return;
          }
          const data = await res.json().catch(() => null);
          if (data && typeof data.likes === 'number') {
            const adjustedBase = Math.max(0, data.likes - (willLike ? 1 : 0));
            const patchLikes = (list) =>
              list.map((p) => (p.id === id ? { ...p, likes: adjustedBase } : p));
            setFeed(patchLikes);
            setPersonalFeed(patchLikes);
          }
        })
        .catch(() => {
          setLiked((prev) => {
            const next = new Set(prev);
            if (alreadyLiked) next.add(id);
            else next.delete(id);
            return next;
          });
          showToast('Could not update like.');
        });
    }
  };

  const toggleMuteContact = useCallback(
    (person) => {
      if (!person?.id) return;
      setMutedIds((prev) => {
        const next = new Set(prev);
        if (next.has(person.id)) {
          next.delete(person.id);
          showToast(`Unmuted ${person.name}`);
        } else {
          next.add(person.id);
          showToast(`Muted ${person.name}`);
        }
        AsyncStorage.setItem(STORAGE_KEYS.MUTED, JSON.stringify(Array.from(next))).catch(
          () => {}
        );
        return next;
      });
    },
    [showToast]
  );

  const handleDeleteMessages = useCallback(
    async (peerId, deletePayload) => {
      if (!peerId || !currentUserId || !deletePayload?.mode) return;
      const isSelf =
        String(peerId).trim().toLowerCase() === String(currentUserId).trim().toLowerCase();
      const convId = isSelf
        ? `${currentUserId}:${currentUserId}`
        : [currentUserId, peerId].sort().join(':');
      try {
        const res = await authFetch(
          `${apiUrl}/api/conversations/${encodeURIComponent(convId)}/messages/delete`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(deletePayload),
          }
        );
        if (!res.ok) {
          let detail = 'Could not delete messages';
          try {
            const err = await res.json();
            if (err?.detail) detail = String(err.detail);
          } catch { /* ignore */ }
          showToast(detail, 'error');
          return;
        }
        const data = await res.json();
        const deletedIds = new Set((data?.ids || []).map((x) => String(x)));
        if (deletedIds.size > 0) {
          setConversationsMap((prev) => ({
            ...prev,
            [peerId]: (prev[peerId] || []).filter((m) => !deletedIds.has(String(m.id))),
          }));
        }
        const cnt = Number(data?.deleted_count ?? deletedIds.size);
        showToast(cnt > 0 ? `Deleted ${cnt} message${cnt === 1 ? '' : 's'}` : 'No messages deleted');
      } catch {
        showToast('Could not delete messages. Check your connection.', 'error');
      }
    },
    [apiUrl, authFetch, currentUserId, showToast]
  );

  const handleToggleBlock = useCallback(
    async (person, shouldBlock) => {
      if (!person?.id || !authToken) return;
      try {
        const res = await authFetch(`${apiUrl}/api/users/${encodeURIComponent(person.id)}/block`, {
          method: shouldBlock ? 'POST' : 'DELETE',
        });
        if (!res.ok) {
          showToast(shouldBlock ? 'Could not block user' : 'Could not unblock user', 'error');
          return;
        }
        setContacts((prev) =>
          prev.map((c) =>
            String(c.id).toLowerCase() === String(person.id).toLowerCase()
              ? {
                  ...c,
                  is_blocked: Boolean(shouldBlock),
                  blocked_by_me: Boolean(shouldBlock),
                  ...(shouldBlock ? { is_following: false, follows_viewer: false, unread: 0 } : {}),
                }
              : c
          )
        );
        if (shouldBlock) {
          setFollowingIds((prev) => {
            const next = new Set(prev);
            next.delete(person.id);
            return next;
          });
          setFollowerIds((prev) => {
            const next = new Set(prev);
            next.delete(person.id);
            return next;
          });
          showToast(`Blocked ${person.name || 'user'}`);
        } else {
          showToast(`Unblocked ${person.name || 'user'}`);
        }
      } catch {
        showToast('Network error while updating block status', 'error');
      }
    },
    [apiUrl, authFetch, authToken, showToast]
  );

  const handleToggleFollow = useCallback(
    async (targetOrHandle) => {
      const candidate =
        typeof targetOrHandle === 'string'
          ? contacts.find(
              (c) =>
                c.id === targetOrHandle ||
                c.handle?.toLowerCase() === targetOrHandle.toLowerCase()
            )
          : contacts.find(
              (c) =>
                (targetOrHandle?.id && c.id === targetOrHandle.id) ||
                (targetOrHandle?.handle &&
                  c.handle?.toLowerCase() === targetOrHandle.handle.toLowerCase())
            ) || targetOrHandle;

      if (!candidate?.id || candidate.id === currentUserId) return;

      const targetId = candidate.id;
      const targetName = candidate.name || targetId;
      const wasFollowing = followingIds.has(targetId);
      const willFollow = !wasFollowing;
      const delta = willFollow ? 1 : -1;

      setFollowingIds((prev) => {
        const next = new Set(prev);
        if (willFollow) {
          next.add(targetId);
        } else {
          next.delete(targetId);
        }
        AsyncStorage.setItem(
          STORAGE_KEYS.FOLLOWING,
          JSON.stringify(Array.from(next))
        ).catch(() => {});
        return next;
      });
      setContacts((prev) =>
        prev.map((c) =>
          c.id === targetId
            ? {
                ...c,
                is_following: willFollow,
                followers_count: Math.max(0, Number(c.followers_count || 0) + delta),
              }
            : c
        )
      );
      showToast(willFollow ? `Following ${targetName}` : `Unfollowed ${targetName}`);

      try {
        const res = await authFetch(`${apiUrl}/api/users/${targetId}/follow`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            follower_id: currentUserId,
            following: willFollow,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setFollowingIds((prev) => {
            const next = new Set(prev);
            if (data.is_following) {
              next.add(targetId);
            } else {
              next.delete(targetId);
            }
            AsyncStorage.setItem(
              STORAGE_KEYS.FOLLOWING,
              JSON.stringify(Array.from(next))
            ).catch(() => {});
            return next;
          });
          setContacts((prev) =>
            prev.map((c) =>
              c.id === targetId
                ? {
                    ...c,
                    is_following: Boolean(data.is_following),
                    follows_viewer:
                      typeof data.follows_viewer === 'boolean'
                        ? data.follows_viewer
                        : c.follows_viewer,
                    followers_count: Number(data.followers_count ?? c.followers_count ?? 0),
                  }
                : c
            )
          );
        } else {
          setFollowingIds((prev) => {
            const next = new Set(prev);
            if (wasFollowing) {
              next.add(targetId);
            } else {
              next.delete(targetId);
            }
            AsyncStorage.setItem(
              STORAGE_KEYS.FOLLOWING,
              JSON.stringify(Array.from(next))
            ).catch(() => {});
            return next;
          });
          setContacts((prev) =>
            prev.map((c) =>
              c.id === targetId
                ? {
                    ...c,
                    is_following: wasFollowing,
                    followers_count: Math.max(0, Number(c.followers_count || 0) - delta),
                  }
                : c
            )
          );
          showToast('Could not update follow status', 'error');
        }
      } catch {
        // Offline demo mode keeps optimistic local state
      }
    },
    [apiUrl, authFetch, contacts, currentUserId, followingIds, showToast]
  );

  const handleToggleSavePost = useCallback(
    (item) => {
      const url = String(item?.url || item?.meme || '').trim();
      if (!url) return;
      setSavedPosts((prev) => {
        const exists = prev.some((p) => (p.url || p.meme) === url);
        const next = exists
          ? prev.filter((p) => (p.url || p.meme) !== url)
          : [
              {
                key: item.key || `saved-${Date.now()}-${url}`,
                url,
                media_type: item.media_type || (isVideoMedia(url) ? 'video' : 'image'),
                title: item.title || item.caption || 'Saved post',
                subtitle: item.subtitle || '',
                author: item.author || item.name || 'Creator',
                handle: item.handle || '',
                savedAt: new Date().toISOString(),
              },
              ...prev,
            ];
        AsyncStorage.setItem('onchatt_saved_posts_v1', JSON.stringify(next)).catch(() => {});
        if (authToken) {
          if (exists) {
            authFetch(`${apiUrl}/api/me/saved?url=${encodeURIComponent(url)}`, {
              method: 'DELETE',
            }).catch(() => {});
          } else {
            authFetch(`${apiUrl}/api/me/saved`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url,
                media_type: item.media_type || (isVideoMedia(url) ? 'video' : 'image'),
                title: String(item.title || item.caption || 'Saved post').slice(0, 280),
                author: String(item.author || item.name || 'Creator').slice(0, 80),
              }),
            }).catch(() => {});
          }
        }
        showToast(exists ? 'Removed from saved' : 'Saved to collection');
        return next;
      });
    },
    [apiUrl, authFetch, authToken, showToast]
  );

  const handleCreateFeedPost = useCallback(
    async ({
      memeUrl,
      mediaType = 'image',
      caption,
      category = 'Image',
      mediaItems,
      location,
      hideLikeCount,
      commentsDisabled,
    }) => {
      const cleanCaption = String(caption || '').trim();
      const sourceItems =
        Array.isArray(mediaItems) && mediaItems.length > 0
          ? mediaItems
          : memeUrl
            ? [{ url: memeUrl, media_type: mediaType }]
            : [];
      const apiItems = sourceItems
        .slice(0, 10)
        .map((item) => {
          const url = String(item.url || item.uri || '').trim();
          if (!url) return null;
          return {
            url,
            media_type:
              item.media_type ||
              (isVideoMedia(url) || String(item.media_type || '').toLowerCase() === 'video'
                ? 'video'
                : 'image'),
            alt_text: item.alt_text || null,
            width: item.width ?? null,
            height: item.height ?? null,
            duration: item.duration ?? null,
          };
        })
        .filter(Boolean);
      if (!cleanCaption || apiItems.length === 0) return null;

      const resolvedType =
        apiItems[0].media_type === 'video' || isVideoMedia(apiItems[0].url)
          ? 'video'
          : 'image';
      const resolvedCategory =
        resolvedType === 'video'
          ? 'Video'
          : category && !['trending', 'relatable'].includes(String(category).toLowerCase())
          ? category
          : 'Image';

      try {
        const res = await authFetch(`${apiUrl}/api/feed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            author_id: currentUserId,
            name: profile.name || 'Kalpesh Singh',
            handle: profile.handle || '@kalpesh',
            meme_url: apiItems[0].url,
            media_type: resolvedType,
            media_items: apiItems,
            caption: cleanCaption,
            category: resolvedCategory,
            location: location || null,
            hide_like_count: Boolean(hideLikeCount),
            comments_disabled: Boolean(commentsDisabled),
          }),
        });
        if (res.ok) {
          const created = await res.json();
          const normalized = normalizeFeedPost(created, currentUserId);
          setFeed((prev) => (prev.some((p) => p.id === normalized.id) ? prev : [normalized, ...prev]));
          setPersonalFeed((prev) => (prev.some((p) => p.id === normalized.id) ? prev : [normalized, ...prev]));
          showToast('Post shared to Explore!');
          return normalized;
        }
        const errData = await res.json().catch(() => null);
        showToast(errData?.detail || 'Could not publish post', 'error');
        return null;
      } catch {
        showToast('Network error — post could not be published', 'error');
        return null;
      }
    },
    [apiUrl, authFetch, currentUserId, profile.name, profile.handle, showToast]
  );

  const applyPostUpdate = useCallback(
    (post) => {
      const replace = (list) =>
        list.map((p) => (p.id === post.id ? post : p));
      setFeed((prev) => replace(prev));
      setPersonalFeed((prev) => replace(prev));
      setOpenedPost((prev) => (prev && prev.id === post.id ? post : prev));
    },
    []
  );

  const removePostFromLists = useCallback((postId) => {
    setFeed((prev) => prev.filter((p) => p.id !== postId));
    setPersonalFeed((prev) => prev.filter((p) => p.id !== postId));
    setOpenedPost((prev) => (prev && prev.id === postId ? null : prev));
  }, []);

  const handleUpdateFeedPost = useCallback(
    async (postId, updates) => {
      const body = {};
      if (updates.caption !== undefined) body.caption = String(updates.caption || '').trim();
      if (updates.category !== undefined) body.category = updates.category;
      if (updates.location !== undefined) body.location = updates.location;
      if (typeof updates.hide_like_count === 'boolean')
        body.hide_like_count = updates.hide_like_count;
      if (typeof updates.comments_disabled === 'boolean')
        body.comments_disabled = updates.comments_disabled;
      if (typeof updates.pinned === 'boolean') body.pinned = updates.pinned;
      if (Array.isArray(updates.media_items)) {
        body.media_items = updates.media_items.slice(0, 10).map((item) => ({
          url: String(item.url || item.uri || '').trim(),
          media_type: item.media_type || (isVideoMedia(item.url) ? 'video' : 'image'),
          alt_text: item.alt_text || null,
        }));
      }
      if (!Object.keys(body).length) return false;
      if (body.caption === '') return false;

      try {
        const res = await authFetch(`${apiUrl}/api/feed/${postId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          showToast(errData?.detail || 'Could not update post', 'error');
          return false;
        }
        const updated = normalizeFeedPost(await res.json(), currentUserId);
        applyPostUpdate(updated);
        showToast('Post updated');
        return updated;
      } catch {
        // Allow local edit when backend is unreachable
        const local = {
          ...(feed.find((p) => p.id === postId) || {}),
          ...body,
          id: postId,
        };
        if (body.caption) local.caption = body.caption;
        applyPostUpdate(local);
        showToast('Post updated');
        return true;
      }
    },
    [apiUrl, authFetch, currentUserId, applyPostUpdate, feed, showToast]
  );

  const handleReportPost = useCallback(
    (postId) => {
      if (postId == null) return;
      setFeed((prev) => prev.filter((p) => p.id !== postId));
      setPersonalFeed((prev) => prev.filter((p) => p.id !== postId));
      setOpenedPost((prev) => (prev && prev.id === postId ? null : prev));
      if (authToken) {
        authFetch(`${apiUrl}/api/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entity_type: 'post',
            entity_id: String(postId),
            reason: 'Inappropriate content',
          }),
        }).catch(() => {});
      }
      showToast('Post reported & hidden');
    },
    [apiUrl, authFetch, authToken]
  );

  const handleDeleteFeedPost = useCallback(
    async (postId) => {
      try {
        const res = await authFetch(`${apiUrl}/api/feed/${postId}`, {
          method: 'DELETE',
        });
        if (!res.ok && res.status !== 404) {
          const errData = await res.json().catch(() => null);
          showToast(errData?.detail || 'Could not delete post', 'error');
          return false;
        }
      } catch {
        // Allow local removal when backend is unreachable
      }
      removePostFromLists(postId);
      showToast('Post moved to Recently Deleted');
      return true;
    },
    [apiUrl, authFetch, removePostFromLists, showToast]
  );

  const handleArchivePost = useCallback(
    async (postId, mode = 'archive') => {
      const action =
        mode === 'unarchive' ? 'unarchive' : mode === 'restore' ? 'restore' : 'archive';
      try {
        const res = await authFetch(`${apiUrl}/api/feed/${postId}/${action}`, {
          method: 'POST',
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          showToast(errData?.detail || 'Could not update post', 'error');
          return false;
        }
        const updated = normalizeFeedPost(await res.json(), currentUserId);
        if (action === 'archive') {
          removePostFromLists(postId);
          showToast('Post archived');
        } else {
          setFeed((prev) => [updated, ...prev.filter((p) => p.id !== updated.id)]);
          setPersonalFeed((prev) => [updated, ...prev.filter((p) => p.id !== updated.id)]);
          setOpenedPost((prev) => (prev && prev.id === updated.id ? updated : prev));
          setArchiveItems((prev) => prev.filter((p) => p.id !== updated.id));
          showToast(
            action === 'unarchive'
              ? 'Post restored to your profile'
              : 'Post moved back from Recently Deleted'
          );
        }
        return true;
      } catch {
        showToast('Could not update post', 'error');
        return false;
      }
    },
    [apiUrl, authFetch, currentUserId, removePostFromLists, applyPostUpdate, handleRefreshFeed, showToast]
  );

  const openArchive = useCallback(async () => {
    setArchiveVisible(true);
    setArchiveLoading(true);
    try {
      const res = await authFetch(`${apiUrl}/api/me/archived-posts?limit=100`);
      if (!res.ok) throw new Error('archive failed');
      const data = await res.json();
      setArchiveItems(Array.isArray(data.items) ? data.items : []);
    } catch {
      setArchiveItems([]);
      showToast('Could not load archive', 'error');
    } finally {
      setArchiveLoading(false);
    }
  }, [apiUrl, authFetch, showToast]);

  const handleSaveProfile = (updated) => {
    const cleanName = (updated.name || profile.name).trim();
    const initials =
      cleanName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join('') || 'U';
    if (updated.color) {
      AsyncStorage.setItem(STORAGE_KEYS.PROFILE_COLOR, updated.color).catch(() => {});
    }
    if (updated.avatar_url !== undefined) {
      AsyncStorage.setItem(
        STORAGE_KEYS.PROFILE_AVATAR_URL,
        updated.avatar_url || ''
      ).catch(() => {});
    }
    if (updated.banner_url !== undefined) {
      AsyncStorage.setItem(
        STORAGE_KEYS.PROFILE_BANNER_URL,
        updated.banner_url || ''
      ).catch(() => {});
    }
    setProfile((prev) => ({
      ...prev,
      ...updated,
      name: cleanName,
      avatar: initials,
      avatar_url:
        updated.avatar_url !== undefined ? updated.avatar_url : prev.avatar_url,
      banner_url:
        updated.banner_url !== undefined ? updated.banner_url : prev.banner_url,
    }));
    const syncAuthorMeta = (list) =>
      list.map((p) =>
        p.author_id === currentUserId
          ? {
              ...p,
              name: cleanName,
              handle: updated.handle || p.handle,
              avatar_url:
                updated.avatar_url !== undefined ? updated.avatar_url : p.avatar_url,
              author_color: updated.color || p.author_color,
            }
          : p
      );
    setFeed(syncAuthorMeta);
    setPersonalFeed(syncAuthorMeta);
    setContacts((prev) =>
      prev.map((c) =>
        String(c.id).toLowerCase() === String(currentUserId).toLowerCase()
          ? {
              ...c,
              name: cleanName,
              handle: updated.handle || c.handle,
              bio: updated.bio ?? c.bio,
              avatar_url:
                updated.avatar_url !== undefined ? updated.avatar_url : c.avatar_url,
              banner_url:
                updated.banner_url !== undefined ? updated.banner_url : c.banner_url,
              color: updated.color || c.color,
            }
          : c
      )
    );
    authFetch(`${apiUrl}/api/profile/${currentUserId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: cleanName,
        handle: updated.handle,
        bio: updated.bio,
        link: updated.link,
        role: updated.role || profile.role,
        avatar_url:
          updated.avatar_url !== undefined ? updated.avatar_url : profile.avatar_url,
        banner_url:
          updated.banner_url !== undefined ? updated.banner_url : profile.banner_url,
        color: updated.color || profile.color,
      }),
    })
      .then((res) => {
        if (!res.ok) {
          showToast('Could not save profile to server');
          return null;
        }
        return res.json();
      })
      .then((saved) => {
        if (saved && saved.user_id) {
          if (saved.avatar_url !== undefined) {
            AsyncStorage.setItem(STORAGE_KEYS.PROFILE_AVATAR_URL, saved.avatar_url || '').catch(() => {});
          }
          if (saved.banner_url !== undefined) {
            AsyncStorage.setItem(STORAGE_KEYS.PROFILE_BANNER_URL, saved.banner_url || '').catch(() => {});
          }
          setProfile((prev) => ({
            ...prev,
            avatar_url: saved.avatar_url !== undefined ? saved.avatar_url : prev.avatar_url,
            banner_url: saved.banner_url !== undefined ? saved.banner_url : prev.banner_url,
          }));
        }
      })
      .catch(() => {
        showToast('Offline — profile saved locally');
      });
    showToast('Profile updated');
  };

  const handleLoadCommunityPosts = useCallback(
    async (communityId) => {
      try {
        const res = await authFetch(`${apiUrl}/api/communities/${communityId}/posts`);
        if (res.ok) {
          const rows = await res.json();
          if (Array.isArray(rows)) {
            setCommunityPostsById((prev) => ({ ...prev, [communityId]: rows }));
          }
        }
      } catch {
        // Offline fallback keeps local state
      }
    },
    [apiUrl, authFetch]
  );

  const handleCreateCommunity = useCallback(
    async ({
      name,
      category = 'Open',
      description = '',
      bannerColor = '#000000',
      bannerUrl = '',
      privacy = 'open',
      allowMemberPosts = true,
      allowComments = true,
    }) => {
      try {
        const res = await authFetch(`${apiUrl}/api/communities`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            category,
            description,
            banner_color: bannerColor,
            banner_url: bannerUrl || '',
            privacy,
            allow_member_posts: Boolean(allowMemberPosts),
            allow_comments: Boolean(allowComments),
            host_id: currentUserId,
            host_name: profile.name || 'Kalpesh Singh',
            host_role: profile.role || 'Member',
          }),
        });
        if (res.ok) {
          const created = await res.json();
          setCommunities((prev) =>
            prev.some((c) => c.id === created.id) ? prev : [created, ...prev]
          );
          setCommunityPostsById((prev) => ({ ...prev, [created.id]: [] }));
          showToast(`Launched ${created.name}!`);
          return created;
        }
        const errData = await res.json().catch(() => null);
        showToast(errData?.detail || 'Could not create community.');
        return null;
      } catch {
        showToast('Network error — could not create community.');
        return null;
      }
    },
    [apiUrl, authFetch, currentUserId, profile.name, profile.role, showToast]
  );

  const handleToggleJoinCommunity = useCallback(
    async (comm) => {
      if (!comm?.id) return;
      const willJoin = !comm.is_joined;
      const delta = willJoin ? 1 : -1;
      setCommunities((prev) =>
        prev.map((c) =>
          c.id === comm.id
            ? {
                ...c,
                is_joined: willJoin,
                members_count: Math.max(1, (c.members_count || 1) + delta),
              }
            : c
        )
      );
      showToast(willJoin ? `Joined ${comm.name}` : `Left ${comm.name}`);
      try {
        const res = await authFetch(`${apiUrl}/api/communities/${comm.id}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: currentUserId, joined: willJoin }),
        });
        if (res.ok) {
          const data = await res.json();
          setCommunities((prev) =>
            prev.map((c) =>
              c.id === comm.id
                ? {
                    ...c,
                    is_joined: Boolean(data.is_joined),
                    members_count: Number(data.members_count ?? c.members_count),
                  }
                : c
            )
          );
        }
      } catch {
        // Offline fallback keeps optimistic state
      }
    },
    [apiUrl, authFetch, currentUserId, showToast]
  );

  const handleCreateCommunityPost = useCallback(
    async (communityId, { kind = 'Update', text, mediaUrl = null, mediaType = 'image' }) => {
      if (!communityId || !text) return null;
      try {
        const res = await authFetch(`${apiUrl}/api/communities/${communityId}/posts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            author_id: currentUserId,
            author_name: profile.name || 'Kalpesh Singh',
            author_handle: profile.handle || '@kalpesh',
            author_role: profile.role || 'Creator',
            kind,
            text,
            media_url: mediaUrl,
            media_type: mediaType,
          }),
        });
        if (res.ok) {
          const created = await res.json();
          setCommunityPostsById((prev) => {
            const existing = prev[communityId] || [];
            if (existing.some((p) => p.id === created.id)) return prev;
            return { ...prev, [communityId]: [created, ...existing] };
          });
          setCommunities((prev) =>
            prev.map((c) =>
              c.id === communityId
                ? {
                    ...c,
                    posts_count:
                      typeof created.posts_count === 'number'
                        ? created.posts_count
                        : (c.posts_count || 0) + 1,
                  }
                : c
            )
          );
          showToast('Posted to club!');
          return created;
        }
        const errData = await res.json().catch(() => null);
        showToast(errData?.detail || 'Could not publish club post.');
        return null;
      } catch {
        showToast('Network error — could not publish club post.');
        return null;
      }
    },
    [apiUrl, authFetch, currentUserId, profile.handle, profile.name, profile.role, showToast]
  );

  const handleToggleCommunityPostLike = useCallback(
    (cpost) => {
      if (!cpost?.id) return;
      const willLike = !likedCommunityPosts.has(cpost.id);
      setLikedCommunityPosts((prev) => {
        const next = new Set(prev);
        if (willLike) {
          next.add(cpost.id);
        } else {
          next.delete(cpost.id);
        }
        return next;
      });
      authFetch(`${apiUrl}/api/community-posts/${cpost.id}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liked: willLike }),
      }).catch(() => {});
    },
    [apiUrl, authFetch, likedCommunityPosts]
  );

  const handleCreateStory = useCallback(
    async ({ caption = '', mediaUrl = null, mediaType = 'text', bgColor = '#6258e8' }) => {
      try {
        const res = await authFetch(`${apiUrl}/api/stories`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            author_id: currentUserId,
            author_name: profile.name || 'Kalpesh Singh',
            author_handle: profile.handle || '@kalpesh',
            author_avatar: profile.avatar || 'KS',
            author_color: profile.color || '#6258e8',
            caption,
            media_url: mediaUrl,
            media_type: mediaType,
            bg_color: bgColor,
          }),
        });
        if (res.ok) {
          const created = await res.json();
          setStories((prev) =>
            prev.some((s) => s.id === created.id) ? prev : [created, ...prev]
          );
          showToast('Story added!');
          return created;
        }
        const errData = await res.json().catch(() => null);
        showToast(errData?.detail || 'Could not publish story.');
        return null;
      } catch {
        showToast('Network error — could not publish story.');
        return null;
      }
    },
    [apiUrl, authFetch, currentUserId, profile.avatar, profile.color, profile.handle, profile.name, showToast]
  );

  const handleMarkStoryViewed = useCallback(
    (storyId) => {
      if (!storyId) return;
      setStories((prev) =>
        prev.map((s) => (s.id === storyId ? { ...s, viewed_by_me: true } : s))
      );
      if (Number.isInteger(storyId)) {
        authFetch(`${apiUrl}/api/stories/${storyId}/view`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ viewer_id: currentUserId }),
        }).catch(() => {});
      }
    },
    [apiUrl, authFetch, currentUserId]
  );

  const handleDeleteStory = useCallback(
    (storyId) => {
      if (!storyId) return;
      setStories((prev) => prev.filter((s) => s.id !== storyId));
      setStoryViewerState(null);
      showToast('Story removed');
      if (Number.isInteger(storyId)) {
        authFetch(`${apiUrl}/api/stories/${storyId}?author_id=${currentUserId}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
    },
    [apiUrl, authFetch, currentUserId, showToast]
  );

  const handleReplyToStory = (story, replyBody) => {
    if (!story?.author_id || !replyBody) return;
    sendMessage(
      replyBody,
      {
        text: `Story · ${story.caption || (story.media_type === 'video' ? 'Video' : 'Photo')}`,
        sender: story.author_name,
      },
      story.author_id
    );
    showToast(`Replied to ${story.author_name}`);
  };

  const handleOpenNotification = (notif) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, unread: false } : n))
    );
    const actorId = notif.targetUserId || notif.actor_id;
    const entityType = String(notif.entity_type || '').toLowerCase();
    const ntype = String(notif.type || '').toLowerCase();

    if (entityType === 'chat' || ntype === 'message' || ntype === 'reaction') {
      const target = contacts.find((c) => c.id === actorId);
      if (target) {
        openChatWithContact(target);
        return;
      }
    }
    if (entityType === 'post' || ntype === 'like' || ntype === 'comment') {
      const postId = Number(notif.entity_id);
      const matchPost =
        feed.find((p) => Number(p.id) === postId) ||
        personalFeed.find((p) => Number(p.id) === postId);
      if (matchPost) {
        setOpenedPost(matchPost);
        return;
      }
      setInChatRoom(false);
      switchTabSmooth('Explore');
      return;
    }
    if (entityType === 'user' || ntype === 'follow' || ntype === 'follow_accept') {
      const target =
        contacts.find((c) => c.id === actorId) ||
        (actorId ? { id: actorId, name: notif.actor, avatar: notif.avatar, color: notif.color } : null);
      if (target) {
        openUserProfile(target);
        return;
      }
    }
    if (notif.targetTab) {
      setInChatRoom(false);
      switchTabSmooth(notif.targetTab);
    }
  };

  const navTabs = [
    { id: 'Chats', label: 'Chats', icon: 'chatbubbles-outline', activeIcon: 'chatbubbles', badge: unreadChatsCount },
    { id: 'Explore', label: 'Explore', icon: 'compass-outline', activeIcon: 'compass', badge: 0 },
    { id: 'Notifications', label: '', icon: 'grid-outline', activeIcon: 'grid', badge: 0 },
    { id: 'Community', label: 'Community', icon: 'people-outline', activeIcon: 'people', badge: 0 },
    { id: 'Profile', label: 'Profile', icon: 'person-circle-outline', activeIcon: 'person-circle', badge: 0 },
  ];

  const activeFullPost = useMemo(() => {
    if (!openedPost) return null;
    return (
      feed.find((p) => p.id === openedPost.id) ||
      personalFeed.find((p) => p.id === openedPost.id) ||
      openedPost
    );
  }, [openedPost, feed, personalFeed]);

  const showBottomTabs =
    !activeFullPost &&
    currentPagerPage !== 'AddStory' &&
    !(activeTab === 'Chats' && inChatRoom);

  useEffect(() => {
    if (!authToken) {
      didInitPagerRef.current = false;
      programmaticTargetIdxRef.current = null;
    }
  }, [authToken]);

  const handlePagerLayout = useCallback(() => {
    const idx = Math.max(0, PAGER_ORDER.indexOf(currentPagerPage));
    if (!didInitPagerRef.current || lastWidthRef.current !== screenWidth) {
      didInitPagerRef.current = true;
      lastWidthRef.current = screenWidth;
      tabPagerRef.current?.scrollTo({
        x: idx * screenWidth,
        animated: false,
      });
    }
  }, [currentPagerPage, screenWidth]);

  const switchTabSmooth = useCallback(
    (nextTab) => {
      const nextIdx = PAGER_ORDER.indexOf(nextTab);
      if (nextIdx === -1) return;
      programmaticTargetIdxRef.current = nextIdx;
      setInChatRoom(false);
      setChatSearchOpen(false);
      setCurrentPagerPage(nextTab);
      setActiveTab(nextTab === 'AddStory' ? 'Chats' : nextTab);
      tabPagerRef.current?.scrollTo({ x: nextIdx * screenWidth, animated: true });
    },
    [screenWidth]
  );

  const openCameraMode = useCallback(
    (targetMode = 'STORY', communityId = null) => {
      setCameraTargetCommunityId(communityId || null);
      setCreatorInitialMode(targetMode === 'POST' ? 'POST' : 'STORY');
      setCreatorModeTick((n) => n + 1);
      switchTabSmooth('AddStory');
    },
    [switchTabSmooth]
  );

  const handleTabScroll = useCallback(
    (event) => {
      if (programmaticTargetIdxRef.current !== null) return;
      const offsetX = event.nativeEvent.contentOffset.x;
      const idx = Math.round(offsetX / Math.max(1, screenWidth));
      const page = PAGER_ORDER[Math.max(0, Math.min(PAGER_ORDER.length - 1, idx))];
      if (!page || page === 'AddStory') return;
      if (page !== activeTab) {
        setActiveTab(page);
      }
    },
    [activeTab, screenWidth]
  );

  const handleScrollBeginDrag = useCallback(() => {
    programmaticTargetIdxRef.current = null;
  }, []);

  const handleTabMomentumEnd = useCallback(
    (event) => {
      const offsetX = event.nativeEvent.contentOffset.x;
      const idx = Math.round(offsetX / Math.max(1, screenWidth));
      const clampedIdx = Math.max(0, Math.min(PAGER_ORDER.length - 1, idx));
      if (
        programmaticTargetIdxRef.current !== null &&
        clampedIdx === programmaticTargetIdxRef.current
      ) {
        programmaticTargetIdxRef.current = null;
      } else if (programmaticTargetIdxRef.current !== null) {
        programmaticTargetIdxRef.current = null;
      }
      const page = PAGER_ORDER[clampedIdx];
      if (page) {
        setCurrentPagerPage(page);
        if (page !== 'AddStory' && page !== activeTab) {
          setActiveTab(page);
        }
      }
    },
    [activeTab, screenWidth]
  );

  if (!fontsLoaded && !fontError) {
    return null;
  }
  if (!authHydrated) {
    return null;
  }
  if (!authToken) {
    return (
      <AuthScreen
        apiUrl={apiUrl}
        theme={theme}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: theme.canvas }]}
      edges={['top', 'bottom', 'left', 'right']}
    >
      <StatusBar style={darkMode ? 'light' : 'dark'} />

      <View style={styles.rootStack}>
        <View style={styles.screenArea}>
          <ScrollView
            ref={tabPagerRef}
            horizontal
            pagingEnabled
            bounces={false}
            overScrollMode="never"
            scrollEnabled={!inChatRoom && !activeFullPost && !pagerScrollLocked}
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onLayout={handlePagerLayout}
            onScrollBeginDrag={handleScrollBeginDrag}
            onScroll={handleTabScroll}
            onMomentumScrollEnd={handleTabMomentumEnd}
            style={styles.pagerScroll}
          >
            <View style={{ width: screenWidth, flex: 1 }}>
              <InstagramStoryCreator
                isActive={currentPagerPage === 'AddStory' && !inChatRoom && !activeFullPost}
                initialMode={creatorInitialMode}
                modeTrigger={creatorModeTick}
                apiUrl={apiUrl}
                authToken={authToken}
                theme={theme}
                onClose={() => switchTabSmooth(creatorInitialMode === 'POST' ? 'Explore' : 'Chats')}
                onCreateStory={async (payload) => {
                  const created = await handleCreateStory(payload);
                  if (created) switchTabSmooth('Chats');
                  return created;
                }}
                onCreatePost={async (payload) => {
                  if (cameraTargetCommunityId) {
                    const targetId = cameraTargetCommunityId;
                    setCameraTargetCommunityId(null);
                    const created = await handleCreateCommunityPost(targetId, {
                      text: payload?.caption || '',
                      mediaUrl: payload?.memeUrl || payload?.media_url || payload?.meme || '',
                      mediaType: payload?.mediaType || payload?.media_type || 'image',
                      kind: 'Drop',
                    });
                    if (created) switchTabSmooth('Community');
                    return created;
                  }
                  const created = await handleCreateFeedPost(payload);
                  if (created) switchTabSmooth('Explore');
                  return created;
                }}
              />
            </View>
            <View style={{ width: screenWidth, flex: 1 }}>
              <ChatsListScreen
                contacts={contacts}
                conversationsMap={conversationsMap}
                activeContactId={activeContact.id}
                mutedIds={mutedIds}
                typingByPeer={typingByPeer}
                followingIds={followingIds}
                followerIds={followerIds}
                profile={profile}
                currentUserId={currentUserId}
                stories={stories}
                apiUrl={apiUrl}
                theme={theme}
                refreshing={refreshingChats}
                onRefresh={handleRefreshChats}
                onSelectContact={openChatWithContact}
                onOpenNewChat={() => setNewChatVisible(true)}
                onOpenSavedMessages={openSavedMessages}
                onOpenNotifications={() => setNotificationsModalOpen(true)}
                unreadNotifications={unreadNotificationsCount}
                onOpenAddStory={() => openCameraMode('STORY')}
                onOpenUserProfile={openUserProfile}
                onOpenStoryGroup={(group, allGroups) => {
                  const idx = Math.max(
                    0,
                    allGroups.findIndex((g) => g.author_id === group.author_id)
                  );
                  setStoryViewerState({ groups: allGroups, index: idx });
                }}
              />
            </View>
            <View style={{ width: screenWidth, flex: 1 }}>
              <ExploreScreen
                feed={feed}
                liked={liked}
                likedComments={likedComments}
                localCommentsByPost={localCommentsByPost}
                contacts={contacts}
                followingIds={followingIds}
                followerIds={followerIds}
                memes={memePool}
                profileName={profile.name}
                profileAvatarUrl={profile.avatar_url}
                currentUserId={currentUserId}
                theme={theme}
                apiUrl={apiUrl}
                authToken={authToken}
                loadingMore={loadingMoreFeed}
                refreshing={refreshingFeed}
                isScreenFocused={currentPagerPage === 'Explore' && !inChatRoom && !activeFullPost}
                onToggleLike={handleToggleLike}
                onToggleCommentLike={handleToggleCommentLike}
                savedPosts={savedPosts}
                onToggleSavePost={handleToggleSavePost}
                onToggleFollow={handleToggleFollow}
                onOpenPost={(postObj) => setOpenedPost(postObj)}
                onLoadMore={handleLoadMore}
                onRefresh={handleRefreshFeed}
                onCreatePost={handleCreateFeedPost}
                onOpenDrop={() => openCameraMode('POST')}
                onAddComment={handlePersistComment}
                onUpdatePost={handleUpdateFeedPost}
                onDeletePost={handleDeleteFeedPost}
                onReportPost={handleReportPost}
                onRequestShare={setShareSheetItem}
                onShareMemeToContact={(person, memeUrl, caption, mediaType) => {
                  sendMeme(memeUrl, caption, person.id, mediaType);
                  showToast(`Shared meme with ${person.name}`);
                }}
                onOpenUserProfile={openUserProfile}
              />
            </View>
            <View style={{ width: screenWidth, flex: 1 }}>
              <DiscoverGridScreen
                feed={feed}
                contacts={contacts}
                currentUserId={currentUserId}
                apiUrl={apiUrl}
                authToken={authToken}
                theme={theme}
                refreshing={refreshingFeed}
                onRefresh={handleRefreshFeed}
                onOpenPost={(post) => setOpenedPost(post)}
                onOpenSaved={() => setSettingsVisible(true)}
                liked={liked}
                likedComments={likedComments}
                onToggleLike={handleToggleLike}
                onToggleCommentLike={handleToggleCommentLike}
                localCommentsByPost={localCommentsByPost}
                onAddComment={handlePersistComment}
                savedPosts={savedPosts}
                onToggleSavePost={handleToggleSavePost}
                onRequestShare={setShareSheetItem}
                followingIds={followingIds}
                onToggleFollow={handleToggleFollow}
                onOpenUserProfile={openUserProfile}
                onReportPost={handleReportPost}
              />
            </View>
            <View style={{ width: screenWidth, flex: 1 }}>
              <CommunityScreen
                contacts={contacts}
                currentUserId={currentUserId}
                followingIds={followingIds}
                followerIds={followerIds}
                communities={communities}
                communityPostsById={communityPostsById}
                likedCommunityPosts={likedCommunityPosts}
                memes={memePool}
                apiUrl={apiUrl}
                authToken={authToken}
                theme={theme}
                refreshing={refreshingCommunity}
                onRefresh={handleRefreshCommunity}
                onToggleFollow={handleToggleFollow}
                onMessageFriend={openChatWithContact}
                onCreateCommunity={handleCreateCommunity}
                onToggleJoinCommunity={handleToggleJoinCommunity}
                onLoadCommunityPosts={handleLoadCommunityPosts}
                onCreateCommunityPost={handleCreateCommunityPost}
                onOpenCameraPost={(commId) => openCameraMode('POST', commId)}
                onToggleCommunityPostLike={handleToggleCommunityPostLike}
                onRequestShare={setShareSheetItem}
                onOpenUserProfile={openUserProfile}
                onPagerScrollLock={setPagerScrollLocked}
              />
            </View>
            <View style={{ width: screenWidth, flex: 1 }}>
              <ProfileScreen
                profile={profile}
                personalPosts={mergePersonalPosts(personalFeed, feed, profile, currentUserId)}
                feed={feed}
                liked={liked}
                likedComments={likedComments}
                localCommentsByPost={localCommentsByPost}
                contacts={contacts}
                communities={communities}
                currentUserId={currentUserId}
                followingIds={followingIds}
                followerIds={followerIds}
                theme={theme}
                apiUrl={apiUrl}
                authToken={authToken}
                refreshing={refreshingProfile}
                onRefresh={handleRefreshProfile}
                onCommunityUpdated={(updated) => {
                  if (!updated?.id) return;
                  setCommunities((prev) =>
                    prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c))
                  );
                }}
                onEditProfile={() => setEditProfileVisible(true)}
                onOpenSettings={() => setSettingsVisible(true)}
                onToggleLike={handleToggleLike}
                onToggleCommentLike={handleToggleCommentLike}
                savedPosts={savedPosts}
                onToggleSavePost={handleToggleSavePost}
                onToggleFollow={handleToggleFollow}
                onOpenPost={(postObj) => setOpenedPost(postObj)}
                onMessageFriend={openChatWithContact}
                onAddComment={handlePersistComment}
                onRequestShare={setShareSheetItem}
                onShareMemeToContact={(person, memeUrl, caption, mediaType) => {
                  sendMeme(memeUrl, caption, person.id, mediaType);
                  showToast(`Shared meme with ${person.name}`);
                }}
                onExplore={() => {
                  switchTabSmooth('Explore');
                }}
                onOpenCommunity={() => {
                  switchTabSmooth('Community');
                }}
                onOpenUserProfile={openUserProfile}
                onReportPost={handleReportPost}
              />
            </View>
          </ScrollView>
        </View>

        {currentPagerPage !== 'AddStory' && (
          <View
            pointerEvents="box-none"
            style={[
              styles.tabBarWrap,
              {
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: 'transparent',
              },
            ]}
          >
            <View
              style={[
                styles.tabBar,
                {
                  backgroundColor: theme.navCapsule || 'rgba(255,255,255,0.82)',
                  borderWidth: 1,
                  borderColor:
                    theme.navBorder ||
                    (theme.mode === 'dark'
                      ? 'rgba(255,255,255,0.10)'
                      : 'rgba(17,19,21,0.09)'),
                  shadowOpacity: theme.mode === 'dark' ? 0.28 : 0.08,
                  elevation: theme.mode === 'dark' ? 10 : 5,
                },
              ]}
            >
              {navTabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => {
                      switchTabSmooth(tab.id);
                    }}
                    style={styles.tabBtn}
                    accessibilityLabel={tab.label}
                  >
                    <View
                      style={[
                        styles.tabIconWrap,
                        {
                          width: 46,
                          height: 38,
                          alignItems: 'center',
                          justifyContent: 'center',
                        },
                      ]}
                    >
                      {active && (
                        <View
                          pointerEvents="none"
                          style={{
                            position: 'absolute',
                            top: 0,
                            right: 0,
                            bottom: 0,
                            left: 0,
                            borderRadius: 19,
                            overflow: 'hidden',
                            backgroundColor:
                              theme.navActivePill ||
                              (theme.mode === 'dark'
                                ? 'rgba(255,255,255,0.10)'
                                : 'rgba(17,19,21,0.07)'),
                            borderWidth: 1,
                            borderColor:
                              theme.mode === 'dark'
                                ? 'rgba(255,255,255,0.14)'
                                : 'rgba(17,19,21,0.10)',
                          }}
                        />
                      )}
                      <Ionicons
                        name={active ? tab.activeIcon : tab.icon}
                        size={24}
                        color={
                          active
                            ? theme.navActiveInk || theme.ink
                            : theme.navInactiveInk || theme.muted
                        }
                      />
                      {tab.badge > 0 && (
                        <View
                          style={[
                            styles.tabBadge,
                            {
                              backgroundColor: theme.accent,
                              top: 2,
                              right: 6,
                              zIndex: 10,
                              elevation: 10,
                            },
                          ]}
                        >
                          <Text style={styles.tabBadgeText}>
                            {tab.badge > 9 ? '9+' : tab.badge}
                          </Text>
                        </View>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        <Modal
          visible={inChatRoom}
          transparent
          statusBarTranslucent
          animationType="slide"
          onRequestClose={() => {
            setInChatRoom(false);
            setChatSearchOpen(false);
          }}
        >
          {inChatRoom && Boolean(activeContact.id) && (
            <View style={{ flex: 1 }}>
              <ChatRoomScreen
                key={activeContact.id}
                contact={activeContact}
                contacts={contacts}
                messages={activeMessages}
                memes={memePool}
                apiUrl={apiUrl}
                authToken={authToken}
                draft={draft}
                theme={theme}
                isMuted={mutedIds.has(activeContact.id)}
                isBlocked={Boolean(activeContact.is_blocked)}
                isBlockedByMe={Boolean(activeContact.blocked_by_me)}
                isConnected={
                  isActiveSavedMessages ||
                  getChatConnectionMeta(activeContact, followingIds, followerIds, currentUserId).isConnected
                }
                isPeerTyping={!isActiveSavedMessages && Boolean(typingByPeer[activeContact.id])}
                isSavedMessages={isActiveSavedMessages}
                onTypingChange={(isTyping) => {
                  if (!isActiveSavedMessages) sendTypingEvent(activeContact.id, isTyping);
                }}
                wsConnected={wsConnected}
                compactDensity={compactDensity}
                searchOpen={chatSearchOpen}
                onToggleSearch={() => setChatSearchOpen((prev) => !prev)}
                onBack={() => {
                  setInChatRoom(false);
                  setChatSearchOpen(false);
                }}
                onOpenDetails={() => {
                  if (!isActiveSavedMessages) setDetailsVisible(true);
                }}
                onDraftChange={setDraft}
                onSendMessage={sendMessage}
                onSendMeme={(url, caption, mediaType, replyContext) =>
                  sendMeme(url, caption, activeContact.id, mediaType, replyContext)
                }
                onReactMessage={handleReactMessage}
                onDeleteMessages={(payload) => handleDeleteMessages(activeContact.id, payload)}
                onToggleMute={() => toggleMuteContact(activeContact)}
                onToggleBlock={handleToggleBlock}
                onToggleFollow={handleToggleFollow}
                savedPosts={savedPosts}
                onToggleSavePost={handleToggleSavePost}
                onSendMemeToContact={(person, url, mediaType, caption) => {
                  sendMeme(url, caption, person.id, mediaType);
                  showToast(`Sent meme to ${person.name}`);
                }}
                onOpenLightbox={setLightboxItem}
                onOpenUserProfile={openUserProfile}
                onNotify={showToast}
              />
            </View>
          )}
        </Modal>

        <Modal
          visible={Boolean(activeFullPost)}
          transparent
          animationType="slide"
          onRequestClose={() => setOpenedPost(null)}
        >
          {activeFullPost && (
            <View style={{ flex: 1 }}>
              <PostDetailModal
                post={activeFullPost}
                liked={liked}
                likedComments={likedComments}
                localCommentsByPost={localCommentsByPost}
                contacts={contacts}
                followingIds={followingIds}
                followerIds={followerIds}
                profileName={profile.name}
                profileAvatarUrl={profile.avatar_url}
                currentUserId={currentUserId}
                theme={theme}
                apiUrl={apiUrl}
                onClose={() => setOpenedPost(null)}
                onToggleLike={handleToggleLike}
                onToggleCommentLike={handleToggleCommentLike}
                savedPosts={savedPosts}
                onToggleSavePost={handleToggleSavePost}
                onToggleFollow={handleToggleFollow}
                onAddComment={handlePersistComment}
                onUpdatePost={handleUpdateFeedPost}
                onDeletePost={handleDeleteFeedPost}
                onReportPost={handleReportPost}
                onArchivePost={handleArchivePost}
                onOpenArchive={() => {
                  setArchiveItems([]);
                  openArchive();
                }}
                onRequestShare={setShareSheetItem}
                onShareMemeToContact={(person, memeUrl, caption, mediaType) => {
                  sendMeme(memeUrl, caption, person.id, mediaType);
                  showToast(`Shared meme with ${person.name}`);
                }}
                onOpenUserProfile={openUserProfile}
              />
            </View>
          )}
        </Modal>
      </View>

      <ContactDetailsModal
        visible={detailsVisible}
        contact={activeContact}
        messages={activeMessages}
        contacts={contacts}
        followingIds={followingIds}
        followerIds={followerIds}
        currentUserId={currentUserId}
        theme={theme}
        apiUrl={apiUrl}
        isMuted={mutedIds.has(activeContact.id)}
        onToggleFollow={handleToggleFollow}
        onToggleMute={() => toggleMuteContact(activeContact)}
        onSearchInChat={() => setChatSearchOpen(true)}
        onSelectContact={openChatWithContact}
        onOpenLightbox={setLightboxItem}
        onOpenUserProfile={openUserProfile}
        onClose={() => setDetailsVisible(false)}
      />

      <EditProfileModal
        visible={editProfileVisible}
        profile={profile}
        theme={theme}
        apiUrl={apiUrl}
        authToken={authToken}
        onClose={() => setEditProfileVisible(false)}
        onSave={handleSaveProfile}
      />

      <SettingsModal
        visible={settingsVisible}
        theme={theme}
        darkMode={darkMode}
        compactDensity={compactDensity}
        apiUrl={apiUrl}
        authToken={authToken}
        backendOnline={backendOnline}
        wsConnected={wsConnected}
        onToggleDarkMode={toggleDarkMode}
        onToggleDensity={toggleDensity}
        onSaveApiUrl={saveApiUrl}
        onOpenEditProfile={() => setEditProfileVisible(true)}
        onOpenAuth={() => setAuthVisible(true)}
        onOpenArchive={openArchive}
        savedPosts={savedPosts}
        contacts={contacts}
        onToggleSavePost={handleToggleSavePost}
        onSendMemeToContact={(person, url, mediaType, caption) =>
          sendMeme(url, caption, person.id, mediaType)
        }
        onUnblockUser={(person) => handleToggleBlock(person, false)}
        onLogout={handleLogout}
        onClose={() => setSettingsVisible(false)}
      />

      <AuthModal
        visible={authVisible}
        apiUrl={apiUrl}
        theme={theme}
        onClose={() => setAuthVisible(false)}
        onAuthenticated={handleAuthenticated}
      />

      <NewChatModal
        visible={newChatVisible}
        contacts={contacts}
        followingIds={followingIds}
        followerIds={followerIds}
        currentUserId={currentUserId}
        apiUrl={apiUrl}
        theme={theme}
        onRefreshContacts={refreshContacts}
        onSelectContact={openChatWithContact}
        onOpenSavedMessages={openSavedMessages}
        onClose={() => setNewChatVisible(false)}
      />

      <Modal
        visible={notificationsModalOpen}
        animationType="slide"
        onRequestClose={() => setNotificationsModalOpen(false)}
      >
        <Animated.View
          style={{
            flex: 1,
            backgroundColor: theme.canvas,
            transform: [{ translateX: activitySwipeBack.translateX }],
          }}
          {...activitySwipeBack.panHandlers}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 14,
              paddingTop: getModalTopInset(null) + 12,
              paddingBottom: 10,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: theme.line,
            }}
          >
            <CircleOutlineButton
              icon="arrow-back"
              onPress={() => setNotificationsModalOpen(false)}
              theme={theme}
              accessibilityLabel="Back"
            />
            <Text style={{ color: theme.ink, fontSize: 22, fontFamily: FONTS.displayExtrabold, letterSpacing: -0.4 }}>
              Activity
            </Text>
          </View>
          <NotificationsScreen
            hideHeader
            notifications={notifications}
            contacts={contacts}
            apiUrl={apiUrl}
            theme={theme}
            refreshing={refreshingNotifs}
            onRefresh={handleRefreshNotifications}
            onMarkAllRead={() => {
              setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
              authFetch(`${apiUrl}/api/notifications/read-all`, {
                method: 'POST',
              }).catch(() => {});
              showToast('All notifications marked read');
            }}
            onOpenNotification={(n) => {
              setNotificationsModalOpen(false);
              handleOpenNotification(n);
            }}
            onOpenUserProfile={(u) => {
              setNotificationsModalOpen(false);
              openUserProfile(u);
            }}
            onReviewCommunityRequest={async (notif, action) => {
              const reqId = notif.entity_id;
              if (!reqId) return;
              try {
                const res = await authFetch(
                  `${apiUrl}/api/community-requests/${encodeURIComponent(reqId)}/${action}`,
                  { method: 'POST' }
                );
                if (res.ok) {
                  const nextStatus = action === 'approve' ? 'approved' : 'rejected';
                  setNotifications((prev) =>
                    prev.map((n) =>
                      n.id === notif.id
                        ? { ...n, unread: false, requestStatus: nextStatus }
                        : n
                    )
                  );
                  showToast(
                    action === 'approve' ? 'Request approved' : 'Request rejected'
                  );
                } else {
                  showToast('Could not update request');
                }
              } catch {
                showToast('Offline — try again later');
              }
            }}
          />
        </Animated.View>
      </Modal>

      <LightboxModal
        item={lightboxItem}
        theme={theme}
        apiUrl={apiUrl}
        onRequestShare={(lbItem) => {
          setLightboxItem(null);
          setShareSheetItem({
            meme: lbItem.src,
            media_type: lbItem.media_type,
            caption: lbItem.caption,
            author: lbItem.author,
          });
        }}
        onClose={() => setLightboxItem(null)}
      />

      <ShareMemeSheet
        item={shareSheetItem}
        contacts={contacts}
        theme={theme}
        apiUrl={apiUrl}
        onClose={() => setShareSheetItem(null)}
        onSend={handleSubmitShareSheet}
      />

      <StoryViewerModal
        visible={Boolean(storyViewerState)}
        groups={storyViewerState?.groups || []}
        initialGroupIndex={storyViewerState?.index || 0}
        apiUrl={apiUrl}
        currentUserId={currentUserId}
        theme={theme}
        onClose={() => setStoryViewerState(null)}
        onMarkViewed={handleMarkStoryViewed}
        onReplyToStory={handleReplyToStory}
        onAddStory={() => openCameraMode('STORY')}
        onDeleteStory={handleDeleteStory}
        onOpenUserProfile={openUserProfile}
      />

      <UserProfileModal
        user={viewedUser}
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
        onClose={() => setViewedUser(null)}
        onToggleFollow={handleToggleFollow}
        onMessageFriend={openChatWithContact}
        onToggleLike={handleToggleLike}
        onToggleCommentLike={handleToggleCommentLike}
        savedPosts={savedPosts}
        onToggleSavePost={handleToggleSavePost}
        onAddComment={handlePersistComment}
        onUpdatePost={handleUpdateFeedPost}
        onDeletePost={handleDeleteFeedPost}
        onReportPost={handleReportPost}
        onRequestShare={setShareSheetItem}
        onOpenUserProfile={openUserProfile}
      />

      <ArchiveSheet
        visible={archiveVisible}
        items={archiveItems}
        loading={archiveLoading}
        theme={theme}
        onClose={() => setArchiveVisible(false)}
        onRefresh={openArchive}
        onRestore={(item) => handleArchivePost(item.id, 'restore').then(() => openArchive())}
        onUnarchive={(item) => handleArchivePost(item.id, 'unarchive').then(() => openArchive())}
        onDelete={(item) => handleDeleteFeedPost(item.id).then(() => openArchive())}
      />

      {msgAlert && (
        <Pressable
          onPress={() => {
            const peer = msgAlert.peer;
            setMsgAlert(null);
            if (msgAlertTimerRef.current) clearTimeout(msgAlertTimerRef.current);
            openChatWithContact(peer);
          }}
          style={{
            position: 'absolute',
            top: getModalTopInset(null) + 10,
            left: 14,
            right: 14,
            zIndex: 9999,
            elevation: 20,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingHorizontal: 14,
            paddingVertical: 11,
            borderRadius: 16,
            borderWidth: 1,
            backgroundColor: theme.surface,
            borderColor: theme.accent,
            shadowColor: '#000',
            shadowOpacity: 0.25,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 6 },
          }}
        >
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: theme.accent,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="chatbubble-ellipses" size={18} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.ink, fontSize: 13.5, fontFamily: FONTS.bold }} numberOfLines={1}>
              {msgAlert.peer?.name || 'New message'}
            </Text>
            <Text style={{ color: theme.muted, fontSize: 12.5, fontFamily: FONTS.regular }} numberOfLines={1}>
              {msgAlert.text}
            </Text>
          </View>
          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              setMsgAlert(null);
            }}
            hitSlop={8}
          >
            <Ionicons name="close" size={18} color={theme.muted} />
          </Pressable>
        </Pressable>
      )}

      <ToastBanner
        toast={toast}
        onDismiss={() => setToast(null)}
        bottomOffset={showBottomTabs ? 86 : 82}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <OnChattMobileApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  rootStack: {
    flex: 1,
    position: 'relative',
  },
  screenArea: {
    flex: 1,
  },
  pagerScroll: {
    flex: 1,
  },
  overlayScreen: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 20,
    elevation: 20,
  },
  overlayPostScreen: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 30,
    elevation: 30,
  },
  tabBarWrap: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 12,
  },
  tabBar: {
    height: 62,
    borderRadius: 31,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    gap: 4,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  tabBtn: {
    flex: 1,
    height: 46,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBtnActive: {
    flex: 1.55,
    paddingHorizontal: 12,
  },
  tabIconWrap: {
    position: 'relative',
  },
  tabBadge: {
    position: 'absolute',
    top: -4,
    right: -9,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: '#1D9BF0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeText: {
    color: '#ffffff',
    fontSize: 9.5,
    fontWeight: '700',
  },
  tabLabel: {
    fontSize: 12,
    fontFamily: FONTS.bold,
    color: '#141517',
  },
});
