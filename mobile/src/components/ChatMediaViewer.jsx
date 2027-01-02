import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Image,
  Modal,
  PanResponder,
  Pressable,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { VideoMemePlayer } from './VideoMemePlayer';
import { DEFAULT_API_URL, isVideoMedia, resolveMediaUrl } from '../data/seedData';
import { FONTS } from '../theme/fonts';

const SCREEN_H = Dimensions.get('window').height;

export function ChatMediaViewer({ item, apiUrl = DEFAULT_API_URL, onClose }) {
  const insets = useSafeAreaInsets();
  const [renderedItem, setRenderedItem] = useState(null);
  const [chromeVisible, setChromeVisible] = useState(true);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [bgProgress] = useState(() => new Animated.Value(0));
  const [openProgress] = useState(() => new Animated.Value(0));
  const [dragY] = useState(() => new Animated.Value(0));

  const animateClose = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.parallel([
      Animated.timing(bgProgress, {
        toValue: 0,
        duration: 165,
        useNativeDriver: true,
      }),
      Animated.timing(openProgress, {
        toValue: 0,
        duration: 165,
        useNativeDriver: true,
      }),
      Animated.timing(dragY, {
        toValue: Math.max(110, SCREEN_H * 0.22),
        duration: 165,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setRenderedItem(null);
      dragY.setValue(0);
      closingRef.current = false;
      onCloseRef.current?.();
    });
  };

  const animateCloseRef = useRef(animateClose);
  useEffect(() => {
    animateCloseRef.current = animateClose;
  });

  const [panHandlers, setPanHandlers] = useState({});

  useEffect(() => {
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_, gs) =>
        Math.abs(gs.dy) > 10 && Math.abs(gs.dy) > Math.abs(gs.dx) * 1.35,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, gs) => {
        if (gs.dy > -60) {
          dragY.setValue(gs.dy);
        }
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dy > 105 || gs.vy > 0.8) {
          animateCloseRef.current?.();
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

  useEffect(() => {
    if (item) {
      closingRef.current = false;
      const t = setTimeout(() => {
        setRenderedItem(item);
        setChromeVisible(true);
        dragY.setValue(0);
        bgProgress.setValue(0);
        openProgress.setValue(0);
        Animated.parallel([
          Animated.timing(bgProgress, {
            toValue: 1,
            duration: 140,
            useNativeDriver: true,
          }),
          Animated.spring(openProgress, {
            toValue: 1,
            damping: 22,
            stiffness: 240,
            mass: 0.8,
            useNativeDriver: true,
          }),
        ]).start();
      }, 0);
      return () => clearTimeout(t);
    }
    if (!closingRef.current) {
      const t = setTimeout(() => {
        setRenderedItem((prev) => {
          if (!prev) return prev;
          closingRef.current = true;
          Animated.parallel([
            Animated.timing(bgProgress, {
              toValue: 0,
              duration: 160,
              useNativeDriver: true,
            }),
            Animated.timing(openProgress, {
              toValue: 0,
              duration: 160,
              useNativeDriver: true,
            }),
          ]).start(() => {
            setRenderedItem(null);
            dragY.setValue(0);
            closingRef.current = false;
          });
          return prev;
        });
      }, 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [item, bgProgress, openProgress, dragY]);

  if (!renderedItem) return null;

  const isVideo = isVideoMedia(renderedItem.url, renderedItem.media_type);
  const resolvedUri = resolveMediaUrl(renderedItem.url, apiUrl);

  const dragFade = dragY.interpolate({
    inputRange: [-120, 0, 260],
    outputRange: [0.85, 1, 0.35],
    extrapolate: 'clamp',
  });
  const backdropOpacity = Animated.multiply(bgProgress, dragFade);
  const contentScale = Animated.multiply(
    openProgress.interpolate({
      inputRange: [0, 1],
      outputRange: [0.92, 1],
    }),
    dragY.interpolate({
      inputRange: [0, 280],
      outputRange: [1, 0.88],
      extrapolate: 'clamp',
    })
  );

  const handleShare = () => {
    const message = [renderedItem.caption, resolvedUri].filter(Boolean).join('\n');
    if (message) {
      Share.share({ message }).catch(() => {});
    }
  };

  return (
    <Modal
      visible={Boolean(renderedItem)}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={animateClose}
    >
      <View style={styles.root}>
        <StatusBar barStyle="light-content" backgroundColor="#080A10" />

        {/* Ambient Blurred Photo Backdrop + Deep Frosted Scrim */}
        <Animated.View
          pointerEvents="none"
          style={[styles.backdropWrap, { opacity: backdropOpacity }]}
        >
          {!isVideo && Boolean(resolvedUri) && (
            <Image
              source={{ uri: resolvedUri }}
              style={styles.ambientBlurImg}
              resizeMode="cover"
              blurRadius={42}
            />
          )}
          <View
            style={[
              styles.backdropTint,
              {
                backgroundColor: isVideo
                  ? 'rgba(8, 10, 16, 0.96)'
                  : 'rgba(8, 10, 16, 0.62)',
              },
            ]}
          />
        </Animated.View>

        {/* Focused Media Stage */}
        <Animated.View
          style={[
            styles.mediaStage,
            {
              opacity: openProgress,
              transform: [{ translateY: dragY }, { scale: contentScale }],
            },
          ]}
          {...panHandlers}
        >
          <Pressable
            style={styles.mediaTapWrap}
            onPress={() => {
              if (!isVideo) setChromeVisible((prev) => !prev);
            }}
          >
            {isVideo ? (
              <VideoMemePlayer
                uri={resolvedUri}
                style={styles.fullVideo}
                contentFit="contain"
                autoPlay
                loop
                nativeControls
                allowsFullscreen
              />
            ) : (
              <View style={styles.imageCardShadow}>
                <Image
                  source={{ uri: resolvedUri }}
                  style={styles.fullImage}
                  resizeMode="contain"
                />
              </View>
            )}
          </Pressable>
        </Animated.View>

        {/* Minimal Floating Glass Top Controls */}
        {chromeVisible && (
          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.topBar,
              {
                paddingTop: Math.max(insets.top, 14) + 6,
                opacity: backdropOpacity,
              },
            ]}
          >
            <View style={styles.metaPill}>
              <Text style={styles.authorText} numberOfLines={1}>
                {renderedItem.author || 'Media'}
              </Text>
              {Boolean(renderedItem.time) && (
                <Text style={styles.timeText}>{renderedItem.time}</Text>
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
                onPress={animateClose}
                hitSlop={10}
                style={({ pressed }) => [styles.glassBtn, pressed && { opacity: 0.72 }]}
                accessibilityLabel="Close media viewer"
              >
                <Ionicons name="close" size={21} color="#FFFFFF" />
              </Pressable>
            </View>
          </Animated.View>
        )}

        {/* Optional Floating Glass Caption Pill */}
        {chromeVisible && Boolean(renderedItem.caption) && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.captionWrap,
              {
                paddingBottom: Math.max(insets.bottom, 16) + 10,
                opacity: backdropOpacity,
              },
            ]}
          >
            <View style={styles.captionPill}>
              <Text style={styles.captionText}>{renderedItem.caption}</Text>
            </View>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backdropWrap: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
    backgroundColor: '#080A10',
  },
  ambientBlurImg: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.18 }],
  },
  backdropTint: {
    ...StyleSheet.absoluteFillObject,
  },
  mediaStage: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mediaTapWrap: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  imageCardShadow: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.36,
    shadowRadius: 24,
    elevation: 14,
  },
  fullImage: {
    width: '100%',
    height: '100%',
  },
  fullVideo: {
    width: '100%',
    height: '82%',
    backgroundColor: 'transparent',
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
    backgroundColor: 'rgba(14, 16, 24, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  authorText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: FONTS.displayBold,
  },
  timeText: {
    color: 'rgba(255, 255, 255, 0.72)',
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
    backgroundColor: 'rgba(14, 16, 24, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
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
    backgroundColor: 'rgba(14, 16, 24, 0.6)',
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
