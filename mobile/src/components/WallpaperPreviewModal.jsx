import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Image,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { FONTS } from '../theme/fonts';
import { getModalTopInset } from '../utils/safeArea';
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

const EDITOR_TABS = [
  { id: 'opacity', label: 'Opacity', icon: 'contrast-outline' },
  { id: 'dim', label: 'Wash', icon: 'color-filter-outline' },
  { id: 'zoom', label: 'Zoom', icon: 'scan-outline' },
];

const QUICK_PRESETS = {
  opacity: [
    { label: '40%', value: 0.4 },
    { label: '65%', value: 0.65 },
    { label: '85%', value: 0.85 },
    { label: '100%', value: 1 },
  ],
  dim: [
    { label: '0%', value: 0 },
    { label: '20%', value: 0.2 },
    { label: '40%', value: 0.4 },
    { label: '60%', value: 0.6 },
  ],
  zoom: [
    { label: '1×', value: 1 },
    { label: '1.5×', value: 1.5 },
    { label: '2×', value: 2 },
    { label: '3×', value: 3 },
  ],
};

function SmoothSlider({
  value,
  min,
  max,
  step = 0.01,
  theme,
  onChange,
  onInteract,
}) {
  const trackRef = useRef(null);
  const trackWidthRef = useRef(0);
  const trackPageXRef = useRef(0);
  const onChangeRef = useRef(onChange);
  const onInteractRef = useRef(onInteract);
  const [panHandlers, setPanHandlers] = useState({});

  useEffect(() => {
    onChangeRef.current = onChange;
    onInteractRef.current = onInteract;
  }, [onChange, onInteract]);

  useEffect(() => {
    const updateFromPageX = (pageX) => {
      const w = trackWidthRef.current;
      if (w <= 0) return;
      const ratio = clamp((pageX - trackPageXRef.current) / w, 0, 1);
      const rawVal = min + ratio * (max - min);
      const snapped = Math.round(rawVal / step) * step;
      onChangeRef.current?.(clamp(Number(snapped.toFixed(3)), min, max));
    };

    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (evt) => {
        onInteractRef.current?.();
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
  }, [min, max, step]);

  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
  const pct = `${Math.round(ratio * 1000) / 10}%`;

  return (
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
              width: pct,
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
            left: pct,
            backgroundColor: '#FFFFFF',
            borderColor: theme.accent,
          },
        ]}
      />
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
  const [enterAnim] = useState(() => new Animated.Value(0));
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
    clamp(initialSettings?.dimOpacity ?? 0.24, WALLPAPER_MIN_DIM, WALLPAPER_MAX_DIM)
  );
  const [activeTab, setActiveTab] = useState('opacity');
  const [applyScope, setApplyScope] = useState('chat');
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [imgLoading, setImgLoading] = useState(Boolean(initialSettings?.imageUri));
  const [imgError, setImgError] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [panHandlers, setPanHandlers] = useState({});

  const imageUri = initialSettings?.imageUri || '';
  const resolvedUri = useMemo(
    () => (imageUri ? resolveMediaUrl(imageUri, apiUrl) : ''),
    [imageUri, apiUrl]
  );
  const isDarkSurface = String(theme.canvas || '').toLowerCase() < '#888888';
  const myBubbleBg = initialSettings?.bubbleColor || theme.bubbleMeBg;
  const isModified =
    scale > 1.01 ||
    Math.abs(pan.panX) > 0.005 ||
    Math.abs(pan.panY) > 0.005 ||
    Math.abs(imageOpacity - 1) > 0.01 ||
    Math.abs(dimOpacity - 0.24) > 0.01;

  useEffect(() => {
    Animated.timing(enterAnim, {
      toValue: 1,
      duration: 210,
      useNativeDriver: true,
    }).start();
  }, [enterAnim]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCancel?.();
      return true;
    });
    return () => sub.remove();
  }, [onCancel]);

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
      onPanResponderTerminationRequest: () => false,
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
          setHasInteracted(true);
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
        if (g.isPinching) return;
        if (g.scale > 1.005) {
          setHasInteracted(true);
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
        if (Math.abs(gs.dx) < 6 && Math.abs(gs.dy) < 6) {
          const now = Date.now();
          if (now - g.lastTapMs < 280) {
            setHasInteracted(true);
            const nextScale = g.scale > 1.15 ? 1 : 1.8;
            const nextPan =
              nextScale === 1 ? { panX: 0, panY: 0 } : clampWallpaperPan(g.panX, g.panY, nextScale);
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
    const t = setTimeout(() => setPanHandlers(responder.panHandlers), 0);
    return () => clearTimeout(t);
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
    setDimOpacity(0.24);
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
        imagePanX: Number(pan.panX.toFixed(4)) || 0,
        imagePanY: Number(pan.panY.toFixed(4)) || 0,
        imageOpacity: Number(imageOpacity.toFixed(3)),
        dimOpacity: Number(dimOpacity.toFixed(3)),
        dimLevel,
      },
      applyScope
    );
  };

  const chromeBg = isDarkSurface ? 'rgba(18,20,28,0.78)' : 'rgba(255,255,255,0.88)';
  const chromeBorder = isDarkSurface ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.09)';

  const sliderConfig =
    activeTab === 'opacity'
      ? {
          value: imageOpacity,
          min: WALLPAPER_MIN_OPACITY,
          max: WALLPAPER_MAX_OPACITY,
          step: 0.01,
          label: `${Math.round(imageOpacity * 100)}%`,
          onChange: setImageOpacity,
        }
      : activeTab === 'dim'
        ? {
            value: dimOpacity,
            min: WALLPAPER_MIN_DIM,
            max: WALLPAPER_MAX_DIM,
            step: 0.01,
            label: `${Math.round(dimOpacity * 100)}%`,
            onChange: setDimOpacity,
          }
        : {
            value: scale,
            min: WALLPAPER_MIN_SCALE,
            max: WALLPAPER_MAX_SCALE,
            step: 0.05,
            label: `${scale.toFixed(scale % 1 === 0 ? 0 : 1)}×`,
            onChange: handleScaleChange,
          };

  return (
    <Animated.View
      style={[
        styles.overlayRoot,
        {
          backgroundColor: presetColor || theme.canvas,
          opacity: enterAnim,
        },
      ]}
    >
      {/* Full-bleed Wallpaper Stage */}
      <View
        style={styles.stage}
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

        {/* Wash / Dim Overlay */}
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
                { backgroundColor: chromeBg, borderColor: chromeBorder },
              ]}
            >
              <Ionicons name="image-outline" size={26} color="#EF4444" />
              <Text style={[styles.errorTitle, { color: theme.ink }]}>
                Could not load photo
              </Text>
              <Text style={[styles.errorSub, { color: theme.muted }]}>
                Go back and choose another image from your gallery.
              </Text>
            </View>
          </View>
        )}
      </View>

      {/* Minimal Floating Top Controls */}
      <View
        pointerEvents="box-none"
        style={[styles.topBar, { paddingTop: getModalTopInset(insets) + 8 }]}
      >
        <Pressable
          onPress={onCancel}
          style={[styles.frostedCircle, { backgroundColor: chromeBg, borderColor: chromeBorder }]}
          accessibilityLabel="Close wallpaper preview"
        >
          <Ionicons name="arrow-back" size={20} color={theme.ink} />
        </Pressable>

        <View
          style={[
            styles.titlePill,
            { backgroundColor: chromeBg, borderColor: chromeBorder },
          ]}
        >
          <Text style={[styles.titleText, { color: theme.ink }]} numberOfLines={1}>
            {contactName || 'Wallpaper'}
          </Text>
        </View>

        <Pressable
          onPress={handleReset}
          disabled={!isModified}
          style={[
            styles.frostedCircle,
            {
              backgroundColor: chromeBg,
              borderColor: isModified ? theme.accentBorder : chromeBorder,
              opacity: isModified ? 1 : 0.45,
            },
          ]}
          accessibilityLabel="Reset adjustments"
        >
          <Ionicons name="refresh-outline" size={18} color={isModified ? theme.accentInk : theme.ink} />
        </Pressable>
      </View>

      {/* Live Sample Chat Bubbles + Floating Editor Dock */}
      <View
        pointerEvents="box-none"
        style={[styles.bottomOverlay, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}
      >
        {/* Realistic Chat Preview */}
        <View pointerEvents="none" style={styles.sampleChat}>
          <View
            style={[
              styles.datePill,
              { backgroundColor: chromeBg, borderColor: chromeBorder },
            ]}
          >
            <Text style={[styles.dateText, { color: theme.muted }]}>Today</Text>
          </View>

          <View
            style={[
              styles.bubbleThem,
              {
                backgroundColor: theme.bubbleThemBg || theme.surface,
                borderColor: chromeBorder,
              },
            ]}
          >
            <Text style={[styles.bubbleText, { color: theme.ink }]}>
              How does this background look?
            </Text>
            <Text style={[styles.bubbleTime, { color: theme.muted }]}>9:41 AM</Text>
          </View>

          <View style={[styles.bubbleMe, { backgroundColor: myBubbleBg }]}>
            <Text style={[styles.bubbleText, { color: '#FFFFFF' }]}>
              So clean — super easy to read.
            </Text>
            <View style={styles.meMeta}>
              <Text style={[styles.bubbleTime, { color: 'rgba(255,255,255,0.82)' }]}>
                9:42 AM
              </Text>
              <Ionicons name="checkmark-done" size={13} color="rgba(255,255,255,0.92)" />
            </View>
          </View>

          {Boolean(resolvedUri) && !imgError && !hasInteracted && (
            <View style={styles.hintRow}>
              <View
                style={[
                  styles.hintChip,
                  { backgroundColor: chromeBg, borderColor: chromeBorder },
                ]}
              >
                <Ionicons name="hand-left-outline" size={12} color={theme.muted} />
                <Text style={[styles.hintText, { color: theme.muted }]}>
                  Pinch to zoom · Drag · Double-tap
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Compact Floating Frosted Control Dock */}
        <View
          style={[
            styles.dock,
            {
              backgroundColor: chromeBg,
              borderColor: chromeBorder,
            },
          ]}
        >
          {Boolean(resolvedUri) && (
            <>
              {/* Segmented Tab Strip */}
              <View style={[styles.tabRow, { backgroundColor: isDarkSurface ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)' }]}>
                {EDITOR_TABS.map((tab) => {
                  const active = activeTab === tab.id;
                  const tabValue =
                    tab.id === 'opacity'
                      ? `${Math.round(imageOpacity * 100)}%`
                      : tab.id === 'dim'
                        ? `${Math.round(dimOpacity * 100)}%`
                        : `${scale.toFixed(scale % 1 === 0 ? 0 : 1)}×`;
                  return (
                    <Pressable
                      key={tab.id}
                      onPress={() => setActiveTab(tab.id)}
                      style={[
                        styles.tabBtn,
                        active && {
                          backgroundColor: isDarkSurface ? 'rgba(255,255,255,0.14)' : '#FFFFFF',
                          borderColor: chromeBorder,
                          borderWidth: StyleSheet.hairlineWidth,
                        },
                      ]}
                    >
                      <Ionicons
                        name={tab.icon}
                        size={14}
                        color={active ? theme.ink : theme.muted}
                      />
                      <Text
                        style={[
                          styles.tabLabel,
                          {
                            color: active ? theme.ink : theme.muted,
                            fontFamily: active ? FONTS.bold : FONTS.medium,
                          },
                        ]}
                      >
                        {tab.label}
                      </Text>
                      <Text
                        style={[
                          styles.tabVal,
                          { color: active ? theme.accentInk : theme.muted },
                        ]}
                      >
                        {tabValue}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Active Slider */}
              <View style={styles.sliderWrap}>
                <SmoothSlider
                  value={sliderConfig.value}
                  min={sliderConfig.min}
                  max={sliderConfig.max}
                  step={sliderConfig.step}
                  theme={theme}
                  onChange={sliderConfig.onChange}
                  onInteract={() => setHasInteracted(true)}
                />
                <View style={styles.presetRow}>
                  {QUICK_PRESETS[activeTab].map((p) => {
                    const selected = Math.abs(sliderConfig.value - p.value) < 0.025;
                    return (
                      <Pressable
                        key={p.label}
                        onPress={() => {
                          setHasInteracted(true);
                          sliderConfig.onChange(p.value);
                        }}
                        style={[
                          styles.presetPill,
                          {
                            borderColor: selected ? theme.accentBorder : 'transparent',
                            backgroundColor: selected
                              ? theme.accentSoft
                              : isDarkSurface
                                ? 'rgba(255,255,255,0.06)'
                                : 'rgba(15,23,42,0.045)',
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.presetPillText,
                            {
                              color: selected ? theme.accentInk : theme.muted,
                              fontFamily: selected ? FONTS.bold : FONTS.medium,
                            },
                          ]}
                        >
                          {p.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </>
          )}

          {/* Scope Toggle + Primary CTA */}
          <View style={styles.footerRow}>
            <View
              style={[
                styles.scopeTrack,
                {
                  backgroundColor: isDarkSurface
                    ? 'rgba(255,255,255,0.06)'
                    : 'rgba(15,23,42,0.055)',
                },
              ]}
            >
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
                      styles.scopeBtn,
                      active && {
                        backgroundColor: isDarkSurface ? 'rgba(255,255,255,0.16)' : '#FFFFFF',
                        borderColor: chromeBorder,
                        borderWidth: StyleSheet.hairlineWidth,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.scopeText,
                        {
                          color: active ? theme.ink : theme.muted,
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

            <Pressable
              disabled={imgError}
              onPress={handleSave}
              style={({ pressed }) => [
                styles.applyBtn,
                {
                  backgroundColor: theme.accent,
                  opacity: imgError ? 0.45 : pressed ? 0.88 : 1,
                },
              ]}
            >
              <Ionicons name="checkmark" size={17} color="#FFFFFF" />
              <Text style={styles.applyText}>Apply</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

/**
 * In-tree full-screen overlay (not a nested Android Modal) so adjusting sliders
 * or pressing back never triggers nested-modal dismissal or parent swipe-back.
 */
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
  if (!visible) return null;
  return (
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
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 999,
    elevation: 30,
  },
  stage: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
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
    paddingHorizontal: 28,
  },
  errorCard: {
    alignItems: 'center',
    gap: 6,
    padding: 20,
    borderRadius: 20,
    borderWidth: 1,
    maxWidth: 270,
  },
  errorTitle: {
    fontSize: 14.5,
    fontFamily: FONTS.bold,
  },
  errorSub: {
    fontSize: 12.5,
    fontFamily: FONTS.regular,
    textAlign: 'center',
    lineHeight: 18,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  frostedCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  titlePill: {
    maxWidth: '58%',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  titleText: {
    fontSize: 13.5,
    fontFamily: FONTS.displayBold,
  },
  bottomOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    gap: 12,
  },
  sampleChat: {
    paddingHorizontal: 4,
    gap: 8,
  },
  datePill: {
    alignSelf: 'center',
    paddingHorizontal: 11,
    paddingVertical: 3.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  dateText: {
    fontSize: 10.5,
    fontFamily: FONTS.semibold,
  },
  bubbleThem: {
    alignSelf: 'flex-start',
    maxWidth: '76%',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 18,
    borderBottomLeftRadius: 5,
    borderWidth: 1,
    gap: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  bubbleMe: {
    alignSelf: 'flex-end',
    maxWidth: '78%',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 18,
    borderBottomRightRadius: 5,
    gap: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 2,
  },
  bubbleText: {
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    lineHeight: 18,
  },
  bubbleTime: {
    fontSize: 10,
    fontFamily: FONTS.regular,
    alignSelf: 'flex-end',
  },
  meMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  hintRow: {
    alignItems: 'center',
    marginTop: 2,
  },
  hintChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  hintText: {
    fontSize: 11,
    fontFamily: FONTS.medium,
  },
  dock: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 12,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 10,
  },
  tabRow: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 3,
    gap: 3,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 7,
    borderRadius: 11,
  },
  tabLabel: {
    fontSize: 11.5,
  },
  tabVal: {
    fontSize: 11,
    fontFamily: FONTS.bold,
  },
  sliderWrap: {
    gap: 6,
    paddingHorizontal: 2,
  },
  sliderHitArea: {
    height: 30,
    justifyContent: 'center',
    position: 'relative',
  },
  sliderTrack: {
    height: 4.5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  sliderFill: {
    height: '100%',
    borderRadius: 3,
  },
  sliderThumb: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    marginLeft: -10,
    borderWidth: 2.5,
    top: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 4,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 6,
  },
  presetPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  presetPillText: {
    fontSize: 11,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
  },
  scopeTrack: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 999,
    padding: 3,
    gap: 2,
  },
  scopeBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 999,
  },
  scopeText: {
    fontSize: 12,
  },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 20,
    height: 38,
    borderRadius: 999,
    shadowColor: '#1D9BF0',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
  },
  applyText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: FONTS.bold,
  },
});
