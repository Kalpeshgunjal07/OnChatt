import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, PanResponder, useWindowDimensions } from 'react-native';

function createSwipeBackResponder({ translateX, screenWidth, enabled, onSwipeBack }) {
  let dismissing = false;

  const isDecisiveHorizontalSwipe = (gesture) =>
    enabled &&
    !dismissing &&
    Math.abs(gesture.dx) > 6 &&
    Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15;

  const responder = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_evt, gesture) => isDecisiveHorizontalSwipe(gesture),
    onMoveShouldSetPanResponder: (_evt, gesture) => isDecisiveHorizontalSwipe(gesture),
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_evt, gesture) => {
      if (dismissing) return;
      translateX.setValue(gesture.dx);
    },
    onPanResponderRelease: (_evt, gesture) => {
      if (dismissing) return;
      const absDx = Math.abs(gesture.dx);
      const absVx = Math.abs(gesture.vx);
      const shouldClose =
        absDx > screenWidth * 0.16 ||
        (absDx > 20 && absVx > 0.25);

      if (shouldClose) {
        dismissing = true;
        const targetX = gesture.dx < 0 ? -screenWidth : screenWidth;
        Animated.timing(translateX, {
          toValue: targetX,
          duration: 85,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) {
            onSwipeBack?.();
            setTimeout(() => {
              dismissing = false;
              translateX.setValue(0);
            }, 220);
          } else {
            dismissing = false;
            translateX.setValue(0);
          }
        });
      } else {
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
          speed: 26,
          bounciness: 0,
        }).start();
      }
    },
    onPanResponderTerminate: () => {
      if (dismissing) return;
      Animated.spring(translateX, {
        toValue: 0,
        useNativeDriver: true,
        speed: 26,
        bounciness: 0,
      }).start();
    },
  });
  responder.translateX = translateX;
  return responder;
}

/**
 * Returns PanResponder handlers + native-driven `translateX` for smooth,
 * lag-free 1:1 horizontal swipe-back on Android and iOS.
 */
export function useSwipeBack(onSwipeBack, enabled = true) {
  const { width: screenWidth } = useWindowDimensions();
  const [translateX] = useState(() => new Animated.Value(0));

  useEffect(() => {
    translateX.setValue(0);
  }, [translateX]);

  return useMemo(
    () =>
      createSwipeBackResponder({
        translateX,
        screenWidth,
        enabled,
        onSwipeBack,
      }),
    [enabled, onSwipeBack, screenWidth, translateX]
  );
}
