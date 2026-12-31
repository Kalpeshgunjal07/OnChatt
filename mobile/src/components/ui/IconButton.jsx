import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export function IconButton({
  name,
  size = 20,
  color,
  onPress,
  theme,
  accessibilityLabel,
  style,
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: theme?.surface2 || '#1E2024',
          borderColor: theme?.line || '#26292E',
          opacity: pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.95 : 1 }],
        },
        style,
      ]}
    >
      <Ionicons name={name} size={size} color={color || theme?.ink || '#F6F7F6'} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
