import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONTS } from '../../theme/fonts';

export function EmptyState({ icon = 'sparkles-outline', title, subtitle, theme, actionLabel, onAction }) {
  return (
    <View style={styles.wrap}>
      <Ionicons name={icon} size={36} color={theme?.muted || '#90959E'} />
      {Boolean(title) && (
        <Text style={[styles.title, { color: theme?.ink || '#F6F7F6' }]}>{title}</Text>
      )}
      {Boolean(subtitle) && (
        <Text style={[styles.sub, { color: theme?.muted || '#90959E' }]}>{subtitle}</Text>
      )}
      {Boolean(actionLabel && onAction) && (
        <Pressable
          onPress={onAction}
          style={[styles.btn, { backgroundColor: theme?.accent || '#1D9BF0' }]}
        >
          <Text style={styles.btnText}>{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function ErrorState({ title = 'Something went wrong', subtitle, onRetry, theme }) {
  return (
    <EmptyState
      icon="alert-circle-outline"
      title={title}
      subtitle={subtitle}
      actionLabel={onRetry ? 'Retry' : undefined}
      onAction={onRetry}
      theme={theme}
    />
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingVertical: 48,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 15.5,
    fontFamily: FONTS.bold,
    textAlign: 'center',
  },
  sub: {
    fontSize: 13,
    fontFamily: FONTS.regular,
    textAlign: 'center',
    lineHeight: 19,
  },
  btn: {
    marginTop: 8,
    paddingVertical: 9,
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  btnText: {
    color: '#ffffff',
    fontSize: 13,
    fontFamily: FONTS.bold,
  },
});
