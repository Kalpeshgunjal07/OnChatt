import { StyleSheet, View } from 'react-native';

export function SkeletonBox({ width = '100%', height = 16, borderRadius = 8, theme, style }) {
  return (
    <View
      style={[
        styles.box,
        {
          width,
          height,
          borderRadius,
          backgroundColor: theme?.surface2 || '#1E2024',
        },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  box: {
    opacity: 0.75,
  },
});
