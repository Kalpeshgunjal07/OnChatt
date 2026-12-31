import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONTS } from '../theme/fonts';

export function ToastBanner({ toast, onDismiss, bottomOffset = 20 }) {
  if (!toast) return null;

  return (
    <View style={[styles.wrap, { bottom: bottomOffset }]} pointerEvents="box-none">
      <View style={styles.toast}>
        <Ionicons
          name={toast.type === 'info' ? 'information-circle' : 'checkmark-circle'}
          size={17}
          color={toast.type === 'info' ? '#60a5fa' : '#4ade80'}
        />
        <Text style={styles.text} numberOfLines={2}>
          {toast.message}
        </Text>
        <Pressable onPress={onDismiss} hitSlop={8} accessibilityLabel="Dismiss message">
          <Ionicons name="close" size={16} color="#cbd5e1" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 99,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#16181f',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    maxWidth: 420,
  },
  text: {
    flex: 1,
    color: '#ffffff',
    fontSize: 13,
    fontFamily: FONTS.medium,
  },
});
