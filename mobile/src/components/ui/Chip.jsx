import { Pressable, StyleSheet, Text } from 'react-native';
import { FONTS } from '../../theme/fonts';

export function Chip({ label, active = false, onPress, theme, style }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: active
            ? theme?.ink || '#F6F7F6'
            : theme?.surface2 || '#1E2024',
          borderColor: active ? theme?.ink || '#F6F7F6' : theme?.line || '#26292E',
          opacity: pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      <Text
        style={[
          styles.text,
          { color: active ? theme?.canvas || '#0B0C0E' : theme?.muted || '#90959E' },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  text: {
    fontSize: 12.5,
    fontFamily: FONTS.semibold,
  },
});
