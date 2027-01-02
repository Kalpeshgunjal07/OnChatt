import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { FONTS } from '../theme/fonts';
import { resolveMediaUrl } from '../data/seedData';
import {
  WALLPAPER_MAX_DIM,
  WALLPAPER_MAX_OPACITY,
  WALLPAPER_MAX_SCALE,
  WALLPAPER_MIN_DIM,
  WALLPAPER_MIN_OPACITY,
  WALLPAPER_MIN_SCALE,
  clamp,
  clampWallpaperPan,
  getWallpaperTransform,
} from '../utils/wallpaper';

function getTouchDistance(touches) {
  if (!touches || touches.length < 2) return 0;
  const dx = touches[0].pageX - touches[1].pageX;
  const dy = touches[0].pageY - touches[1].pageY;
  return Math.sqrt(dx * dx + dy * dy);
}

function ValueSlider({
  label,
  valueLabel,
  value,
  min,
  max,
  step = 0.01,
  theme,
  onChange,
  showSteppers = false,
  stepperDelta = 0.15,
}) {
  const trackWidthRef = useRef(0);
  const trackPageXRef = useRef(0);
  const trackRef = useRef(null);
  const [panHandlers, setPanHandlers] = useState({});
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const updateFromPageX = (pageX) => {
    const w = trackWidthRef.current;
    if (w <= 0) return;
    const ratio = clamp((pageX - trackPageXRef.current) / w, 0, 1);
    const rawVal = min + ratio * (max - min);
    const snapped = Math.round(rawVal / step) * step;
    onChangeRef.current?.(clamp(Number(snapped.toFixed(3)), min, max));
  };

  useEffect(() => {
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) => {
        const px = evt.nativeEvent.pageX;
        if (trackRef.current && typeof trackRef.current.measureInWindow === 'function') {
          trackRef.current.measureInWindow((x, _y, width) => {
            if (width > 0) {
              trackPageXRef.current = x;
              trackWidthRef.current = width;
            }
            updateFromPageX(px);
          });
        } else {
          updateFromPageX(px);
        }
      },
      onPanResponderMove: (evt) => {
        updateFromPageX(evt.nativeEvent.pageX);
      },
    });
    const t = setTimeout(() => setPanHandlers(responder.panHandlers), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [min, max, step]);

  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;

  return (
    <View style={styles.sliderBlock}>
      <View style={styles.sliderHeader}>
        <Text style={[styles.sliderLabel, { color: theme.ink }]}>{label}</Text>
        <Text style={[styles.sliderValue, { color: theme.accentInk }]}>{valueLabel}</Text>
      </View>
      <View style={styles.sliderRow}>
        {showSteppers && (
          <Pressable
            onPress={() => onChange?.(clamp(Number((value - stepperDelta).toFixed(2)), min, max))}
            style={[styles.stepBtn, { borderColor: theme.line, backgroundColor: theme.surface2 }]}
            hitSlop={6}
            accessibilityLabel={`Decrease ${label}`}
          >
            <Ionicons name="remove" size={14} color={theme.ink} />
          </Pressable>
        )}
        <View
          ref={trackRef}
          onLayout={(e) => {
            trackWidthRef.current = e.nativeEvent.layout.width;
            trackRef.current?.measureInWindow?.((x, _y, width) => {
              if (width > 0) {
                trackPageXRef.current = x;
                trackWidthRef.current = width;
              }
            });
          }}
          style={styles.sliderHitArea}
          {...panHandlers}
        >
          <View style={[styles.sliderTrack, { backgroundColor: theme.lineStrong || theme.line }]}>
            <View
              style={[
                styles.sliderFill,
                {
                  width: `${Math.round(ratio * 1000) / 10}%`,
                  backgroundColor: theme.accent,
                },
              ]}
            />
          </View>
          <View
            pointerEvents="none"
            style={[
              styles.sliderThumb,
              {
                left: `${Math.round(ratio * 1000) / 10}%`,
                backgroundColor: theme.surface,
                borderColor: theme.accent,
              },
            ]}
          />
        </View>
        {showSteppers && (
          <Pressable
            onPress={() => onChange?.(clamp(Number((value + stepperDelta).toFixed(2)), min, max))}
            style={[styles.stepBtn, { borderColor: theme.line, backgroundColor: theme.surface2 }]}
            hitSlop={6}
            accessibilityLabel={`Increase ${label}`}
          >
            <Ionicons name="add" size={14} color={theme.ink} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

function WallpaperPreviewInner({
  theme,
  apiUrl,
  contactName,
  initialSettings,
  presetColor,
  onCancel,
  onApply,
}) {
  const insets = useSafeAreaInsets();
  const [scale, setScale] = useState(
    clamp(initialSettings?.imageScale ?? 1, WALLPAPER_MIN_SCALE, WALLPAPER_MAX_SCALE)
  );
  const [pan, setPan] = useState(() =>
    clampWallpaperPan(
      initialSettings?.imagePanX ?? 0,
      initialSettings?.imagePanY ?? 0,
      initialSettings?.imageScale ?? 1
    )
  );
  const [imageOpacity, setImageOpacity] = useState(
    clamp(initialSettings?.imageOpacity ?? 1, WALLPAPER_MIN_OPACITY, WALLPAPER_MAX_OPACITY)
  );
  const [dimOpacity, setDimOpacity] = useState(
    clamp(initialSettings?.dimOpacity ?? 0.28, WALLPAPER_MIN_DIM, WALLPAPER_MAX_DIM)
  );
  const [applyScope, setApplyScope] = useState('chat');
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [imgLoading, setImgLoading] = useState(Boolean(initialSettings?.imageUri));
  const [imgError, setImgError] = useState(false);
  const [panHandlers, setPanHandlers] = useState({});

  const imageUri = initialSettings?.imageUri || '';
  const resolvedUri = useMemo(
    () => (imageUri ? resolveMediaUrl(imageUri, apiUrl) : ''),
    [imageUri, apiUrl]
  );
  const isDarkSurface = String(theme.canvas || '').toLowerCase() < '#888888';
  const myBubbleBg = initialSettings?.bubbleColor || theme.bubbleMeBg;

  const gestureRef = useRef({
    scale: clamp(initialSettings?.imageScale ?? 1, WALLPAPER_MIN_SCALE, WALLPAPER_MAX_SCALE),
    panX: initialSettings?.imagePanX ?? 0,
    panY: initialSettings?.imagePanY ?? 0,
    stageW: 1,
    stageH: 1,
    startDist: 0,
    startScale: 1,
    startPanX: 0,
    startPanY: 0,
    isPinching: false,
    lastTapMs: 0,
  });

  useEffect(() => {
    gestureRef.current.scale = scale;
    gestureRef.current.panX = pan.panX;
    gestureRef.current.panY = pan.panY;
  }, [scale, pan.panX, pan.panY]);

  useEffect(() => {
    gestureRef.current.stageW = Math.max(1, stageSize.width);
    gestureRef.current.stageH = Math.max(1, stageSize.height);
  }, [stageSize.width, stageSize.height]);

  useEffect(() => {
    if (!resolvedUri) return undefined;
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_evt, gs) =>
        gs.numberActiveTouches >= 2 || Math.abs(gs.dx) > 2 || Math.abs(gs.dy) > 2,
      onPanResponderGrant: (evt) => {
        const g = gestureRef.current;
        const touches = evt.nativeEvent.touches || [];
        if (touches.length >= 2) {
          g.isPinching = true;
          g.startDist = Math.max(1, getTouchDistance(touches));
          g.startScale = g.scale;
          g.startPanX = g.panX;
          g.startPanY = g.panY;
          return;
        }
        g.isPinching = false;
        g.startScale = g.scale;
        g.startPanX = g.panX;
        g.startPanY = g.panY;
      },
      onPanResponderMove: (evt, gs) => {
        const g = gestureRef.current;
        const touches = evt.nativeEvent.touches || [];
        if (touches.length >= 2) {
          const dist = getTouchDistance(touches);
          if (!g.isPinching || g.startDist < 10) {
            g.isPinching = true;
            g.startDist = Math.max(1, dist);
            g.startScale = g.scale;
            g.startPanX = g.panX;
            g.startPanY = g.panY;
            return;
          }
          const nextScale = clamp(
            g.startScale * (dist / g.startDist),
            WALLPAPER_MIN_SCALE,
            WALLPAPER_MAX_SCALE
          );
          const clamped = clampWallpaperPan(g.panX, g.panY, nextScale);
          g.scale = nextScale;
          g.panX = clamped.panX;
          g.panY = clamped.panY;
          setScale(Number(nextScale.toFixed(3)));
          setPan(clamped);
          return;
        }
        if (g.isPinching) {
          // Transitioning from 2 fingers to 1 — keep current state smoothly.
          return;
        }
        if (g.scale > 1.005) {
          const nextPanX = g.startPanX + gs.dx / g.stageW;
          const nextPanY = g.startPanY + gs.dy / g.stageH;
          const clamped = clampWallpaperPan(nextPanX, nextPanY, g.scale);
          g.panX = clamped.panX;
          g.panY = clamped.panY;
          setPan(clamped);
        }
      },
      onPanResponderRelease: (_evt, gs) => {
        const g = gestureRef.current;
        g.isPinching = false;
        // Double-tap to toggle zoom between 1.0x and 1.8x
        if (Math.abs(gs.dx) < 6 && Math.abs(gs.dy) < 6) {
          const now = Date.now();
          if (now - g.lastTapMs < 280) {
            const nextScale = g.scale > 1.15 ? 1 : 1.8;
            const nextPan = nextScale === 1 ? { panX: 0, panY: 0 } : clampWallpaperPan(g.panX, g.panY, nextScale);
            g.scale = nextScale;
            g.panX = nextPan.panX;
            g.panY = nextPan.panY;
            setScale(nextScale);
            setPan(nextPan);
            g.lastTapMs = 0;
          } else {
            g.lastTapMs = now;
          }
        }
      },
    });
    setPanHandlers(responder.panHandlers);
  }, [resolvedUri]);

  const handleScaleChange = (nextVal) => {
    const safeScale = clamp(nextVal, WALLPAPER_MIN_SCALE, WALLPAPER_MAX_SCALE);
    const clampedPan = clampWallpaperPan(pan.panX, pan.panY, safeScale);
    setScale(Number(safeScale.toFixed(3)));
    setPan(clampedPan);
  };

  const handleReset = () => {
    setScale(1);
    setPan({ panX: 0, panY: 0 });
    setImageOpacity(1);
    setDimOpacity(0.28);
  };

  const transform = getWallpaperTransform(
    { imageScale: scale, imagePanX: pan.panX, imagePanY: pan.panY },
    stageSize.width,
    stageSize.height
  );

  const handleSave = () => {
    const dimLevel = dimOpacity < 0.22 ? 'subtle' : dimOpacity < 0.44 ? 'medium' : 'strong';
    onApply?.(
      {
        ...initialSettings,
        imageUri,
        imageScale: Number(scale.toFixed(3)),
        imagePanX: Number(pan.panX.toFixed(4)),
        imagePanY: Number(pan.panY.toFixed(4)),
        imageOpacity: Number(imageOpacity.toFixed(3)),
        dimOpacity: Number(dimOpacity.toFixed(3)),
        dimLevel,
      },
      applyScope
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.canvas }]}>
      {/* Top Preview Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: Math.max(insets.top, 12) + 6,
            backgroundColor: theme.surface,
            borderBottomColor: theme.line,
          },
        ]}
      >
        <Pressable
          onPress={onCancel}
          style={[styles.circleBtn, { borderColor: theme.line, backgroundColor: theme.surface2 }]}
          accessibilityLabel="Cancel wallpaper preview"
        >
          <Ionicons name="arrow-back" size={19} color={theme.ink} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: theme.ink }]} numberOfLines={1}>
            Wallpaper preview
          </Text>
          <Text style={[styles.headerSub, { color: theme.muted }]} numberOfLines={1}>
            {contactName ? `Preview for ${contactName}` : 'Adjust zoom, opacity & tint'}
          </Text>
        </View>
        <Pressable
          onPress={handleReset}
          style={[styles.resetPill, { borderColor: theme.line, backgroundColor: 'transparent' }]}
          accessibilityLabel="Reset wallpaper adjustments"
        >
          <Ionicons name="refresh-outline" size={14} color={theme.muted} />
          <Text style={[styles.resetText, { color: theme.muted }]}>Reset</Text>
        </Pressable>
      </View>

      {/* Interactive Live Chat Stage */}
      <View
        style={[
          styles.stage,
          { backgroundColor: presetColor || theme.canvas },
        ]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) {
            setStageSize({ width, height });
          }
        }}
        {...(resolvedUri ? panHandlers : {})}
      >
        {Boolean(resolvedUri) && !imgError && (
          <Image
            key={resolvedUri}
            source={{ uri: resolvedUri }}
            resizeMode="cover"
            onLoadStart={() => {
              setImgLoading(true);
              setImgError(false);
            }}
            onLoadEnd={() => setImgLoading(false)}
            onError={() => {
              setImgLoading(false);
              setImgError(true);
            }}
            style={[
              styles.stageImage,
              {
                opacity: imageOpacity,
                transform: [
                  { translateX: transform.translateX },
                  { translateY: transform.translateY },
                  { scale: transform.scale },
                ],
              },
            ]}
          />
        )}

        {/* Dim / Wash Overlay */}
        {Boolean(resolvedUri) && !imgError && dimOpacity > 0 && (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              {
                backgroundColor: isDarkSurface
                  ? `rgba(0,0,0,${dimOpacity})`
                  : `rgba(255,255,255,${dimOpacity})`,
              },
            ]}
          />
        )}

        {Boolean(resolvedUri) && imgLoading && (
          <View pointerEvents="none" style={styles.centerOverlay}>
            <ActivityIndicator size="large" color={theme.accent} />
          </View>
        )}

        {imgError && (
          <View pointerEvents="none" style={styles.centerOverlay}>
            <View
              style={[
                styles.errorCard,
                { backgroundColor: theme.surface, borderColor: theme.line },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={26} color="#EF4444" />
              <Text style={[styles.errorTitle, { color: theme.ink }]}>
                Could not load image
              </Text>
              <Text style={[styles.errorSub, { color: theme.muted }]}>
                Please go back and pick another photo from your gallery.
              </Text>
            </View>
          </View>
        )}

        {/* Gesture Hint Pill */}
        {Boolean(resolvedUri) && !imgError && (
          <View pointerEvents="none" style={styles.hintWrap}>
            <View
              style={[
                styles.hintPill,
                {
                  backgroundColor: isDarkSurface
                    ? 'rgba(15,17,24,0.72)'
                    : 'rgba(255,255,255,0.82)',
                  borderColor: theme.line,
                },
              ]}
            >
              <Ionicons name="move-outline" size={13} color={theme.ink} />
              <Text style={[styles.hintText, { color: theme.ink }]}>
                Pinch to zoom · Drag to position · Double-tap
              </Text>
            </View>
          </View>
        )}

        {/* Live Sample Chat Bubbles */}
        <View pointerEvents="none" style={styles.sampleWrap}>
          <View
            style={[
              styles.datePill,
              {
                backgroundColor: isDarkSurface
                  ? 'rgba(15,17,24,0.72)'
                  : 'rgba(255,255,255,0.82)',
                borderColor: theme.line,
              },
            ]}
          >
            <Text style={[styles.dateText, { color: theme.muted }]}>Today</Text>
          </View>

          <View
            style={[
              styles.bubbleThem,
              {
                backgroundColor: theme.bubbleThemBg || theme.surface,
                borderColor: theme.line,
              },
            ]}
          >
            <Text style={[styles.bubbleText, { color: theme.ink }]}>
              How does this wallpaper look? ✨
            </Text>
            <Text style={[styles.bubbleTime, { color: theme.muted }]}>9:41 AM</Text>
          </View>

          <View style={[styles.bubbleMe, { backgroundColor: myBubbleBg }]}>
            <Text style={[styles.bubbleText, { color: '#ffffff' }]}>
              Super clean! Easy to read and great vibe.
            </Text>
            <View style={styles.meMeta}>
              <Text style={[styles.bubbleTime, { color: 'rgba(255,255,255,0.82)' }]}>
                9:42 AM
              </Text>
              <Ionicons name="checkmark-done" size={14} color="rgba(255,255,255,0.9)" />
            </View>
          </View>
        </View>
      </View>

      {/* Bottom Controls Panel */}
      <View
        style={[
          styles.controlsPanel,
          {
            backgroundColor: theme.surface,
            borderTopColor: theme.line,
            paddingBottom: Math.max(insets.bottom, 14),
          },
        ]}
      >
        {Boolean(resolvedUri) && (
          <ValueSlider
            label="Zoom"
            valueLabel={`${Math.round(scale * 100)}%`}
            value={scale}
            min={WALLPAPER_MIN_SCALE}
            max={WALLPAPER_MAX_SCALE}
            step={0.05}
            theme={theme}
            onChange={handleScaleChange}
            showSteppers
            stepperDelta={0.2}
          />
        )}

        {Boolean(resolvedUri) && (
          <ValueSlider
            label="Wallpaper opacity"
            valueLabel={`${Math.round(imageOpacity * 100)}%`}
            value={imageOpacity}
            min={WALLPAPER_MIN_OPACITY}
            max={WALLPAPER_MAX_OPACITY}
            step={0.01}
            theme={theme}
            onChange={setImageOpacity}
          />
        )}

        {Boolean(resolvedUri) && (
          <ValueSlider
            label={isDarkSurface ? 'Dark dim overlay' : 'Light wash overlay'}
            valueLabel={`${Math.round(dimOpacity * 100)}%`}
            value={dimOpacity}
            min={WALLPAPER_MIN_DIM}
            max={WALLPAPER_MAX_DIM}
            step={0.01}
            theme={theme}
            onChange={setDimOpacity}
          />
        )}

        {/* Scope Selector */}
        <View style={styles.scopeRow}>
          {[
            { id: 'chat', label: 'This chat' },
            { id: 'all', label: 'All chats' },
          ].map((opt) => {
            const active = applyScope === opt.id;
            return (
              <Pressable
                key={opt.id}
                onPress={() => setApplyScope(opt.id)}
                style={[
                  styles.scopeChip,
                  {
                    borderColor: active ? theme.accent : theme.line,
                    backgroundColor: active ? theme.accentSoft : 'transparent',
                  },
                ]}
              >
                <Ionicons
                  name={opt.id === 'all' ? 'chatbubbles-outline' : 'chatbubble-outline'}
                  size={14}
                  color={active ? theme.accentInk : theme.muted}
                />
                <Text
                  style={[
                    styles.scopeText,
                    {
                      color: active ? theme.accentInk : theme.muted,
                      fontFamily: active ? FONTS.bold : FONTS.medium,
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Actions */}
        <View style={styles.actionRow}>
          <Pressable
            onPress={onCancel}
            style={[
              styles.actionBtn,
              {
                borderColor: theme.line,
                backgroundColor: 'transparent',
                flex: 0.42,
              },
            ]}
          >
            <Text style={[styles.actionText, { color: theme.ink }]}>Cancel</Text>
          </Pressable>
          <Pressable
            disabled={imgError}
            onPress={handleSave}
            style={[
              styles.actionBtn,
              {
                borderColor: theme.accentBorder,
                backgroundColor: theme.accentSoft,
                flex: 0.58,
                opacity: imgError ? 0.45 : 1,
              },
            ]}
          >
            <Ionicons name="checkmark-circle-outline" size={17} color={theme.accentInk} />
            <Text style={[styles.actionText, { color: theme.accentInk }]}>Set wallpaper</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function WallpaperPreviewModal({
  visible,
  previewKey,
  theme,
  apiUrl,
  contactName,
  initialSettings,
  presetColor,
  onCancel,
  onApply,
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onCancel}
    >
      {visible && (
        <WallpaperPreviewInner
          key={previewKey || initialSettings?.imageUri || initialSettings?.presetId || 'preview'}
          theme={theme}
          apiUrl={apiUrl}
          contactName={contactName}
          initialSettings={initialSettings}
          presetColor={presetColor}
          onCancel={onCancel}
          onApply={onApply}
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
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  circleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 15.5,
    fontFamily: FONTS.displayBold,
  },
  headerSub: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    marginTop: 1,
  },
  resetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  resetText: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
  },
  stage: {
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'flex-end',
  },
  stageImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  centerOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  errorCard: {
    alignItems: 'center',
    gap: 6,
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    maxWidth: 280,
  },
  errorTitle: {
    fontSize: 14,
    fontFamily: FONTS.bold,
  },
  errorSub: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    textAlign: 'center',
  },
  hintWrap: {
    position: 'absolute',
    top: 12,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  hintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  hintText: {
    fontSize: 11.5,
    fontFamily: FONTS.medium,
  },
  sampleWrap: {
    paddingHorizontal: 14,
    paddingBottom: 18,
    gap: 10,
  },
  datePill: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 4,
  },
  dateText: {
    fontSize: 11,
    fontFamily: FONTS.semibold,
  },
  bubbleThem: {
    alignSelf: 'flex-start',
    maxWidth: '78%',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 16,
    borderBottomLeftRadius: 5,
    borderWidth: 1,
    gap: 3,
  },
  bubbleMe: {
    alignSelf: 'flex-end',
    maxWidth: '80%',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 16,
    borderBottomRightRadius: 5,
    gap: 3,
  },
  bubbleText: {
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    lineHeight: 19,
  },
  bubbleTime: {
    fontSize: 10.5,
    fontFamily: FONTS.regular,
    alignSelf: 'flex-end',
  },
  meMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  controlsPanel: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
  },
  sliderBlock: {
    gap: 4,
  },
  sliderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sliderLabel: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
  },
  sliderValue: {
    fontSize: 12,
    fontFamily: FONTS.bold,
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderHitArea: {
    flex: 1,
    height: 28,
    justifyContent: 'center',
    position: 'relative',
  },
  sliderTrack: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  sliderFill: {
    height: '100%',
    borderRadius: 3,
  },
  sliderThumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    marginLeft: -9,
    borderWidth: 2.5,
    top: 5,
  },
  scopeRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  scopeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
  },
  scopeText: {
    fontSize: 12.5,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
  },
  actionText: {
    fontSize: 13.5,
    fontFamily: FONTS.bold,
  },
});
