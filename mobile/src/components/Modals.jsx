import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { CircleOutlineButton } from './BentoCards';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { getModalTopInset } from '../utils/safeArea';
import { VideoMemePlayer } from './VideoMemePlayer';
import { CommentsSheet } from './CommentsSheet';
import { ShareMemeSheet } from './ShareMemeSheet';
import { getChatConnectionMeta, getRelationshipMeta } from '../data/followUtils';
import { getLanguage, setLanguage } from '../i18n';
import { uploadMediaFile } from '../api/mediaUpload';
import { FONTS } from '../theme/fonts';
import {
  DEFAULT_API_URL,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';

const AVATAR_SWATCHES = ['#1D9BF0', '#17181c', '#0f766e', '#E11D48', '#F97316'];

function EditProfileModalBody({
  profile,
  theme,
  apiUrl = DEFAULT_API_URL,
  authToken = '',
  onClose,
  onSave,
}) {
  const [name, setName] = useState(profile.name);
  const [handle, setHandle] = useState(profile.handle);
  const [bio, setBio] = useState(profile.bio);
  const [link, setLink] = useState(profile.link);
  const [role] = useState(profile.role || 'Member');
  const [color] = useState(profile.color || '#1D9BF0');
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url || '');
  const [avatarPreviewUri, setAvatarPreviewUri] = useState(
    profile.avatar_url ? resolveMediaUrl(profile.avatar_url, apiUrl) : ''
  );
  const [bannerUrl, setBannerUrl] = useState(profile.banner_url || '');
  const [bannerPreviewUri, setBannerPreviewUri] = useState(
    profile.banner_url ? resolveMediaUrl(profile.banner_url, apiUrl) : ''
  );
  const [uploadingTarget, setUploadingTarget] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const swipeBack = useSwipeBack(onClose);

  const handlePickProfileMedia = async (target) => {
    setUploadError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: target === 'banner' ? [16, 6] : [1, 1],
        quality: 0.78,
        base64: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];

      const localMime =
        asset.mimeType && asset.mimeType.startsWith('image/')
          ? asset.mimeType
          : 'image/jpeg';
      const dataUri = asset.base64
        ? `data:${localMime};base64,${asset.base64}`
        : '';
      const immediatePreview = dataUri || asset.uri;

      if (target === 'banner') {
        setBannerPreviewUri(immediatePreview);
      } else {
        setAvatarPreviewUri(immediatePreview);
      }

      setUploadingTarget(target);
      try {
        // Primary: JSON base64 upload (100% reliable on Android Expo Go SDK 58)
        if (dataUri) {
          const b64Res = await fetch(`${apiUrl}/api/media/upload-base64`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({
              data_uri: dataUri,
              filename: asset.fileName || `${target}.jpg`,
            }),
          });
          if (b64Res.ok) {
            const uploaded = await b64Res.json();
            const resolved = resolveMediaUrl(uploaded.url, apiUrl);
            if (target === 'banner') {
              setBannerUrl(uploaded.url);
              setBannerPreviewUri(resolved);
            } else {
              setAvatarUrl(uploaded.url);
              setAvatarPreviewUri(resolved);
            }
            setUploadingTarget(null);
            return;
          }
        }

        // Fallback: native XHR multipart upload (Expo SDK 58 compatible)
        const uploaded = await uploadMediaFile({
          apiUrl,
          authToken,
          asset,
          prefix: target,
          forceVideo: false,
        });
        const resolved = resolveMediaUrl(uploaded.url, apiUrl);
        if (target === 'banner') {
          setBannerUrl(uploaded.url);
          setBannerPreviewUri(resolved);
        } else {
          setAvatarUrl(uploaded.url);
          setAvatarPreviewUri(resolved);
        }
        setUploadingTarget(null);
        return;
      } catch (uploadErr) {
        if (!dataUri) {
          setUploadError(uploadErr?.message || 'Upload failed.');
        }
        // Fallback to dataUri below
      }
      setUploadingTarget(null);

      const fallbackUri = dataUri || asset.uri;
      if (target === 'banner') {
        setBannerUrl(fallbackUri);
        setBannerPreviewUri(fallbackUri);
      } else {
        setAvatarUrl(fallbackUri);
        setAvatarPreviewUri(fallbackUri);
      }
    } catch {
      setUploadingTarget(null);
      setUploadError('Could not open gallery.');
    }
  };

  const resolvedBannerSrc =
    bannerPreviewUri || (bannerUrl ? resolveMediaUrl(bannerUrl, apiUrl) : '');
  const resolvedAvatarSrc =
    avatarPreviewUri || (avatarUrl ? resolveMediaUrl(avatarUrl, apiUrl) : '');
  const isBusy = uploadingTarget !== null;

  return (
    <Animated.View
      style={{
        flex: 1,
        backgroundColor: theme.surface,
        paddingTop: getModalTopInset(null),
        transform: [{ translateX: swipeBack.translateX }],
      }}
      {...swipeBack.panHandlers}
    >
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: theme.surface }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
      <View style={{ flex: 1, backgroundColor: theme.surface }}>
        <View style={[styles.modalHeader, { borderBottomColor: theme.line }]}>
          <CircleOutlineButton
            icon="close"
            onPress={onClose}
            theme={theme}
            accessibilityLabel="Close"
          />
          <Text style={[styles.modalTitle, { color: theme.ink }]}>Edit profile</Text>
          <Pressable
            disabled={isBusy}
            onPress={() => {
              onSave({
                name: name.trim() || profile.name,
                handle: handle.trim() || profile.handle,
                bio: bio.trim(),
                link: link.trim() || profile.link,
                role,
                color,
                avatar_url: avatarUrl,
                banner_url: bannerUrl,
              });
              onClose();
            }}
            hitSlop={8}
          >
            <Text style={[styles.doneText, { color: isBusy ? theme.muted : theme.accentInk }]}>
              {isBusy ? 'Uploading...' : 'Done'}
            </Text>
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false}>
          {/* Banner Editor */}
          <View style={styles.mediaHeaderSection}>
            <Pressable
              onPress={() => handlePickProfileMedia('banner')}
              disabled={isBusy}
              style={[
                styles.bannerPreviewBox,
                { backgroundColor: '#000000', borderColor: theme.line },
              ]}
            >
              {Boolean(resolvedBannerSrc) && (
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
                    key={resolvedBannerSrc}
                    source={{ uri: resolvedBannerSrc }}
                    style={{ width: '100%', height: 132 }}
                    resizeMode="cover"
                    onError={() =>
                      setUploadError('Banner preview could not be displayed — try another image.')
                    }
                  />
                </View>
              )}
              <View style={styles.bannerScrim} />
              <View style={styles.bannerOverlayActions}>
                <View style={styles.mediaActionPill}>
                  {uploadingTarget === 'banner' ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Ionicons name="image-outline" size={14} color="#ffffff" />
                  )}
                  <Text style={styles.mediaActionPillText}>
                    {resolvedBannerSrc ? 'Change Banner' : 'Add Banner'}
                  </Text>
                </View>
              </View>
              {Boolean(resolvedBannerSrc) && (
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation();
                    setBannerUrl('');
                    setBannerPreviewUri('');
                  }}
                  hitSlop={8}
                  style={styles.removeBannerBtn}
                  accessibilityLabel="Remove banner"
                >
                  <Ionicons name="close" size={14} color="#ffffff" />
                </Pressable>
              )}
            </Pressable>

            {/* User Photo Editor */}
            <View style={styles.avatarRowEditor}>
              <Pressable
                onPress={() => handlePickProfileMedia('avatar')}
                disabled={isBusy}
                style={[styles.avatarPreviewWrap, { backgroundColor: theme.surface }]}
              >
                <Avatar
                  person={{
                    avatar: profile.avatar,
                    avatar_url: resolvedAvatarSrc,
                    color,
                  }}
                  size={74}
                  theme={theme}
                  apiUrl={apiUrl}
                />
                <View
                  style={[
                    styles.avatarCameraBadge,
                    { backgroundColor: theme.accent, borderColor: theme.surface },
                  ]}
                >
                  {uploadingTarget === 'avatar' ? (
                    <ActivityIndicator size={10} color="#ffffff" />
                  ) : (
                    <Ionicons name="camera" size={12} color="#ffffff" />
                  )}
                </View>
              </Pressable>

              <View style={styles.photoButtonsCol}>
                <View style={styles.photoButtonsRow}>
                  <Pressable
                    onPress={() => handlePickProfileMedia('avatar')}
                    disabled={isBusy}
                    style={[
                      styles.photoPickBtn,
                      {
                        backgroundColor: theme.accentSoft,
                        borderColor: theme.accentBorder,
                      },
                    ]}
                  >
                    <Ionicons name="camera-outline" size={15} color={theme.accentInk} />
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontFamily: FONTS.bold,
                        color: theme.accentInk,
                      }}
                    >
                      {resolvedAvatarSrc ? 'Change Photo' : 'Add Photo'}
                    </Text>
                  </Pressable>

                  {Boolean(resolvedAvatarSrc) && (
                    <Pressable
                      onPress={() => {
                        setAvatarUrl('');
                        setAvatarPreviewUri('');
                      }}
                      disabled={isBusy}
                      style={[
                        styles.photoRemoveBtn,
                        {
                          backgroundColor: theme.surface2,
                          borderColor: theme.line,
                        },
                      ]}
                    >
                      <Ionicons name="trash-outline" size={14} color={theme.muted} />
                      <Text
                        style={{
                          fontSize: 12,
                          fontFamily: FONTS.semibold,
                          color: theme.muted,
                        }}
                      >
                        Remove
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </View>

            {Boolean(uploadError) && (
              <Text style={[styles.uploadErrorText, { color: theme.like }]}>
                {uploadError}
              </Text>
            )}
          </View>

          {[
            { label: 'Name', value: name, onChangeText: setName },
            { label: 'Handle', value: handle, onChangeText: setHandle },
            { label: 'Bio', value: bio, onChangeText: setBio, multiline: true },
            { label: 'Link', value: link, onChangeText: setLink },
          ].map((field) => (
            <View key={field.label} style={[styles.inputBlock, { borderTopColor: theme.line }]}>
              <Text style={[styles.inputLabel, { color: theme.muted }]}>{field.label}</Text>
              <TextInput
                value={field.value}
                onChangeText={field.onChangeText}
                multiline={Boolean(field.multiline)}
                placeholderTextColor={theme.muted}
                style={[
                  styles.inputControl,
                  { color: theme.ink },
                  field.multiline && { minHeight: 62, textAlignVertical: 'top' },
                ]}
              />
            </View>
          ))}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
    </Animated.View>
  );
}

