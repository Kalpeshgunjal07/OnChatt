import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { FONTS } from '../../theme/fonts';

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  theme,
  style,
}) {
  const isPrimary = variant === 'primary';
  const isGhost = variant === 'ghost';
  const bg = isPrimary
    ? theme?.accent || '#1D9BF0'
    : isGhost
    ? 'transparent'
    : theme?.surface2 || '#1E2024';
  const color = isPrimary ? '#ffffff' : theme?.ink || '#F6F7F6';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: bg,
          borderColor: isGhost ? 'transparent' : theme?.line || '#26292E',
          borderWidth: isPrimary || isGhost ? 0 : 1,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
          transform: [{ scale: pressed ? 0.97 : 1 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <Text style={[styles.label, { color }]} numberOfLines={1}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 14.5,
    fontFamily: FONTS.bold,
  },
});
