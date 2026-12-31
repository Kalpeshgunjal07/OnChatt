import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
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
import { VideoMemePlayer } from './VideoMemePlayer';
import { FONTS } from '../theme/fonts';
import {
  CURRENT_USER_ID,
  STORY_SWATCHES,
  isVideoMedia,
  resolveMediaUrl,
} from '../data/seedData';

const QUICK_STORY_REACTIONS = ['❤️', '😂', '🔥', '😮'];
const STORY_DURATION_MS = 5500;
const STORY_VIDEO_DURATION_MS = 10000;

function createStoryPanResponder({
  swipeTranslate,
  stageOpacity,
  stageWidth,
  hasNextStory,
  hasPrevStory,
  goNext,
  goPrev,
  onClose,
}) {
  let locked = false;

  const animateSlideChange = (direction, onSwitch) => {
    if (locked) return;
    locked = true;
    const exitX = direction === 'next' ? -56 : 56;
    const enterX = direction === 'next' ? 56 : -56;
    Animated.parallel([
      Animated.timing(swipeTranslate.x, {
        toValue: exitX,
        duration: 105,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(stageOpacity, {
        toValue: 0,
        duration: 105,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onSwitch();
      swipeTranslate.setValue({ x: enterX, y: 0 });
      Animated.parallel([
        Animated.timing(swipeTranslate.x, {
          toValue: 0,
          duration: 150,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(stageOpacity, {
          toValue: 1,
          duration: 150,
          useNativeDriver: true,
        }),
      ]).start(() => {
        locked = false;
      });
    });
  };

  return PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_evt, g) =>
      Math.abs(g.dx) > 10 || Math.abs(g.dy) > 10,
    onMoveShouldSetPanResponderCapture: (_evt, g) =>
      Math.abs(g.dx) > 16 || Math.abs(g.dy) > 16,
    onPanResponderMove: (_evt, g) => {
      if (locked) return;
      const isHoriz = Math.abs(g.dx) > Math.abs(g.dy);
      const clampedX =
        isHoriz && ((g.dx < 0 && !hasNextStory) || (g.dx > 0 && !hasPrevStory))
          ? g.dx * 0.16
          : isHoriz
          ? g.dx * 0.42
          : 0;
      swipeTranslate.setValue({
        x: clampedX,
        y: g.dy > 0 && Math.abs(g.dy) > Math.abs(g.dx) ? g.dy * 0.7 : 0,
      });
    },
    onPanResponderRelease: (evt, g) => {
      if (locked) return;
      if (g.dy > 70 && Math.abs(g.dy) > Math.abs(g.dx)) {
        locked = true;
        Animated.timing(swipeTranslate, {
          toValue: { x: 0, y: 460 },
          duration: 145,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start(() => {
          locked = false;
          onClose?.();
        });
        return;
      }
      if (g.dx < -35 && hasNextStory) {
        animateSlideChange('next', goNext);
        return;
      }
      if (g.dx > 35 && hasPrevStory) {
        animateSlideChange('prev', goPrev);
        return;
      }
      if (Math.abs(g.dx) < 12 && Math.abs(g.dy) < 12) {
        const tapX = evt.nativeEvent.locationX;
        if (tapX < stageWidth * 0.35 && hasPrevStory) {
          animateSlideChange('prev', goPrev);
        } else if (tapX >= stageWidth * 0.35 && hasNextStory) {
          animateSlideChange('next', goNext);
        }
        return;
      }
      Animated.spring(swipeTranslate, {
        toValue: { x: 0, y: 0 },
        useNativeDriver: true,
        speed: 26,
        bounciness: 0,
      }).start();
    },
    onPanResponderTerminate: () => {
      if (locked) return;
      Animated.spring(swipeTranslate, {
        toValue: { x: 0, y: 0 },
        useNativeDriver: true,
        speed: 26,
        bounciness: 0,
      }).start();
    },
  });
}
const STORY_FILTERS = [
  { key: 'normal', label: 'Normal', tint: 'transparent' },
  { key: 'vivid', label: 'Vivid', tint: 'rgba(14, 165, 233, 0.14)' },
  { key: 'warm', label: 'Warm', tint: 'rgba(249, 115, 22, 0.18)' },
  { key: 'cool', label: 'Cool', tint: 'rgba(59, 130, 246, 0.22)' },
  { key: 'mono', label: 'Mono', tint: 'rgba(0, 0, 0, 0.36)' },
];

export function AddStoryBody({
  memes = [],
  apiUrl,
  authToken = '',
  theme,
  onClose,
  onCreateStory,
  isInlinePage = false,
}) {
  const [caption, setCaption] = useState('');
  const [bgColor, setBgColor] = useState(STORY_SWATCHES[0]);
  const [mediaUrl, setMediaUrl] = useState('');
  const [previewUri, setPreviewUri] = useState('');
  const [mediaType, setMediaType] = useState('text');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState('normal');

  const uploadAsset = async (asset) => {
    const isVid = asset.type === 'video' || isVideoMedia(asset.uri);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', {
        uri: asset.uri,
        name: asset.fileName || (isVid ? 'story.mp4' : 'story.jpg'),
        type: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
      });
      const res = await fetch(`${apiUrl}/api/media/upload`, {
        method: 'POST',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        body: formData,
      });
      if (res.ok) {
        const uploaded = await res.json();
        setMediaUrl(uploaded.url);
        setPreviewUri(asset.uri);
        setMediaType(uploaded.media_type);
        setUploading(false);
        setEditorOpen(true);
        return;
      }
    } catch {
      // Fallback below for offline images
    }
    setUploading(false);
    if (isVid) {
      setError('Video upload requires backend connection.');
      return;
    }
    const dataUrl = asset.base64
      ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
      : asset.uri;
    setMediaUrl(dataUrl);
    setPreviewUri(asset.uri);
    setMediaType('image');
    setEditorOpen(true);
  };

  const handleOpenCamera = async () => {
    setError('');
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setError('Camera permission is required to capture a story.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images', 'videos'],
        quality: 0.8,
        base64: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      await uploadAsset(result.assets[0]);
    } catch {
      setUploading(false);
      setError('Could not open camera.');
    }
  };

  const handlePickMedia = async () => {
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        quality: 0.8,
        base64: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      await uploadAsset(result.assets[0]);
    } catch {
      setUploading(false);
      setError('Could not open gallery.');
    }
  };

  const canSubmit = (Boolean(caption.trim()) || Boolean(mediaUrl)) && !uploading && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    const created = await onCreateStory?.({
      caption: caption.trim(),
      mediaUrl: mediaUrl || null,
      mediaType: mediaUrl ? mediaType : 'text',
      bgColor,
    });
    setSubmitting(false);
    if (created) {
      setEditorOpen(false);
      setCaption('');
      setMediaUrl('');
      setPreviewUri('');
      setMediaType('text');
      setSelectedFilter('normal');
      onClose?.();
    } else {
      setError('Could not post story.');
    }
  };

  const activeFilterObj =
    STORY_FILTERS.find((f) => f.key === selectedFilter) || STORY_FILTERS[0];

  const renderFullScreenEditor = () => (
    <Modal
      visible={editorOpen}
      animationType="slide"
      onRequestClose={() => setEditorOpen(false)}
    >
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: '#000000' }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 14,
            paddingTop: Platform.OS === 'ios' ? 52 : 34,
            paddingBottom: 10,
            backgroundColor: 'rgba(0,0,0,0.65)',
          }}
        >
          <Pressable
            onPress={() => setEditorOpen(false)}
            hitSlop={8}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: 'rgba(255,255,255,0.16)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            accessibilityLabel="Back to gallery"
          >
            <Ionicons name="chevron-back" size={22} color="#ffffff" />
          </Pressable>
          <Text style={{ color: '#ffffff', fontSize: 15, fontFamily: FONTS.displayBold }}>
            Story Editor
          </Text>
          <Pressable
            disabled={!canSubmit}
            onPress={handleSubmit}
            style={[
              styles.shareBtn,
              { backgroundColor: canSubmit ? theme.accent : 'rgba(255,255,255,0.22)' },
            ]}
          >
            <Text style={{ color: '#ffffff', fontSize: 12.5, fontFamily: FONTS.bold }}>
              {submitting ? 'Posting...' : 'Share'}
            </Text>
          </Pressable>
        </View>

        <View
          style={{
            flex: 1,
            backgroundColor: bgColor,
            justifyContent: 'center',
            alignItems: 'center',
            position: 'relative',
          }}
        >
          {mediaUrl ? (
            mediaType === 'video' ? (
              <VideoMemePlayer
                uri={previewUri || resolveMediaUrl(mediaUrl, apiUrl)}
                style={StyleSheet.absoluteFillObject}
                autoPlay
                loop
                muted={false}
                nativeControls={false}
                contentFit="cover"
              />
            ) : (
              <Image
                source={{ uri: previewUri || resolveMediaUrl(mediaUrl, apiUrl) }}
                style={StyleSheet.absoluteFillObject}
                resizeMode="cover"
              />
            )
          ) : null}

          {activeFilterObj.tint !== 'transparent' && (
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFillObject, { backgroundColor: activeFilterObj.tint }]}
            />
          )}

          <TextInput
            value={caption}
            onChangeText={setCaption}
            placeholder="Tap to add caption..."
            placeholderTextColor="rgba(255,255,255,0.72)"
            maxLength={200}
            multiline
            style={{
              color: '#ffffff',
              fontSize: mediaUrl ? 18 : 26,
              fontFamily: FONTS.displayBold,
              textAlign: 'center',
              paddingHorizontal: 20,
              paddingVertical: 10,
              borderRadius: 14,
              backgroundColor: mediaUrl ? 'rgba(0,0,0,0.42)' : 'transparent',
              maxWidth: '88%',
            }}
          />
        </View>

        <View
          style={{
            paddingHorizontal: 14,
            paddingTop: 10,
            paddingBottom: Platform.OS === 'ios' ? 28 : 16,
            backgroundColor: 'rgba(12,13,16,0.94)',
            gap: 10,
          }}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {STORY_FILTERS.map((f) => {
              const active = selectedFilter === f.key;
              return (
                <Pressable
                  key={f.key}
                  onPress={() => setSelectedFilter(f.key)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 999,
                    backgroundColor: active ? theme.accent : 'rgba(255,255,255,0.12)',
                  }}
                >
                  <Text style={{ color: '#ffffff', fontSize: 12, fontFamily: FONTS.bold }}>
                    {f.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={styles.swatchList}>
              {STORY_SWATCHES.map((swatch) => (
                <Pressable
                  key={swatch}
                  onPress={() => setBgColor(swatch)}
                  style={[
                    styles.swatchDot,
                    { backgroundColor: swatch },
                    bgColor === swatch && { borderColor: '#ffffff', borderWidth: 2 },
                  ]}
                >
                  {bgColor === swatch && <Ionicons name="checkmark" size={12} color="#fff" />}
                </Pressable>
              ))}
            </View>
            <Pressable
              onPress={handleOpenCamera}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 11,
                paddingVertical: 6,
                borderRadius: 999,
                backgroundColor: 'rgba(255,255,255,0.14)',
              }}
            >
              <Ionicons name="camera-outline" size={15} color="#ffffff" />
              <Text style={{ color: '#ffffff', fontSize: 11.5, fontFamily: FONTS.bold }}>
                Retake
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );

  if (isInlinePage) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.canvas }}>
        <View style={[styles.composerHeader, { borderBottomColor: theme.line }]}>
          <CircleOutlineButton
            icon="close"
            onPress={onClose}
            theme={theme}
            accessibilityLabel="Close"
          />
          <Text style={[styles.composerTitle, { color: theme.ink }]}>Create Story</Text>
          <Pressable
            onPress={() => {
              setMediaUrl('');
              setPreviewUri('');
              setMediaType('text');
              setEditorOpen(true);
            }}
            style={[styles.shareBtn, { backgroundColor: theme.accentSoft }]}
          >
            <Text style={{ color: theme.accentInk, fontSize: 12, fontFamily: FONTS.bold }}>
              Aa Text
            </Text>
          </Pressable>
        </View>

        {/* Top half: Camera & quick capture */}
        <View
          style={{
            flex: 0.42,
            margin: 14,
            borderRadius: 22,
            backgroundColor: bgColor,
            overflow: 'hidden',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 18,
            gap: 14,
          }}
        >
          {uploading ? (
            <ActivityIndicator size="large" color="#ffffff" />
          ) : (
            <>
              <Pressable
                onPress={handleOpenCamera}
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: 34,
                  backgroundColor: 'rgba(255,255,255,0.22)',
                  borderWidth: 2,
                  borderColor: '#ffffff',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                accessibilityLabel="Open camera"
              >
                <Ionicons name="camera" size={30} color="#ffffff" />
              </Pressable>
              <Text style={{ color: '#ffffff', fontSize: 15, fontFamily: FONTS.displayBold }}>
                Tap camera or pick below
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Pressable
                  onPress={handlePickMedia}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 999,
                    backgroundColor: 'rgba(0,0,0,0.35)',
                  }}
                >
                  <Ionicons name="images-outline" size={16} color="#ffffff" />
                  <Text style={{ color: '#ffffff', fontSize: 12, fontFamily: FONTS.bold }}>
                    Device Gallery
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </View>

        {/* Bottom half: 3-column Gallery grid */}
        <View style={{ flex: 0.58, paddingHorizontal: 14 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
            <Text style={{ color: theme.ink, fontSize: 14, fontFamily: FONTS.displayBold }}>
              Recents
            </Text>
            <Pressable onPress={handlePickMedia}>
              <Text style={{ color: theme.accentInk, fontSize: 12, fontFamily: FONTS.bold }}>
                Browse all
              </Text>
            </Pressable>
          </View>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 24 }}>
              {(Array.isArray(memes) ? memes : []).slice(0, 18).map((item, idx) => {
                const isVid = item.media_type === 'video' || isVideoMedia(item.url);
                return (
                  <Pressable
                    key={`${item.url}-${idx}`}
                    onPress={() => {
                      setMediaUrl(item.url);
                      setPreviewUri('');
                      setMediaType(isVid ? 'video' : 'image');
                      setSelectedFilter('normal');
                      setEditorOpen(true);
                    }}
                    style={{
                      width: '31.8%',
                      aspectRatio: 0.85,
                      borderRadius: 12,
                      overflow: 'hidden',
                      backgroundColor: theme.surface2,
                      borderWidth: 1,
                      borderColor: theme.line,
                      position: 'relative',
                    }}
                  >
                    {isVid ? (
                      <View
                        style={{
                          flex: 1,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: theme.accentSoft,
                          gap: 4,
                        }}
                      >
                        <Ionicons name="videocam" size={22} color={theme.accentInk} />
                        <Text style={{ color: theme.accentInk, fontSize: 10, fontFamily: FONTS.bold }}>
                          VIDEO
                        </Text>
                      </View>
                    ) : (
                      <Image
                        source={{ uri: resolveMediaUrl(item.url, apiUrl) }}
                        style={{ width: '100%', height: '100%' }}
                        resizeMode="cover"
                      />
                    )}
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        </View>

        {Boolean(error) && (
          <Text
            style={{
              color: '#ef4444',
              fontSize: 12,
              fontFamily: FONTS.semibold,
              textAlign: 'center',
              paddingBottom: 10,
            }}
          >
            {error}
          </Text>
        )}

        {renderFullScreenEditor()}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={
        isInlinePage
          ? { flex: 1, backgroundColor: theme.canvas }
          : [styles.modalOverlay, { backgroundColor: theme.overlay }]
      }
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View
        style={
          isInlinePage
            ? { flex: 1, backgroundColor: theme.canvas }
            : [styles.composerCard, { backgroundColor: theme.surface, borderColor: theme.line }]
        }
      >
        <View style={[styles.composerHeader, { borderBottomColor: theme.line }]}>
          <CircleOutlineButton
            icon="close"
            onPress={onClose}
            theme={theme}
            accessibilityLabel="Close"
          />
          <Text style={[styles.composerTitle, { color: theme.ink }]}>Add Story</Text>
          <Pressable
            disabled={!canSubmit}
            onPress={handleSubmit}
            style={[
              styles.shareBtn,
              { backgroundColor: canSubmit ? theme.accent : theme.surface2 },
            ]}
          >
            <Text
              style={{
                color: canSubmit ? '#ffffff' : theme.muted,
                fontSize: 12.5,
                fontFamily: FONTS.bold,
              }}
            >
              {submitting ? 'Sharing...' : 'Share'}
            </Text>
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.composerBody}>
          <View style={[styles.previewStage, { backgroundColor: bgColor }]}>
            {uploading ? (
              <ActivityIndicator size="large" color="#ffffff" />
            ) : mediaUrl ? (
              mediaType === 'video' ? (
                <VideoMemePlayer
                  uri={previewUri || resolveMediaUrl(mediaUrl, apiUrl)}
                  style={styles.previewMedia}
                  autoPlay
                  loop
                  muted
                  nativeControls={false}
                />
              ) : (
                <Image
                  source={{ uri: previewUri || resolveMediaUrl(mediaUrl, apiUrl) }}
                  style={styles.previewMedia}
                  resizeMode="cover"
                />
              )
            ) : (
              <Text style={styles.previewStatusText}>
                {caption.trim() || 'Share a status, photo or clip'}
              </Text>
            )}
            {Boolean(mediaUrl) && (
              <Pressable
                onPress={() => {
                  setMediaUrl('');
                  setPreviewUri('');
                  setMediaType('text');
                }}
                style={styles.clearMediaBtn}
                accessibilityLabel="Remove media"
              >
                <Ionicons name="close" size={16} color="#ffffff" />
              </Pressable>
            )}
          </View>

          <View style={styles.controlsRow}>
            <View style={styles.swatchList}>
              {STORY_SWATCHES.map((swatch) => (
                <Pressable
                  key={swatch}
                  onPress={() => setBgColor(swatch)}
                  style={[
                    styles.swatchDot,
                    { backgroundColor: swatch },
                    bgColor === swatch && { borderColor: theme.ink, borderWidth: 2 },
                  ]}
                >
                  {bgColor === swatch && <Ionicons name="checkmark" size={12} color="#fff" />}
                </Pressable>
              ))}
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Pressable
                onPress={handleOpenCamera}
                style={[
                  styles.mediaPickBtn,
                  { backgroundColor: theme.surface2, borderColor: theme.line },
                ]}
                accessibilityLabel="Open camera for story"
              >
                <Ionicons name="camera-outline" size={16} color={theme.ink} />
                <Text style={{ color: theme.ink, fontSize: 12, fontFamily: FONTS.bold }}>
                  Camera
                </Text>
              </Pressable>
              <Pressable
                onPress={handlePickMedia}
                style={[
                  styles.mediaPickBtn,
                  { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
                ]}
              >
                <Ionicons name="images-outline" size={16} color={theme.accentInk} />
                <Text style={{ color: theme.accentInk, fontSize: 12, fontFamily: FONTS.bold }}>
                  Gallery
                </Text>
              </Pressable>
            </View>
          </View>

          <TextInput
            value={caption}
            onChangeText={setCaption}
            placeholder="Write a status or caption..."
            placeholderTextColor={theme.muted}
            maxLength={200}
            multiline
            style={[
              styles.captionInput,
              {
                color: theme.ink,
                backgroundColor: theme.surface2,
                borderColor: theme.line,
              },
            ]}
          />

          {Array.isArray(memes) && memes.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.templateStrip}
            >
              {memes.slice(0, 6).map((item, idx) => (
                <Pressable
                  key={`${item.url}-${idx}`}
                  onPress={() => {
                    const isVid = item.media_type === 'video' || isVideoMedia(item.url);
                    setMediaUrl(item.url);
                    setPreviewUri('');
                    setMediaType(isVid ? 'video' : 'image');
                  }}
                  style={[
                    styles.templateThumb,
                    {
                      borderColor: mediaUrl === item.url ? theme.accent : theme.line,
                      backgroundColor: theme.surface2,
                    },
                  ]}
                >
                  {item.media_type === 'video' || isVideoMedia(item.url) ? (
                    <View style={styles.videoThumbBox}>
                      <Ionicons name="videocam" size={18} color={theme.accentInk} />
                    </View>
                  ) : (
                    <Image
                      source={{ uri: resolveMediaUrl(item.url, apiUrl) }}
                      style={styles.templateImg}
                    />
                  )}
                </Pressable>
              ))}
            </ScrollView>
          )}

          {Boolean(error) && (
            <Text style={{ color: '#ef4444', fontSize: 12, fontFamily: FONTS.semibold }}>
              {error}
            </Text>
          )}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

export function AddStoryModal({ visible, memes, apiUrl, theme, onClose, onCreateStory }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {visible && (
        <AddStoryBody
          memes={memes}
          apiUrl={apiUrl}
          theme={theme}
          onClose={onClose}
          onCreateStory={onCreateStory}
        />
      )}
    </Modal>
  );
}

function createViewersPanResponder(sheetSlideY, backdropOpacity, onClose) {
  return PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) =>
      g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
    onPanResponderMove: (_, g) => {
      if (g.dy > 0) {
        sheetSlideY.setValue(g.dy);
      }
    },
    onPanResponderRelease: (_, g) => {
      if (g.dy > 75 || g.vy > 0.6) {
        Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 0,
            duration: 150,
            useNativeDriver: true,
          }),
          Animated.timing(sheetSlideY, {
            toValue: 460,
            duration: 165,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]).start(() => {
          onClose?.();
        });
      } else {
        Animated.spring(sheetSlideY, {
          toValue: 0,
          damping: 24,
          stiffness: 280,
          bounciness: 0,
          useNativeDriver: true,
        }).start();
      }
    },
    onPanResponderTerminate: () => {
      Animated.spring(sheetSlideY, {
        toValue: 0,
        damping: 24,
        stiffness: 280,
        bounciness: 0,
        useNativeDriver: true,
      }).start();
    },
  });
}