export function EditProfileModal({
  visible,
  profile,
  theme,
  apiUrl = DEFAULT_API_URL,
  authToken = '',
  onClose,
  onSave,
}) {
  return (
    <Modal visible={visible} transparent={false} animationType="slide" onRequestClose={onClose}>
      {visible && (
        <EditProfileModalBody
          profile={profile}
          theme={theme}
          apiUrl={apiUrl}
          authToken={authToken}
          onClose={onClose}
          onSave={onSave}
        />
      )}
    </Modal>
  );
}

function SavedCollectionScreen({
  savedPosts = [],
  contacts = [],
  theme,
  apiUrl,
  onToggleSavePost,
  onSendMemeToContact,
  onBack,
  onOpenArchive,
  onClose,
}) {
  const [selectedPost, setSelectedPost] = useState(null);
  const [followed, setFollowed] = useState(false);
  const [videoPaused, setVideoPaused] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [shareItem, setShareItem] = useState(null);
  const [localComments, setLocalComments] = useState([]);
  const [likedCommentIds, setLikedCommentIds] = useState(() => new Set());
  const swipeBack = useSwipeBack(() => {
    if (selectedPost) {
      setSelectedPost(null);
    } else {
      onBack?.();
    }
  });

  return (
    <Animated.View
      style={{
        flex: 1,
        backgroundColor: theme.canvas,
        paddingTop: getModalTopInset(null),
        transform: [{ translateX: swipeBack.translateX }],
      }}
      {...swipeBack.panHandlers}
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
          backgroundColor: theme.surface,
        }}
      >
        <CircleOutlineButton
          icon="arrow-back"
          onPress={onBack}
          theme={theme}
          accessibilityLabel="Back"
        />
        <Text style={{ color: theme.ink, fontSize: 17, fontFamily: FONTS.displayExtrabold }}>
          Saved ({savedPosts.length})
        </Text>
        <CircleOutlineButton
          icon="close"
          onPress={onClose}
          theme={theme}
          accessibilityLabel="Close"
        />
      </View>

      {savedPosts.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 }}>
          <Ionicons name="bookmark-outline" size={40} color={theme.muted} />
          <Text style={{ color: theme.ink, fontSize: 16, fontFamily: FONTS.bold }}>
            No saved posts yet
          </Text>
          <Text style={{ color: theme.muted, fontSize: 13, textAlign: 'center' }}>
            Tap the bookmark icon on any post to save it to your collection.
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 2, flexDirection: 'row', flexWrap: 'wrap' }}>
          {savedPosts.map((item, idx) => {
            const mediaUrl = resolveMediaUrl(item.url || item.meme, apiUrl);
            const isVid =
              item.media_type === 'video' || isVideoMedia(item.url || item.meme);
            return (
              <Pressable
                key={item.key || `${item.url}-${idx}`}
                onPress={() => setSelectedPost(item)}
                style={{
                  width: '33.3333%',
                  aspectRatio: 1,
                  padding: 1.5,
                }}
              >
                <View
                  style={{
                    flex: 1,
                    backgroundColor: theme.surface2,
                    borderRadius: 4,
                    overflow: 'hidden',
                  }}
                >
                  {isVid ? (
                    <View
                      style={{
                        flex: 1,
                        backgroundColor: '#12141a',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="videocam" size={24} color="#ffffff" />
                    </View>
                  ) : (
                    <Image
                      source={{ uri: mediaUrl }}
                      style={{ width: '100%', height: '100%' }}
                      resizeMode="cover"
                    />
                  )}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <Modal
        visible={Boolean(selectedPost)}
        animationType="slide"
        onRequestClose={() => setSelectedPost(null)}
      >
        {selectedPost && (
          <View style={{ flex: 1, backgroundColor: theme.canvas }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 14,
                paddingVertical: 11,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: theme.line,
                backgroundColor: theme.canvas,
              }}
            >
              <Pressable
                onPress={() => setSelectedPost(null)}
                hitSlop={10}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  borderWidth: 1,
                  borderColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.14)' : theme.lineStrong,
                  backgroundColor: theme.mode === 'dark' ? '#1D1F24' : theme.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="arrow-back" size={19} color={theme.ink} />
              </Pressable>
              <Text style={{ color: theme.ink, fontSize: 17, fontFamily: FONTS.displayExtrabold }}>
                Saved Post
              </Text>
              <Pressable
                onPress={() => setSelectedPost(null)}
                hitSlop={10}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  borderWidth: 1,
                  borderColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.14)' : theme.lineStrong,
                  backgroundColor: theme.mode === 'dark' ? '#1D1F24' : theme.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="close" size={19} color={theme.ink} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={{ padding: 14 }}>
              <View
                style={{
                  padding: 12,
                  gap: 10,
                  borderRadius: 20,
                  borderWidth: 1,
                  backgroundColor: theme.mode === 'dark' ? 'rgba(255, 255, 255, 0.04)' : theme.surface,
                  borderColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.14)' : theme.lineStrong,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 2 }}>
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Avatar
                      person={{ name: selectedPost.author || 'Creator', handle: selectedPost.handle || '' }}
                      size={36}
                      theme={theme}
                      apiUrl={apiUrl}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.ink, fontSize: 13.5, fontFamily: FONTS.bold }} numberOfLines={1}>
                        {selectedPost.author || 'Creator'}
                      </Text>
                      {Boolean(selectedPost.handle) && (
                        <Text style={{ color: theme.muted, fontSize: 11.5 }} numberOfLines={1}>
                          {selectedPost.handle}
                        </Text>
                      )}
                    </View>
                  </View>
                  <Pressable
                    onPress={() => setFollowed((p) => !p)}
                    style={{
                      paddingVertical: 6,
                      paddingHorizontal: 14,
                      borderRadius: 999,
                      borderWidth: 1,
                      backgroundColor: followed
                        ? theme.mode === 'dark' ? '#1D1F24' : theme.surface
                        : theme.ink,
                      borderColor: followed
                        ? theme.mode === 'dark' ? 'rgba(255,255,255,0.14)' : theme.lineStrong
                        : theme.ink,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontFamily: FONTS.bold,
                        color: followed ? theme.ink : theme.canvas,
                      }}
                    >
                      {followed ? 'Following' : 'Follow'}
                    </Text>
                  </Pressable>
                </View>

                <View style={{ borderRadius: 18, overflow: 'hidden', backgroundColor: '#0c0d10' }}>
                  {selectedPost.media_type === 'video' ||
                  isVideoMedia(selectedPost.url || selectedPost.meme) ? (
                    <Pressable
                      onPress={() => setVideoPaused((p) => !p)}
                      style={{ width: '100%', height: 480, position: 'relative' }}
                    >
                      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                        <VideoMemePlayer
                          uri={resolveMediaUrl(selectedPost.url || selectedPost.meme, apiUrl)}
                          style={{ width: '100%', height: 480 }}
                          surfaceType="textureView"
                          autoPlay={!videoPaused}
                          paused={videoPaused}
                          loop
                          muted={videoMuted}
                          nativeControls={false}
                        />
                      </View>
                      <View
                        style={{
                          position: 'absolute',
                          left: 12,
                          right: 12,
                          bottom: 12,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingVertical: 4,
                            paddingHorizontal: 10,
                            borderRadius: 999,
                            backgroundColor: 'rgba(0, 0, 0, 0.55)',
                          }}
                        >
                          <Ionicons name="videocam" size={12} color="#ffffff" />
                          <Text style={{ color: '#ffffff', fontSize: 11, fontFamily: FONTS.semibold }}>
                            Video
                          </Text>
                        </View>
                        {videoPaused ? (
                          <View
                            pointerEvents="none"
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 19,
                              backgroundColor: 'rgba(0, 0, 0, 0.55)',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Ionicons name="play" size={20} color="#ffffff" style={{ marginLeft: 2 }} />
                          </View>
                        ) : (
                          <View style={{ width: 38, height: 38 }} />
                        )}
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation?.();
                            setVideoMuted((m) => !m);
                          }}
                          hitSlop={8}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 16,
                            backgroundColor: 'rgba(0, 0, 0, 0.55)',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Ionicons
                            name={videoMuted ? 'volume-mute' : 'volume-high'}
                            size={15}
                            color="#ffffff"
                          />
                        </Pressable>
                      </View>
                    </Pressable>
                  ) : (
                    <Image
                      source={{ uri: resolveMediaUrl(selectedPost.url || selectedPost.meme, apiUrl) }}
                      style={{ width: '100%', height: 300 }}
                      resizeMode="cover"
                    />
                  )}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 2 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    {Boolean(selectedPost.title) && (
                      <Text style={{ color: theme.ink, fontSize: 14.5, fontFamily: FONTS.regular, lineHeight: 20 }} numberOfLines={2}>
                        {selectedPost.title}
                      </Text>
                    )}
                    {Boolean(selectedPost.subtitle) && (
                      <Text style={{ color: theme.muted, fontSize: 12.5 }} numberOfLines={1}>
                        {selectedPost.subtitle}
                      </Text>
                    )}
                  </View>
                  <Pressable
                    onPress={() => {
                      onToggleSavePost?.(selectedPost);
                      setSelectedPost(null);
                    }}
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      borderWidth: 1,
                      borderColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.14)' : theme.lineStrong,
                      backgroundColor: theme.mode === 'dark' ? '#1D1F24' : theme.surface,
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                    accessibilityLabel="Remove from saved"
                  >
                    <Ionicons name="bookmark" size={18} color="#1D9BF0" />
                  </Pressable>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 2 }}>
                  <Pressable
                    onPress={() => setCommentsOpen(true)}
                    style={{
                      height: 42,
                      paddingHorizontal: 14,
                      borderRadius: 21,
                      borderWidth: 1,
                      borderColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.14)' : theme.lineStrong,
                      backgroundColor: theme.mode === 'dark' ? '#1D1F24' : theme.surface,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Ionicons name="chatbubble-outline" size={17} color={theme.ink} />
                    <Text style={{ color: theme.ink, fontSize: 13, fontFamily: FONTS.semibold }}>
                      {localComments.length + (selectedPost.sampleComments?.length || 0)}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      setShareItem({
                        meme: selectedPost.url || selectedPost.meme,
                        media_type: selectedPost.media_type,
                        caption: selectedPost.title,
                        author: selectedPost.author || '',
                      })
                    }
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 21,
                      borderWidth: 1,
                      borderColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.14)' : theme.lineStrong,
                      backgroundColor: theme.mode === 'dark' ? '#1D1F24' : theme.surface,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    accessibilityLabel="Share post"
                  >
                    <Ionicons name="paper-plane-outline" size={18} color={theme.ink} />
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => setCommentsOpen(true)}
                  style={{ gap: 4, paddingHorizontal: 2, paddingTop: 2 }}
                >
                  <Text style={{ color: theme.ink, fontSize: 12.5, fontFamily: FONTS.bold, marginBottom: 2 }}>
                    Comments
                  </Text>
                  {[...localComments, ...(selectedPost.sampleComments || [])].length === 0 ? (
                    <Text style={{ color: theme.muted, fontSize: 12.5 }}>Add a comment...</Text>
                  ) : (
                    [...localComments, ...(selectedPost.sampleComments || [])]
                      .slice(0, 3)
                      .map((c) => (
                        <View key={String(c.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={{ color: theme.ink, fontSize: 12.5, fontFamily: FONTS.bold }} numberOfLines={1}>
                            {c.author}
                          </Text>
                          <Text style={{ flex: 1, color: theme.inkSecondary, fontSize: 12.5 }} numberOfLines={1}>
                            {c.text}
                          </Text>
                        </View>
                      ))
                  )}
                </Pressable>
              </View>
            </ScrollView>

            <CommentsSheet
              item={commentsOpen ? selectedPost : null}
              comments={[...localComments, ...(selectedPost.sampleComments || [])]}
              likedCommentIds={likedCommentIds}
              theme={theme}
              apiUrl={apiUrl}
              onAddComment={(_, text, replyTo) => {
                setLocalComments((prev) => [
                  {
                    id: `saved-c-${Date.now()}`,
                    parent_id: replyTo ? replyTo.parent_id || replyTo.id : null,
                    reply_to_author: replyTo ? replyTo.author : null,
                    author: 'You',
                    time: 'Just now',
                    created_at: new Date().toISOString(),
                    likes: 0,
                    text,
                  },
                  ...prev,
                ]);
              }}
              onToggleCommentLike={(cid) => {
                setLikedCommentIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(cid)) next.delete(cid);
                  else next.add(cid);
                  return next;
                });
              }}
              onClose={() => setCommentsOpen(false)}
            />

            <ShareMemeSheet
              item={shareItem}
              contacts={contacts}
              theme={theme}
              apiUrl={apiUrl}
              inModal
              onClose={() => setShareItem(null)}
              onSend={({ targets, mediaUrl, mediaType, caption }) => {
                targets?.forEach((p) => onSendMemeToContact?.(p, mediaUrl, mediaType, caption));
              }}
            />
          </View>
        )}
      </Modal>
    </Animated.View>
  );
}

