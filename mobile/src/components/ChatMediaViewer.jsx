import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Image,
  Modal,
  PanResponder,
  Pressable,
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

  const [openProgress] = useState(() => new Animated.Value(0));
  const [dragY] = useState(() => new Animated.Value(0));

  const animateClose = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.parallel([
      Animated.timing(openProgress, {
        toValue: 0,
        duration: 185,
        useNativeDriver: true,
      }),
      Animated.timing(dragY, {
        toValue: Math.max(120, SCREEN_H * 0.25),
        duration: 185,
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
        Math.abs(gs.dy) > 12 && Math.abs(gs.dy) > Math.abs(gs.dx) * 1.4,
      onPanResponderMove: (_, gs) => {
        if (gs.dy > -60) {
          dragY.setValue(gs.dy);
        }
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dy > 110 || gs.vy > 0.85) {
          animateCloseRef.current?.();
        } else {
          Animated.spring(dragY, {
            toValue: 0,
            damping: 20,
            stiffness: 260,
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
        openProgress.setValue(0);
        Animated.spring(openProgress, {
          toValue: 1,
          damping: 22,
          stiffness: 220,
          mass: 0.85,
          useNativeDriver: true,
        }).start();
      }, 0);
      return () => clearTimeout(t);
    }
    if (!closingRef.current) {
      const t = setTimeout(() => {
        setRenderedItem((prev) => {
          if (!prev) return prev;
          closingRef.current = true;
          Animated.timing(openProgress, {
            toValue: 0,
            duration: 180,
            useNativeDriver: true,
          }).start(() => {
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
  }, [item, openProgress, dragY]);

  if (!renderedItem) return null;

  const isVideo = isVideoMedia(renderedItem.url, renderedItem.media_type);
  const resolvedUri = resolveMediaUrl(renderedItem.url, apiUrl);

  const dragFade = dragY.interpolate({
    inputRange: [-120, 0, 260],
    outputRange: [0.8, 1, 0.2],
    extrapolate: 'clamp',
  });
  const backdropOpacity = Animated.multiply(openProgress, dragFade);
  const contentScale = Animated.multiply(
    openProgress.interpolate({
      inputRange: [0, 1],
      outputRange: [0.92, 1],
    }),
    dragY.interpolate({
      inputRange: [0, 280],
      outputRange: [1, 0.86],
      extrapolate: 'clamp',
    })
  );

  return (
    <Modal
      visible={Boolean(renderedItem)}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={animateClose}
    >
      <View style={styles.root}>
        <StatusBar barStyle="light-content" backgroundColor="rgba(0,0,0,0.95)" />
        <Animated.View
          pointerEvents="none"
          style={[styles.backdrop, { opacity: backdropOpacity }]}
        />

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
              <Image
                source={{ uri: resolvedUri }}
                style={styles.fullImage}
                resizeMode="contain"
              />
            )}
          </Pressable>
        </Animated.View>

        {chromeVisible && (
          <Animated.View
            style={[
              styles.topBar,
              {
                paddingTop: Math.max(insets.top, 14) + 6,
                opacity: backdropOpacity,
              },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.authorText} numberOfLines={1}>
                {renderedItem.author || 'Media'}
              </Text>
              {Boolean(renderedItem.time) && (
                <Text style={styles.timeText}>{renderedItem.time}</Text>
              )}
            </View>
            <Pressable
              onPress={animateClose}
              hitSlop={10}
              style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.72 }]}
              accessibilityLabel="Close media viewer"
            >
              <Ionicons name="close" size={22} color="#fff" />
            </Pressable>
          </Animated.View>
        )}

        {chromeVisible && Boolean(renderedItem.caption) && (
          <Animated.View
            style={[
              styles.captionBar,
              {
                paddingBottom: Math.max(insets.bottom, 16) + 8,
                opacity: backdropOpacity,
              },
            ]}
          >
            <Text style={styles.captionText}>{renderedItem.caption}</Text>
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
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.96)',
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
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: 'rgba(0,0,0,0.38)',
  },
  authorText: {
    color: '#ffffff',
    fontSize: 15.5,
    fontFamily: FONTS.displayBold,
  },
  timeText: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    fontFamily: FONTS.medium,
    marginTop: 1,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  captionBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 18,
    paddingTop: 14,
    backgroundColor: 'rgba(0,0,0,0.52)',
  },
  captionText: {
    color: '#ffffff',
    fontSize: 14,
    fontFamily: FONTS.regular,
    textAlign: 'center',
  },
});