function StoryViewerBody({
  groups = [],
  initialGroupIndex = 0,
  apiUrl,
  currentUserId = CURRENT_USER_ID,
  theme,
  onClose,
  onMarkViewed,
  onReplyToStory,
  onAddStory,
  onDeleteStory,
  onOpenUserProfile,
}) {
  const [groupIdx, setGroupIdx] = useState(initialGroupIndex);
  const [slideIdx, setSlideIdx] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [viewersSheetOpen, setViewersSheetOpen] = useState(false);
  const [viewersSlideY] = useState(() => new Animated.Value(460));
  const [viewersBackdrop] = useState(() => new Animated.Value(0));

  const closeViewersSheet = useCallback(() => {
    Animated.parallel([
      Animated.timing(viewersBackdrop, {
        toValue: 0,
        duration: 150,
        useNativeDriver: true,
      }),
      Animated.timing(viewersSlideY, {
        toValue: 460,
        duration: 165,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(() => {
      setViewersSheetOpen(false);
    });
  }, [viewersBackdrop, viewersSlideY]);

  const openViewersSheet = useCallback(() => {
    viewersSlideY.setValue(460);
    viewersBackdrop.setValue(0);
    setViewersSheetOpen(true);
    Animated.parallel([
      Animated.timing(viewersBackdrop, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.spring(viewersSlideY, {
        toValue: 0,
        damping: 24,
        stiffness: 260,
        mass: 0.9,
        useNativeDriver: true,
      }),
    ]).start();
  }, [viewersBackdrop, viewersSlideY]);

  const [viewersPanResponder] = useState(() =>
    createViewersPanResponder(viewersSlideY, viewersBackdrop, () =>
      setViewersSheetOpen(false)
    )
  );

  const safeGroupIdx = Math.min(groupIdx, Math.max(0, groups.length - 1));
  const currentGroup = groups[safeGroupIdx] || null;
  const slides = currentGroup?.stories || [];
  const safeSlideIdx = Math.min(slideIdx, Math.max(0, slides.length - 1));
  const currentStory = slides[safeSlideIdx] || null;

  const isOwnStory =
    String(currentStory?.author_id || '').trim().toLowerCase() ===
    String(currentUserId || CURRENT_USER_ID).trim().toLowerCase();

  useEffect(() => {
    if (currentStory && !currentStory.viewed_by_me && !isOwnStory) {
      onMarkViewed?.(currentStory.id);
    }
  }, [currentStory, isOwnStory, onMarkViewed]);

  const goNext = useCallback(() => {
    if (!currentGroup) {
      onClose?.();
      return;
    }
    if (safeSlideIdx + 1 < slides.length) {
      setSlideIdx(safeSlideIdx + 1);
      return;
    }
    if (safeGroupIdx + 1 < groups.length) {
      setGroupIdx(safeGroupIdx + 1);
      setSlideIdx(0);
      return;
    }
    onClose?.();
  }, [currentGroup, groups.length, onClose, safeGroupIdx, safeSlideIdx, slides.length]);

  const goPrev = useCallback(() => {
    if (safeSlideIdx > 0) {
      setSlideIdx(safeSlideIdx - 1);
      return;
    }
    if (safeGroupIdx > 0) {
      const prevGroup = groups[safeGroupIdx - 1];
      setGroupIdx(safeGroupIdx - 1);
      setSlideIdx(Math.max(0, (prevGroup?.stories?.length || 1) - 1));
    }
  }, [groups, safeGroupIdx, safeSlideIdx]);

  const [progressAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!currentStory) {
      progressAnim.setValue(0);
      return undefined;
    }
    if (inputFocused || viewersSheetOpen) {
      progressAnim.stopAnimation();
      return undefined;
    }
    const duration =
      currentStory.media_type === 'video' ? STORY_VIDEO_DURATION_MS : STORY_DURATION_MS;
    progressAnim.setValue(0);
    const anim = Animated.timing(progressAnim, {
      toValue: 1,
      duration,
      useNativeDriver: false,
    });
    anim.start(({ finished }) => {
      if (finished) {
        goNext();
      }
    });
    return () => anim.stop();
  }, [currentStory, goNext, inputFocused, progressAnim, viewersSheetOpen]);

  const [swipeTranslate] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const [stageOpacity] = useState(() => new Animated.Value(1));
  const [stageWidth, setStageWidth] = useState(360);
  const hasNextStory =
    safeSlideIdx + 1 < slides.length || safeGroupIdx + 1 < groups.length;
  const hasPrevStory = safeSlideIdx > 0 || safeGroupIdx > 0;

  const panResponder = useMemo(
    () =>
      createStoryPanResponder({
        swipeTranslate,
        stageOpacity,
        stageWidth,
        hasNextStory,
        hasPrevStory,
        goNext,
        goPrev,
        onClose,
      }),
    [
      goNext,
      goPrev,
      hasNextStory,
      hasPrevStory,
      onClose,
      stageOpacity,
      stageWidth,
      swipeTranslate,
    ],
  );

  if (!currentGroup || !currentStory) return null;

  const submitReply = (textOverride) => {
    const body = (textOverride ?? replyText).trim();
    if (!body) return;
    setReplyText('');
    onReplyToStory?.(currentStory, body);
  };

  return (
    <KeyboardAvoidingView
      style={[
        styles.viewerContainer,
        {
          backgroundColor: currentStory.media_url
            ? '#000000'
            : currentStory.bg_color || '#17181c',
        },
      ]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      {...panResponder.panHandlers}
    >
      {/* Top Progress Bars */}
      <View style={styles.progressRow}>
        {slides.map((s, idx) => (
          <View key={s.id} style={styles.progressTrack}>
            {idx < safeSlideIdx ? (
              <View style={[styles.progressFill, { width: '100%' }]} />
            ) : idx === safeSlideIdx ? (
              <Animated.View
                style={[
                  styles.progressFill,
                  {
                    width: progressAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0%', '100%'],
                    }),
                  },
                ]}
              />
            ) : null}
          </View>
        ))}
      </View>

      {/* Author Header */}
      <View style={styles.viewerHeader}>
        <Pressable
          onPress={() => {
            onClose?.();
            onOpenUserProfile?.(currentGroup);
          }}
          style={styles.viewerAuthorRow}
          accessibilityLabel={`View ${currentGroup.author_name}'s profile`}
        >
          <Avatar
            person={{
              avatar: currentGroup.author_avatar,
              color: currentGroup.author_color,
              name: currentGroup.author_name,
            }}
            size={36}
            theme={theme}
          />
          <View>
            <Text style={styles.viewerName}>{currentGroup.author_name}</Text>
            <Text style={styles.viewerTime}>{currentStory.time || 'Now'}</Text>
          </View>
        </Pressable>

        <View style={styles.viewerActions}>
          {isOwnStory && (
            <>
              <Pressable
                onPress={() => {
                  onClose?.();
                  onAddStory?.();
                }}
                style={styles.viewerIconBtn}
                accessibilityLabel="Add another story"
              >
                <Ionicons name="add" size={20} color="#ffffff" />
              </Pressable>
              <Pressable
                onPress={() => onDeleteStory?.(currentStory.id)}
                style={styles.viewerIconBtn}
                accessibilityLabel="Delete story"
              >
                <Ionicons name="trash-outline" size={18} color="#ffffff" />
              </Pressable>
            </>
          )}
          <Pressable onPress={onClose} style={styles.viewerIconBtn} accessibilityLabel="Close story">
            <Ionicons name="close" size={22} color="#ffffff" />
          </Pressable>
        </View>
      </View>

      {/* Center Stage + Swipe & Tap Navigation */}
      <Animated.View
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0) setStageWidth(w);
        }}
        style={[
          styles.viewerStage,
          {
            transform: swipeTranslate.getTranslateTransform(),
            opacity: Animated.multiply(
              stageOpacity,
              swipeTranslate.y.interpolate({
                inputRange: [0, 320],
                outputRange: [1, 0.35],
                extrapolate: 'clamp',
              }),
            ),
          },
        ]}
      >
        {currentStory.media_url ? (
          currentStory.media_type === 'video' ? (
            <View pointerEvents="none" style={styles.viewerMedia}>
              <VideoMemePlayer
                uri={resolveMediaUrl(currentStory.media_url, apiUrl)}
                style={styles.viewerMedia}
                autoPlay
                loop
                muted={false}
                nativeControls={false}
                contentFit="contain"
              />
            </View>
          ) : (
            <Image
              source={{ uri: resolveMediaUrl(currentStory.media_url, apiUrl) }}
              style={styles.viewerMedia}
              resizeMode="contain"
            />
          )
        ) : (
          <View style={styles.textStoryWrap}>
            <Text style={styles.textStoryBody}>{currentStory.caption}</Text>
          </View>
        )}

        <View style={styles.tapOverlay} pointerEvents="none" />
      </Animated.View>

      {Boolean(currentStory.media_url && currentStory.caption) && (
        <View style={styles.viewerCaptionBox}>
          <Text style={styles.viewerCaption}>{currentStory.caption}</Text>
        </View>
      )}

      {/* Bottom Reply / Owner Footer */}
      {isOwnStory ? (
        <View style={styles.ownFooter}>
          <Pressable
            onPress={openViewersSheet}
            style={({ pressed }) => [styles.viewsPill, { opacity: pressed ? 0.75 : 1 }]}
            accessibilityLabel="View story viewers"
          >
            <Ionicons name="eye-outline" size={15} color="#ffffff" />
            <Text style={styles.viewsText}>{`${currentStory.views_count || 0} views`}</Text>
            <Ionicons name="chevron-up" size={14} color="rgba(255,255,255,0.8)" />
          </Pressable>
        </View>
      ) : (
        <View style={styles.replyFooter}>
          <View style={styles.quickReactionsRow}>
            {QUICK_STORY_REACTIONS.map((emoji) => (
              <Pressable
                key={emoji}
                onPress={() => submitReply(emoji)}
                style={styles.quickReactBtn}
              >
                <Text style={{ fontSize: 18 }}>{emoji}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.replyInputRow}>
            <TextInput
              value={replyText}
              onChangeText={setReplyText}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              placeholder={`Reply to ${currentGroup.author_name.split(' ')[0]}...`}
              placeholderTextColor="rgba(255,255,255,0.65)"
              style={styles.replyInput}
              returnKeyType="send"
              onSubmitEditing={() => submitReply()}
            />
            <Pressable
              onPress={() => submitReply()}
              disabled={!replyText.trim()}
              style={[
                styles.replySendBtn,
                { opacity: replyText.trim() ? 1 : 0.45 },
              ]}
              accessibilityLabel="Send story reply"
            >
              <Ionicons name="send" size={16} color="#ffffff" />
            </Pressable>
          </View>
        </View>
      )}
      {/* Instagram-style Story Viewers Sheet */}
      {viewersSheetOpen && (
        <View style={styles.viewersOverlay}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: 'rgba(0, 0, 0, 0.55)', opacity: viewersBackdrop },
            ]}
          >
            <Pressable style={StyleSheet.absoluteFill} onPress={closeViewersSheet} />
          </Animated.View>
          <Animated.View
            style={[
              styles.viewersSheet,
              {
                backgroundColor: theme.surface,
                borderColor: theme.line,
                transform: [{ translateY: viewersSlideY }],
              },
            ]}
          >
            <View {...viewersPanResponder.panHandlers}>
              <View style={styles.viewersHandle} />
              <View style={styles.viewersHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="eye-outline" size={18} color={theme.muted} />
                  <Text style={[styles.viewersTitle, { color: theme.ink }]}>
                    {`Viewers (${currentStory.views_count || 0})`}
                  </Text>
                </View>
                <Pressable onPress={closeViewersSheet} hitSlop={8}>
                  <Ionicons name="close" size={20} color={theme.muted} />
                </Pressable>
              </View>
            </View>
            <ScrollView
              style={{ maxHeight: 360 }}
              contentContainerStyle={{ padding: 16, gap: 12 }}
              showsVerticalScrollIndicator={false}
            >
              {Array.isArray(currentStory.viewers) && currentStory.viewers.length > 0 ? (
                currentStory.viewers.map((v, idx) => (
                  <View key={v.id || idx} style={styles.viewerRow}>
                    <Avatar
                      person={v}
                      size={40}
                      theme={theme}
                      apiUrl={apiUrl}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.viewerRowName, { color: theme.ink }]} numberOfLines={1}>
                        {v.name || 'User'}
                      </Text>
                      {Boolean(v.handle) && (
                        <Text style={[styles.viewerRowHandle, { color: theme.muted }]} numberOfLines={1}>
                          {v.handle}
                        </Text>
                      )}
                    </View>
                    {Boolean(v.viewed_at) && (
                      <Text style={[styles.viewerRowTime, { color: theme.muted }]}>{v.viewed_at}</Text>
                    )}
                  </View>
                ))
              ) : (
                <View style={{ paddingVertical: 40, alignItems: 'center', gap: 8 }}>
                  <Ionicons name="eye-off-outline" size={30} color={theme.muted} />
                  <Text style={{ color: theme.ink, fontSize: 14, fontFamily: FONTS.bold }}>
                    No views yet
                  </Text>
                  <Text style={{ color: theme.muted, fontSize: 12.5, textAlign: 'center' }}>
                    People who view your story will appear here.
                  </Text>
                </View>
              )}
            </ScrollView>
          </Animated.View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

export function StoryViewerModal({
  visible,
  groups,
  initialGroupIndex,
  apiUrl,
  currentUserId,
  theme,
  onClose,
  onMarkViewed,
  onReplyToStory,
  onAddStory,
  onDeleteStory,
  onOpenUserProfile,
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {visible && (
        <StoryViewerBody
          groups={groups}
          initialGroupIndex={initialGroupIndex}
          apiUrl={apiUrl}
          currentUserId={currentUserId}
          theme={theme}
          onClose={onClose}
          onMarkViewed={onMarkViewed}
          onReplyToStory={onReplyToStory}
          onAddStory={onAddStory}
          onDeleteStory={onDeleteStory}
          onOpenUserProfile={onOpenUserProfile}
        />
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  composerCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    maxHeight: '90%',
  },
  composerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  composerTitle: {
    fontSize: 16,
    fontFamily: FONTS.displayBold,
  },
  shareBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  composerBody: {
    padding: 16,
    gap: 14,
  },
  previewStage: {
    height: 240,
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    position: 'relative',
  },
  previewMedia: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  previewStatusText: {
    color: '#ffffff',
    fontSize: 20,
    lineHeight: 28,
    textAlign: 'center',
    fontFamily: FONTS.displayBold,
  },
  clearMediaBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  swatchList: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  swatchDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaPickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
  },
  captionInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
    minHeight: 54,
    fontSize: 14,
    fontFamily: FONTS.regular,
    textAlignVertical: 'top',
  },
  templateStrip: {
    gap: 8,
  },
  templateThumb: {
    width: 58,
    height: 58,
    borderRadius: 12,
    borderWidth: 1.5,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  templateImg: {
    width: '100%',
    height: '100%',
  },
  videoThumbBox: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerContainer: {
    flex: 1,
    paddingTop: Platform.OS === 'ios' ? 52 : 34,
    paddingBottom: 22,
  },
  progressRow: {
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 14,
  },
  progressTrack: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#ffffff',
  },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
  },
  viewerAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  viewerName: {
    color: '#ffffff',
    fontSize: 14,
    fontFamily: FONTS.displayBold,
  },
  viewerTime: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 11.5,
    fontFamily: FONTS.medium,
  },
  viewerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  viewerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerStage: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  viewerMedia: {
    width: '100%',
    height: '100%',
  },
  textStoryWrap: {
    paddingHorizontal: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textStoryBody: {
    color: '#ffffff',
    fontSize: 26,
    lineHeight: 35,
    textAlign: 'center',
    fontFamily: FONTS.displayExtrabold,
  },
  tapOverlay: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
  },
  tapLeft: {
    flex: 0.35,
    height: '100%',
  },
  tapRight: {
    flex: 0.65,
    height: '100%',
  },
  viewerCaptionBox: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    backgroundColor: 'rgba(0,0,0,0.34)',
  },
  viewerCaption: {
    color: '#ffffff',
    fontSize: 14,
    textAlign: 'center',
    fontFamily: FONTS.medium,
  },
  ownFooter: {
    paddingHorizontal: 16,
    paddingTop: 10,
    alignItems: 'center',
  },
  viewsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  viewsText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontFamily: FONTS.bold,
  },
  viewersOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 40,
    justifyContent: 'flex-end',
  },
  viewersSheet: {
    backgroundColor: '#16181d',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingBottom: 24,
  },
  viewersHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    marginTop: 10,
    marginBottom: 6,
  },
  viewersHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.12)',
  },
  viewersTitle: {
    color: '#ffffff',
    fontSize: 15.5,
    fontFamily: FONTS.bold,
  },
  viewerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  viewerRowName: {
    color: '#ffffff',
    fontSize: 14,
    fontFamily: FONTS.bold,
  },
  viewerRowHandle: {
    color: '#9ca3af',
    fontSize: 12,
  },
  viewerRowTime: {
    color: '#9ca3af',
    fontSize: 11.5,
  },
  replyFooter: {
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 8,
  },
  quickReactionsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  quickReactBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: 'rgba(255, 122, 26, 0.44)',
    backgroundColor: 'rgba(255, 122, 26, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  replyInput: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(0,0,0,0.28)',
    paddingHorizontal: 15,
    color: '#ffffff',
    fontSize: 13.5,
    fontFamily: FONTS.regular,
  },
  replySendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