function SettingsModalBody({
  theme,
  darkMode,
  compactDensity,
  apiUrl,
  authToken = '',
  backendOnline,
  wsConnected,
  onToggleDarkMode,
  onToggleDensity,
  onSaveApiUrl,
  onOpenEditProfile,
  onOpenAuth,
  onLogout,
  savedPosts = [],
  contacts = [],
  onToggleSavePost,
  onSendMemeToContact,
  onUnblockUser,
  onOpenArchive,
  onClose,
}) {
  const [serverDraft, setServerDraft] = useState(apiUrl);
  const [showSavedCollection, setShowSavedCollection] = useState(false);
  const [showBlockedPeople, setShowBlockedPeople] = useState(false);
  const [remoteBlockedIds, setRemoteBlockedIds] = useState([]);
  const [loadingBlocks, setLoadingBlocks] = useState(false);
  const [unblockingId, setUnblockingId] = useState('');
  const [lang, setLang] = useState(() => getLanguage());
  const [dataSaver, setDataSaver] = useState(false);
  const [showLegalInfo, setShowLegalInfo] = useState(false);
  const swipeBack = useSwipeBack(onClose);

  useEffect(() => {
    if (!authToken) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      setLoadingBlocks(true);
      fetch(`${apiUrl}/api/me/blocks`, {
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!active || !data || !Array.isArray(data.items)) return;
          setRemoteBlockedIds(
            data.items.map((row) => String(row.blocked_id || '')).filter(Boolean)
          );
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoadingBlocks(false);
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [apiUrl, authToken, showBlockedPeople]);

  const blockedUsersList = (() => {
    const idsSet = new Set();
    remoteBlockedIds.forEach((id) => idsSet.add(id.toLowerCase()));
    (contacts || []).forEach((c) => {
      if (c?.id && c.blocked_by_me) idsSet.add(String(c.id).toLowerCase());
    });
    return Array.from(idsSet).map((lowId) => {
      const match = (contacts || []).find((c) => String(c.id || '').toLowerCase() === lowId);
      if (match) return match;
      return {
        id: lowId,
        name: lowId,
        handle: `@${lowId}`,
        avatar: String(lowId).slice(0, 2).toUpperCase(),
        color: '#6B7280',
      };
    });
  })();

  const cycleLanguage = () => {
    const order = ['en', 'hi', 'mr'];
    const next = order[(order.indexOf(lang) + 1) % order.length];
    setLang(next);
    setLanguage(next);
    if (authToken) {
      fetch(`${apiUrl}/api/me/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          language: next,
          data_saver: dataSaver,
          last_seen_privacy: 'everyone',
          push_enabled: true,
        }),
      }).catch(() => {});
    }
  };

  const toggleDataSaver = () => {
    const next = !dataSaver;
    setDataSaver(next);
    if (authToken) {
      fetch(`${apiUrl}/api/me/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          language: lang,
          data_saver: next,
          last_seen_privacy: 'everyone',
          push_enabled: true,
        }),
      }).catch(() => {});
    }
  };

  if (showBlockedPeople) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.surface, paddingTop: getModalTopInset(null) }}>
        <View style={[styles.modalHeader, { borderBottomColor: theme.line }]}>
          <CircleOutlineButton
            icon="arrow-back"
            onPress={() => setShowBlockedPeople(false)}
            theme={theme}
            accessibilityLabel="Back"
          />
          <Text style={[styles.modalTitle, { color: theme.ink }]}>Blocked people</Text>
          <View style={{ width: 40 }} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 32 }}>
          {loadingBlocks && blockedUsersList.length === 0 ? (
            <View style={{ paddingVertical: 40, alignItems: 'center' }}>
              <ActivityIndicator size="small" color={theme.accent} />
            </View>
          ) : blockedUsersList.length === 0 ? (
            <View style={{ paddingVertical: 48, alignItems: 'center', gap: 8 }}>
              <Ionicons name="ban-outline" size={32} color={theme.muted} />
              <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.displayBold }}>
                No blocked people
              </Text>
              <Text
                style={{
                  color: theme.muted,
                  fontSize: 13,
                  fontFamily: FONTS.regular,
                  textAlign: 'center',
                  maxWidth: 260,
                }}
              >
                People you block from a chat will show up here so you can unblock them anytime.
              </Text>
            </View>
          ) : (
            blockedUsersList.map((person) => {
              const busy = unblockingId === person.id;
              return (
                <View
                  key={person.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingVertical: 10,
                    paddingHorizontal: 12,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: theme.line,
                    backgroundColor: theme.canvas,
                  }}
                >
                  <Avatar person={person} size={42} theme={theme} apiUrl={apiUrl} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.settingTitle, { color: theme.ink }]} numberOfLines={1}>
                      {person.name}
                    </Text>
                    <Text style={[styles.settingSub, { color: theme.muted }]} numberOfLines={1}>
                      {person.handle}
                    </Text>
                  </View>
                  <Pressable
                    disabled={busy}
                    onPress={async () => {
                      setUnblockingId(person.id);
                      try {
                        await onUnblockUser?.(person);
                        setRemoteBlockedIds((prev) =>
                          prev.filter((id) => id.toLowerCase() !== String(person.id).toLowerCase())
                        );
                      } finally {
                        setUnblockingId('');
                      }
                    }}
                    style={[
                      styles.settingChip,
                      {
                        backgroundColor: 'transparent',
                        borderColor: theme.accentBorder,
                        minWidth: 78,
                        justifyContent: 'center',
                      },
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={theme.accentInk} />
                    ) : (
                      <Text style={[styles.settingChipText, { color: theme.accentInk }]}>
                        Unblock
                      </Text>
                    )}
                  </Pressable>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    );
  }

  if (showLegalInfo) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.canvas, paddingTop: getModalTopInset(null) }}>
        <View style={[styles.modalHeader, { borderBottomColor: theme.line, backgroundColor: theme.surface }]}>
          <CircleOutlineButton
            icon="arrow-back"
            onPress={() => setShowLegalInfo(false)}
            theme={theme}
            accessibilityLabel="Back"
          />
          <Text style={[styles.modalTitle, { color: theme.ink }]}>Legal & Privacy</Text>
          <CircleOutlineButton
            icon="close"
            onPress={onClose}
            theme={theme}
            accessibilityLabel="Close"
          />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
          <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.bold }}>Terms of Service</Text>
          <Text style={{ color: theme.muted, fontSize: 13.5, lineHeight: 20 }}>
            By using OnChatt, you confirm you are at least 13 years old and agree to follow Community Guidelines.
          </Text>
          <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.bold }}>Privacy Policy</Text>
          <Text style={{ color: theme.muted, fontSize: 13.5, lineHeight: 20 }}>
            We store only the data required to deliver messages, posts, stories, and communities. Export or delete your account anytime from Settings.
          </Text>
          <Text style={{ color: theme.ink, fontSize: 15, fontFamily: FONTS.bold }}>Grievance Officer (India IT Rules 2021)</Text>
          <Text style={{ color: theme.muted, fontSize: 13.5, lineHeight: 20 }}>
            Contact: grievance@onchatt.app
          </Text>
        </ScrollView>
      </View>
    );
  }

  if (showSavedCollection) {
    return (
      <SavedCollectionScreen
        savedPosts={savedPosts}
        contacts={contacts}
        theme={theme}
        apiUrl={apiUrl}
        onToggleSavePost={onToggleSavePost}
        onSendMemeToContact={onSendMemeToContact}
        onBack={() => setShowSavedCollection(false)}
        onClose={onClose}
      />
    );
  }

  return (
    <Animated.View
      style={{
        flex: 1,
        backgroundColor: theme.surface,
        paddingTop: getModalTopInset(null),
        transform: [{ translateX: swipeBack.translateX }],
      }}
      {...swipeBack.panHandlers}
    >
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: theme.surface }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
      <View style={{ flex: 1, backgroundColor: theme.surface }}>
        <View style={[styles.modalHeader, { borderBottomColor: theme.line }]}>
          <CircleOutlineButton
            icon="close"
            onPress={onClose}
            theme={theme}
            accessibilityLabel="Close"
          />
          <Text style={[styles.modalTitle, { color: theme.ink }]}>Settings</Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView contentContainerStyle={styles.settingsBody}>
          <View style={[styles.settingRow, { borderBottomColor: theme.line }]}>
            <View style={styles.settingCopy}>
              <Text style={[styles.settingTitle, { color: theme.ink }]}>Account</Text>
              <Text style={[styles.settingSub, { color: theme.muted }]}>Switch or create account</Text>
            </View>
            <Pressable
              onPress={onLogout}
              style={[styles.settingChip, { backgroundColor: theme.surface2, borderColor: theme.lineStrong }]}
            >
              <Text style={[styles.settingChipText, { color: '#F4212E' }]}>Log out</Text>
            </Pressable>
          </View>

          <View style={[styles.settingRow, { borderBottomColor: theme.line }]}>
            <View style={styles.settingCopy}>
              <Text style={[styles.settingTitle, { color: theme.ink }]}>Appearance</Text>
              <Text style={[styles.settingSub, { color: theme.muted }]}>
                {darkMode ? 'Dark' : 'Light'}
              </Text>
            </View>
            <Pressable
              onPress={onToggleDarkMode}
              style={[
                styles.settingChip,
                { backgroundColor: theme.surface2, borderColor: theme.lineStrong },
              ]}
            >
              <Ionicons
                name={darkMode ? 'sunny-outline' : 'moon-outline'}
                size={16}
                color={theme.accentInk}
              />
              <Text style={[styles.settingChipText, { color: theme.ink }]}>
                {darkMode ? 'Light' : 'Dark'}
              </Text>
            </Pressable>
          </View>

          <View style={[styles.settingRow, { borderBottomColor: theme.line }]}>
            <View style={styles.settingCopy}>
              <Text style={[styles.settingTitle, { color: theme.ink }]}>Spacing</Text>
              <Text style={[styles.settingSub, { color: theme.muted }]}>
                {compactDensity ? 'Compact' : 'Comfortable'}
              </Text>
            </View>
            <Pressable
              onPress={onToggleDensity}
              style={[
                styles.settingChip,
                { backgroundColor: theme.surface2, borderColor: theme.lineStrong },
              ]}
            >
              <Text style={[styles.settingChipText, { color: theme.ink }]}>
                {compactDensity ? 'Compact' : 'Comfortable'}
              </Text>
            </Pressable>
          </View>

          <View style={[styles.settingRow, { borderBottomColor: theme.line }]}>
            <View style={styles.settingCopy}>
              <Text style={[styles.settingTitle, { color: theme.ink }]}>Sync</Text>
              <Text style={[styles.settingSub, { color: theme.muted }]}>
                {wsConnected ? 'Live' : 'Standard'}
              </Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                {
                  backgroundColor: backendOnline ? theme.greenSoft : theme.surface2,
                },
              ]}
            >
              <Text
                style={[
                  styles.statusBadgeText,
                  { color: backendOnline ? theme.green : theme.muted },
                ]}
              >
                {backendOnline ? 'Live' : 'Offline'}
              </Text>
            </View>
          </View>

          <Pressable
            onPress={() => setShowSavedCollection(true)}
            style={[styles.settingRow, { borderBottomColor: theme.line }]}
          >
            <View style={styles.settingCopy}>
              <Text style={[styles.settingTitle, { color: theme.ink }]}>Saved</Text>
              <Text style={[styles.settingSub, { color: theme.muted }]}>
                {savedPosts.length} {savedPosts.length === 1 ? 'post' : 'posts'} in collection
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="bookmark-outline" size={18} color={theme.ink} />
              <Ionicons name="chevron-forward" size={17} color={theme.muted} />
            </View>
          </Pressable>

          {Boolean(onOpenArchive) && (
            <Pressable
              onPress={() => {
                onClose?.();
                onOpenArchive();
              }}
              style={[styles.settingRow, { borderBottomColor: theme.line }]}
            >
              <View style={styles.settingCopy}>
                <Text style={[styles.settingTitle, { color: theme.ink }]}>Archive & Recently Deleted</Text>
                <Text style={[styles.settingSub, { color: theme.muted }]}>
                  View, restore, or manage archived posts
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="archive-outline" size={18} color={theme.ink} />
                <Ionicons name="chevron-forward" size={17} color={theme.muted} />
              </View>
            </Pressable>
          )}

          <View style={[styles.settingRow, { borderBottomColor: theme.line }]}>
            <View style={styles.settingCopy}>
              <Text style={[styles.settingTitle, { color: theme.ink }]}>Language</Text>
              <Text style={[styles.settingSub, { color: theme.muted }]}>
                {lang === 'hi' ? 'हिंदी' : lang === 'mr' ? 'मराठी' : 'English'}
              </Text>
            </View>
            <Pressable
              onPress={cycleLanguage}
              style={[
                styles.settingChip,
                { backgroundColor: theme.surface2, borderColor: theme.lineStrong },
              ]}
            >
              <Text style={[styles.settingChipText, { color: theme.ink }]}>
                {lang === 'hi' ? 'HI' : lang === 'mr' ? 'MR' : 'EN'}
              </Text>
            </Pressable>
          </View>

          <View style={[styles.settingRow, { borderBottomColor: theme.line }]}>
            <View style={styles.settingCopy}>
              <Text style={[styles.settingTitle, { color: theme.ink }]}>Data saver</Text>
              <Text style={[styles.settingSub, { color: theme.muted }]}>
                {dataSaver ? 'On (reduces media usage)' : 'Off'}
              </Text>
            </View>
            <Pressable
              onPress={toggleDataSaver}
              style={[
                styles.settingChip,
                { backgroundColor: theme.surface2, borderColor: theme.lineStrong },
              ]}
            >
              <Text style={[styles.settingChipText, { color: theme.ink }]}>
                {dataSaver ? 'On' : 'Off'}
              </Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => setShowBlockedPeople(true)}
            style={[styles.settingRow, { borderBottomColor: theme.line }]}
          >
            <View style={styles.settingCopy}>
              <Text style={[styles.settingTitle, { color: theme.ink }]}>Blocked people</Text>
              <Text style={[styles.settingSub, { color: theme.muted }]}>
                {blockedUsersList.length > 0
                  ? `${blockedUsersList.length} blocked`
                  : 'Manage blocked accounts'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="ban-outline" size={18} color={theme.ink} />
              <Ionicons name="chevron-forward" size={17} color={theme.muted} />
            </View>
          </Pressable>

          <Pressable
            onPress={() => setShowLegalInfo(true)}
            style={[styles.settingRow, { borderBottomColor: theme.line }]}
          >
            <View style={styles.settingCopy}>
              <Text style={[styles.settingTitle, { color: theme.ink }]}>Legal & Privacy</Text>
              <Text style={[styles.settingSub, { color: theme.muted }]}>
                Terms, Privacy Policy, Grievance Officer
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={17} color={theme.muted} />
          </Pressable>

          <View style={styles.serverSection}>
            <Text style={[styles.inputLabel, { color: theme.muted }]}>
              Backend Server URL
            </Text>
            <View style={styles.serverRow}>
              <TextInput
                value={serverDraft}
                onChangeText={setServerDraft}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="http://10.0.2.2:8000"
                placeholderTextColor={theme.muted}
                style={[
                  styles.serverInput,
                  {
                    backgroundColor: theme.surface2,
                    borderColor: theme.line,
                    color: theme.ink,
                  },
                ]}
              />
              <Pressable
                onPress={() => onSaveApiUrl(serverDraft)}
                style={[styles.serverSaveBtn, { backgroundColor: theme.accent }]}
              >
                <Text style={styles.serverSaveText}>Apply</Text>
              </Pressable>
            </View>

            <View style={styles.presetRow}>
              <Pressable
                onPress={() => setServerDraft('http://10.0.2.2:8000')}
                style={[styles.presetBtn, { backgroundColor: theme.surface2 }]}
              >
                <Text style={[styles.presetText, { color: theme.inkSecondary }]}>
                  Emulator (10.0.2.2)
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setServerDraft(DEFAULT_API_URL)}
                style={[styles.presetBtn, { backgroundColor: theme.surface2 }]}
              >
                <Text style={[styles.presetText, { color: theme.inkSecondary }]}>
                  Default Host
                </Text>
              </Pressable>
            </View>
          </View>

          <Pressable
            onPress={() => {
              onClose();
              onOpenEditProfile();
            }}
            style={[styles.primarySoftBtn, { backgroundColor: theme.accentSoft }]}
          >
            <Ionicons name="person-outline" size={16} color={theme.accentInk} />
            <Text style={[styles.primarySoftText, { color: theme.accentInk }]}>
              Edit your profile
            </Text>
          </Pressable>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
    </Animated.View>
  );
}

