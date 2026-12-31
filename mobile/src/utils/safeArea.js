import { Platform, StatusBar } from 'react-native';

/**
 * Reliable top safe-area inset for full-screen React Native Modals
 * on Android 15+ edge-to-edge (where useSafeAreaInsets().top can be 0
 * inside a separate Modal window) and iOS.
 */
export function getModalTopInset(insets) {
  if (Platform.OS === 'android') {
    return Math.max(StatusBar.currentHeight || 0, insets?.top || 0);
  }
  return insets?.top || 0;
}

export function getModalBottomInset(insets) {
  return insets?.bottom || 0;
}
