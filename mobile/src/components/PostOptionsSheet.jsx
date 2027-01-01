import React from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONTS } from '../theme/fonts';

export function PostOptionsSheet({
  visible,
  onClose,
  post,
  theme,
  apiUrl = '',
  authToken = '',
  onViewProfile,
  onReported,
  entityType = 'post',
  isOwner = false,
  extraOwnerActions = null,
}) {
  if (!visible || !post) return null;

  const handleReport = () => {
    onClose?.();
    if (apiUrl && authToken && post?.id != null) {
      fetch(`${apiUrl}/api/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          entity_type: entityType,
          entity_id: String(post.id),
          reason: 'Inappropriate content',
        }),
      }).catch(() => {});
    }
    onReported?.(post.id);
    Alert.alert('Post reported', 'This post has been hidden from your feed.');
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, borderColor: theme.line },
          ]}
          onStartShouldSetResponder={() => true}
        >
          <View style={[styles.handle, { backgroundColor: theme.line }]} />

          {!isOwner && (
            <Pressable
              onPress={() => {
                onClose?.();
                onViewProfile?.(post);
              }}
              style={styles.row}
            >
              <Ionicons name="person-circle-outline" size={22} color={theme.ink} />
              <Text style={[styles.rowText, { color: theme.ink }]}>View Profile</Text>
            </Pressable>
          )}

          {extraOwnerActions}

          {!isOwner && !extraOwnerActions && (
            <Pressable onPress={handleReport} style={styles.row}>
              <Ionicons name="flag-outline" size={21} color="#EF4444" />
              <Text style={[styles.rowText, { color: '#EF4444' }]}>
                Report this post
              </Text>
            </Pressable>
          )}
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 4,
  },
  rowText: {
    fontSize: 15,
    fontFamily: FONTS.semibold,
  },
});
