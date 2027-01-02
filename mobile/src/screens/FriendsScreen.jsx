import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../components/Avatar';
import { CircleOutlineButton } from '../components/BentoCards';
import { PostCard } from '../components/PostCard';
import { PostOptionsSheet } from '../components/PostOptionsSheet';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { getModalTopInset } from '../utils/safeArea';
import { CommentsSheet } from '../components/CommentsSheet';
import { VideoMemePlayer } from '../components/VideoMemePlayer';
import { getRelationshipMeta, resolveCreatorUser } from '../data/followUtils';
import { uploadMediaFile } from '../api/mediaUpload';
import {
  COMMUNITY_CATEGORIES,
  COMMUNITY_POST_KINDS,
  DEFAULT_API_URL,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';
import { FONTS } from '../theme/fonts';

const CREATE_CLUB_CATS = ['Creator', 'Influencer', 'Actor', 'Open', 'Tech', 'Memes', 'Gaming', 'Art'];

export function CreateCommunityModal({
  visible,
  initialCommunity = null,
  theme,
  apiUrl,
  authToken = '',
  onClose,
  onCreate,
}) {
  const [name, setName] = useState(initialCommunity?.name || '');
  const [category, setCategory] = useState(initialCommunity?.category || 'Creator');
  const [description, setDescription] = useState(initialCommunity?.description || '');
  const [bannerUrl, setBannerUrl] = useState(initialCommunity?.banner_url || '');
  const [bannerPreview, setBannerPreview] = useState(
    initialCommunity?.banner_url ? resolveMediaUrl(initialCommunity.banner_url, apiUrl) : ''
  );
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [privacy, setPrivacy] = useState(
    initialCommunity?.privacy === 'private' ? 'private' : 'open'
  );
  const [allowMemberPosts, setAllowMemberPosts] = useState(
    initialCommunity ? initialCommunity.allow_member_posts !== false : true
  );
  const [allowComments, setAllowComments] = useState(
    initialCommunity ? initialCommunity.allow_comments !== false : true
  );
  const [submitting, setSubmitting] = useState(false);
  const swipeBack = useSwipeBack(() => onClose?.(null), visible);

  const handlePickBanner = async () => {
    setBannerError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 7],
        quality: 0.8,
        base64: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const localMime =
        asset.mimeType && asset.mimeType.startsWith('image/')
          ? asset.mimeType
          : 'image/jpeg';
      const dataUri = asset.base64 ? `data:${localMime};base64,${asset.base64}` : '';
      setBannerPreview(dataUri || asset.uri);
      setUploadingBanner(true);
      try {
        if (dataUri) {
          const b64Res = await fetch(`${apiUrl}/api/media/upload-base64`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({
              data_uri: dataUri,
              filename: asset.fileName || 'community_banner.jpg',
            }),
          });
          if (b64Res.ok) {
            const uploaded = await b64Res.json();
            setBannerUrl(uploaded.url);
            setBannerPreview(resolveMediaUrl(uploaded.url, apiUrl));
            setUploadingBanner(false);
            return;
          }
        }
        const uploaded = await uploadMediaFile({
          apiUrl,
          authToken,
          asset,
          prefix: 'community_banner',
          forceVideo: false,
        });
        setBannerUrl(uploaded.url);
        setBannerPreview(resolveMediaUrl(uploaded.url, apiUrl));
      } catch (err) {
        if (dataUri) {
          setBannerUrl(dataUri);
        } else {
          setBannerError(err?.message || 'Could not upload banner.');
        }
      } finally {
        setUploadingBanner(false);
      }
    } catch {
      setUploadingBanner(false);
      setBannerError('Could not open gallery.');
    }
  };

  const handleSubmit = async () => {
    if (name.trim().length < 2 || submitting || uploadingBanner) return;
    setSubmitting(true);
    const created = await onCreate?.({
      name: name.trim(),
      category,
      description: description.trim(),
      bannerColor: '#000000',
      bannerUrl,
      privacy,
      allowMemberPosts,
      allowComments,
    });
    setSubmitting(false);
    if (!initialCommunity) {
      setName('');
      setDescription('');
      setBannerUrl('');
      setBannerPreview('');
      setPrivacy('open');
      setAllowMemberPosts(true);
      setAllowComments(true);
    }
    onClose?.(created);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => onClose?.(null)}
    >
      <Animated.View
        style={{ flex: 1, backgroundColor: theme.canvas, transform: [{ translateX: swipeBack.translateX }] }}
        {...swipeBack.panHandlers}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, backgroundColor: theme.canvas }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 14,
            paddingTop: getModalTopInset(null) + 10,
            paddingBottom: 12,
            backgroundColor: theme.surface,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.line,
          }}
        >
          <CircleOutlineButton
            icon="arrow-back"
            onPress={() => onClose?.(null)}
            theme={theme}
            accessibilityLabel="Back"
          />
          <Text style={[styles.modalTitle, { color: theme.ink }]}>
            {initialCommunity ? 'Edit Community' : 'Create Community'}
          </Text>
          <Pressable
            onPress={handleSubmit}
            disabled={name.trim().length < 2 || submitting || uploadingBanner}
          >
            <Text
              style={{
                color:
                  name.trim().length >= 2 && !submitting && !uploadingBanner
                    ? theme.accent
                    : theme.muted,
                fontSize: 14,
                fontFamily: FONTS.bold,
              }}
            >
              {submitting ? 'Saving...' : initialCommunity ? 'Save' : 'Create'}
            </Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={{ paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Full-width Editable Banner at Very Top */}
          <Pressable
            onPress={handlePickBanner}
            style={{
              width: '100%',
              height: 170,
              backgroundColor: '#000000',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            {Boolean(bannerPreview) && (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  overflow: 'hidden',
                }}
              >
                <Image
                  key={bannerPreview}
                  source={{ uri: bannerPreview }}
                  style={{ width: '100%', height: 170 }}
                  resizeMode="cover"
                />
              </View>
            )}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: 'rgba(0,0,0,0.52)',
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 999,
              }}
            >
              {uploadingBanner ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Ionicons name="camera-outline" size={16} color="#ffffff" />
              )}
              <Text style={{ color: '#ffffff', fontSize: 12.5, fontFamily: FONTS.bold }}>
                {bannerPreview ? 'Change Banner' : 'Upload Banner'}
              </Text>
            </View>
            {Boolean(bannerPreview) && (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  setBannerUrl('');
                  setBannerPreview('');
                }}
                hitSlop={8}
                style={{
                  position: 'absolute',
                  top: 12,
                  right: 12,
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                  backgroundColor: 'rgba(0,0,0,0.6)',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="close" size={16} color="#ffffff" />
              </Pressable>
            )}
          </Pressable>

          <View style={{ padding: 16, gap: 14 }}>
            {Boolean(bannerError) && (
              <Text style={{ color: '#DC2626', fontSize: 12.5, fontFamily: FONTS.semibold }}>
                {bannerError}
              </Text>
            )}
            <Text style={[styles.fieldLabel, { color: theme.muted }]}>COMMUNITY NAME</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="e.g., Filmmakers & Creators Hub"
              placeholderTextColor={theme.muted}
              style={[
                styles.modalInput,
                {
                  backgroundColor: theme.surface2,
                  borderColor: theme.line,
                  color: theme.ink,
                },
              ]}
            />

            <Text style={[styles.fieldLabel, { color: theme.muted }]}>CATEGORY</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {CREATE_CLUB_CATS.map((cat) => {
                const active = category === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setCategory(cat)}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? theme.accent : theme.surface2,
                        borderColor: active ? theme.accent : theme.line,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontFamily: FONTS.bold,
                        color: active ? '#ffffff' : theme.inkSecondary,
                      }}
                    >
                      {cat}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.fieldLabel, { color: theme.muted }]}>ABOUT THE COMMUNITY</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              multiline
              placeholder="Describe what this community is about..."
              placeholderTextColor={theme.muted}
              style={[
                styles.modalInput,
                {
                  minHeight: 82,
                  textAlignVertical: 'top',
                  backgroundColor: theme.surface2,
                  borderColor: theme.line,
                  color: theme.ink,
                },
              ]}
            />

            <Text style={[styles.fieldLabel, { color: theme.muted }]}>PRIVACY</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {[
                { key: 'open', icon: 'earth-outline', label: 'Open', sub: 'Anyone can join' },
                { key: 'private', icon: 'lock-closed-outline', label: 'Private', sub: 'Approval needed' },
              ].map((opt) => {
                const active = privacy === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => setPrivacy(opt.key)}
                    style={{
                      flex: 1,
                      padding: 12,
                      borderRadius: 14,
                      borderWidth: 1.5,
                      borderColor: active ? theme.accent : theme.line,
                      backgroundColor: active ? theme.accentSoft : theme.surface,
                      gap: 3,
                    }}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={18}
                      color={active ? theme.accent : theme.muted}
                    />
                    <Text style={{ color: theme.ink, fontSize: 13.5, fontFamily: FONTS.bold }}>
                      {opt.label}
                    </Text>
                    <Text style={{ color: theme.muted, fontSize: 11.5 }}>{opt.sub}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.fieldLabel, { color: theme.muted }]}>PERMISSIONS</Text>
            <View
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: theme.line,
                backgroundColor: theme.surface,
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: theme.line,
                }}
              >
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ color: theme.ink, fontSize: 14, fontFamily: FONTS.semibold }}>
                    Members can post
                  </Text>
                  <Text style={{ color: theme.muted, fontSize: 11.5 }}>
                    Only joined members can share posts
                  </Text>
                </View>
                <Switch
                  value={allowMemberPosts}
                  onValueChange={setAllowMemberPosts}
                  trackColor={{ false: theme.lineStrong, true: theme.accent }}
                />
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                }}
              >
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ color: theme.ink, fontSize: 14, fontFamily: FONTS.semibold }}>
                    Allow comments & replies
                  </Text>
                  <Text style={{ color: theme.muted, fontSize: 11.5 }}>
                    Members can reply to community posts
                  </Text>
                </View>
                <Switch
                  value={allowComments}
                  onValueChange={setAllowComments}
                  trackColor={{ false: theme.lineStrong, true: theme.accent }}
                />
              </View>
            </View>

            <Pressable
              onPress={handleSubmit}
              disabled={name.trim().length < 2 || submitting || uploadingBanner}
              style={[
                styles.launchBtn,
                {
                  backgroundColor: theme.accent,
                  opacity: name.trim().length < 2 || submitting || uploadingBanner ? 0.45 : 1,
                },
              ]}
            >
              <Text style={{ color: '#ffffff', fontSize: 14, fontFamily: FONTS.bold }}>
                {submitting ? 'Saving...' : initialCommunity ? 'Save Changes' : 'Launch Community'}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}