export function SettingsModal({ visible, onClose, ...rest }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {visible && <SettingsModalBody onClose={onClose} {...rest} />}
    </Modal>
  );
}

function NewChatModalBody({
  contacts,
  followingIds,
  followerIds,
  currentUserId = '',
  apiUrl = DEFAULT_API_URL,
  theme,
  onSelectContact,
  onOpenSavedMessages,
  onRefreshContacts,
  onClose,
}) {
  const [query, setQuery] = useState('');
  const swipeBack = useSwipeBack(onClose);

  useEffect(() => {
    onRefreshContacts?.();
  }, [onRefreshContacts]);

  const normalized = query.trim().toLowerCase();
  const showSavedRow =
    Boolean(onOpenSavedMessages) &&
    (!normalized ||
      'saved messages'.includes(normalized) ||
      'notes'.includes(normalized) ||
      'me'.includes(normalized));

  const connected = (contacts || [])
    .map((c) => ({
      person: c,
      meta: getChatConnectionMeta(c, followingIds, followerIds, currentUserId),
    }))
    .filter(({ person, meta }) => {
      if (!meta.isConnected) return false;
      if (!normalized) return true;
      return (
        String(person.name || '').toLowerCase().includes(normalized) ||
        String(person.handle || '').toLowerCase().includes(normalized)
      );
    })
    .sort((a, b) => {
      if (a.meta.isMutual !== b.meta.isMutual) return a.meta.isMutual ? -1 : 1;
      return String(a.person.name || '').localeCompare(String(b.person.name || ''));
    });

  return (
    <Animated.View
      style={{
        flex: 1,
        backgroundColor: theme.canvas,
        paddingTop: getModalTopInset(null),
        transform: [{ translateX: swipeBack.translateX }],
      }}
      {...swipeBack.panHandlers}
    >
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: theme.canvas }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
      <View
        style={{
          flex: 1,
          backgroundColor: theme.canvas,
        }}
      >
        <View style={[styles.modalHeader, { borderBottomColor: theme.line }]}>
          <CircleOutlineButton
            icon="close"
            onPress={onClose}
            theme={theme}
            accessibilityLabel="Close"
          />
          <Text style={[styles.modalTitle, { color: theme.ink }]}>New chat</Text>
          <View style={{ width: 40 }} />
        </View>

        <View style={[styles.searchBoxModal, { borderBottomColor: theme.line }]}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus
            placeholder="Search followers & following..."
            placeholderTextColor={theme.muted}
            style={{
              height: 42,
              width: '100%',
              borderRadius: 12,
              borderWidth: 1,
              paddingHorizontal: 14,
              fontSize: 14,
              backgroundColor: theme.surface2,
              borderColor: theme.line,
              color: theme.ink,
            }}
          />
        </View>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 10, paddingBottom: 28 }}>
          {showSavedRow && (
            <Pressable
              onPress={() => {
                onClose();
                onOpenSavedMessages?.();
              }}
              style={({ pressed }) => [
                styles.newChatRow,
                {
                  borderRadius: 14,
                  marginBottom: 8,
                  backgroundColor: pressed ? theme.surface2 : 'transparent',
                  borderWidth: 1,
                  borderColor: theme.line,
                },
              ]}
            >
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: theme.accentSoft,
                  borderWidth: 1,
                  borderColor: theme.accentBorder,
                }}
              >
                <Ionicons name="bookmark" size={18} color={theme.accentInk} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.settingTitle, { color: theme.ink }]}>
                  Saved Messages
                </Text>
                <Text style={[styles.settingSub, { color: theme.muted }]}>
                  Save notes & chats · Only you can see this
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme.muted} />
            </Pressable>
          )}

          <Text
            style={{
              fontSize: 11,
              fontFamily: FONTS.bold,
              letterSpacing: 0.6,
              color: theme.muted,
              paddingHorizontal: 8,
              paddingTop: showSavedRow ? 6 : 2,
              paddingBottom: 6,
            }}
          >
            FOLLOWERS & FOLLOWING
          </Text>

          {connected.length === 0 && (
            <View style={{ paddingVertical: 32, paddingHorizontal: 20, alignItems: 'center', gap: 6 }}>
              <Ionicons name="people-outline" size={28} color={theme.muted} />
              <Text style={{ color: theme.ink, fontSize: 14, fontFamily: FONTS.semibold, textAlign: 'center' }}>
                {normalized ? 'No matching connections' : 'No followers or following yet'}
              </Text>
              <Text style={{ color: theme.muted, fontSize: 12.5, fontFamily: FONTS.regular, textAlign: 'center' }}>
                {normalized
                  ? 'You can only start chats with your followers or people you follow.'
                  : 'Follow someone or wait for a follower to start a private chat.'}
              </Text>
            </View>
          )}
          {connected.map(({ person, meta }) => {
            const online = person.status === 'Online' || person.status === 'Typing...';
            return (
              <Pressable
                key={person.id}
                onPress={() => {
                  onSelectContact(person);
                  onClose();
                }}
                style={({ pressed }) => [
                  styles.newChatRow,
                  pressed && { backgroundColor: theme.surface2, borderRadius: 12 },
                ]}
              >
                <Avatar person={person} size={42} online={online} theme={theme} apiUrl={apiUrl} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.settingTitle, { color: theme.ink }]} numberOfLines={1}>
                    {person.name}
                  </Text>
                  <Text style={[styles.settingSub, { color: theme.muted }]} numberOfLines={1}>
                    {person.handle}
                  </Text>
                </View>
                {Boolean(meta.relationLabel) && (
                  <View
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 999,
                      borderWidth: 1,
                      backgroundColor: 'transparent',
                      borderColor: meta.isMutual ? theme.accentBorder : theme.lineStrong,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontFamily: FONTS.semibold,
                        color: meta.isMutual ? theme.accentInk : theme.inkSecondary,
                      }}
                    >
                      {meta.relationLabel}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
    </Animated.View>
  );
}

