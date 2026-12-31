import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

/**
 * Centered animated heart overlay shown over post media on double-tap like without affecting layout.
 */
export function HeartBurstOverlay({
  color = '#F4212E',
  size = 88,
  onComplete,
}) {
  const [scale] = useState(() => new Animated.Value(0.6));
  const [opacity] = useState(() => new Animated.Value(1));
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    const anim = Animated.sequence([
      Animated.spring(scale, {
        toValue: 1.16,
        friction: 5,
        tension: 160,
        useNativeDriver: true,
      }),
      Animated.delay(340),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 240,
        useNativeDriver: true,
      }),
    ]);

    anim.start(({ finished }) => {
      if (finished) {
        onCompleteRef.current?.();
      }
    });

    return () => anim.stop();
  }, [opacity, scale]);

  return (
    <View pointerEvents="none" collapsable={false} style={styles.overlay}>
      <Animated.View
        collapsable={false}
        style={[styles.heartWrap, { opacity, transform: [{ scale }] }]}
      >
        <Ionicons
          name="heart"
          size={size}
          color={color}
          style={styles.heartShadow}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
    elevation: 20,
  },
  heartWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
    elevation: 12,
  },
  heartShadow: {
    textShadowColor: 'rgba(0, 0, 0, 0.35)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 12,
  },
});