function CommunityHubRoom({
  community,
  posts,
  contacts,
  currentUserId = '',
  likedCommunityPosts,
  memes,
  apiUrl,
  authToken = '',
  theme,
  onBack,
  onToggleJoin,
  onCreatePost,
  onOpenCameraPost,
  onToggleLike,
  onRequestShare,
  onOpenUserProfile,
  onLoadCommunityPosts,
}) {
  const [postKind, setPostKind] = useState('Update');
  const [postText, setPostText] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [postMediaUrl, setPostMediaUrl] = useState('');
  const [postPreviewUri, setPostPreviewUri] = useState('');
  const [postMediaType, setPostMediaType] = useState('image');
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [playingPostId, setPlayingPostId] = useState(null);
  const [editingPostId, setEditingPostId] = useState(null);
  const [editDraft, setEditDraft] = useState('');

  const meLower = String(currentUserId || '').toLowerCase();
  const isOwner = Boolean(
    meLower && community?.host_id && String(community.host_id).toLowerCase() === meLower
  );
  const canPost = Boolean(community?.is_joined || isOwner);

  const handleSaveEdit = async (postId) => {
    const clean = editDraft.trim();
    if (!clean) return;
    try {
      const res = await fetch(`${apiUrl}/api/community-posts/${postId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ text: clean }),
      });
      if (res.ok) {
        setEditingPostId(null);
        setEditDraft('');
        onLoadCommunityPosts?.(community.id);
      }
    } catch {
      // Silent when offline
    }
  };

  const handleDeleteCommunityPost = async (postId) => {
    try {
      const res = await fetch(`${apiUrl}/api/community-posts/${postId}`, {
        method: 'DELETE',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
      });
      if (res.ok) {
        onLoadCommunityPosts?.(community.id);
      }
    } catch {
      // Silent when offline
    }
  };

  const handlePickMedia = async () => {
    setUploadError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        quality: 0.8,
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
          prefix: isVid ? 'club_video' : 'club_photo',
          forceVideo: isVid,
        });
        setPostMediaUrl(uploaded.url);
        setPostPreviewUri(asset.uri);
        setPostMediaType(uploaded.media_type);
        setUploadingMedia(false);
        return;
      } catch (uploadErr) {
        setUploadingMedia(false);
        if (isVid) {
          setUploadError(uploadErr?.message || 'Video upload failed. Check your connection.');
          return;
        }
      }
      if (asset.base64) {
        const mime = asset.mimeType || 'image/jpeg';
        const dataUri = `data:${mime};base64,${asset.base64}`;
        setPostMediaUrl(dataUri);
        setPostPreviewUri(dataUri);
        setPostMediaType('image');
      } else if (asset.uri) {
        setPostMediaUrl(asset.uri);
        setPostPreviewUri(asset.uri);
        setPostMediaType('image');
      }
    } catch {
      setUploadingMedia(false);
      setUploadError('Could not access photo library.');
    }
  };

  const handleCapturePhoto = async () => {
    setUploadError('');
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setUploadError('Camera permission is required to take a photo.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.72,
        base64: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setPostPreviewUri(asset.uri);
      setPostMediaType('image');
      setUploadingMedia(true);

      try {
        const uploaded = await uploadMediaFile({
          apiUrl,
          authToken,
          asset,
          prefix: 'club_photo',
          forceVideo: false,
        });
        setPostMediaUrl(uploaded.url);
        setPostMediaType(uploaded.media_type || 'image');
        setUploadingMedia(false);
        return;
      } catch {
        // Fallback to JSON base64 upload endpoint so DB stores a clean /media/uploads URL
      }
      if (asset.base64) {
        try {
          const mime = asset.mimeType || 'image/jpeg';
          const b64Res = await fetch(`${apiUrl}/api/media/upload-base64`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({
              data_uri: `data:${mime};base64,${asset.base64}`,
              filename: asset.fileName || 'club_photo.jpg',
            }),
          });
          if (b64Res.ok) {
            const saved = await b64Res.json();
            if (saved?.url) {
              setPostMediaUrl(saved.url);
              setPostMediaType('image');
              setUploadingMedia(false);
              return;
            }
          }
        } catch {
          // Fall through to error message below
        }
      }
      setUploadingMedia(false);
      setPostPreviewUri('');
      setPostMediaUrl('');
      setUploadError('Photo upload failed. Please try again.');
    } catch {
      setUploadingMedia(false);
      setUploadError('Could not open camera.');
    }
  };

  const handlePublish = async () => {
    if (!postText.trim()) return;
    await onCreatePost?.(community.id, {
      kind: postKind,
      text: postText.trim(),
      mediaUrl: postMediaUrl || null,
      mediaType: postMediaType,
    });
    setPostText('');
    setPostMediaUrl('');
    setPostPreviewUri('');
    setMediaPickerOpen(false);
    setUploadError('');
  };

  return (
    <ScrollView
      contentContainerStyle={styles.hubScrollContent}
      keyboardShouldPersistTaps="handled"
    >
      <Pressable
        onPress={onBack}
        style={[
          styles.hubBackChip,
          { backgroundColor: theme.surface, borderColor: theme.line },
        ]}
      >
        <Ionicons name="arrow-back" size={15} color={theme.ink} />
        <Text style={{ color: theme.ink, fontSize: 12.5, fontFamily: FONTS.bold }}>
          All Communities
        </Text>
      </Pressable>

      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.surface,
            borderColor: theme.line,
            padding: 0,
            overflow: 'hidden',
          },
        ]}
      >
        <View
          style={[
            styles.hubBanner,
            { backgroundColor: '#000000', position: 'relative', overflow: 'hidden' },
          ]}
        >
          {Boolean(community.banner_url) && (
            <Image
              key={resolveMediaUrl(community.banner_url, apiUrl)}
              source={{ uri: resolveMediaUrl(community.banner_url, apiUrl) }}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                width: '100%',
                height: '100%',
              }}
              resizeMode="cover"
            />
          )}
          <View style={styles.hubBannerBadge}>
            <Text style={{ color: '#ffffff', fontSize: 11, fontFamily: FONTS.bold }}>
              {community.category}
            </Text>
          </View>
          <View style={styles.hubBannerBadge}>
            <Text style={{ color: '#ffffff', fontSize: 11, fontFamily: FONTS.bold }}>
              {`${community.members_count} members`}
            </Text>
          </View>
        </View>

        <View style={{ padding: 15, gap: 10 }}>
          <View style={styles.hubHeroTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.hubTitle, { color: theme.ink }]}>
                {community.name}
              </Text>
              <Text style={{ color: theme.muted, fontSize: 12, fontFamily: FONTS.medium }}>
                {`Hosted by ${community.host_name} · ${community.host_role}`}
              </Text>
            </View>

            <Pressable
              onPress={() => onToggleJoin?.(community)}
              style={[
                styles.followBtn,
                {
                  backgroundColor: community.is_joined ? theme.surface2 : theme.accent,
                  borderColor: community.is_joined ? theme.lineStrong : theme.accent,
                },
              ]}
            >
              <Ionicons
                name={community.is_joined ? 'checkmark' : 'add'}
                size={15}
                color={community.is_joined ? theme.ink : '#ffffff'}
              />
              <Text
                style={{
                  color: community.is_joined ? theme.ink : '#ffffff',
                  fontSize: 12.5,
                  fontFamily: FONTS.bold,
                }}
              >
                {community.is_joined ? 'Joined' : 'Join Club'}
              </Text>
            </Pressable>
          </View>

          {Boolean(community.description) && (
            <Text style={[styles.bio, { color: theme.inkSecondary }]}>
              {community.description}
            </Text>
          )}
        </View>
      </View>

      {!canPost ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: 14,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: theme.line,
            backgroundColor: theme.surface,
            gap: 10,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.ink, fontSize: 13.5, fontFamily: FONTS.bold }}>
              Join to post in this community
            </Text>
            <Text style={{ color: theme.muted, fontSize: 12 }}>
              Only joined members can share posts.
            </Text>
          </View>
          <Pressable
            onPress={() => onToggleJoin?.(community)}
            style={{
              backgroundColor: theme.accent,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 999,
            }}
          >
            <Text style={{ color: '#ffffff', fontSize: 12.5, fontFamily: FONTS.bold }}>
              Join
            </Text>
          </Pressable>
        </View>
      ) : (
      <>
      <Pressable
        onPress={() => setComposerOpen(true)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          backgroundColor: theme.accent,
          borderRadius: 999,
          paddingVertical: 12,
          paddingHorizontal: 18,
          marginVertical: 4,
        }}
      >
        <Ionicons name="add-circle-outline" size={18} color="#ffffff" />
        <Text style={{ color: '#ffffff', fontSize: 14, fontFamily: FONTS.bold }}>
          Create post
        </Text>
      </Pressable>

      <Modal
        visible={composerOpen}
        transparent={false}
        animationType="slide"
        onRequestClose={() => setComposerOpen(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, backgroundColor: theme.canvas }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 16,
              paddingTop: getModalTopInset(null) + 10,
              paddingBottom: 12,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: theme.line,
            }}
          >
            <CircleOutlineButton
              icon="close"
              onPress={() => setComposerOpen(false)}
              theme={theme}
              accessibilityLabel="Close"
            />
            <Pressable
              onPress={async () => {
                await handlePublish();
                setComposerOpen(false);
              }}
              disabled={!postText.trim() || uploadingMedia}
              style={{
                backgroundColor: theme.accent,
                paddingHorizontal: 18,
                paddingVertical: 8,
                borderRadius: 999,
                opacity: !postText.trim() || uploadingMedia ? 0.45 : 1,
              }}
            >
              <Text style={{ color: '#ffffff', fontSize: 14, fontFamily: FONTS.bold }}>
                Post
              </Text>
            </Pressable>
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 16, gap: 14 }}
            keyboardShouldPersistTaps="handled"
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: theme.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: 4,
                }}
              >
                <Text style={{ color: '#ffffff', fontSize: 16, fontFamily: FONTS.bold }}>
                  {(currentUserId || 'U').slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <TextInput
                value={postText}
                onChangeText={setPostText}
                multiline
                autoFocus
                placeholder="What's happening?"
                placeholderTextColor={theme.muted}
                style={{
                  flex: 1,
                  minHeight: 160,
                  fontSize: 17,
                  fontFamily: FONTS.regular,
                  color: theme.ink,
                  textAlignVertical: 'top',
                  paddingTop: 6,
                }}
              />
            </View>

            {Boolean(postMediaUrl) && (
              <View style={[styles.stagedWrap, { borderColor: theme.line }]}>
                {postMediaType === 'video' || isVideoMedia(postPreviewUri || postMediaUrl) ? (
                  <VideoMemePlayer
                    uri={postPreviewUri || resolveMediaUrl(postMediaUrl, apiUrl)}
                    style={styles.stagedMedia}
                    autoPlay
                    loop
                    muted
                    nativeControls={false}
                  />
                ) : (
                  <Image
                    source={{ uri: postPreviewUri || resolveMediaUrl(postMediaUrl, apiUrl) }}
                    style={styles.stagedMedia}
                    resizeMode="cover"
                  />
                )}
                <Pressable
                  onPress={() => {
                    setPostMediaUrl('');
                    setPostPreviewUri('');
                  }}
                  style={styles.stagedRemoveBtn}
                >
                  <Ionicons name="close" size={14} color="#ffffff" />
                </Pressable>
              </View>
            )}
          </ScrollView>

          <View
            style={{
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: theme.line,
              paddingHorizontal: 14,
              paddingVertical: 10,
              gap: 10,
              backgroundColor: theme.canvas,
            }}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 7 }}
            >
              {COMMUNITY_POST_KINDS.map((k) => {
                const active = postKind === k;
                return (
                  <Pressable
                    key={k}
                    onPress={() => setPostKind(k)}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? theme.accent : theme.surface2,
                        borderColor: active ? theme.accent : theme.line,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontFamily: FONTS.bold,
                        color: active ? '#ffffff' : theme.inkSecondary,
                      }}
                    >
                      {k}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
              <Pressable onPress={handlePickMedia} disabled={uploadingMedia} hitSlop={8}>
                {uploadingMedia ? (
                  <ActivityIndicator size="small" color={theme.accent} />
                ) : (
                  <Ionicons name="images-outline" size={22} color={theme.accent} />
                )}
              </Pressable>
              <Pressable
                onPress={handleCapturePhoto}
                disabled={uploadingMedia}
                hitSlop={8}
                accessibilityLabel="Take photo"
              >
                <Ionicons name="camera-outline" size={23} color={theme.accent} />
              </Pressable>
              {Boolean(uploadError) && (
                <Text style={{ color: theme.danger, fontSize: 11.5, fontFamily: FONTS.semibold }}>
                  {uploadError}
                </Text>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      </>
      )}

      {posts.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="sparkles-outline" size={28} color={theme.muted} />
          <Text style={{ color: theme.muted, fontSize: 13.5, fontFamily: FONTS.medium }}>
            {`No posts in ${community.name} yet.`}
          </Text>
        </View>
      ) : (
        posts.map((cpost) => {
          const isLiked = Boolean(likedCommunityPosts?.has(cpost.id));
          const totalLikes = (cpost.likes || 0) + (isLiked ? 1 : 0);
          const authorUser = resolveCreatorUser(
            { id: cpost.author_id, handle: cpost.author_handle },
            contacts
          );
          const mediaSrc = cpost.meme || cpost.media_url;
          const isVid = Boolean(mediaSrc) && isVideoMedia(mediaSrc, cpost.media_type);
          const isPlaying = playingPostId === cpost.id;

          return (
            <View
              key={cpost.id}
              style={[
                styles.card,
                { backgroundColor: theme.surface, borderColor: theme.line },
              ]}
            >
              <View style={styles.cardTop}>
                <Pressable
                  onPress={() =>
                    onOpenUserProfile?.(
                      authorUser || {
                        id: cpost.author_id,
                        name: cpost.author_name,
                        handle: cpost.author_handle,
                        role: cpost.author_role,
                      }
                    )
                  }
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                >
                  <Avatar
                    person={{
                      avatar: (cpost.author_name || 'U')[0],
                      color: authorUser?.color || community.banner_color || theme.accent,
                    }}
                    size={38}
                    theme={theme}
                  />
                  <View style={{ flex: 1 }}>
                    <View style={styles.nameInlineRow}>
                      <Text style={[styles.name, { color: theme.ink }]}>
                        {cpost.author_name}
                      </Text>
                      {(Boolean(authorUser?.verified) || cpost.author_id === 'kalpesh') && (
                        <Ionicons name="checkmark-circle" size={14} color={theme.accent} />
                      )}
                      {Boolean(cpost.author_role) && (
                        <View
                          style={[
                            styles.miniRolePill,
                            { backgroundColor: theme.surface2, borderColor: theme.line },
                          ]}
                        >
                          <Text style={{ color: theme.inkSecondary, fontSize: 10, fontFamily: FONTS.bold }}>
                            {cpost.author_role}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={{ color: theme.muted, fontSize: 11.5, fontFamily: FONTS.medium }}>
                      {`${cpost.author_handle} · ${cpost.time || 'Just now'}`}
                    </Text>
                  </View>
                </Pressable>
                <View style={[styles.statusPill, { backgroundColor: theme.accentSoft }]}>
                  <Text style={{ color: theme.accentInk, fontSize: 11, fontFamily: FONTS.bold }}>
                    {cpost.kind || 'Update'}
                  </Text>
                </View>
              </View>

              <Text style={[styles.bio, { color: theme.ink }]}>{cpost.text}</Text>

              {Boolean(mediaSrc) &&
                (isVid ? (
                  isPlaying ? (
                    <VideoMemePlayer
                      uri={resolveMediaUrl(mediaSrc, apiUrl)}
                      style={styles.postMediaImg}
                      autoPlay
                      loop
                      nativeControls
                    />
                  ) : (
                    <Pressable
                      onPress={() => setPlayingPostId(cpost.id)}
                      style={[styles.postMediaImg, styles.videoPoster]}
                    >
                      <View style={[styles.playCircle, { backgroundColor: theme.accent }]}>
                        <Ionicons name="play" size={22} color="#ffffff" />
                      </View>
                      <Text style={{ color: '#e2e8f0', fontSize: 12, fontFamily: FONTS.semibold }}>
                        Tap to play video clip
                      </Text>
                    </Pressable>
                  )
                ) : (
                  <Image
                    source={{ uri: resolveMediaUrl(mediaSrc, apiUrl) }}
                    style={styles.postMediaImg}
                    resizeMode="cover"
                  />
                ))}

              <View style={styles.postActionRow}>
                <Pressable
                  onPress={() => onToggleLike?.(cpost)}
                  style={styles.likePill}
                >
                  <Ionicons
                    name={isLiked ? 'heart' : 'heart-outline'}
                    size={17}
                    color={isLiked ? theme.like : theme.muted}
                  />
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontFamily: FONTS.bold,
                      color: isLiked ? theme.like : theme.muted,
                    }}
                  >
                    {totalLikes}
                  </Text>
                </Pressable>

                {onRequestShare && (
                  <Pressable
                    onPress={() =>
                      onRequestShare({
                        meme: mediaSrc || '',
                        media_type: isVid ? 'video' : 'image',
                        caption: cpost.text,
                        author: cpost.author_name,
                      })
                    }
                    style={styles.likePill}
                  >
                    <Ionicons name="paper-plane-outline" size={16} color={theme.muted} />
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontFamily: FONTS.bold,
                        color: theme.muted,
                      }}
                    >
                      Share
                    </Text>
                  </Pressable>
                )}

                {Boolean(meLower) && String(cpost.author_id || '').toLowerCase() === meLower && (
                  <Pressable
                    onPress={() => {
                      setEditingPostId(cpost.id);
                      setEditDraft(cpost.text || '');
                    }}
                    style={styles.likePill}
                    accessibilityLabel="Edit post"
                  >
                    <Ionicons name="create-outline" size={16} color={theme.muted} />
                  </Pressable>
                )}

                {Boolean(meLower) &&
                  (String(cpost.author_id || '').toLowerCase() === meLower || isOwner) && (
                    <Pressable
                      onPress={() => handleDeleteCommunityPost(cpost.id)}
                      style={styles.likePill}
                      accessibilityLabel="Delete post"
                    >
                      <Ionicons name="trash-outline" size={16} color="#DC2626" />
                    </Pressable>
                  )}
              </View>

              {editingPostId === cpost.id && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
                  <TextInput
                    value={editDraft}
                    onChangeText={setEditDraft}
                    placeholder="Edit post..."
                    placeholderTextColor={theme.muted}
                    style={{
                      flex: 1,
                      color: theme.ink,
                      fontSize: 13.5,
                      backgroundColor: theme.surface2,
                      borderColor: theme.line,
                      borderWidth: 1,
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                    }}
                    autoFocus
                  />
                  <Pressable
                    onPress={() => handleSaveEdit(cpost.id)}
                    style={{
                      backgroundColor: theme.accent,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 10,
                    }}
                  >
                    <Text style={{ color: '#fff', fontSize: 12, fontFamily: FONTS.bold }}>
                      Save
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => setEditingPostId(null)} hitSlop={6}>
                    <Ionicons name="close" size={18} color={theme.muted} />
                  </Pressable>
                </View>
              )}
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

function CommunityDirectory({
  communities,
  apiUrl = DEFAULT_API_URL,
  theme,
  refreshing = false,
  onRefresh,
  onEnterCommunity,
  onToggleJoin,
  onOpenCreate,
  onOpenUserProfile,
  onPagerScrollLock,
}) {
  const [commCategory, setCommCategory] = useState('All');
  const [commQuery, setCommQuery] = useState('');

  useEffect(() => {
    return () => {
      onPagerScrollLock?.(false);
    };
  }, [onPagerScrollLock]);

  const normalizedCommQuery = commQuery.trim().toLowerCase();
  const visibleCommunities = communities.filter((c) => {
    if (commCategory === 'Joined' && !c.is_joined) return false;
    if (
      commCategory !== 'All' &&
      commCategory !== 'Joined' &&
      c.category !== commCategory
    ) {
      return false;
    }
    if (!normalizedCommQuery) return true;
    return (
      c.name.toLowerCase().includes(normalizedCommQuery) ||
      c.description.toLowerCase().includes(normalizedCommQuery) ||
      c.category.toLowerCase().includes(normalizedCommQuery)
    );
  });

  return (
    <>
      <View
        style={[
          styles.searchBarWrap,
          { backgroundColor: theme.surface, borderBottomColor: theme.line },
        ]}
      >
        <View
          style={[
            styles.searchBox,
            { backgroundColor: theme.surface2, borderColor: theme.line },
          ]}
        >
          <Ionicons name="search" size={16} color={theme.muted} />
          <TextInput
            value={commQuery}
            onChangeText={setCommQuery}
            placeholder="Search creators, actors, clubs..."
            placeholderTextColor={theme.muted}
            style={[styles.searchInput, { color: theme.ink }]}
          />
          {Boolean(commQuery) && (
            <Pressable onPress={() => setCommQuery('')}>
              <Ionicons name="close-circle" size={17} color={theme.muted} />
            </Pressable>
          )}
        </View>

        <ScrollView
          horizontal
          nestedScrollEnabled
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipsRow}
          onTouchStart={() => onPagerScrollLock?.(true)}
          onTouchEnd={() => onPagerScrollLock?.(false)}
          onTouchCancel={() => onPagerScrollLock?.(false)}
          onScrollBeginDrag={() => onPagerScrollLock?.(true)}
          onScrollEndDrag={() => onPagerScrollLock?.(false)}
          onMomentumScrollEnd={() => onPagerScrollLock?.(false)}
        >
          {COMMUNITY_CATEGORIES.map((cat) => {
            const active = commCategory === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setCommCategory(cat)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: 'transparent',
                      borderColor: active ? theme.ink : theme.line,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontFamily: FONTS.bold,
                      color: active ? theme.ink : theme.inkSecondary,
                    }}
                  >
                  {cat}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        data={visibleCommunities}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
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
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="sparkles-outline" size={30} color={theme.muted} />
            <Text style={{ color: theme.muted, fontSize: 13.5, fontFamily: FONTS.medium }}>
              No matching clubs yet — launch your own!
            </Text>
            <Pressable
              onPress={onOpenCreate}
              style={[styles.resetBtn, { backgroundColor: theme.accentSoft }]}
            >
              <Text style={{ color: theme.accentInk, fontSize: 12.5, fontFamily: FONTS.bold }}>
                Create Community
              </Text>
            </Pressable>
          </View>
        }
        renderItem={({ item }) => (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.surface,
                borderColor: theme.line,
                padding: 0,
                overflow: 'hidden',
              },
            ]}
          >
            <Pressable
              onPress={() => onEnterCommunity(item)}
              style={[
                styles.commBannerCover,
                { backgroundColor: '#000000', position: 'relative', overflow: 'hidden' },
              ]}
            >
              {Boolean(item.banner_url) && (
                <Image
                  key={resolveMediaUrl(item.banner_url, apiUrl)}
                  source={{ uri: resolveMediaUrl(item.banner_url, apiUrl) }}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    width: '100%',
                    height: '100%',
                  }}
                  resizeMode="cover"
                />
              )}
              <View style={styles.hubBannerBadge}>
                <Text style={{ color: '#ffffff', fontSize: 11, fontFamily: FONTS.bold }}>
                  {item.category}
                </Text>
              </View>
              <View style={styles.hubBannerBadge}>
                <Text style={{ color: '#ffffff', fontSize: 11, fontFamily: FONTS.bold }}>
                  {`${item.members_count} members`}
                </Text>
              </View>
            </Pressable>

            <View style={{ padding: 15, gap: 9 }}>
              <Pressable onPress={() => onEnterCommunity(item)}>
                <Text style={[styles.hubTitle, { color: theme.ink }]}>{item.name}</Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  onOpenUserProfile?.({
                    id: item.host_id,
                    name: item.host_name,
                    role: item.host_role,
                  })
                }
              >
                <Text style={{ color: theme.accentInk, fontSize: 11.5, fontFamily: FONTS.semibold }}>
                  {`${item.host_name} · ${item.host_role}`}
                </Text>
              </Pressable>

              {Boolean(item.description) && (
                <Text style={[styles.bio, { color: theme.inkSecondary }]}>
                  {item.description}
                </Text>
              )}

              <View style={styles.actionsRow}>
                <Pressable
                  onPress={() => onToggleJoin?.(item)}
                  style={[
                    styles.followBtn,
                    {
                      backgroundColor: item.is_joined ? theme.surface2 : theme.accent,
                      borderColor: item.is_joined ? theme.lineStrong : theme.accent,
                    },
                  ]}
                >
                  <Ionicons
                    name={item.is_joined ? 'checkmark' : 'add'}
                    size={15}
                    color={item.is_joined ? theme.ink : '#ffffff'}
                  />
                  <Text
                    style={{
                      color: item.is_joined ? theme.ink : '#ffffff',
                      fontSize: 13,
                      fontFamily: FONTS.bold,
                    }}
                  >
                    {item.is_joined ? 'Joined' : 'Join'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => onEnterCommunity(item)}
                  style={[styles.msgBtn, { backgroundColor: theme.accentSoft }]}
                >
                  <Text style={{ color: theme.accentInk, fontSize: 13, fontFamily: FONTS.bold }}>
                    {`Enter Hub (${item.posts_count || 0})`}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      />
    </>
  );
}

function PeopleDirectory({
  contacts,
  followingIds,
  followerIds,
  apiUrl = DEFAULT_API_URL,
  theme,
  refreshing = false,
  onRefresh,
  onToggleFollow,
  onOpenUserProfile,
}) {
  const [peopleQuery, setPeopleQuery] = useState('');
  const [dismissedIds, setDismissedIds] = useState(() => new Set());

  const normalizedPeople = peopleQuery.trim().toLowerCase();

  const visibleFriends = contacts.filter((person) => {
    if (!normalizedPeople && dismissedIds.has(person.id)) return false;
    if (!normalizedPeople) return true;
    return (
      (person.name || '').toLowerCase().includes(normalizedPeople) ||
      (person.handle || '').toLowerCase().includes(normalizedPeople)
    );
  });

  const handleDismiss = (id) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  return (
    <>
      <View
        style={[
          styles.searchBarWrap,
          { backgroundColor: theme.surface, borderBottomColor: theme.line },
        ]}
      >
        <View
          style={[
            styles.searchBox,
            { backgroundColor: theme.surface2, borderColor: theme.line },
          ]}
        >
          <Ionicons name="search" size={16} color={theme.muted} />
          <TextInput
            value={peopleQuery}
            onChangeText={setPeopleQuery}
            placeholder="Search name or username..."
            placeholderTextColor={theme.muted}
            style={[styles.searchInput, { color: theme.ink }]}
          />
          {Boolean(peopleQuery) && (
            <Pressable
              onPress={() => setPeopleQuery('')}
              hitSlop={8}
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={theme.muted} />
            </Pressable>
          )}
        </View>
      </View>

      <FlatList
        data={visibleFriends}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.peopleGridRow}
        contentContainerStyle={styles.peopleGridContent}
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
        ListHeaderComponent={
          <View style={styles.peopleSectionHeader}>
            <Text style={[styles.peopleSectionTitle, { color: theme.ink }]}>
              {normalizedPeople ? 'Search results' : 'Suggested for you'}
            </Text>
            {!normalizedPeople && dismissedIds.size > 0 && (
              <Pressable onPress={() => setDismissedIds(new Set())} hitSlop={8}>
                <Text style={{ color: theme.accent, fontSize: 12.5, fontFamily: FONTS.bold }}>
                  Reset
                </Text>
              </Pressable>
            )}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="people-outline" size={32} color={theme.muted} />
            <Text style={{ color: theme.muted, fontSize: 13.5, fontFamily: FONTS.medium }}>
              {normalizedPeople
                ? `No people matching "${peopleQuery}".`
                : 'No more suggestions right now.'}
            </Text>
            {Boolean(normalizedPeople) ? (
              <Pressable
                onPress={() => setPeopleQuery('')}
                style={[styles.resetBtn, { backgroundColor: theme.accentSoft }]}
              >
                <Text style={{ color: theme.accentInk, fontSize: 12.5, fontFamily: FONTS.bold }}>
                  Clear search
                </Text>
              </Pressable>
            ) : dismissedIds.size > 0 ? (
              <Pressable
                onPress={() => setDismissedIds(new Set())}
                style={[styles.resetBtn, { backgroundColor: theme.accentSoft }]}
              >
                <Text style={{ color: theme.accentInk, fontSize: 12.5, fontFamily: FONTS.bold }}>
                  Show suggestions
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const isOnline = item.status === 'Online' || item.status === 'Typing...';
          const meta = getRelationshipMeta(item, followingIds, followerIds);
          const bannerUri = item.banner_url ? resolveMediaUrl(item.banner_url, apiUrl) : '';
          const accentTint =
            typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color.trim())
              ? item.color.trim()
              : theme.accent;
          const headlineText = (item.specialty || item.bio || item.handle || '').trim();
          const socialText = meta.isMutual
            ? 'Mutual connection'
            : meta.followsViewer
              ? 'Follows you'
              : `${meta.followersCount} ${meta.followersCount === 1 ? 'follower' : 'followers'}`;

          return (
            <View
              style={[
                styles.peopleGridCard,
                { backgroundColor: theme.surface, borderColor: theme.line },
              ]}
            >
              {/* Top Cover Banner */}
              <Pressable
                onPress={() => onOpenUserProfile?.(item)}
                style={[styles.peopleBannerWrap, { backgroundColor: `${accentTint}28` }]}
              >
                {Boolean(bannerUri) ? (
                  <Image
                    source={{ uri: bannerUri }}
                    style={styles.peopleBannerImg}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={styles.peopleBannerFallback}>
                    <View
                      style={[
                        styles.peopleBannerBlobLg,
                        { backgroundColor: `${accentTint}38` },
                      ]}
                    />
                    <View
                      style={[
                        styles.peopleBannerBlobSm,
                        { backgroundColor: `${accentTint}52` },
                      ]}
                    />
                  </View>
                )}
              </Pressable>

              {/* Translucent Circular Dismiss Button */}
              {!normalizedPeople && (
                <Pressable
                  onPress={() => handleDismiss(item.id)}
                  hitSlop={8}
                  style={styles.peopleDismissBtn}
                  accessibilityLabel={`Dismiss ${item.name}`}
                >
                  <Ionicons name="close" size={14} color="#FFFFFF" />
                </Pressable>
              )}

              {/* Card Body */}
              <View style={styles.peopleCardBody}>
                <Pressable
                  onPress={() => onOpenUserProfile?.(item)}
                  style={styles.peopleCardMain}
                >
                  <View
                    style={[
                      styles.peopleAvatarRing,
                      {
                        borderColor: theme.surface,
                        backgroundColor: theme.surface,
                      },
                    ]}
                  >
                    <Avatar
                      person={item}
                      size={74}
                      online={isOnline}
                      theme={theme}
                      apiUrl={apiUrl}
                    />
                  </View>

                  <View style={styles.peopleNameRow}>
                    <Text
                      numberOfLines={1}
                      style={[styles.peopleGridName, { color: theme.ink }]}
                    >
                      {item.name}
                    </Text>
                    {Boolean(item.verified) && (
                      <Ionicons
                        name="checkmark-circle"
                        size={14}
                        color={theme.accent}
                      />
                    )}
                  </View>

                  <Text
                    numberOfLines={2}
                    style={[styles.peopleGridHandle, { color: theme.muted }]}
                  >
                    {headlineText}
                  </Text>

                  <View style={styles.peopleMetaRow}>
                    <Ionicons
                      name={
                        meta.isMutual || meta.followsViewer
                          ? 'people-outline'
                          : 'person-outline'
                      }
                      size={12}
                      color={meta.followsViewer || meta.isMutual ? theme.accent : theme.muted}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.peopleGridSub,
                        {
                          color:
                            meta.followsViewer || meta.isMutual
                              ? theme.accent
                              : theme.muted,
                        },
                      ]}
                    >
                      {socialText}
                    </Text>
                  </View>
                </Pressable>

                <Pressable
                  onPress={() => onToggleFollow?.(item)}
                  style={({ pressed }) => [
                    styles.peopleGridFollowBtn,
                    {
                      backgroundColor: 'transparent',
                      borderColor: meta.isFollowing
                        ? theme.lineStrong || theme.line
                        : theme.accent,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: meta.isFollowing ? theme.muted : theme.accent,
                      fontSize: 13.5,
                      fontFamily: FONTS.bold,
                    }}
                  >
                    {meta.label}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        }}
      />
    </>
  );
}

function CommunityFeedView({
  contacts = [],
  currentUserId = '',
  followingIds,
  onToggleFollow,
  communities = [],
  likedCommunityPosts,
  apiUrl = DEFAULT_API_URL,
  authToken = '',
  theme,
  onEnterCommunity,
  onToggleLike,
  onRequestShare,
  onOpenUserProfile,
}) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [replyPost, setReplyPost] = useState(null);
  const [menuPost, setMenuPost] = useState(null);
  const [commentsByPost, setCommentsByPost] = useState({});
  const [playingPostId, setPlayingPostId] = useState(null);

  const loadFeed = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        const res = await fetch(`${apiUrl}/api/community-feed?limit=40`, {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.items)) {
            setItems(data.items);
          }
        }
      } catch {
        // Keep current list when offline
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiUrl, authToken]
  );

  useEffect(() => {
    let active = true;
    fetch(`${apiUrl}/api/community-feed?limit=40`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data?.items)) {
          setItems(data.items);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiUrl, authToken]);

  const openReplies = useCallback(
    async (post) => {
      setReplyPost(post);
      try {
        const res = await fetch(`${apiUrl}/api/community-posts/${post.id}/comments`, {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.items)) {
            setCommentsByPost((prev) => ({ ...prev, [post.id]: data.items }));
          }
        }
      } catch {
        // Keep existing cached replies
      }
    },
    [apiUrl, authToken]
  );

  const handleAddReply = useCallback(
    async (postId, text) => {
      const clean = String(text || '').trim();
      if (!clean) return;
      try {
        const res = await fetch(`${apiUrl}/api/community-posts/${postId}/comments`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ text: clean }),
        });
        if (res.ok) {
          const created = await res.json();
          setCommentsByPost((prev) => ({
            ...prev,
            [postId]: [...(prev[postId] || []), created],
          }));
          setItems((prev) =>
            prev.map((p) =>
              p.id === postId
                ? { ...p, comments_count: created.comments_count ?? (p.comments_count || 0) + 1 }
                : p
            )
          );
        }
      } catch {
        // Silent when offline
      }
    },
    [apiUrl, authToken]
  );

  const isDark = theme.mode === 'dark';
  const pillBg = isDark ? '#1D1F24' : theme.surface;
  const pillBorder = isDark ? 'rgba(255,255,255,0.14)' : theme.lineStrong;

  return (
    <>
      <FlatList
        data={items}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.listContent}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={5}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadFeed(true)}
            tintColor={theme.accent}
          />
        }
        ListEmptyComponent={
          loading ? (
            <View style={{ padding: 48, alignItems: 'center' }}>
              <ActivityIndicator size="small" color={theme.accent} />
            </View>
          ) : (
            <View style={{ padding: 48, alignItems: 'center', gap: 10 }}>
              <Ionicons name="newspaper-outline" size={34} color={theme.muted} />
              <Text style={{ color: theme.muted, fontSize: 13.5, fontFamily: FONTS.medium }}>
                No community posts yet.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => {
          const mediaSrc = item.meme || item.media_url || '';
          const isVid = Boolean(mediaSrc) && isVideoMedia(mediaSrc, item.media_type);
          const isLiked = likedCommunityPosts?.has(item.id);
          const totalLikes = (item.likes || 0) + (isLiked ? 1 : 0);
          const replyCount =
            commentsByPost[item.id]?.length ?? item.comments_count ?? 0;
          const creator = resolveCreatorUser(
            {
              author_id: item.author_id,
              name: item.author_name,
              handle: item.author_handle,
              role: item.author_role,
            },
            contacts
          );
          const matchedComm = communities.find((c) => c.id === item.community_id) || {
            id: item.community_id,
            name: item.community_name,
            category: item.community_category,
            banner_color: item.community_color,
          };

          const isOwnPost =
            Boolean(item.author_id) &&
            String(item.author_id).toLowerCase() === String(currentUserId || '').toLowerCase();

          return (
            <PostCard
              post={{
                ...item,
                meme: mediaSrc,
                media_type: isVid ? 'video' : 'image',
              }}
              author={creator}
              theme={theme}
              apiUrl={apiUrl}
              isLiked={isLiked}
              likeCount={totalLikes}
              commentsCount={replyCount}
              isFollowing={Boolean(followingIds?.has?.(item.author_id))}
              showFollow={Boolean(item.author_id) && !isOwnPost}
              isVideoPlaying={playingPostId === item.id}
              onPressAuthor={() =>
                onOpenUserProfile?.({
                  id: item.author_id,
                  name: item.author_name,
                  handle: item.author_handle,
                })
              }
              onToggleFollow={() => onToggleFollow?.(item.author_id)}
              onPressOptions={() => setMenuPost(item)}
              onPressMedia={() => {
                if (isVid) setPlayingPostId(playingPostId === item.id ? null : item.id);
              }}
              onToggleLike={() => {
                onToggleLike?.(item);
                setItems((prev) => prev.map((p) => (p.id === item.id ? p : p)));
              }}
              onPressComment={() => openReplies(item)}
              onPressShare={() =>
                onRequestShare?.({
                  id: item.id,
                  meme: mediaSrc || '',
                  media_type: isVid ? 'video' : 'image',
                  caption: item.text || '',
                  name: item.author_name,
                })
              }
            />
          );
        }}
      />

      <CommentsSheet
        visible={Boolean(replyPost)}
        item={replyPost ? { title: replyPost.community_name, author: replyPost.author_name } : null}
        comments={replyPost ? commentsByPost[replyPost.id] || [] : []}
        theme={theme}
        apiUrl={apiUrl}
        onAddComment={(_item, text) => {
          if (replyPost) handleAddReply(replyPost.id, text);
        }}
        onClose={() => setReplyPost(null)}
      />

      <PostOptionsSheet
        visible={Boolean(menuPost)}
        onClose={() => setMenuPost(null)}
        post={menuPost}
        theme={theme}
        apiUrl={apiUrl}
        authToken={authToken}
        entityType="community_post"
        isOwner={Boolean(
          menuPost &&
            String(menuPost.author_id || '').toLowerCase() ===
              String(currentUserId || '').toLowerCase()
        )}
        onReported={(pid) => {
          if (pid == null) return;
          setItems((prev) => prev.filter((p) => String(p.id) !== String(pid)));
        }}
        onViewProfile={(p) =>
          onOpenUserProfile?.({
            id: p.author_id,
            name: p.author_name,
            handle: p.author_handle,
          })
        }
      />
    </>
  );
}

export function CommunityScreen({
  contacts = [],
  currentUserId = '',
  followingIds,
  followerIds,
  communities = [],
  communityPostsById = {},
  likedCommunityPosts,
  memes = [],
  apiUrl = DEFAULT_API_URL,
  authToken = '',
  theme,
  refreshing = false,
  onRefresh,
  onToggleFollow,
  onMessageFriend,
  onCreateCommunity,
  onToggleJoinCommunity,
  onLoadCommunityPosts,
  onCreateCommunityPost,
  onOpenCameraPost,
  onToggleCommunityPostLike,
  onRequestShare,
  onOpenUserProfile,
  onPagerScrollLock,
}) {
  const [section, setSection] = useState('Feed');
  const [activeCommunityId, setActiveCommunityId] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);

  const activeCommunity =
    communities.find((c) => c.id === activeCommunityId) || null;
  const activePosts = activeCommunity
    ? communityPostsById[activeCommunity.id] || []
    : [];

  const handleEnterCommunity = (comm) => {
    setSection('Communities');
    setActiveCommunityId(comm.id);
    onLoadCommunityPosts?.(comm.id);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.canvas }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: theme.canvas },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.ink }]}>Community</Text>
        </View>
        <Pressable
          onPress={() => setCreateOpen(true)}
          style={[styles.createBtn, { backgroundColor: theme.accent }]}
        >
          <Ionicons name="add" size={16} color="#ffffff" />
          <Text style={{ color: '#ffffff', fontSize: 12, fontFamily: FONTS.bold }}>
            Create
          </Text>
        </Pressable>
      </View>

      <View
        style={[
          styles.modeBar,
          { backgroundColor: theme.canvas, borderBottomColor: theme.line },
        ]}
      >
        {[
          ['Feed', 'Feed'],
          ['Communities', 'Communities'],
          ['People', 'People'],
        ].map(([key, label]) => {
          const active = section === key;
          return (
            <Pressable
              key={key}
              onPress={() => {
                if (key !== 'Communities') setActiveCommunityId(null);
                setSection(key);
              }}
              style={[
                styles.modeTabBtn,
                {
                  borderBottomColor: active ? theme.accent : 'transparent',
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 13.5,
                  fontFamily: active ? FONTS.displayBold : FONTS.medium,
                  color: active ? theme.ink : theme.muted,
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {section === 'Feed' && (
        <CommunityFeedView
          contacts={contacts}
          currentUserId={currentUserId}
          followingIds={followingIds}
          onToggleFollow={onToggleFollow}
          communities={communities}
          likedCommunityPosts={likedCommunityPosts}
          apiUrl={apiUrl}
          authToken={authToken}
          theme={theme}
          onEnterCommunity={handleEnterCommunity}
          onToggleLike={onToggleCommunityPostLike}
          onRequestShare={onRequestShare}
          onOpenUserProfile={onOpenUserProfile}
        />
      )}

      {section === 'Communities' && activeCommunity && (
        <CommunityHubRoom
          community={activeCommunity}
          posts={activePosts}
          contacts={contacts}
          currentUserId={currentUserId}
          likedCommunityPosts={likedCommunityPosts}
          memes={memes}
          apiUrl={apiUrl}
          authToken={authToken}
          theme={theme}
          onBack={() => setActiveCommunityId(null)}
          onToggleJoin={onToggleJoinCommunity}
          onCreatePost={onCreateCommunityPost}
          onOpenCameraPost={onOpenCameraPost}
          onToggleLike={onToggleCommunityPostLike}
          onRequestShare={onRequestShare}
          onOpenUserProfile={onOpenUserProfile}
          onLoadCommunityPosts={onLoadCommunityPosts}
        />
      )}

      {section === 'Communities' && !activeCommunity && (
        <CommunityDirectory
          communities={communities}
          apiUrl={apiUrl}
          theme={theme}
          refreshing={refreshing}
          onRefresh={onRefresh}
          onEnterCommunity={handleEnterCommunity}
          onToggleJoin={onToggleJoinCommunity}
          onOpenCreate={() => setCreateOpen(true)}
          onOpenUserProfile={onOpenUserProfile}
          onPagerScrollLock={onPagerScrollLock}
        />
      )}

      {section === 'People' && (
        <PeopleDirectory
          contacts={contacts}
          followingIds={followingIds}
          followerIds={followerIds}
          apiUrl={apiUrl}
          theme={theme}
          refreshing={refreshing}
          onRefresh={onRefresh}
          onToggleFollow={onToggleFollow}
          onMessageFriend={onMessageFriend}
          onOpenUserProfile={onOpenUserProfile}
          onPagerScrollLock={onPagerScrollLock}
        />
      )}

      <CreateCommunityModal
        visible={createOpen}
        theme={theme}
        apiUrl={apiUrl}
        authToken={authToken}
        onCreate={onCreateCommunity}
        onClose={(created) => {
          setCreateOpen(false);
          if (created?.id) {
            setSection('Communities');
            setActiveCommunityId(created.id);
            onLoadCommunityPosts?.(created.id);
          }
        }}
      />
    </View>
  );
}

export const FriendsScreen = CommunityScreen;

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  eyebrow: { fontSize: 10.5, fontFamily: FONTS.bold, letterSpacing: 0.7 },
  title: { fontSize: 22, fontFamily: FONTS.displayExtrabold, letterSpacing: -0.5 },
  createBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  modeBar: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeTabBtn: {
    flex: 1,
    height: 44,
    borderBottomWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBarWrap: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 8,
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 0,
  },
  searchInput: { flex: 1, fontSize: 14, fontFamily: FONTS.regular, paddingVertical: 0 },
  filterChipsRow: {
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  listContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 104,
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  commBannerCover: {
    height: 70,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  hubBanner: {
    height: 82,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  hubBannerBadge: {
    backgroundColor: 'rgba(12, 14, 22, 0.34)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  hubScrollContent: {
    padding: 14,
    gap: 12,
    paddingBottom: 104,
  },
  hubBackChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  hubHeroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  hubTitle: {
    fontSize: 17.5,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.3,
  },
  hubInput: {
    minHeight: 70,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    textAlignVertical: 'top',
  },
  stagedWrap: {
    position: 'relative',
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    height: 160,
  },
  stagedMedia: {
    width: '100%',
    height: '100%',
  },
  stagedRemoveBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(12, 14, 22, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickMediaBox: {
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  uploadPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  quickTplChip: {
    width: 52,
    height: 52,
    borderRadius: 10,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubComposerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  attachToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    height: 35,
    borderRadius: 999,
  },
  postClubBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 15,
    height: 36,
    borderRadius: 999,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  nameInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  name: { fontSize: 15.5, fontFamily: FONTS.displayBold, letterSpacing: -0.2 },
  miniRolePill: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusPill: {
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 999,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  relationBadge: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  bio: {
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    lineHeight: 19,
  },
  postMediaImg: {
    width: '100%',
    height: 220,
    borderRadius: 12,
  },
  videoPoster: {
    backgroundColor: '#12131c',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  playCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  likePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  followBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  msgBtn: {
    flex: 1,
    height: 38,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  emptyBox: {
    padding: 40,
    alignItems: 'center',
    gap: 10,
  },
  resetBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 15.5,
    fontFamily: FONTS.displayBold,
  },
  modalBody: {
    padding: 16,
    gap: 10,
    paddingBottom: 24,
  },
  fieldLabel: {
    fontSize: 11,
    fontFamily: FONTS.bold,
    letterSpacing: 0.5,
  },
  modalInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: FONTS.regular,
  },
  colorDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  launchBtn: {
    marginTop: 6,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  peopleGridContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 104,
  },
  peopleGridRow: {
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  peopleSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  peopleSectionTitle: {
    fontSize: 14.5,
    fontFamily: FONTS.displayBold,
  },
  peopleGridCard: {
    width: '48.6%',
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  peopleBannerWrap: {
    width: '100%',
    height: 60,
    overflow: 'hidden',
  },
  peopleBannerImg: {
    width: '100%',
    height: '100%',
  },
  peopleBannerFallback: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  peopleBannerBlobLg: {
    position: 'absolute',
    width: 110,
    height: 110,
    borderRadius: 55,
    top: -46,
    left: -26,
  },
  peopleBannerBlobSm: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 36,
    bottom: -36,
    right: -12,
  },
  peopleDismissBtn: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 4,
  },
  peopleCardBody: {
    flex: 1,
    paddingHorizontal: 10,
    paddingBottom: 12,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  peopleCardMain: {
    alignItems: 'center',
    width: '100%',
    marginBottom: 12,
  },
  peopleAvatarRing: {
    marginTop: -38,
    borderRadius: 999,
    borderWidth: 3,
    padding: 0,
  },
  peopleNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 8,
    maxWidth: '100%',
  },
  peopleGridName: {
    fontSize: 14,
    fontFamily: FONTS.displayBold,
    flexShrink: 1,
  },
  peopleGridHandle: {
    fontSize: 11.5,
    fontFamily: FONTS.regular,
    lineHeight: 15.5,
    textAlign: 'center',
    marginTop: 2,
    minHeight: 31,
  },
  peopleMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 6,
    maxWidth: '100%',
  },
  peopleGridSub: {
    fontSize: 11,
    fontFamily: FONTS.semibold,
    flexShrink: 1,
  },
  peopleGridFollowBtn: {
    width: '100%',
    height: 35,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
