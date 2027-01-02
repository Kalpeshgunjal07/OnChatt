import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Dimensions,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getModalTopInset } from '../utils/safeArea';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { Avatar } from '../components/Avatar';
import { CircleOutlineButton } from '../components/BentoCards';
import { CallsModal } from '../components/CallsModal';
import { ChatMemeExploreModal } from '../components/ChatMemeExploreModal';
import { ChatMediaViewer } from '../components/ChatMediaViewer';
import { MessageContextMenu } from '../components/MessageContextMenu';
import { WallpaperPreviewModal } from '../components/WallpaperPreviewModal';
import { FullEmojiPicker } from '../components/FullEmojiPicker';
import {
  CHAT_THEME_PRESETS,
  ChatOptionsSheet,
  ChatThemeSheet,
  DeleteMessagesSheet,
  MediaLinksDocsSheet,
} from '../components/ChatMenuSheets';
import { uploadMediaFile } from '../api/mediaUpload';
import { FONTS } from '../theme/fonts';
import { formatLocalMessageTime, parseUtcMs } from '../utils/time';
import {
  DEFAULT_CHAT_THEME,
  GLOBAL_CHAT_THEME_KEY,
  getChatThemeKey,
  getWallpaperTransform,
  isRemoteOrUploadedUri,
  normalizeChatTheme,
} from '../utils/wallpaper';
import {
  DEFAULT_API_URL,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';
import { replaceLastReaction } from '../utils/messageMenu';

const QUICK_REACTIONS = ['❤️', '😂', '🔥', '😮', '👍'];
const QUICK_REACTIONS_STORAGE_KEY = 'onchatt_quick_reactions_v1';
const CHAT_ICEBREAKERS = ['👋 Hey!', '😂 Meme?', '🔥 What’s up?', '☕ Free now?'];

const DOUBLE_TAP_MS = 300;
const getTapTimeMs = () => Date.now();

function computeAndroidKbOffset(
  measuredHeight,
  kbHeight,
  kbScreenY,
  idleHeight,
  topAllowance,
) {
  if (Platform.OS !== 'android' || kbHeight <= 0 || measuredHeight <= 0) {
    return 0;
  }
  const screenH = Dimensions.get('screen').height;
  // If the measured view + keyboard already fit within the screen height,
  // Android (adjustResize) has already shrunk the Modal window above the keyboard.
  if (measuredHeight + kbHeight + topAllowance <= screenH + 48) {
    return 0;
  }
  const shrunkFromIdle =
    idleHeight > 0 ? Math.max(0, idleHeight - measuredHeight) : 0;
  if (shrunkFromIdle > kbHeight * 0.5) {
    return 0;
  }
  const kbTop =
    kbScreenY > 0 && kbScreenY < screenH ? kbScreenY : screenH - kbHeight;
  return Math.min(
    kbHeight,
    Math.max(0, Math.round(measuredHeight + topAllowance - kbTop)),
  );
}

export function ChatRoomScreen({
  contact,
  contacts = [],
  messages,
  memes = [],
  apiUrl = DEFAULT_API_URL,
  authToken = '',
  draft,
  theme,
  isMuted = false,
  isBlocked = false,
  isBlockedByMe = false,
  isConnected = true,
  isPeerTyping = false,
  isSavedMessages = false,
  onTypingChange,
  compactDensity,
  searchOpen,
  onToggleSearch,
  onBack,
  onOpenDetails,
  onDraftChange,
  onSendMessage,
  onSendMeme,
  onReactMessage,
  onDeleteMessages,
  onToggleMute,
  onToggleBlock,
  onToggleFollow,
  onSendMemeToContact,
  onOpenUserProfile,
  savedPosts = [],
  onToggleSavePost,
  onNotify,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [memePickerOpen, setMemePickerOpen] = useState(false);
  const [exploreInitialItem, setExploreInitialItem] = useState(null);
  const [viewerMedia, setViewerMedia] = useState(null);
  const feedPostUrlSet = useMemo(() => {
    const set = new Set();
    (memes || []).forEach((m) => {
      if (m?.url) {
        const raw = String(m.url).trim();
        set.add(raw);
        set.add(resolveMediaUrl(raw, apiUrl));
      }
    });
    return set;
  }, [memes, apiUrl]);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(292);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [androidKbOffset, setAndroidKbOffset] = useState(0);
  const lastKbHeightRef = useRef(0);
  const lastKbScreenYRef = useRef(0);
  const [stagedImage, setStagedImage] = useState(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [selectedMsg, setSelectedMsg] = useState(null);
  const [selectedAnchor, setSelectedAnchor] = useState(null);
  const [quickReactions, setQuickReactions] = useState(QUICK_REACTIONS);
  const [reactionPickerMsg, setReactionPickerMsg] = useState(null);
  const [replyToMsg, setReplyToMsg] = useState(null);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(QUICK_REACTIONS_STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (
          Array.isArray(parsed) &&
          parsed.length === QUICK_REACTIONS.length &&
          parsed.every((e) => typeof e === 'string' && e.length > 0)
        ) {
          setQuickReactions(parsed);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [callState, setCallState] = useState(null);

  // 3-dot menu sheets, multi-select deletion, wallpaper theme & jump-to-bottom state
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteSheetOpen, setDeleteSheetOpen] = useState(false);
  const [mediaSheetOpen, setMediaSheetOpen] = useState(false);
  const [themeSheetOpen, setThemeSheetOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [chatTheme, setChatTheme] = useState({ ...DEFAULT_CHAT_THEME });
  const [wallpaperStageSize, setWallpaperStageSize] = useState({ width: 0, height: 0 });
  const [wallpaperImgError, setWallpaperImgError] = useState(false);
  const [previewState, setPreviewState] = useState(null); // { settings, asset, key }
  const activeWallpaperUriRef = useRef('');
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const nearBottomRef = useRef(true);

  const chatThemeKey = getChatThemeKey(contact?.id);

  useEffect(() => {
    activeWallpaperUriRef.current = chatTheme.imageUri || '';
  }, [chatTheme.imageUri]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(chatThemeKey);
        if (!active) return;
        if (raw) {
          const parsed = normalizeChatTheme(JSON.parse(raw));
          setChatTheme(parsed);
          setWallpaperImgError(false);
          return;
        }
        const globalRaw = await AsyncStorage.getItem(GLOBAL_CHAT_THEME_KEY);
        if (!active) return;
        if (globalRaw) {
          setChatTheme(normalizeChatTheme(JSON.parse(globalRaw)));
          setWallpaperImgError(false);
        }
      } catch {
        // ignore storage read error
      }
    })();
    return () => {
      active = false;
    };
  }, [chatThemeKey]);

  const persistTheme = (normalized, scope = 'chat') => {
    const serialized = JSON.stringify(normalized);
    AsyncStorage.setItem(chatThemeKey, serialized).catch(() => {});
    if (scope === 'all') {
      AsyncStorage.setItem(GLOBAL_CHAT_THEME_KEY, serialized).catch(() => {});
    }
  };

  const updateChatTheme = (nextTheme, scope = 'chat', notifyText = 'Chat theme updated') => {
    const normalized = normalizeChatTheme(nextTheme);
    activeWallpaperUriRef.current = normalized.imageUri || '';
    setChatTheme(normalized);
    setWallpaperImgError(false);
    persistTheme(normalized, scope);
    if (notifyText) onNotify?.(notifyText);
  };

  const handleOpenWallpaperPreview = (draftSettings, asset = null) => {
    setThemeSheetOpen(false);
    const normalizedDraft = normalizeChatTheme(draftSettings);
    const previewKey = `${asset?.uri || normalizedDraft.imageUri || normalizedDraft.presetId}_${Date.now()}`;
    setPreviewState({
      settings: normalizedDraft,
      asset,
      key: previewKey,
    });
  };

  const handleApplyWallpaperPreview = (nextSettings, scope = 'chat') => {
    const asset = previewState?.asset || null;
    const normalized = normalizeChatTheme(nextSettings);
    setPreviewState(null);
    updateChatTheme(
      normalized,
      scope,
      scope === 'all' ? 'Wallpaper set for all chats' : 'Wallpaper updated'
    );

    // Persist local gallery image to backend so it never disappears when Android clears cache.
    if (
      normalized.imageUri &&
      !isRemoteOrUploadedUri(normalized.imageUri) &&
      apiUrl &&
      authToken
    ) {
      const targetLocalUri = normalized.imageUri;
      const targetKey = chatThemeKey;
      const uploadAsset = asset && asset.uri ? asset : { uri: targetLocalUri, mimeType: 'image/jpeg' };
      uploadMediaFile({
        apiUrl,
        authToken,
        asset: uploadAsset,
        prefix: 'chat_wallpaper',
        forceVideo: false,
      })
        .then(async (uploaded) => {
          if (!uploaded?.url) return;
          const persisted = normalizeChatTheme({ ...normalized, imageUri: uploaded.url });
          const serialized = JSON.stringify(persisted);
          try {
            const storedRaw = await AsyncStorage.getItem(targetKey);
            const stored = storedRaw ? JSON.parse(storedRaw) : null;
            if (!stored || stored.imageUri === targetLocalUri) {
              await AsyncStorage.setItem(targetKey, serialized);
            }
            if (scope === 'all') {
              const globalRaw = await AsyncStorage.getItem(GLOBAL_CHAT_THEME_KEY);
              const globalStored = globalRaw ? JSON.parse(globalRaw) : null;
              if (!globalStored || globalStored.imageUri === targetLocalUri) {
                await AsyncStorage.setItem(GLOBAL_CHAT_THEME_KEY, serialized);
              }
            }
          } catch {
            // ignore storage sync error
          }
          if (activeWallpaperUriRef.current === targetLocalUri) {
            activeWallpaperUriRef.current = persisted.imageUri;
            setChatTheme(persisted);
            setWallpaperImgError(false);
          }
        })
        .catch(() => {
          // Keep local URI working offline if upload fails.
        });
    }
  };

  const activePreset =
    CHAT_THEME_PRESETS.find((p) => p.id === chatTheme.presetId) || CHAT_THEME_PRESETS[0];
  const isDarkSurface = String(theme.canvas || '').toLowerCase() < '#888888';
  const resolvedWallpaperUri = chatTheme.imageUri
    ? resolveMediaUrl(chatTheme.imageUri, apiUrl)
    : '';
  const showWallpaperPhoto = Boolean(resolvedWallpaperUri) && !wallpaperImgError;
  const customBgColor = !showWallpaperPhoto
    ? isDarkSurface
      ? activePreset.darkBg
      : activePreset.lightBg
    : null;
  const activeDimOpacity = chatTheme.dimOpacity ?? 0.28;
  const activeWallpaperOpacity = chatTheme.imageOpacity ?? 1;
  const wallpaperTransform = getWallpaperTransform(
    chatTheme,
    wallpaperStageSize.width,
    wallpaperStageSize.height
  );
  const myBubbleBg = chatTheme.bubbleColor || theme.bubbleMeBg;
  const myBubbleText = '#ffffff';

  const toggleSelectedId = (msgId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId);
      else next.add(msgId);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleConfirmSelectedDelete = () => {
    const ids = Array.from(selectedIds).filter((id) => typeof id === 'number' || /^\d+$/.test(String(id))).map(Number);
    if (ids.length === 0) {
      exitSelectMode();
      return;
    }
    Alert.alert(
      `Delete ${ids.length} message${ids.length === 1 ? '' : 's'}?`,
      'Selected messages will be removed for both participants.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await onDeleteMessages?.({ mode: 'selected', message_ids: ids });
            exitSelectMode();
          },
        },
      ]
    );
  };

  const handleExportChat = async () => {
    if (!messages || messages.length === 0) {
      onNotify?.('No messages to export yet');
      return;
    }
    const header = isSavedMessages
      ? 'OnChatt — Saved Messages Export'
      : `OnChatt — Chat with ${contact.name || contact.handle || 'User'}`;
    const lines = messages.map((m) => {
      const when = formatLocalMessageTime(m.created_at, m.time);
      const sender = m.from === 'me' ? 'You' : contact.name || 'Friend';
      const body =
        m.text && !String(m.text).startsWith('e2ee:v1:')
          ? m.text
          : m.meme
            ? `[${isVideoMedia(m.meme, m.media_type) ? 'Video' : 'Media'}]`
            : '[Message]';
      return `[${when}] ${sender}: ${body}`;
    });
    try {
      await Share.share({
        title: header,
        message: `${header}\n${'—'.repeat(28)}\n${lines.join('\n')}`,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleBlockConfirm = () => {
    if (isSavedMessages) return;
    if (isBlocked) {
      onToggleBlock?.(contact, false);
      return;
    }
    Alert.alert(
      `Block ${contact.name || 'this user'}?`,
      'You will no longer exchange messages with each other until unblocked.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: () => onToggleBlock?.(contact, true),
        },
      ]
    );
  };

  const startCall = async (type) => {
    setCallState({ type, isMock: true, callId: null });
    try {
      const convId = [contact.id].join(':');
      const res = await fetch(`${apiUrl}/api/calls`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ conversation_id: convId, type }),
      });
      if (res.ok) {
        const data = await res.json();
        setCallState((prev) => (prev ? { ...prev, callId: data.id } : prev));
      }
    } catch {
      // Keep mock UI active offline
    }
  };

  const endCall = () => {
    const cid = callState?.callId;
    setCallState(null);
    if (cid && authToken) {
      fetch(`${apiUrl}/api/calls/${cid}/end`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {});
    }
  };

  const insets = useSafeAreaInsets();
  const insetsRef = useRef(insets);
  useEffect(() => {
    insetsRef.current = insets;
  }, [insets]);
  const listRef = useRef(null);
  const lastTapRef = useRef({ id: null, ts: 0 });
  const inputRef = useRef(null);
  const idleHeightRef = useRef(0);
  const currentHeightRef = useRef(0);
  const lastWidthRef = useRef(0);
  const keyboardOpenRef = useRef(false);
  const pendingEmojiOpenRef = useRef(false);
  const typingTimeoutRef = useRef(null);
  const isTypingSentRef = useRef(false);
  const swipeBackEnabled =
    !previewState &&
    !themeSheetOpen &&
    !menuOpen &&
    !deleteSheetOpen &&
    !mediaSheetOpen &&
    !memePickerOpen &&
    !viewerMedia &&
    !selectedMsg &&
    !reactionPickerMsg &&
    !selectMode;

  const swipeBackResponder = useSwipeBack(() => {
    if (isTypingSentRef.current) {
      isTypingSentRef.current = false;
      onTypingChange?.(false);
    }
    onBack?.();
  }, swipeBackEnabled);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (isTypingSentRef.current) {
        isTypingSentRef.current = false;
        onTypingChange?.(false);
      }
    };
  }, [onTypingChange]);

  const emitTyping = (text) => {
    onDraftChange(text);
    if (!onTypingChange) return;
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (text && text.trim().length > 0) {
      if (!isTypingSentRef.current) {
        isTypingSentRef.current = true;
        onTypingChange(true);
      }
      typingTimeoutRef.current = setTimeout(() => {
        isTypingSentRef.current = false;
        onTypingChange(false);
      }, 2000);
    } else if (isTypingSentRef.current) {
      isTypingSentRef.current = false;
      onTypingChange(false);
    }
  };

  const [nowTs, setNowTs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const formatLastSeen = (lastSeenIso) => {
    if (!lastSeenIso) return 'Last seen recently';
    const ts = parseUtcMs(lastSeenIso);
    if (Number.isNaN(ts)) return 'Last seen recently';
    const diffSec = Math.max(0, Math.floor((nowTs - ts) / 1000));
    if (diffSec < 60) return 'Last seen just now';
    if (diffSec < 3600) return `Last seen ${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `Last seen ${Math.floor(diffSec / 3600)}h ago`;
    return `Last seen ${new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
  };

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      keyboardOpenRef.current = true;
      setKeyboardOpen(true);
      pendingEmojiOpenRef.current = false;
      const h = Math.round(e?.endCoordinates?.height || 0);
      const screenY = Math.round(e?.endCoordinates?.screenY || 0);
      if (h > 140) {
        setKeyboardHeight(h);
        if (Platform.OS === 'android') {
          lastKbHeightRef.current = h;
          lastKbScreenYRef.current = screenY;
          setAndroidKbOffset(
            computeAndroidKbOffset(
              currentHeightRef.current,
              h,
              screenY,
              idleHeightRef.current,
              Math.max(getModalTopInset(insetsRef.current), 0),
            ),
          );
        }
      }
      setEmojiPickerOpen(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      keyboardOpenRef.current = false;
      setKeyboardOpen(false);
      if (Platform.OS === 'android') {
        lastKbHeightRef.current = 0;
        lastKbScreenYRef.current = 0;
        setAndroidKbOffset(0);
      }
      if (pendingEmojiOpenRef.current) {
        pendingEmojiOpenRef.current = false;
        setEmojiPickerOpen(true);
        setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 40);
      }
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!emojiPickerOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setEmojiPickerOpen(false);
      return true;
    });
    return () => sub.remove();
  }, [emojiPickerOpen]);

  useEffect(() => {
    if (messages.length > 0) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 60);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [messages.length, contact.id]);

  const isOnline = contact.status === 'Online' || contact.status === 'Typing...';
  const normalizedSearch = searchQuery.trim().toLowerCase();

  const visibleMessages = normalizedSearch
    ? messages.filter(
        (m) =>
          (m.text && m.text.toLowerCase().includes(normalizedSearch)) ||
          (m.meme && 'meme'.includes(normalizedSearch))
      )
    : messages;

  const handlePickMedia = async () => {
    setMemePickerOpen(false);
    setEmojiPickerOpen(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        quality: 0.78,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const isVid =
        asset.type === 'video' ||
        String(asset.mimeType || '').toLowerCase().startsWith('video/') ||
        isVideoMedia(asset.uri || asset.fileName || '');

      setUploadingMedia(true);
      try {
        const uploaded = await uploadMediaFile({
          apiUrl,
          authToken,
          asset,
          prefix: isVid ? 'chat_video' : 'chat_image',
          forceVideo: isVid,
        });
        setStagedImage({
          name: uploaded.filename || asset.fileName || (isVid ? 'meme_video.mp4' : 'meme_photo.jpg'),
          dataUrl: uploaded.url,
          previewUri: asset.uri,
          mediaType: uploaded.media_type,
        });
        setUploadingMedia(false);
        return;
      } catch (uploadErr) {
        setUploadingMedia(false);
        if (isVid) {
          onNotify(uploadErr?.message || 'Video upload failed. Check your connection.', 'info');
          return;
        }
      }

      const dataUrl = asset.base64
        ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
        : asset.uri;

      setStagedImage({
        name: asset.fileName || 'Photo',
        dataUrl,
        previewUri: asset.uri,
        mediaType: 'image',
      });
    } catch {
      onNotify('Could not open library.', 'info');
    }
  };

  const buildReplyPayload = () => {
    if (!replyToMsg) return null;
    return {
      sender: replyToMsg.from === 'me' ? 'You' : contact.name,
      text: replyToMsg.text || (replyToMsg.meme ? 'Meme' : ''),
    };
  };

  const handleSend = () => {
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (isTypingSentRef.current) {
      isTypingSentRef.current = false;
      onTypingChange?.(false);
    }
    const replyPayload = buildReplyPayload();
    if (stagedImage?.dataUrl) {
      onSendMeme(
        stagedImage.dataUrl,
        draft.trim() || undefined,
        stagedImage.mediaType,
        replyPayload
      );
      setStagedImage(null);
      setReplyToMsg(null);
      if (draft.trim()) onDraftChange('');
      return;
    }
    if (!draft.trim()) return;
    onSendMessage(undefined, replyPayload);
    setReplyToMsg(null);
  };

  const handleBubbleTap = (item) => {
    const now = getTapTimeMs();
    if (lastTapRef.current.id === item.id && now - lastTapRef.current.ts < DOUBLE_TAP_MS) {
      lastTapRef.current = { id: null, ts: 0 };
      onReactMessage?.(item, '❤️');
    } else {
      lastTapRef.current = { id: item.id, ts: now };
    }
  };

  const closeMessageMenu = () => {
    setSelectedMsg(null);
    setSelectedAnchor(null);
  };

  const openMessageMenu = (item, evt) => {
    if (selectMode) return;
    const pageX = Number(evt?.nativeEvent?.pageX);
    const pageY = Number(evt?.nativeEvent?.pageY);
    const target = evt?.currentTarget;
    const fallbackBox =
      Number.isFinite(pageX) && Number.isFinite(pageY)
        ? { x: pageX - 90, y: pageY - 22, width: 180, height: 44 }
        : null;
    if (target && typeof target.measureInWindow === 'function') {
      target.measureInWindow((x, y, width, height) => {
        const measured =
          width > 0 && height > 0 ? { x, y, width, height } : fallbackBox;
        setSelectedAnchor(measured);
        setSelectedMsg(item);
      });
    } else {
      setSelectedAnchor(fallbackBox);
      setSelectedMsg(item);
    }
  };

  const startReply = (item) => {
    closeMessageMenu();
    setReplyToMsg(item);
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const handleRootLayout = (event) => {
    const { height, width } = event.nativeEvent.layout;
    currentHeightRef.current = height;
    if (lastWidthRef.current > 0 && Math.abs(width - lastWidthRef.current) > 2) {
      idleHeightRef.current = height;
    } else if (!keyboardOpenRef.current || height > idleHeightRef.current) {
      idleHeightRef.current = Math.max(idleHeightRef.current, height);
    }
    lastWidthRef.current = width;
    if (Platform.OS === 'android' && keyboardOpenRef.current && lastKbHeightRef.current > 0) {
      setAndroidKbOffset(
        computeAndroidKbOffset(
          height,
          lastKbHeightRef.current,
          lastKbScreenYRef.current,
          idleHeightRef.current,
          Math.max(getModalTopInset(insetsRef.current), 0),
        ),
      );
    }
  };

  const RootContainer = Platform.OS === 'ios' ? KeyboardAvoidingView : View;
  const rootProps =
    Platform.OS === 'ios'
      ? {
          behavior: 'padding',
          keyboardVerticalOffset: insets.top,
          style: [styles.container, { backgroundColor: theme.canvas }],
        }
      : {
          onLayout: handleRootLayout,
          style: [
            styles.container,
            {
              backgroundColor: theme.canvas,
              paddingBottom: !emojiPickerOpen ? androidKbOffset : 0,
            },
          ],
        };

  return (
    <View style={{ flex: 1 }}>
    <Animated.View
      style={{
        flex: 1,
        transform: [{ translateX: swipeBackResponder.translateX }],
      }}
      {...swipeBackResponder.panHandlers}
    >
      <RootContainer {...rootProps}>
      {/* Clean Header */}
      <View
        style={[
          styles.header,
          {
            borderBottomColor: theme.line,
            backgroundColor: theme.surface,
            paddingTop: getModalTopInset(insets) + 8,
          },
        ]}
      >
        {selectMode ? (
          <>
            <CircleOutlineButton
              icon="close"
              onPress={exitSelectMode}
              theme={theme}
              accessibilityLabel="Cancel selection"
            />
            <Text style={[styles.headerName, { color: theme.ink, flex: 1 }]}>
              {selectedIds.size} selected
            </Text>
            <Pressable
              onPress={() => {
                const allIds = visibleMessages.map((m) => m.id);
                setSelectedIds((prev) =>
                  prev.size === allIds.length ? new Set() : new Set(allIds)
                );
              }}
              style={[
                styles.circleHeaderBtn,
                { width: 'auto', paddingHorizontal: 12, backgroundColor: 'transparent', borderColor: theme.line },
              ]}
            >
              <Text style={{ fontSize: 12, fontFamily: FONTS.bold, color: theme.ink }}>
                {selectedIds.size === visibleMessages.length && visibleMessages.length > 0
                  ? 'None'
                  : 'All'}
              </Text>
            </Pressable>
            <Pressable
              disabled={selectedIds.size === 0}
              onPress={handleConfirmSelectedDelete}
              style={[
                styles.circleHeaderBtn,
                {
                  backgroundColor: selectedIds.size > 0 ? 'rgba(239,68,68,0.12)' : theme.surface,
                  borderColor: selectedIds.size > 0 ? 'rgba(239,68,68,0.35)' : theme.line,
                  opacity: selectedIds.size > 0 ? 1 : 0.45,
                },
              ]}
              accessibilityLabel="Delete selected messages"
            >
              <Ionicons name="trash-outline" size={18} color="#EF4444" />
            </Pressable>
          </>
        ) : (
          <>
            <CircleOutlineButton
              icon="arrow-back"
              onPress={onBack}
              theme={theme}
              accessibilityLabel="Back to chats"
            />

            <Pressable
              disabled={isSavedMessages}
              onPress={() => (onOpenUserProfile ? onOpenUserProfile(contact) : onOpenDetails?.())}
              style={({ pressed }) => [styles.headerPerson, !isSavedMessages && pressed && { opacity: 0.78 }]}
              accessibilityLabel={isSavedMessages ? 'Saved Messages' : `View ${contact.name}'s profile`}
            >
              {isSavedMessages ? (
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: theme.accentSoft,
                    borderWidth: 1,
                    borderColor: theme.accentBorder,
                  }}
                >
                  <Ionicons name="bookmark" size={18} color={theme.accentInk} />
                </View>
              ) : (
                <Avatar person={contact} size={40} online={isOnline && !isBlocked} theme={theme} apiUrl={apiUrl} />
              )}
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[styles.headerName, { color: theme.ink }]} numberOfLines={1}>
                    {isSavedMessages ? 'Saved Messages' : contact.name}
                  </Text>
                  {!isSavedMessages && isMuted && (
                    <Ionicons name="notifications-off" size={13} color={theme.muted} />
                  )}
                </View>
                <Text
                  style={[
                    styles.headerStatus,
                    {
                      color: isSavedMessages
                        ? theme.muted
                        : isBlocked
                          ? '#EF4444'
                          : isPeerTyping || isOnline
                            ? theme.green
                            : theme.muted,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {isSavedMessages
                    ? 'Only you can see this'
                    : isBlocked
                      ? 'Blocked'
                      : isPeerTyping
                        ? 'typing...'
                        : contact.status && contact.status.toLowerCase() !== 'offline'
                          ? contact.status
                          : formatLastSeen(contact.last_seen)}
                </Text>
              </View>
            </Pressable>

            <View style={styles.headerActions}>
              {!isSavedMessages && (
                <>
                  <Pressable
                    onPress={() => startCall('audio')}
                    style={[
                      styles.circleHeaderBtn,
                      { backgroundColor: theme.surface, borderColor: theme.line },
                    ]}
                    accessibilityLabel="Voice call"
                  >
                    <Ionicons name="call-outline" size={18} color={theme.ink} />
                  </Pressable>
                  <Pressable
                    onPress={() => startCall('video')}
                    style={[
                      styles.circleHeaderBtn,
                      { backgroundColor: theme.surface, borderColor: theme.line },
                    ]}
                    accessibilityLabel="Video call"
                  >
                    <Ionicons name="videocam-outline" size={19} color={theme.ink} />
                  </Pressable>
                </>
              )}
              <Pressable
                onPress={() => setMenuOpen(true)}
                style={[
                  styles.circleHeaderBtn,
                  {
                    backgroundColor: menuOpen ? theme.accentSoft : theme.surface,
                    borderColor: menuOpen ? theme.accent : theme.line,
                  },
                ]}
                accessibilityLabel="Chat options"
              >
                <Ionicons
                  name="ellipsis-vertical"
                  size={18}
                  color={menuOpen ? theme.accentInk : theme.ink}
                />
              </Pressable>
            </View>
          </>
        )}
      </View>

      {/* In-chat search */}
      {searchOpen && (
        <View
          style={[
            styles.searchStrip,
            { backgroundColor: theme.surface2, borderBottomColor: theme.line },
          ]}
        >
          <Ionicons name="search" size={15} color={theme.muted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoFocus
            placeholder="Search messages..."
            placeholderTextColor={theme.muted}
            style={[styles.searchStripInput, { color: theme.ink }]}
          />
          {Boolean(searchQuery) && (
            <Text style={[styles.matchCount, { color: theme.accentInk }]}>
              {visibleMessages.length}
            </Text>
          )}
          <Pressable
            onPress={() => {
              setSearchQuery('');
              onToggleSearch();
            }}
          >
            <Ionicons name="close" size={17} color={theme.muted} />
          </Pressable>
        </View>
      )}

      {/* Messages + Wallpaper Backdrop */}
      <View
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) {
            setWallpaperStageSize((prev) =>
              Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
                ? prev
                : { width, height }
            );
          }
        }}
        style={{
          flex: 1,
          overflow: 'hidden',
          position: 'relative',
          backgroundColor: customBgColor || theme.canvas,
        }}
      >
        {showWallpaperPhoto && (
          <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { overflow: 'hidden' }]}>
            <Image
              key={resolvedWallpaperUri}
              source={{ uri: resolvedWallpaperUri }}
              resizeMode="cover"
              onError={() => {
                setWallpaperImgError(true);
                onNotify?.('Could not load wallpaper image. Please pick it again.', 'error');
              }}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                opacity: activeWallpaperOpacity,
                transform: [
                  { translateX: wallpaperTransform.translateX },
                  { translateY: wallpaperTransform.translateY },
                  { scale: wallpaperTransform.scale },
                ],
              }}
            />
          </View>
        )}
        {showWallpaperPhoto && activeDimOpacity > 0 && (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              {
                backgroundColor: isDarkSurface
                  ? `rgba(0,0,0,${activeDimOpacity})`
                  : `rgba(255,255,255,${activeDimOpacity})`,
              },
            ]}
          />
        )}
      <FlatList
        ref={listRef}
        data={visibleMessages}
        keyExtractor={(item) => String(item.localKey || item.id)}
        initialNumToRender={18}
        maxToRenderPerBatch={14}
        windowSize={7}
        scrollEventThrottle={100}
        onScroll={(e) => {
          const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
          const distFromBottom = contentSize.height - (layoutMeasurement.height + contentOffset.y);
          const isNearBottom = distFromBottom < 120;
          nearBottomRef.current = isNearBottom;
          if (isNearBottom === showScrollBottom) {
            setShowScrollBottom(!isNearBottom);
          }
        }}
        contentContainerStyle={[
          styles.messagesList,
          compactDensity && { paddingVertical: 10 },
        ]}
        ListEmptyComponent={
          <View
            style={[
              styles.emptyChatBox,
              {
                backgroundColor: showWallpaperPhoto ? theme.surface : theme.surface2,
                borderColor: theme.line,
              },
            ]}
          >
            {isSavedMessages && !normalizedSearch && (
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: theme.accentSoft,
                  borderWidth: 1,
                  borderColor: theme.accentBorder,
                  marginBottom: 4,
                }}
              >
                <Ionicons name="bookmark" size={20} color={theme.accentInk} />
              </View>
            )}
            <Text style={{ color: isSavedMessages && !normalizedSearch ? theme.ink : theme.muted, fontSize: 13.5, fontFamily: isSavedMessages && !normalizedSearch ? FONTS.displayBold : FONTS.medium, textAlign: 'center' }}>
              {normalizedSearch
                ? `No matches for "${searchQuery}".`
                : isSavedMessages
                  ? 'Your Saved Messages'
                  : `Say hi to ${contact.name}`}
            </Text>
            {isSavedMessages && !normalizedSearch && (
              <Text style={{ color: theme.muted, fontSize: 12.5, fontFamily: FONTS.regular, textAlign: 'center', maxWidth: 250 }}>
                Save notes, links, photos, videos, and chats here. Only you can see this.
              </Text>
            )}
            {!normalizedSearch && !isSavedMessages && (
              <View style={styles.icebreakersRow}>
                {CHAT_ICEBREAKERS.map((line) => (
                  <Pressable
                    key={line}
                    onPress={() => onSendMessage(line)}
                    style={[
                      styles.icebreakerChip,
                      { backgroundColor: theme.surface, borderColor: theme.line },
                    ]}
                  >
                    <Text style={{ color: theme.ink, fontSize: 12.5, fontFamily: FONTS.bold }}>
                      {line}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        }
        renderItem={({ item, index }) => {
          const isMe = item.from === 'me';
          const prev = visibleMessages[index - 1];
          const next = visibleMessages[index + 1];
          const isFirst = !prev || prev.from !== item.from;
          const isLast = !next || next.from !== item.from;
          const isSelected = selectMode && selectedIds.has(item.id);

          return (
            <Pressable
              disabled={!selectMode}
              onPress={() => toggleSelectedId(item.id)}
              style={[
                styles.msgRow,
                isMe ? styles.msgRowMe : styles.msgRowThem,
                { marginTop: isFirst ? (compactDensity ? 8 : 12) : 3 },
                selectMode && { alignItems: 'center' },
                isSelected && {
                  backgroundColor: isDarkSurface ? 'rgba(29,155,240,0.16)' : 'rgba(29,155,240,0.09)',
                  borderRadius: 12,
                  paddingHorizontal: 6,
                  marginHorizontal: -6,
                },
              ]}
            >
              {selectMode && (
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    borderWidth: 1.5,
                    borderColor: isSelected ? theme.accent : theme.lineStrong || theme.muted,
                    backgroundColor: isSelected ? theme.accent : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginRight: 8,
                  }}
                >
                  {isSelected && <Ionicons name="checkmark" size={14} color="#fff" />}
                </View>
              )}
              {!isMe && (
                <View style={styles.avatarSlot}>
                  {isLast && <Avatar person={contact} size={28} theme={theme} apiUrl={apiUrl} />}
                </View>
              )}

              <View style={[styles.msgStack, isMe && { alignItems: 'flex-end' }]}>
                {Boolean(item.meme) && (() => {
                  const isVid = isVideoMedia(item.meme, item.media_type);
                  const hasCaption = Boolean(item.text);
                  const hasReply = Boolean(item.reply_to_text);
                  const resolvedUrl = resolveMediaUrl(item.meme, apiUrl);
                  const isSharedPost =
                    Boolean(item.is_post) ||
                    feedPostUrlSet.has(String(item.meme).trim()) ||
                    feedPostUrlSet.has(resolvedUrl);
                  const openMedia = () => {
                    if (selectMode) {
                      toggleSelectedId(item.id);
                      return;
                    }
                    const mediaPayload = {
                      url: item.meme,
                      media_type: isVid ? 'video' : item.media_type,
                      title: item.text || '',
                      caption: item.text || '',
                      author: isMe ? 'You' : contact.name,
                      time: formatLocalMessageTime(item.created_at, item.time),
                    };
                    if (isSharedPost) {
                      setExploreInitialItem(mediaPayload);
                      setMemePickerOpen(true);
                    } else {
                      setViewerMedia(mediaPayload);
                    }
                  };
                  return (
                    <Pressable
                      onPress={openMedia}
                      onLongPress={(e) => openMessageMenu(item, e)}
                      style={({ pressed }) => [
                        styles.sharedCard,
                        {
                          backgroundColor: isMe ? theme.surface2 : theme.surface,
                          borderColor: isMe ? theme.lineStrong : theme.line,
                        },
                        isMe ? { borderBottomRightRadius: 6 } : { borderBottomLeftRadius: 6 },
                        pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] },
                      ]}
                    >
                      <View style={styles.sharedMediaWrap}>
                        {isVid ? (
                          <View style={[styles.sharedMedia, styles.videoMsgPoster]}>
                            <View style={styles.playFrostedBtn}>
                              <Ionicons name="play" size={24} color="#fff" style={{ marginLeft: 2 }} />
                            </View>
                            <View style={styles.sharedTypePill}>
                              <Ionicons name="videocam" size={11} color="#fff" />
                              <Text style={styles.sharedTypePillText}>Video</Text>
                            </View>
                            <View style={styles.videoExpandBadge}>
                              <Ionicons name="expand" size={13} color="#fff" />
                            </View>
                          </View>
                        ) : (
                          <Image
                            source={{ uri: resolvedUrl }}
                            style={[styles.sharedMedia, { backgroundColor: theme.surface2 }]}
                            resizeMode="cover"
                          />
                        )}
                      </View>

                      {hasCaption || hasReply ? (
                        <View
                          style={[
                            styles.sharedCaptionFooter,
                            {
                              backgroundColor: isMe ? myBubbleBg : theme.surface,
                              borderTopColor: isMe ? 'rgba(255,255,255,0.12)' : theme.line,
                            },
                          ]}
                        >
                          {hasReply && (
                            <View
                              style={[
                                styles.quoteBox,
                                {
                                  borderLeftColor: isMe ? '#ffffff' : theme.accent,
                                  backgroundColor: isMe
                                    ? 'rgba(255, 255, 255, 0.16)'
                                    : theme.surface2,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontFamily: FONTS.bold,
                                  color: isMe ? '#ffffff' : theme.accentInk,
                                }}
                                numberOfLines={1}
                              >
                                {item.reply_to_sender || 'Reply'}
                              </Text>
                              <Text
                                style={{
                                  fontSize: 11.5,
                                  fontFamily: FONTS.regular,
                                  color: isMe ? 'rgba(255, 255, 255, 0.85)' : theme.muted,
                                }}
                                numberOfLines={1}
                              >
                                {item.reply_to_text}
                              </Text>
                            </View>
                          )}
                          {hasCaption && (
                            <Text
                              style={[
                                styles.sharedCaptionText,
                                { color: isMe ? myBubbleText : theme.bubbleThemText },
                              ]}
                              numberOfLines={4}
                            >
                              {item.text}
                            </Text>
                          )}
                        </View>
                      ) : isSharedPost ? (
                        <View
                          style={[
                            styles.sharedMetaFooter,
                            {
                              backgroundColor: isMe ? theme.surface2 : theme.surface,
                              borderTopColor: theme.line,
                            },
                          ]}
                        >
                          <Ionicons
                            name={isVid ? 'videocam-outline' : 'image-outline'}
                            size={13}
                            color={theme.muted}
                          />
                          <Text
                            style={[styles.sharedMetaText, { color: theme.inkSecondary }]}
                            numberOfLines={1}
                          >
                            {isVid ? 'Shared video' : 'Shared post'}
                          </Text>
                          <Ionicons name="chevron-forward" size={14} color={theme.muted} />
                        </View>
                      ) : null}
                    </Pressable>
                  );
                })()}

                {!item.meme && Boolean(item.text) && (
                  <Pressable
                    onPress={() => (selectMode ? toggleSelectedId(item.id) : handleBubbleTap(item))}
                    onLongPress={(e) => openMessageMenu(item, e)}
                    style={[
                      styles.textBubble,
                      isMe
                        ? {
                            backgroundColor: myBubbleBg,
                            borderBottomRightRadius: 6,
                          }
                        : {
                            backgroundColor: theme.bubbleThemBg,
                            borderColor: theme.line,
                            borderWidth: 1,
                            borderBottomLeftRadius: 6,
                          },
                      compactDensity && { paddingVertical: 7, paddingHorizontal: 11 },
                    ]}
                  >
                    {Boolean(item.reply_to_text) && (
                      <View
                        style={[
                          styles.quoteBox,
                          {
                            borderLeftColor: isMe ? '#ffffff' : theme.accent,
                            backgroundColor: isMe
                              ? 'rgba(255, 255, 255, 0.16)'
                              : theme.surface,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontFamily: FONTS.bold,
                            color: isMe ? '#ffffff' : theme.accentInk,
                          }}
                          numberOfLines={1}
                        >
                          {item.reply_to_sender || 'Reply'}
                        </Text>
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontFamily: FONTS.regular,
                            color: isMe ? 'rgba(255, 255, 255, 0.85)' : theme.muted,
                          }}
                          numberOfLines={1}
                        >
                          {item.reply_to_text}
                        </Text>
                      </View>
                    )}
                    <Text
                      style={[
                        styles.bubbleText,
                        { color: isMe ? myBubbleText : theme.bubbleThemText },
                      ]}
                    >
                      {typeof item.text === 'string' && item.text.startsWith('e2ee:v1:')
                        ? 'Decrypting...'
                        : item.text}
                    </Text>
                  </Pressable>
                )}

                {Boolean(item.reaction) && (
                  <Pressable
                    onPress={() => onReactMessage?.(item, item.reaction)}
                    style={[
                      styles.reactionPill,
                      {
                        backgroundColor: theme.reactionSoft,
                        borderColor: theme.reactionBorder,
                      },
                      isMe && { alignSelf: 'flex-end' },
                    ]}
                  >
                    <Text style={{ fontSize: 12.5 }}>{item.reaction}</Text>
                  </Pressable>
                )}

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: isMe ? 'flex-end' : 'flex-start', marginTop: 1 }}>
                  <Text style={[styles.timeText, { color: theme.muted }]}>
                    {formatLocalMessageTime(item.created_at, item.time)}
                  </Text>
                  {isMe && (
                    <Ionicons
                      name={String(item.id).startsWith('local-') ? 'checkmark' : 'checkmark-done'}
                      size={14}
                      color={item.seen ? '#38BDF8' : theme.muted}
                    />
                  )}
                </View>
              </View>
            </Pressable>
          );
        }}
      />
      {showScrollBottom && (
        <Pressable
          onPress={() => listRef.current?.scrollToEnd({ animated: true })}
          style={[
            {
              position: 'absolute',
              right: 14,
              bottom: 14,
              width: 38,
              height: 38,
              borderRadius: 19,
              borderWidth: 1,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.surface,
              borderColor: theme.line,
              elevation: 4,
              shadowColor: '#000',
              shadowOpacity: 0.14,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
            },
          ]}
          accessibilityLabel="Scroll to latest message"
        >
          <Ionicons name="chevron-down" size={20} color={theme.ink} />
        </Pressable>
      )}
      </View>

      {/* Anchored Floating Reaction Pill & Single-Column Action Menu */}
      <MessageContextMenu
        visible={Boolean(selectedMsg)}
        message={selectedMsg}
        anchor={selectedAnchor}
        theme={theme}
        reactions={quickReactions}
        keyboardBottomOffset={Platform.OS === 'android' ? androidKbOffset : keyboardOpen ? keyboardHeight : 0}
        onClose={closeMessageMenu}
        onReact={(emoji) => {
          const msg = selectedMsg;
          closeMessageMenu();
          if (msg) onReactMessage?.(msg, emoji);
        }}
        onOpenMoreReactions={() => {
          const msg = selectedMsg;
          closeMessageMenu();
          if (msg) {
            setTimeout(() => setReactionPickerMsg(msg), 120);
          }
        }}
        actions={
          selectedMsg
            ? [
                {
                  id: 'reply',
                  label: 'Reply',
                  icon: 'arrow-undo-outline',
                  onPress: () => startReply(selectedMsg),
                },
                ...(selectedMsg.text || selectedMsg.meme
                  ? [
                      {
                        id: 'share',
                        label: 'Share',
                        icon: 'share-outline',
                        onPress: () => {
                          const msg = selectedMsg;
                          closeMessageMenu();
                          const mediaUrl = msg.meme ? resolveMediaUrl(msg.meme, apiUrl) : '';
                          const content = [msg.text, mediaUrl].filter(Boolean).join('\n');
                          if (content) Share.share({ message: content }).catch(() => {});
                        },
                      },
                    ]
                  : []),
                {
                  id: 'select',
                  label: 'Select',
                  icon: 'checkmark-circle-outline',
                  onPress: () => {
                    const id = selectedMsg.id;
                    closeMessageMenu();
                    setSelectMode(true);
                    setSelectedIds(new Set([id]));
                  },
                },
                {
                  id: 'delete',
                  label: 'Delete',
                  icon: 'trash-outline',
                  danger: true,
                  onPress: () => {
                    const msg = selectedMsg;
                    closeMessageMenu();
                    const numericId =
                      typeof msg.id === 'number' || /^\d+$/.test(String(msg.id))
                        ? Number(msg.id)
                        : null;
                    if (!numericId) return;
                    Alert.alert(
                      'Delete message?',
                      'This will delete the message for both participants.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Delete',
                          style: 'destructive',
                          onPress: () =>
                            onDeleteMessages?.({ mode: 'selected', message_ids: [numericId] }),
                        },
                      ]
                    );
                  },
                },
              ]
            : []
        }
      />

      {/* Full Emoji Picker for Custom Reaction (+ replaces only the last slot) */}
      <FullEmojiPicker
        open={Boolean(reactionPickerMsg)}
        theme={theme}
        onClose={() => setReactionPickerMsg(null)}
        onSelectEmoji={(emoji) => {
          const targetMsg = reactionPickerMsg;
          setReactionPickerMsg(null);
          if (!emoji) return;
          setQuickReactions((prev) => {
            const next = replaceLastReaction(prev, emoji);
            if (next !== prev) {
              AsyncStorage.setItem(QUICK_REACTIONS_STORAGE_KEY, JSON.stringify(next)).catch(
                () => {}
              );
            }
            return next;
          });
          if (targetMsg) {
            onReactMessage?.(targetMsg, emoji);
          }
        }}
      />

      {/* Reply Preview */}
      {replyToMsg && (
        <View
          style={[
            styles.replyBar,
            { backgroundColor: theme.surface2, borderTopColor: theme.line },
          ]}
        >
          <Ionicons name="arrow-undo-outline" size={15} color={theme.accentInk} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.accentInk, fontSize: 11.5, fontFamily: FONTS.bold }}>
              {replyToMsg.from === 'me' ? 'Replying to yourself' : `Replying to ${contact.name}`}
            </Text>
            <Text
              style={{ color: theme.muted, fontSize: 11.5, fontFamily: FONTS.regular }}
              numberOfLines={1}
            >
              {replyToMsg.text || 'Meme'}
            </Text>
          </View>
          <Pressable onPress={() => setReplyToMsg(null)} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={theme.muted} />
          </Pressable>
        </View>
      )}

      {/* Staged Gallery Media */}
      {stagedImage && (
        <View
          style={[
            styles.stagedBar,
            { backgroundColor: theme.surface2, borderTopColor: theme.line },
          ]}
        >
          {stagedImage.mediaType === 'video' ? (
            <View style={[styles.stagedThumb, { backgroundColor: theme.accentSoft, alignItems: 'center', justifyContent: 'center' }]}>
              <Ionicons name="videocam" size={20} color={theme.accentInk} />
            </View>
          ) : (
            <Image
              source={{ uri: stagedImage.previewUri || stagedImage.dataUrl }}
              style={styles.stagedThumb}
            />
          )}
          <View style={{ flex: 1 }}>
            <Text style={[styles.stagedName, { color: theme.ink }]} numberOfLines={1}>
              {stagedImage.name}
            </Text>
          </View>
          <Pressable onPress={() => setStagedImage(null)} hitSlop={8}>
            <Ionicons name="close-circle" size={20} color={theme.muted} />
          </Pressable>
        </View>
      )}

      {/* Composer (or Blocked Popup Banner) */}
      {isBlocked && !isSavedMessages ? (
        <View
          style={{
            marginHorizontal: 12,
            marginBottom: Math.max(insets.bottom, 12),
            marginTop: 6,
            padding: 14,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: 'rgba(239,68,68,0.28)',
            backgroundColor: theme.surface,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(239,68,68,0.10)',
            }}
          >
            <Ionicons name="ban-outline" size={20} color="#EF4444" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.ink, fontSize: 13.5, fontFamily: FONTS.bold }}>
              {isBlockedByMe
                ? `You blocked ${contact?.name || 'this user'}`
                : 'Messaging unavailable'}
            </Text>
            <Text style={{ color: theme.muted, fontSize: 12, fontFamily: FONTS.regular, marginTop: 2 }}>
              {isBlockedByMe
                ? 'Unblock to send or receive messages again.'
                : 'You cannot send messages in this conversation.'}
            </Text>
          </View>
          {isBlockedByMe && (
            <Pressable
              onPress={() => onToggleBlock?.(contact, false)}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: theme.accentBorder,
                backgroundColor: 'transparent',
              }}
            >
              <Text style={{ color: theme.accentInk, fontSize: 12, fontFamily: FONTS.bold }}>
                Unblock
              </Text>
            </Pressable>
          )}
        </View>
      ) : !isConnected && !isSavedMessages ? (
        <View
          style={{
            marginHorizontal: 12,
            marginBottom: Math.max(insets.bottom, 12),
            marginTop: 6,
            padding: 14,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: theme.accentBorder,
            backgroundColor: theme.surface,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.accentSoft,
            }}
          >
            <Ionicons name="person-add-outline" size={20} color={theme.accentInk} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.ink, fontSize: 13.5, fontFamily: FONTS.bold }}>
              {`Follow ${contact?.name || 'this user'} to message`}
            </Text>
            <Text style={{ color: theme.muted, fontSize: 12, fontFamily: FONTS.regular, marginTop: 2 }}>
              Your chat history is saved. Follow again to send new messages.
            </Text>
          </View>
          <Pressable
            onPress={() => onToggleFollow?.(contact)}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 7,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: theme.accentBorder,
              backgroundColor: 'transparent',
            }}
          >
            <Text style={{ color: theme.accentInk, fontSize: 12, fontFamily: FONTS.bold }}>
              Follow
            </Text>
          </Pressable>
        </View>
      ) : (
      <View
        style={[
          styles.composer,
          {
            backgroundColor: theme.surface,
            borderTopColor: theme.line,
            paddingBottom:
              !emojiPickerOpen && !keyboardOpen
                ? Math.max(10, insets.bottom || 0)
                : 10,
          },
        ]}
      >
        <Pressable
          onPress={() => {
            setEmojiPickerOpen(false);
            setExploreInitialItem(null);
            setMemePickerOpen((prev) => !prev);
          }}
          style={({ pressed }) => [
            styles.composerIconBtn,
            {
              backgroundColor: memePickerOpen ? theme.accentSoft : theme.surface2,
              borderColor: memePickerOpen ? theme.accent : theme.line,
            },
            pressed && { opacity: 0.78 },
          ]}
          accessibilityLabel="Memes"
        >
          <Ionicons
            name="images-outline"
            size={21}
            color={memePickerOpen ? theme.accentInk : theme.inkSecondary}
          />
        </Pressable>

        <View
          style={[
            styles.typingBoxShell,
            { backgroundColor: theme.surface2, borderColor: theme.line },
          ]}
        >
          <Pressable
            onPress={() => {
              setMemePickerOpen(false);
              if (emojiPickerOpen) {
                pendingEmojiOpenRef.current = false;
                setEmojiPickerOpen(false);
                inputRef.current?.focus();
              } else if (keyboardOpenRef.current) {
                pendingEmojiOpenRef.current = true;
                Keyboard.dismiss();
              } else {
                setEmojiPickerOpen(true);
                setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 40);
              }
            }}
            hitSlop={4}
            style={({ pressed }) => [
              styles.slotIconBtn,
              emojiPickerOpen && { backgroundColor: theme.accentSoft },
              pressed && { opacity: 0.72 },
            ]}
            accessibilityLabel={emojiPickerOpen ? 'Back to keyboard' : 'Emoji'}
          >
            <Ionicons
              name={emojiPickerOpen ? 'keypad-outline' : 'happy-outline'}
              size={21}
              color={emojiPickerOpen ? theme.accentInk : theme.inkSecondary}
            />
          </Pressable>

          <View style={styles.inputInner}>
            <TextInput
              ref={inputRef}
              value={draft}
              onChangeText={emitTyping}
              multiline
              scrollEnabled
              textAlignVertical="top"
              onFocus={() => {
                pendingEmojiOpenRef.current = false;
                setEmojiPickerOpen(false);
                setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
              }}
              placeholder={
                stagedImage
                  ? 'Add caption...'
                  : isSavedMessages
                    ? 'Write a note or save a link...'
                    : 'Message...'
              }
              placeholderTextColor={theme.muted}
              style={[styles.textInput, { color: theme.ink }]}
            />
          </View>

          <Pressable
            onPress={handlePickMedia}
            disabled={uploadingMedia}
            hitSlop={4}
            style={({ pressed }) => [
              styles.slotIconBtn,
              pressed && { opacity: 0.72 },
            ]}
            accessibilityLabel="Attach media"
          >
            {uploadingMedia ? (
              <ActivityIndicator size="small" color={theme.accent} />
            ) : (
              <Ionicons name="attach" size={21} color={theme.inkSecondary} />
            )}
          </Pressable>
        </View>

        <Pressable
          onPress={handleSend}
          disabled={!draft.trim() && !stagedImage}
          style={[
            styles.sendBtn,
            {
              backgroundColor: theme.accent,
              opacity: draft.trim() || stagedImage ? 1 : 0.45,
            },
          ]}
          accessibilityLabel="Send"
        >
          <Ionicons name="send" size={17} color="#ffffff" />
        </Pressable>
      </View>
      )}

      {/* Inline Keyboard-Height Emoji Panel (keeps composer visible) */}
      <FullEmojiPicker
        inline
        open={emojiPickerOpen}
        height={keyboardHeight}
        theme={theme}
        onClose={() => setEmojiPickerOpen(false)}
        onSelectEmoji={(emoji) => onDraftChange(`${draft}${emoji}`)}
        onBackspace={() => {
          const chars = Array.from(draft || '');
          if (chars.length > 0) {
            onDraftChange(chars.slice(0, -1).join(''));
          }
        }}
        onSwitchToKeyboard={() => {
          setEmojiPickerOpen(false);
          setTimeout(() => inputRef.current?.focus(), 40);
        }}
      />

      <ChatMemeExploreModal
        visible={memePickerOpen}
        activeContact={contact}
        contacts={contacts}
        memes={memes}
        initialItem={exploreInitialItem}
        apiUrl={apiUrl}
        theme={theme}
        savedPosts={savedPosts}
        onToggleSavePost={onToggleSavePost}
        onSendMeme={(url, mediaType) =>
          onSendMeme(url, undefined, mediaType, buildReplyPayload())
        }
        onSendMemeToContact={(person, url, mediaType, caption) =>
          onSendMemeToContact?.(person, url, mediaType, caption)
        }
        onOpenUserProfile={(person) => {
          setMemePickerOpen(false);
          setExploreInitialItem(null);
          onOpenUserProfile?.(person);
        }}
        onClose={() => {
          setMemePickerOpen(false);
          setExploreInitialItem(null);
        }}
      />
      <CallsModal
        visible={Boolean(callState)}
        peer={contact}
        callType={callState?.type || 'audio'}
        isMock={callState?.isMock !== false}
        theme={theme}
        apiUrl={apiUrl}
        onEndCall={endCall}
      />

      <ChatOptionsSheet
        visible={menuOpen}
        theme={theme}
        isSavedMessages={isSavedMessages}
        isMuted={isMuted}
        isBlocked={isBlocked}
        contactName={contact?.name || ''}
        onClose={() => setMenuOpen(false)}
        onSearch={() => onToggleSearch?.()}
        onViewProfile={() =>
          onOpenUserProfile ? onOpenUserProfile(contact) : onOpenDetails?.()
        }
        onOpenMedia={() => setMediaSheetOpen(true)}
        onOpenTheme={() => setThemeSheetOpen(true)}
        onOpenDelete={() => setDeleteSheetOpen(true)}
        onExportChat={handleExportChat}
        onToggleMute={() => onToggleMute?.(contact)}
        onToggleBlock={handleBlockConfirm}
      />

      <DeleteMessagesSheet
        visible={deleteSheetOpen}
        theme={theme}
        messages={messages}
        onClose={() => setDeleteSheetOpen(false)}
        onEnterSelectMode={() => {
          setSelectMode(true);
          setSelectedIds(new Set());
        }}
        onConfirmDelete={async (payload) => {
          await onDeleteMessages?.(payload);
        }}
      />

      <MediaLinksDocsSheet
        visible={mediaSheetOpen}
        theme={theme}
        messages={messages}
        apiUrl={apiUrl}
        onClose={() => setMediaSheetOpen(false)}
        onPressMedia={(item) => {
          const resolvedUrl = resolveMediaUrl(item.url, apiUrl);
          const isSharedPost =
            feedPostUrlSet.has(String(item.url).trim()) ||
            feedPostUrlSet.has(resolvedUrl);
          const payload = {
            url: item.url,
            media_type: item.isVideo ? 'video' : 'image',
            title: item.caption || '',
            caption: item.caption || '',
            author: contact.name || 'Chat',
            time: item.time,
          };
          if (isSharedPost) {
            setExploreInitialItem(payload);
            setMemePickerOpen(true);
          } else {
            setViewerMedia(payload);
          }
        }}
      />

      <ChatThemeSheet
        visible={themeSheetOpen}
        theme={theme}
        apiUrl={apiUrl}
        currentSettings={chatTheme}
        onClose={() => setThemeSheetOpen(false)}
        onUpdateSettings={(next) => updateChatTheme(next, 'chat')}
        onOpenPreview={handleOpenWallpaperPreview}
        onNotify={onNotify}
      />

      <ChatMediaViewer
        item={viewerMedia}
        apiUrl={apiUrl}
        onClose={() => setViewerMedia(null)}
      />
    </RootContainer>
    </Animated.View>

    <WallpaperPreviewModal
      visible={Boolean(previewState)}
      previewKey={previewState?.key}
      theme={theme}
      apiUrl={apiUrl}
      contactName={isSavedMessages ? 'Saved Messages' : contact?.name || ''}
      initialSettings={previewState?.settings}
      presetColor={
        (() => {
          const p =
            CHAT_THEME_PRESETS.find((item) => item.id === previewState?.settings?.presetId) ||
            CHAT_THEME_PRESETS[0];
          return isDarkSurface ? p.darkBg : p.lightBg;
        })()
      }
      onCancel={() => setPreviewState(null)}
      onApply={handleApplyWallpaperPreview}
    />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  circleHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerPerson: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerName: {
    fontSize: 16,
    fontFamily: FONTS.displayBold,
    letterSpacing: -0.25,
  },
  headerStatus: {
    fontSize: 11.5,
    fontFamily: FONTS.semibold,
  },
  searchStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  searchStripInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    paddingVertical: 0,
  },
  matchCount: {
    fontSize: 11.5,
    fontFamily: FONTS.bold,
  },
  messagesList: {
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  emptyChatBox: {
    padding: 18,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 12,
    gap: 12,
  },
  icebreakersRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  icebreakerChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  msgRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 7,
  },
  msgRowThem: {
    justifyContent: 'flex-start',
  },
  msgRowMe: {
    justifyContent: 'flex-end',
  },
  avatarSlot: {
    width: 28,
    alignItems: 'center',
  },
  msgStack: {
    maxWidth: '78%',
    gap: 4,
  },
  sharedCard: {
    width: 244,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  sharedMediaWrap: {
    width: '100%',
    height: 210,
    overflow: 'hidden',
  },
  sharedMedia: {
    width: '100%',
    height: '100%',
  },
  sharedTypePill: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(12, 14, 22, 0.7)',
  },
  sharedTypePillText: {
    color: '#ffffff',
    fontSize: 10.5,
    fontFamily: FONTS.semibold,
  },
  playFrostedBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sharedCaptionFooter: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sharedCaptionText: {
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    lineHeight: 19,
  },
  sharedMetaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sharedMetaText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FONTS.semibold,
  },
  memeBubble: {
    width: 215,
    height: 180,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  memeImg: {
    width: '100%',
    height: '100%',
  },
  videoMsgPoster: {
    backgroundColor: '#12131c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBubbleBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoExpandBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(12, 14, 22, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBubble: {
    paddingVertical: 9,
    paddingHorizontal: 13,
    borderRadius: 18,
  },
  quoteBox: {
    borderLeftWidth: 2.5,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 5,
  },
  bubbleText: {
    fontSize: 14.5,
    fontFamily: FONTS.regular,
    lineHeight: 20,
  },
  reactionPill: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginTop: -2,
  },
  timeText: {
    fontSize: 10.5,
    fontFamily: FONTS.medium,
    paddingHorizontal: 4,
  },
  msgActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  reactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  reactChip: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 999,
  },
  replyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  tray: {
    borderTopWidth: 1,
    paddingVertical: 8,
  },
  emojiTray: {
    paddingHorizontal: 12,
    gap: 6,
  },
  emojiBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  stagedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  stagedThumb: {
    width: 40,
    height: 40,
    borderRadius: 8,
  },
  stagedName: {
    fontSize: 12.5,
    fontFamily: FONTS.semibold,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  composerIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typingBoxShell: {
    flex: 1,
    minHeight: 44,
    maxHeight: 118,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 5,
    paddingVertical: 4,
    gap: 2,
    overflow: 'hidden',
  },
  slotIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputInner: {
    flex: 1,
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 4,
    paddingVertical: 5,
  },
  textInput: {
    fontSize: 14.5,
    lineHeight: 20,
    fontFamily: FONTS.regular,
    minHeight: 22,
    maxHeight: 96,
    paddingTop: 0,
    paddingBottom: 0,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
