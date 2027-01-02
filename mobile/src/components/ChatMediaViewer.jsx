import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Image,
  PanResponder,
  Pressable,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { VideoMemePlayer } from './VideoMemePlayer';
import { DEFAULT_API_URL, isVideoMedia, resolveMediaUrl } from '../data/seedData';
import { getModalTopInset } from '../utils/safeArea';
import { FONTS } from '../theme/fonts';

function ChatMediaViewerInner({ item, apiUrl, onClose }) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [containerSize, setContainerSize] = useState({
    width: screenWidth,
    height: screenHeight,
  });
  const [chromeVisible, setChromeVisible] = useState(true);
  const [loading, setLoading] = useState(!isVideoMedia(item?.url, item?.media_type));
  const [imgError, setImgError] = useState(false);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);

  const [fadeAnim] = useState(() => new Animated.Value(0));
  const [dragY] = useState(() => new Animated.Value(0));
  const [panHandlers, setPanHandlers] = useState({});

  const viewW = containerSize.width > 0 ? containerSize.width : screenWidth;
  const viewH = containerSize.height > 0 ? containerSize.height : screenHeight;

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 160,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim]);

  const handleClose = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 145,
        useNativeDriver: true,
      }),
      Animated.timing(dragY, {
        toValue: Math.max(100, viewH * 0.2),
        duration: 145,
        useNativeDriver: true,
      }),
    ]).start(() => {
      closingRef.current = false;
      onCloseRef.current?.();
    });
  };

  const handleCloseRef = useRef(handleClose);
  useEffect(() => {
    handleCloseRef.current = handleClose;
  });

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleCloseRef.current?.();
      return true;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_, gs) =>
        Math.abs(gs.dy) > 12 && Math.abs(gs.dy) > Math.abs(gs.dx) * 1.4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, gs) => {
        if (gs.dy > -60) {
          dragY.setValue(gs.dy);
        }
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dy > 105 || gs.vy > 0.8) {
          handleCloseRef.current?.();
        } else {
          Animated.spring(dragY, {
            toValue: 0,
            damping: 22,
            stiffness: 280,
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(dragY, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
    });
    const t = setTimeout(() => setPanHandlers(responder.panHandlers), 0);
    return () => clearTimeout(t);
  }, [dragY]);

  const isVideo = isVideoMedia(item.url, item.media_type);
  const resolvedUri = resolveMediaUrl(item.url, apiUrl);

  const handleShare = () => {
    const message = [item.caption, resolvedUri].filter(Boolean).join('\n');
    if (message) {
      Share.share({ message }).catch(() => {});
    }
  };

  return (
    <Animated.View
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) {
          setContainerSize((prev) =>
            Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
              ? prev
              : { width, height }
          );
        }
      }}
      style={[
        styles.overlayRoot,
        {
          opacity: fadeAnim,
        },
      ]}
    >
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
      {/* Solid dark base + safe ambient blurred photo layer */}
      {!isVideo && Boolean(resolvedUri) && !imgError && (
        <Image
          source={{ uri: resolvedUri }}
          resizeMode="cover"
          blurRadius={18}
          style={{
            position: 'absolute',
            top: -24,
            left: -24,
            width: viewW + 48,
            height: viewH + 48,
            opacity: 0.42,
          }}
        />
      )}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFillObject,
          {
            backgroundColor: isVideo
              ? 'rgba(8, 10, 16, 0.96)'
              : 'rgba(8, 10, 16, 0.34)',
          },
        ]}
      />

      {/* Focused Media Stage (explicit numeric dimensions prevent Android collapse to 0px) */}
      <Animated.View
        style={[
          styles.mediaStage,
          {
            width: viewW,
            height: viewH,
            transform: [{ translateY: dragY }],
          },
        ]}
        {...panHandlers}
      >
        <Pressable
          style={[styles.mediaTapWrap, { width: viewW, height: viewH }]}
          onPress={() => {
            if (!isVideo) setChromeVisible((prev) => !prev);
          }}
        >
          {isVideo ? (
            <VideoMemePlayer
              uri={resolvedUri}
              style={{ width: viewW, height: Math.round(viewH * 0.82) }}
              contentFit="contain"
              autoPlay
              loop
              nativeControls
              allowsFullscreen
            />
          ) : imgError || !resolvedUri ? (
            <View style={styles.errorCard}>
              <Ionicons name="image-outline" size={28} color="#EF4444" />
              <Text style={styles.errorTitle}>Could not load image</Text>
              <Text style={styles.errorSub}>Please check your connection and try again.</Text>
            </View>
          ) : (
            <Image
              key={resolvedUri}
              source={{ uri: resolvedUri }}
              resizeMode="contain"
              onLoadStart={() => {
                setLoading(true);
                setImgError(false);
              }}
              onLoad={() => setLoading(false)}
              onLoadEnd={() => setLoading(false)}
              onError={() => {
                setLoading(false);
                setImgError(true);
              }}
              style={{
                width: viewW,
                height: viewH,
              }}
            />
          )}
        </Pressable>

        {!isVideo && loading && !imgError && (
          <View pointerEvents="none" style={styles.loaderOverlay}>
            <ActivityIndicator size="large" color="#FFFFFF" />
          </View>
        )}
      </Animated.View>

      {/* Minimal Floating Glass Top Controls */}
      {chromeVisible && (
        <View
          pointerEvents="box-none"
          style={[
            styles.topBar,
            { paddingTop: getModalTopInset(insets) + 8 },
          ]}
        >
          <View style={styles.metaPill}>
            <Text style={styles.authorText} numberOfLines={1}>
              {item.author || 'Media'}
            </Text>
            {Boolean(item.time) && (
              <Text style={styles.timeText}>{item.time}</Text>
            )}
          </View>

          <View style={styles.topActions}>
            {Boolean(resolvedUri) && (
              <Pressable
                onPress={handleShare}
                hitSlop={8}
                style={({ pressed }) => [styles.glassBtn, pressed && { opacity: 0.72 }]}
                accessibilityLabel="Share media"
              >
                <Ionicons name="share-outline" size={19} color="#FFFFFF" />
              </Pressable>
            )}
            <Pressable
              onPress={handleClose}
              hitSlop={10}
              style={({ pressed }) => [styles.glassBtn, pressed && { opacity: 0.72 }]}
              accessibilityLabel="Close media viewer"
            >
              <Ionicons name="close" size={21} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>
      )}

      {/* Optional Floating Glass Caption Pill */}
      {chromeVisible && Boolean(item.caption) && (
        <View
          pointerEvents="none"
          style={[
            styles.captionWrap,
            { paddingBottom: Math.max(insets.bottom, 16) + 10 },
          ]}
        >
          <View style={styles.captionPill}>
            <Text style={styles.captionText}>{item.caption}</Text>
          </View>
        </View>
      )}
    </Animated.View>
  );
}