export function NewChatModal({
  visible,
  contacts,
  followingIds,
  followerIds,
  currentUserId = '',
  apiUrl = DEFAULT_API_URL,
  theme,
  onSelectContact,
  onOpenSavedMessages,
  onRefreshContacts,
  onClose,
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {visible && (
        <NewChatModalBody
          contacts={contacts}
          followingIds={followingIds}
          followerIds={followerIds}
          currentUserId={currentUserId}
          apiUrl={apiUrl}
          theme={theme}
          onSelectContact={onSelectContact}
          onOpenSavedMessages={onOpenSavedMessages}
          onRefreshContacts={onRefreshContacts}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

export function LightboxModal({
  item,
  theme,
  apiUrl = DEFAULT_API_URL,
  onClose,
  onSendInChat,
  onRequestShare,
  sendLabel = 'Send in chat',
}) {
  if (!item) return null;

  const isVideo = isVideoMedia(item.src, item.media_type);
  const resolvedSrc = resolveMediaUrl(item.src, apiUrl);

  return (
    <Modal visible={Boolean(item)} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.lightboxOverlay} onPress={onClose}>
        <Pressable
          style={[styles.lightboxCard, { backgroundColor: theme.surface, borderColor: theme.line }]}
          onPress={() => {}}
        >
          <View style={[styles.lightboxTop, { borderBottomColor: theme.line }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.settingTitle, { color: theme.ink }]} numberOfLines={1}>
                {item.author || 'OnChatt Meme'}
                {item.time ? ` · ${item.time}` : ''}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {onSendInChat && (
                <Pressable
                  onPress={() => {
                    onSendInChat(item.src, isVideo ? 'video' : 'image');
                    onClose();
                  }}
                  style={[styles.lightboxSendBtn, { backgroundColor: theme.accent }]}
                >
                  <Ionicons name="send" size={13} color="#fff" />
                  <Text style={{ color: '#fff', fontSize: 12, fontFamily: FONTS.bold }}>
                    {sendLabel}
                  </Text>
                </Pressable>
              )}
              {onRequestShare && (
                <Pressable
                  onPress={() => onRequestShare(item)}
                  style={[styles.lightboxSendBtn, { backgroundColor: theme.accent }]}
                >
                  <Ionicons name="paper-plane-outline" size={13} color="#fff" />
                  <Text style={{ color: '#fff', fontSize: 12, fontFamily: FONTS.bold }}>
                    Share
                  </Text>
                </Pressable>
              )}
              <CircleOutlineButton
                icon="close"
                onPress={onClose}
                theme={theme}
                accessibilityLabel="Close"
              />
            </View>
          </View>

          {isVideo ? (
            <VideoMemePlayer
              uri={resolvedSrc}
              style={styles.lightboxImage}
              contentFit="contain"
              autoPlay
              loop
              nativeControls
            />
          ) : (
            <Image source={{ uri: resolvedSrc }} style={styles.lightboxImage} resizeMode="contain" />
          )}
          {Boolean(item.caption) && (
            <Text style={[styles.lightboxCaption, { color: theme.inkSecondary }]}>
              {item.caption}
            </Text>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function AuthModal({ visible, apiUrl, theme, onClose, onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setError('');
    setSubmitting(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload = mode === 'register'
        ? { name: name.trim(), phone: phone.trim(), password }
        : { phone: phone.trim(), password };
      const response = await fetch(`${apiUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Authentication failed');
      onAuthenticated(data);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.authBackdrop} onPress={onClose}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.authCard, { backgroundColor: theme.surface }]}
        >
          <Pressable>
            <Text style={[styles.authTitle, { color: theme.text }]}>
              {mode === 'register' ? 'Create account' : 'Welcome back'}
            </Text>

            {mode === 'register' && (
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Name"
                placeholderTextColor={theme.muted}
                style={[styles.authInput, { color: theme.text, borderColor: theme.border }]}
              />
            )}
            <TextInput
              value={phone}
              onChangeText={setPhone}
              placeholder="Phone number"
              placeholderTextColor={theme.muted}
              keyboardType="phone-pad"
              autoCapitalize="none"
              style={[styles.authInput, { color: theme.text, borderColor: theme.border }]}
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={theme.muted}
              secureTextEntry
              style={[styles.authInput, { color: theme.text, borderColor: theme.border }]}
            />
            {!!error && <Text style={styles.authError}>{error}</Text>}
            <Pressable
              onPress={submit}
              disabled={submitting}
              style={[styles.authButton, submitting && { opacity: 0.65 }]}
            >
              {submitting
                ? <ActivityIndicator color="#FFFFFF" />
                : (
                  <Text style={styles.authButtonText}>
                    {mode === 'register' ? 'Create account' : 'Log in'}
                  </Text>
                )}
            </Pressable>
            <Pressable
              onPress={() => {
                setMode((current) => (current === 'login' ? 'register' : 'login'));
                setError('');
              }}
              style={styles.authSwitch}
            >
              <Text style={{ color: theme.brand }}>
                {mode === 'login' ? 'Create a new account' : 'Use an existing account'}
              </Text>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

export function ContactDetailsModal({
  visible,
  contact,
  messages,
  contacts,
  followingIds,
  followerIds,
  theme,
  apiUrl = DEFAULT_API_URL,
  isMuted,
  onToggleFollow,
  onToggleMute,
  onSearchInChat,
  onSelectContact,
  onOpenLightbox,
  onOpenUserProfile,
  onOpenArchive,
  onClose,
}) {
  const [showAll, setShowAll] = useState(false);

  if (!contact) return null;

  const isOnline = contact.status === 'Online' || contact.status === 'Typing...';
  const meta = getRelationshipMeta(contact, followingIds, followerIds);
  const chatMemes = (messages || []).filter((m) => Boolean(m.meme)).map((m) => m.meme);
  const displayMemes = showAll ? chatMemes : chatMemes.slice(0, 6);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.modalOverlay, { backgroundColor: theme.overlay }]}>
        <View style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
          <View style={[styles.modalHeader, { borderBottomColor: theme.line }]}>
            <CircleOutlineButton
              icon="close"
              onPress={onClose}
              theme={theme}
              accessibilityLabel="Close"
            />
            <Text style={[styles.modalTitle, { color: theme.ink }]}>Contact Info</Text>
            <View style={{ width: 40 }} />
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={[styles.detailsCardTop, { borderBottomColor: theme.line }]}>
              <Pressable
                onPress={() => {
                  onClose?.();
                  onOpenUserProfile?.(contact);
                }}
                style={{ alignItems: 'center' }}
                accessibilityLabel={`Open ${contact.name}'s profile`}
              >
                <Avatar person={contact} size={76} online={isOnline} theme={theme} />
                <Text style={[styles.detailsName, { color: theme.ink }]}>{contact.name}</Text>
                <Text style={[styles.settingSub, { color: theme.muted }]}>{contact.handle}</Text>
              </Pressable>
              <View style={styles.detailsFollowMeta}>
                <Text style={{ color: theme.muted, fontSize: 12, fontFamily: FONTS.semibold }}>
                  {`${meta.followersCount} followers`}
                </Text>
                {meta.isMutual ? (
                  <View
                    style={[
                      styles.relationPill,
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
                      styles.relationPill,
                      { backgroundColor: theme.surface2, borderColor: theme.line },
                    ]}
                  >
                    <Text style={{ color: theme.inkSecondary, fontSize: 11, fontFamily: FONTS.bold }}>
                      Follows you
                    </Text>
                  </View>
                ) : null}
              </View>
              {Boolean(contact.bio) && (
                <Text style={[styles.detailsBio, { color: theme.inkSecondary }]}>
                  {contact.bio}
                </Text>
              )}

              {meta.canFollow && onToggleFollow && (
                <Pressable
                  onPress={() => onToggleFollow(contact)}
                  style={[
                    styles.detailsFollowBtn,
                    {
                      backgroundColor: meta.isFollowing ? theme.surface2 : theme.accent,
                      borderColor: meta.isFollowing ? theme.lineStrong : theme.accent,
                    },
                  ]}
                >
                  <Ionicons
                    name={meta.isFollowing ? 'checkmark-circle-outline' : 'person-add-outline'}
                    size={15}
                    color={meta.isFollowing ? theme.ink : '#ffffff'}
                  />
                  <Text
                    style={{
                      color: meta.isFollowing ? theme.ink : '#ffffff',
                      fontSize: 13,
                      fontFamily: FONTS.bold,
                    }}
                  >
                    {meta.label}
                  </Text>
                </Pressable>
              )}

              <View style={styles.detailsActionRow}>
                <Pressable
                  onPress={onClose}
                  style={[styles.detailsIconBtn, { backgroundColor: theme.accent }]}
                >
                  <Ionicons name="chatbubble" size={18} color="#fff" />
                </Pressable>
                <Pressable
                  onPress={() => {
                    onClose();
                    onSearchInChat();
                  }}
                  style={[
                    styles.detailsIconBtn,
                    { backgroundColor: theme.surface2, borderColor: theme.line, borderWidth: 1 },
                  ]}
                >
                  <Ionicons name="search" size={18} color={theme.muted} />
                </Pressable>
                <Pressable
                  onPress={onToggleMute}
                  style={[
                    styles.detailsIconBtn,
                    {
                      backgroundColor: isMuted ? theme.accent : theme.surface2,
                      borderColor: isMuted ? theme.accent : theme.line,
                      borderWidth: 1,
                    },
                  ]}
                >
                  <Ionicons
                    name={isMuted ? 'notifications-off' : 'notifications-outline'}
                    size={18}
                    color={isMuted ? '#fff' : theme.muted}
                  />
                </Pressable>
              </View>
            </View>

            <View style={[styles.detailsSection, { borderBottomColor: theme.line }]}>
              <View style={styles.detailsHeading}>
                <Text style={[styles.settingTitle, { color: theme.ink }]}>
                  {chatMemes.length > 0
                    ? `Shared memes (${chatMemes.length})`
                    : 'Suggested memes'}
                </Text>
                <Pressable onPress={() => setShowAll((prev) => !prev)}>
                  <Text style={{ color: theme.accentInk, fontSize: 12, fontWeight: '700' }}>
                    {showAll ? 'Show less' : 'See all'}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.detailsMemeGrid}>
                {displayMemes.map((url, idx) => {
                  const videoItem = isVideoMedia(url);
                  return (
                    <Pressable
                      key={`${url}-${idx}`}
                      onPress={() =>
                        onOpenLightbox({
                          src: url,
                          media_type: videoItem ? 'video' : 'image',
                          caption:
                            chatMemes.length > 0
                              ? `Shared with ${contact.name}`
                              : 'Popular template',
                          author: contact.name,
                        })
                      }
                      style={[
                        styles.detailsMemeTile,
                        { backgroundColor: theme.surface2, borderColor: theme.line },
                      ]}
                    >
                      {videoItem ? (
                        <View
                          style={[
                            styles.fullImg,
                            {
                              backgroundColor: theme.accentSoft,
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 4,
                            },
                          ]}
                        >
                          <Ionicons name="videocam" size={22} color={theme.accentInk} />
                          <Text style={{ color: theme.accentInk, fontSize: 10, fontWeight: '700' }}>
                            Video
                          </Text>
                        </View>
                      ) : (
                        <Image source={{ uri: resolveMediaUrl(url, apiUrl) }} style={styles.fullImg} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.detailsSection}>
              <View style={styles.detailsHeading}>
                <Text style={[styles.settingTitle, { color: theme.ink }]}>Quick Switch</Text>
                <Text style={{ color: theme.muted, fontSize: 11 }}>{contacts.length} friends</Text>
              </View>

              <View style={styles.quickSwitchRow}>
                {contacts.map((person) => {
                  const selected = person.id === contact.id;
                  return (
                    <Pressable
                      key={person.id}
                      onPress={() => {
                        onSelectContact(person);
                        onClose();
                      }}
                      style={[
                        styles.quickChip,
                        selected && {
                          backgroundColor: theme.accentSoft,
                          borderColor: theme.accentBorder,
                          borderWidth: 1,
                        },
                      ]}
                    >
                      <Avatar
                        person={person}
                        size={38}
                        online={person.status === 'Online' || person.status === 'Typing...'}
                        theme={theme}
                      />
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 11,
                          fontWeight: selected ? '700' : '500',
                          color: selected ? theme.accentInk : theme.inkSecondary,
                        }}
                      >
                        {person.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  authBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.72)',
    padding: 20,
  },
  authCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 24,
    padding: 20,
  },
  authTitle: {
    fontSize: 24,
    fontFamily: FONTS.bold,
    marginBottom: 18,
  },
  authInput: {
    height: 52,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  authError: {
    color: '#F4212E',
    marginBottom: 8,
  },
  authButton: {
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1D9BF0',
  },
  authButtonText: {
    color: '#FFFFFF',
    fontFamily: FONTS.bold,
  },
  authSwitch: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderBottomWidth: 0,
    maxHeight: '88%',
    paddingBottom: 18,
  },
  modalHeader: {
    height: 54,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 16.5,
    fontFamily: FONTS.displayBold,
    letterSpacing: -0.25,
  },
  doneText: {
    fontSize: 15,
    fontFamily: FONTS.bold,
  },
  mediaHeaderSection: {
    paddingBottom: 14,
  },
  bannerPreviewBox: {
    height: 132,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bannerScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.16)',
  },
  bannerOverlayActions: {
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  mediaActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  mediaActionPillText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontFamily: FONTS.semibold,
  },
  removeBannerBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 3,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarRowEditor: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 18,
    marginTop: -36,
    gap: 14,
  },
  avatarPreviewWrap: {
    padding: 3,
    borderRadius: 999,
    position: 'relative',
  },
  avatarCameraBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoButtonsCol: {
    flex: 1,
    paddingTop: 34,
    gap: 10,
  },
  photoButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  photoPickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  photoRemoveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  uploadErrorText: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  swatchRow: {
    flexDirection: 'row',
    gap: 10,
  },
  swatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputBlock: {
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  inputControl: {
    fontSize: 15,
    padding: 0,
  },
  settingsBody: {
    padding: 18,
    gap: 14,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  settingCopy: {
    flex: 1,
  },
  settingTitle: {
    fontSize: 14,
    fontFamily: FONTS.displayBold,
  },
  settingSub: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    marginTop: 2,
  },
  settingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  settingChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  statusBadge: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  serverSection: {
    gap: 8,
  },
  serverRow: {
    flexDirection: 'row',
    gap: 8,
  },
  serverInput: {
    flex: 1,
    height: 40,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  serverSaveBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serverSaveText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  presetText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  primarySoftBtn: {
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  primarySoftText: {
    fontSize: 14,
    fontWeight: '700',
  },
  searchBoxModal: {
    padding: 12,
    borderBottomWidth: 1,
  },
  newChatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  lightboxOverlay: {
    flex: 1,
    backgroundColor: 'rgba(8, 9, 14, 0.88)',
    justifyContent: 'center',
    padding: 16,
  },
  lightboxCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  lightboxTop: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 8,
  },
  lightboxSendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 9,
  },
  lightboxImage: {
    width: '100%',
    height: 360,
    backgroundColor: '#0c0d12',
  },
  lightboxCaption: {
    padding: 12,
    fontSize: 13,
  },
  detailsCardTop: {
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 18,
    borderBottomWidth: 1,
  },
  detailsName: {
    fontSize: 18.5,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.3,
    marginTop: 10,
  },
  detailsBio: {
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 19,
  },
  detailsFollowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  relationPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  detailsFollowBtn: {
    marginTop: 12,
    paddingHorizontal: 18,
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  detailsActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  detailsIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsSection: {
    padding: 16,
    borderBottomWidth: 1,
  },
  detailsHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  detailsMemeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  detailsMemeTile: {
    width: '31.5%',
    aspectRatio: 1,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  fullImg: {
    width: '100%',
    height: '100%',
  },
  quickSwitchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  quickChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    gap: 5,
  },
});
