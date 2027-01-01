import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Image,
  KeyboardAvoidingView,
  Linking,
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
import { Camera, CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { VideoMemePlayer } from './VideoMemePlayer';
import { FONTS } from '../theme/fonts';
import { uploadMediaFile } from '../api/mediaUpload';
import { STORY_SWATCHES, isVideoMedia, resolveMediaUrl } from '../data/seedData';

const STORY_FILTERS = [
  { key: 'normal', label: 'Normal', tint: 'transparent' },
  { key: 'clarendon', label: 'Clarendon', tint: 'rgba(56, 189, 248, 0.16)' },
  { key: 'juno', label: 'Juno', tint: 'rgba(251, 146, 60, 0.16)' },
  { key: 'lark', label: 'Lark', tint: 'rgba(241, 245, 249, 0.18)' },
  { key: 'warm', label: 'Warm', tint: 'rgba(249, 115, 22, 0.22)' },
  { key: 'golden', label: 'Golden', tint: 'rgba(250, 204, 21, 0.22)' },
  { key: 'cool', label: 'Cool', tint: 'rgba(59, 130, 246, 0.22)' },
  { key: 'fade', label: 'Fade', tint: 'rgba(255, 255, 255, 0.22)' },
  { key: 'moody', label: 'Moody', tint: 'rgba(30, 41, 59, 0.34)' },
  { key: 'mono', label: 'Mono', tint: 'rgba(0, 0, 0, 0.42)' },
];

const TEXT_COLORS = ['#ffffff', '#000000', '#facc15', '#38bdf8', '#fb7185', '#4ade80'];
const TEXT_SIZES = [18, 24, 32];
const TEXT_ALIGNS = ['center', 'left', 'right'];

export function InstagramStoryCreator({
  isActive = true,
  initialMode = 'STORY',
  modeTrigger = 0,
  apiUrl,
  authToken = '',
  theme,
  onClose,
  onCreateStory,
  onCreatePost,
}) {
  const cameraRef = useRef(null);
  const [cameraPerm, requestCameraPerm, getCameraPerm] = useCameraPermissions();
  const [facing, setFacing] = useState('back');
  const [flash, setFlash] = useState('off');
  const [capturing, setCapturing] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [mountError, setMountError] = useState('');
  const [cameraKey, setCameraKey] = useState(0);
  const [camSettled, setCamSettled] = useState(false);
  const [previewStuck, setPreviewStuck] = useState(false);
  const didAutoAskRef = useRef(false);

  // Only two clean modes: 'STORY' or 'POST'
  const [mode, setMode] = useState(initialMode === 'POST' ? 'POST' : 'STORY');

  useEffect(() => {
    if (modeTrigger === 0) return undefined;
    const t = setTimeout(() => {
      setMode(initialMode === 'POST' ? 'POST' : 'STORY');
    }, 0);
    return () => clearTimeout(t);
  }, [initialMode, modeTrigger]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [mediaUrl, setMediaUrl] = useState('');
  const [previewUri, setPreviewUri] = useState('');
  const [mediaType, setMediaType] = useState('text');
  const [caption, setCaption] = useState('');
  const [bgColor, setBgColor] = useState(STORY_SWATCHES[0]);
  const [selectedFilter, setSelectedFilter] = useState('normal');
  const [showFilters, setShowFilters] = useState(false);
  const [showTextOverlay, setShowTextOverlay] = useState(false);
  const [textColorIdx, setTextColorIdx] = useState(0);
  const [textSizeIdx, setTextSizeIdx] = useState(1);
  const [textAlignIdx, setTextAlignIdx] = useState(0);
  const [textPillMode, setTextPillMode] = useState(1); // 0=none, 1=dark, 2=solid
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lastAsset, setLastAsset] = useState(null);

  // Draggable text overlay inside editor
  const [textPos] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const textPanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, g) =>
          Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4,
        onPanResponderGrant: () => {
          textPos.extractOffset();
        },
        onPanResponderMove: Animated.event(
          [null, { dx: textPos.x, dy: textPos.y }],
          { useNativeDriver: false }
        ),
        onPanResponderRelease: () => {
          textPos.flattenOffset();
        },
      }),
    [textPos]
  );

  useEffect(() => {
    if (isActive && cameraPerm && !cameraPerm.granted && cameraPerm.canAskAgain && !didAutoAskRef.current) {
      didAutoAskRef.current = true;
      requestCameraPerm().catch(() => {});
    }
  }, [isActive, cameraPerm, requestCameraPerm]);

  // Re-check camera permission when returning from system Settings
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && isActive) {
        getCameraPerm?.().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [isActive, getCameraPerm]);

  const shouldMountCamera = Boolean(isActive && !editorOpen && cameraPerm?.granted);

  // Wait for horizontal pager animation to finish before mounting CameraX on Android
  useEffect(() => {
    if (!shouldMountCamera) {
      const resetTimer = setTimeout(() => {
        setCamSettled(false);
        setCameraReady(false);
        setPreviewStuck(false);
      }, 0);
      return () => clearTimeout(resetTimer);
    }
    const timer = setTimeout(() => {
      setCamSettled(true);
    }, 220);
    return () => clearTimeout(timer);
  }, [shouldMountCamera, cameraKey]);

  // Workaround for expo-camera 58 on Android: default props (facing="back", mode="picture")
  // leave native shouldCreateCamera=false on first mount, so CameraX never binds unless
  // resumePreview() is called once after the view mounts (and NOT inside onCameraReady).
  useEffect(() => {
    if (!shouldMountCamera || !camSettled || mountError) {
      return undefined;
    }
    const startTimer = setTimeout(() => {
      cameraRef.current?.resumePreview?.().catch?.(() => {});
    }, 80);
    return () => clearTimeout(startTimer);
  }, [shouldMountCamera, camSettled, mountError, facing, cameraKey]);

  // Surface a helpful fallback if Android CameraX never signals onCameraReady
  useEffect(() => {
    if (!shouldMountCamera || !camSettled || cameraReady || mountError) {
      return undefined;
    }
    const watchdog = setTimeout(() => {
      setPreviewStuck(true);
    }, 3500);
    return () => clearTimeout(watchdog);
  }, [shouldMountCamera, camSettled, cameraReady, mountError, facing, cameraKey]);

  const handleToggleFacing = () => {
    setCameraReady(false);
    setPreviewStuck(false);
    setMountError('');
    setFacing((f) => (f === 'back' ? 'front' : 'back'));
  };

  const handleRetryCamera = () => {
    setMountError('');
    setError('');
    setCameraReady(false);
    setPreviewStuck(false);
    setCamSettled(false);
    setCameraKey((k) => k + 1);
  };

  const uploadAsset = useCallback(
    async (asset) => {
      const isVid =
        asset.type === 'video' ||
        asset.mediaType === 'video' ||
        String(asset.mimeType || '').toLowerCase().startsWith('video/') ||
        isVideoMedia(asset.uri) ||
        isVideoMedia(asset.fileName || '');
      setLastAsset(asset);
      setUploading(true);
      setUploadProgress(0);
      setError('');
      setPreviewUri(asset.uri);
      setMediaUrl('');
      setMediaType(isVid ? 'video' : 'image');
      setSelectedFilter('normal');
      setShowFilters(false);
      setShowTextOverlay(false);
      setCaption('');
      textPos.setValue({ x: 0, y: 0 });
      setEditorOpen(true);

      try {
        const uploaded = await uploadMediaFile({
          apiUrl,
          authToken,
          asset,
          prefix: isVid ? 'story_video' : 'story_image',
          forceVideo: isVid,
          onProgress: (ratio) => setUploadProgress(Math.round(ratio * 100)),
        });
        setMediaUrl(uploaded.url);
        setPreviewUri(asset.uri);
        setMediaType(uploaded.media_type || (isVid ? 'video' : 'image'));
        setUploadProgress(100);
        setUploading(false);
        return;
      } catch (uploadErr) {
        if (isVid) {
          setUploading(false);
          setMediaUrl('');
          setError(uploadErr?.message || 'Video upload failed. Check your connection.');
          return;
        }
        setUploading(false);
        const dataUrl = asset.base64
          ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
          : asset.uri;
        setMediaUrl(dataUrl);
      }
    },
    [apiUrl, authToken, textPos]
  );

  const handleOpenSystemCamera = useCallback(async () => {
    setError('');
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setError(
          perm.canAskAgain
            ? 'Camera permission is required.'
            : 'Camera permission blocked. Enable it in Settings.'
        );
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images', 'videos'],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]) return;
      await uploadAsset(result.assets[0]);
    } catch (e) {
      setError(e?.message || 'Could not open system camera.');
    }
  }, [uploadAsset]);

  const handleCapture = async () => {
    if (capturing) return;
    if (!cameraPerm?.granted) {
      if (cameraPerm?.canAskAgain === false) {
        Linking.openSettings().catch(() => {});
      } else {
        requestCameraPerm().catch(() => {});
      }
      return;
    }
    if (mountError) {
      await handleOpenSystemCamera();
      return;
    }
    if (!cameraRef.current || !cameraReady) {
      setError('Camera is still starting — try again in a second.');
      return;
    }
    setCapturing(true);
    setError('');
    try {
      const isAvailable = await Camera.isAvailableAsync?.();
      if (isAvailable === false) {
        setCapturing(false);
        await handleOpenSystemCamera();
        return;
      }
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.8,
        base64: true,
      });
      if (photo?.uri) {
        await uploadAsset({
          uri: photo.uri,
          base64: photo.base64,
          type: 'image',
          mimeType: 'image/jpeg',
          fileName: `capture_${Date.now()}.jpg`,
        });
      }
    } catch {
      setError('Could not capture photo — opening system camera...');
      setCapturing(false);
      await handleOpenSystemCamera();
      return;
    } finally {
      setCapturing(false);
    }
  };

  const handleOpenSystemGallery = useCallback(async () => {
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]) return;
      await uploadAsset(result.assets[0]);
    } catch {
      setError('Could not open gallery.');
    }
  }, [uploadAsset]);

  const openTextStory = () => {
    setMode('STORY');
    setLastAsset(null);
    setError('');
    setMediaUrl('');
    setPreviewUri('');
    setMediaType('text');
    setShowTextOverlay(true);
    setShowFilters(false);
    setCaption('');
    textPos.setValue({ x: 0, y: 0 });
    setEditorOpen(true);
  };

  const cameraSwipeUpResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_evt, g) =>
          g.dy < -18 && Math.abs(g.dy) > Math.abs(g.dx) * 1.25,
        onMoveShouldSetPanResponder: (_evt, g) =>
          g.dy < -18 && Math.abs(g.dy) > Math.abs(g.dx) * 1.25,
        onPanResponderRelease: (_evt, g) => {
          if (g.dy < -42) {
            handleOpenSystemGallery();
          }
        },
      }),
    [handleOpenSystemGallery]
  );

  const hasMedia = Boolean(previewUri || mediaUrl);
  const isLocalMediaUrl =
    String(mediaUrl).startsWith('file:') || String(mediaUrl).startsWith('content:');
  const canSubmit =
    mode === 'POST'
      ? Boolean(mediaUrl) && !uploading && !submitting && !isLocalMediaUrl
      : (hasMedia
          ? Boolean(mediaUrl) && !isLocalMediaUrl
          : Boolean(caption.trim())) &&
        !uploading &&
        !submitting;

  const handlePublish = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');

    let ok = false;
    if (mode === 'POST' && onCreatePost) {
      ok = await onCreatePost({
        memeUrl: mediaUrl,
        mediaType: mediaType === 'video' ? 'video' : 'image',
        caption: caption.trim() || 'Shared from OnChatt',
        category: mediaType === 'video' ? 'Video' : 'Image',
      });
    } else {
      ok = await onCreateStory?.({
        caption: caption.trim(),
        mediaUrl: mediaUrl || null,
        mediaType: mediaUrl ? mediaType : 'text',
        bgColor,
      });
    }

    setSubmitting(false);
    if (ok) {
      setEditorOpen(false);
      setCaption('');
      setMediaUrl('');
      setPreviewUri('');
      setMediaType('text');
      setSelectedFilter('normal');
      setShowFilters(false);
      setShowTextOverlay(false);
      textPos.setValue({ x: 0, y: 0 });
      onClose?.();
    } else {
      setError(mode === 'POST' ? 'Could not share post.' : 'Could not share story.');
    }
  };

  const activeFilterObj =
    STORY_FILTERS.find((f) => f.key === selectedFilter) || STORY_FILTERS[0];

  return (
    <View style={styles.root} {...cameraSwipeUpResponder.panHandlers}>
      {/* FULL-SCREEN LIVE CAMERA */}
      <View style={styles.cameraStage}>
        {!cameraPerm ? (
          <View style={styles.permCenter}>
            <ActivityIndicator size="large" color="#ffffff" />
          </View>
        ) : cameraPerm.granted ? (
          mountError ? (
            <View style={styles.permCenter}>
              <Ionicons name="camera-outline" size={44} color="rgba(255,255,255,0.75)" />
              <Text style={styles.permTitle}>Inline camera preview unavailable</Text>
              <Text style={styles.permSub}>{mountError}</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                <Pressable
                  onPress={handleRetryCamera}
                  style={[styles.permBtn, { backgroundColor: 'rgba(255,255,255,0.18)' }]}
                >
                  <Text style={styles.permBtnText}>Retry</Text>
                </Pressable>
                <Pressable
                  onPress={handleOpenSystemCamera}
                  style={[styles.permBtn, { backgroundColor: theme.accent }]}
                >
                  <Text style={styles.permBtnText}>Open Camera</Text>
                </Pressable>
              </View>
            </View>
          ) : shouldMountCamera && camSettled ? (
            <View style={styles.cameraSurfaceWrap}>
              <CameraView
                key={`cam-${cameraKey}-${facing}`}
                ref={cameraRef}
                mode="picture"
                collapsable={false}
                style={styles.cameraView}
                facing={facing}
                flash={flash}
                onCameraReady={() => {
                  setCameraReady(true);
                  setPreviewStuck(false);
                  setMountError('');
                  setError('');
                }}
                onMountError={(e) => {
                  setCameraReady(false);
                  setPreviewStuck(false);
                  setMountError(e?.message || 'Camera failed to start.');
                }}
              />
              {previewStuck && !cameraReady && (
                <View style={[StyleSheet.absoluteFillObject, styles.permCenter, { backgroundColor: 'rgba(0,0,0,0.72)' }]}>
                  <Ionicons name="camera-outline" size={40} color="rgba(255,255,255,0.82)" />
                  <Text style={styles.permTitle}>Camera preview did not start</Text>
                  <Text style={styles.permSub}>
                    Try restarting the preview or use the system camera.
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                    <Pressable
                      onPress={handleRetryCamera}
                      style={[styles.permBtn, { backgroundColor: 'rgba(255,255,255,0.18)' }]}
                    >
                      <Text style={styles.permBtnText}>Retry</Text>
                    </Pressable>
                    <Pressable
                      onPress={handleOpenSystemCamera}
                      style={[styles.permBtn, { backgroundColor: theme.accent }]}
                    >
                      <Text style={styles.permBtnText}>Open Camera</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          ) : (
            <View style={styles.permCenter}>
              <ActivityIndicator size="small" color="rgba(255,255,255,0.65)" />
            </View>
          )
        ) : (
          <View style={styles.permCenter}>
            <Ionicons name="camera-outline" size={44} color="rgba(255,255,255,0.75)" />
            <Text style={styles.permTitle}>
              {cameraPerm.canAskAgain
                ? 'Enable camera to capture'
                : 'Camera permission is turned off'}
            </Text>
            <Pressable
              onPress={() => {
                if (cameraPerm.canAskAgain) {
                  requestCameraPerm().catch(() => {});
                } else {
                  Linking.openSettings().catch(() => {});
                }
              }}
              style={[styles.permBtn, { backgroundColor: theme.accent }]}
            >
              <Text style={styles.permBtnText}>
                {cameraPerm.canAskAgain ? 'Allow Camera' : 'Open Settings'}
              </Text>
            </Pressable>
            <Pressable
              onPress={handleOpenSystemCamera}
              style={[styles.permBtn, { backgroundColor: 'rgba(255,255,255,0.16)' }]}
            >
              <Text style={styles.permBtnText}>Use System Camera</Text>
            </Pressable>
          </View>
        )}

        {Boolean(error) && !editorOpen && (
          <View style={styles.cameraErrorToast}>
            <Text style={styles.errorToastText}>{error}</Text>
          </View>
        )}

        {/* Top Bar: Close · Flash · Aa Text */}
        <View style={styles.topBar}>
          <Pressable onPress={onClose} style={styles.iconCircle} accessibilityLabel="Close">
            <Ionicons name="close" size={24} color="#ffffff" />
          </Pressable>

          <Pressable
            onPress={() => setFlash((f) => (f === 'off' ? 'on' : 'off'))}
            style={styles.iconCircle}
            accessibilityLabel="Toggle flash"
          >
            <Ionicons
              name={flash === 'on' ? 'flash' : 'flash-off'}
              size={20}
              color={flash === 'on' ? '#facc15' : '#ffffff'}
            />
          </Pressable>

          <Pressable
            onPress={openTextStory}
            style={styles.iconCircle}
            accessibilityLabel="Create text story"
          >
            <Text style={styles.aaLabel}>Aa</Text>
          </Pressable>
        </View>

        {/* Bottom Camera Controls */}
        <View style={styles.bottomDock}>
          <View style={styles.shutterRow}>
            <Pressable
              onPress={handleOpenSystemGallery}
              style={styles.galleryBtn}
              accessibilityLabel="Open gallery"
            >
              <Ionicons name="images-outline" size={22} color="#ffffff" />
            </Pressable>

            {capturing || uploading ? (
              <ActivityIndicator size="large" color="#ffffff" />
            ) : (
              <Pressable
                onPress={cameraPerm?.granted ? handleCapture : requestCameraPerm}
                style={styles.shutterOuter}
                accessibilityLabel="Take photo"
              >
                <View style={styles.shutterInner} />
              </Pressable>
            )}

            <Pressable
              onPress={handleToggleFacing}
              style={styles.iconCircle}
              accessibilityLabel="Flip camera"
            >
              <Ionicons name="camera-reverse-outline" size={23} color="#ffffff" />
            </Pressable>
          </View>

          {/* Clean Mode Switcher: ONLY POST & STORY */}
          <View style={styles.modeRow}>
            <Pressable onPress={() => setMode('POST')} style={styles.modeTap}>
              <Text
                style={[
                  styles.modeLabel,
                  mode === 'POST' && styles.modeLabelActive,
                ]}
              >
                POST
              </Text>
            </Pressable>
            <Pressable onPress={() => setMode('STORY')} style={styles.modeTap}>
              <Text
                style={[
                  styles.modeLabel,
                  mode === 'STORY' && styles.modeLabelActive,
                ]}
              >
                STORY
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* FULL-SCREEN INSTAGRAM-STYLE EDITOR */}
      <Modal
        visible={editorOpen}
        animationType="slide"
        onRequestClose={() => setEditorOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.editorRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          {/* Full-bleed Canvas */}
          <View
            style={[
              styles.editorCanvas,
              { backgroundColor: hasMedia ? '#000000' : bgColor },
            ]}
          >
            {hasMedia ? (
              mediaType === 'video' ? (
                <VideoMemePlayer
                  uri={previewUri || resolveMediaUrl(mediaUrl, apiUrl)}
                  style={styles.fullMedia}
                  autoPlay
                  loop
                  muted={false}
                  nativeControls={false}
                  contentFit="cover"
                />
              ) : (
                <Image
                  source={{ uri: previewUri || resolveMediaUrl(mediaUrl, apiUrl) }}
                  style={styles.fullMedia}
                  resizeMode="cover"
                />
              )
            ) : null}

            {/* Color filter tint */}
            {activeFilterObj.tint !== 'transparent' && (
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFillObject,
                  { backgroundColor: activeFilterObj.tint },
                ]}
              />
            )}

            {/* Floating Top-Left Back Button */}
            <View style={styles.editorTopLeft}>
              <Pressable
                onPress={() => setEditorOpen(false)}
                style={styles.editorToolCircle}
                accessibilityLabel="Back"
              >
                <Ionicons name="arrow-back" size={22} color="#ffffff" />
              </Pressable>
            </View>

            {/* Floating Right Vertical Toolbar (Instagram-style) */}
            <View style={styles.editorRightTools}>
              <Pressable
                onPress={() => setShowTextOverlay((v) => !v)}
                style={[
                  styles.editorToolCircle,
                  showTextOverlay && { backgroundColor: theme.accent },
                ]}
                accessibilityLabel="Add text"
              >
                <Text style={styles.aaLabel}>Aa</Text>
              </Pressable>
              <Pressable
                onPress={() => setShowFilters((v) => !v)}
                style={[
                  styles.editorToolCircle,
                  showFilters && { backgroundColor: theme.accent },
                ]}
                accessibilityLabel="Filters"
              >
                <Ionicons name="color-wand-outline" size={20} color="#ffffff" />
              </Pressable>
              {showTextOverlay && (
                <>
                  <Pressable
                    onPress={() => setTextColorIdx((i) => (i + 1) % TEXT_COLORS.length)}
                    style={styles.editorToolCircle}
                    accessibilityLabel="Text color"
                  >
                    <View
                      style={{
                        width: 16,
                        height: 16,
                        borderRadius: 8,
                        backgroundColor: TEXT_COLORS[textColorIdx],
                        borderWidth: 1.5,
                        borderColor: '#ffffff',
                      }}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => setTextSizeIdx((i) => (i + 1) % TEXT_SIZES.length)}
                    style={styles.editorToolCircle}
                    accessibilityLabel="Text size"
                  >
                    <Text style={styles.sizeLabel}>
                      {textSizeIdx === 0 ? 'S' : textSizeIdx === 1 ? 'M' : 'L'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setTextAlignIdx((i) => (i + 1) % TEXT_ALIGNS.length)}
                    style={styles.editorToolCircle}
                    accessibilityLabel="Text alignment"
                  >
                    <Ionicons name="reorder-three-outline" size={20} color="#ffffff" />
                  </Pressable>
                  <Pressable
                    onPress={() => setTextPillMode((m) => (m + 1) % 3)}
                    style={[
                      styles.editorToolCircle,
                      textPillMode > 0 && { backgroundColor: theme.accent },
                    ]}
                    accessibilityLabel="Text pill style"
                  >
                    <Ionicons name="text-outline" size={18} color="#ffffff" />
                  </Pressable>
                </>
              )}
            </View>

            {/* Draggable Text Overlay (only when Aa tapped OR text-only story) */}
            {(!hasMedia || showTextOverlay) && (
              <Animated.View
                {...textPanResponder.panHandlers}
                style={[
                  styles.draggableTextWrap,
                  { transform: textPos.getTranslateTransform() },
                ]}
              >
                <TextInput
                  value={caption}
                  onChangeText={setCaption}
                  placeholder={hasMedia ? 'Type text...' : 'Start typing...'}
                  placeholderTextColor={
                    TEXT_COLORS[textColorIdx] === '#000000'
                      ? 'rgba(0,0,0,0.45)'
                      : 'rgba(255,255,255,0.72)'
                  }
                  maxLength={200}
                  multiline
                  style={[
                    styles.draggableInput,
                    {
                      color: TEXT_COLORS[textColorIdx],
                      fontSize: hasMedia
                        ? TEXT_SIZES[textSizeIdx]
                        : TEXT_SIZES[textSizeIdx] + 6,
                      textAlign: TEXT_ALIGNS[textAlignIdx],
                      backgroundColor:
                        textPillMode === 0
                          ? 'transparent'
                          : textPillMode === 1
                            ? 'rgba(0,0,0,0.48)'
                            : theme.accent,
                    },
                  ]}
                />
              </Animated.View>
            )}

            {/* Filter Strip (shown when wand icon tapped) */}
            {showFilters && (
              <View style={styles.filterStripWrap}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingHorizontal: 14 }}
                >
                  {STORY_FILTERS.map((f) => {
                    const active = selectedFilter === f.key;
                    return (
                      <Pressable
                        key={f.key}
                        onPress={() => setSelectedFilter(f.key)}
                        style={[
                          styles.filterChip,
                          active && { backgroundColor: theme.accent },
                        ]}
                      >
                        <Text style={styles.filterChipText}>{f.label}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Color Swatches (text-only stories) */}
            {!hasMedia && (
              <View style={styles.swatchBar}>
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
                    {bgColor === swatch && (
                      <Ionicons name="checkmark" size={12} color="#ffffff" />
                    )}
                  </Pressable>
                ))}
              </View>
            )}

            {/* Subtle Bottom-Left Caption Shortcut (matching Image 3) */}
            {hasMedia && !showTextOverlay && (
              <Pressable
                onPress={() => setShowTextOverlay(true)}
                style={styles.captionHintBtn}
              >
                <Text style={styles.captionHintText}>
                  {caption.trim() || 'Add a caption...'}
                </Text>
              </Pressable>
            )}

            {uploading && (
              <View style={styles.errorToast}>
                <ActivityIndicator size="small" color="#ffffff" />
                <Text style={[styles.errorToastText, { marginLeft: 8 }]}>
                  {mediaType === 'video'
                    ? uploadProgress > 0 && uploadProgress < 100
                      ? `Uploading video... ${uploadProgress}%`
                      : 'Uploading video...'
                    : 'Uploading...'}
                </Text>
              </View>
            )}

            {Boolean(error) && !uploading && (
              <View style={styles.errorToast}>
                <Text style={styles.errorToastText}>{error}</Text>
                {lastAsset && hasMedia && (
                  <Pressable
                    onPress={() => uploadAsset(lastAsset)}
                    style={{
                      marginLeft: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 999,
                      backgroundColor: 'rgba(255,255,255,0.22)',
                    }}
                  >
                    <Text style={[styles.errorToastText, { fontFamily: FONTS.bold }]}>
                      Retry
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>

          {/* Bottom Publish Bar (Instagram-style pill + blue arrow) */}
          <View style={styles.publishBar}>
            <Pressable
              onPress={() => setMode((m) => (m === 'STORY' ? 'POST' : 'STORY'))}
              style={styles.destPill}
            >
              <Ionicons
                name={mode === 'POST' ? 'grid-outline' : 'add-circle-outline'}
                size={18}
                color="#ffffff"
              />
              <Text style={styles.destPillText}>
                {mode === 'POST' ? 'Share as Post' : 'Your story'}
              </Text>
            </Pressable>

            <Pressable
              disabled={!canSubmit}
              onPress={handlePublish}
              style={[
                styles.sendCircle,
                {
                  backgroundColor: canSubmit ? theme.accent : 'rgba(255,255,255,0.2)',
                },
              ]}
              accessibilityLabel={mode === 'POST' ? 'Publish post' : 'Publish story'}
            >
              {submitting || uploading ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Ionicons name="chevron-forward" size={24} color="#ffffff" />
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  cameraStage: {
    flex: 1,
    position: 'relative',
    backgroundColor: 'transparent',
  },
  cameraSurfaceWrap: {
    flex: 1,
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  },
  cameraView: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  permCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 24,
    paddingBottom: 110,
  },
  permTitle: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 15,
    fontFamily: FONTS.semibold,
    textAlign: 'center',
  },
  permSub: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 12.5,
    fontFamily: FONTS.regular,
    textAlign: 'center',
  },
  cameraErrorToast: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 64 : 60,
    alignSelf: 'center',
    backgroundColor: 'rgba(220,38,38,0.88)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    maxWidth: '88%',
  },
  permBtn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 999,
  },
  permBtnText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontFamily: FONTS.bold,
  },
  topBar: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 14 : 12,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aaLabel: {
    color: '#ffffff',
    fontSize: 16,
    fontFamily: FONTS.displayBold,
  },
  sizeLabel: {
    color: '#ffffff',
    fontSize: 14,
    fontFamily: FONTS.bold,
  },
  bottomDock: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 24 : 16,
    left: 0,
    right: 0,
    gap: 16,
    paddingHorizontal: 22,
  },
  shutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  galleryBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.85)',
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 3.5,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#ffffff',
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
  modeTap: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  modeLabel: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 13.5,
    fontFamily: FONTS.bold,
    letterSpacing: 1.4,
  },
  modeLabelActive: {
    color: '#ffffff',
  },
  editorRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  editorCanvas: {
    flex: 1,
    position: 'relative',
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullMedia: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  editorTopLeft: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 50 : 34,
    left: 14,
  },
  editorRightTools: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 50 : 34,
    right: 14,
    gap: 10,
    alignItems: 'center',
  },
  editorToolCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  draggableTextWrap: {
    maxWidth: '88%',
  },
  draggableInput: {
    fontFamily: FONTS.displayBold,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 14,
  },
  filterStripWrap: {
    position: 'absolute',
    bottom: 56,
    left: 0,
    right: 0,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  filterChipText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontFamily: FONTS.bold,
  },
  swatchBar: {
    position: 'absolute',
    bottom: 20,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  swatchDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captionHintBtn: {
    position: 'absolute',
    left: 16,
    bottom: 18,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  captionHintText: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 14.5,
    fontFamily: FONTS.medium,
  },
  errorToast: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 98 : 82,
    backgroundColor: 'rgba(220,38,38,0.88)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  errorToastText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: FONTS.semibold,
  },
  publishBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 28 : 16,
    backgroundColor: '#000000',
  },
  destPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#1f2128',
  },
  destPillText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontFamily: FONTS.bold,
  },
  sendCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