/**
 * In-tree full-screen overlay (not a nested Android Modal) with solid dark base +
 * safe ambient blurRadius=18 photo backdrop so Android always renders the image crisply.
 */
export function ChatMediaViewer({ item, apiUrl = DEFAULT_API_URL, onClose }) {
  if (!item) return null;
  return (
    <ChatMediaViewerInner
      key={String(item.url || item.time || 'media')}
      item={item}
      apiUrl={apiUrl}
      onClose={onClose}
    />
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#080A10',
    overflow: 'hidden',
    zIndex: 998,
    elevation: 28,
  },
  mediaStage: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  mediaTapWrap: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  loaderOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorCard: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 22,
    paddingVertical: 18,
    borderRadius: 18,
    backgroundColor: 'rgba(18, 22, 32, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    maxWidth: 260,
  },
  errorTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontFamily: FONTS.bold,
  },
  errorSub: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 12.5,
    fontFamily: FONTS.regular,
    textAlign: 'center',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    gap: 10,
  },
  metaPill: {
    maxWidth: '66%',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(14, 16, 24, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  authorText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: FONTS.displayBold,
  },
  timeText: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 11,
    fontFamily: FONTS.medium,
    marginTop: 1,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  glassBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(14, 16, 24, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  captionWrap: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  captionPill: {
    maxWidth: '100%',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: 'rgba(14, 16, 24, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  captionText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: FONTS.regular,
    lineHeight: 19,
    textAlign: 'center',
  },
});
