import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { FONTS } from '../theme/fonts';

export function CallsModal({
  visible,
  peer,
  callType = 'audio',
  isMock = true,
  theme,
  apiUrl,
  onEndCall,
}) {
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(callType === 'video');
  const [cameraOff, setCameraOff] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!visible) return undefined;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [visible]);

  const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onEndCall}>
      <View style={[styles.root, { backgroundColor: '#0B0C0E' }]}>
        {isMock && (
          <View style={styles.mockBanner}>
            <Text style={styles.mockText}>Mock Call Mode (LiveKit keys not configured)</Text>
          </View>
        )}

        <View style={styles.center}>
          <Avatar person={peer || { name: 'User' }} size={96} theme={theme} apiUrl={apiUrl} />
          <Text style={styles.name}>{peer?.name || 'OnChatt User'}</Text>
          <Text style={styles.timer}>{`${callType === 'video' ? 'Video' : 'Audio'} · ${mins}:${secs}`}</Text>
        </View>

        <View style={styles.controls}>
          <Pressable
            onPress={() => setMuted((m) => !m)}
            style={[styles.ctrlBtn, muted && styles.ctrlActive]}
          >
            <Ionicons name={muted ? 'mic-off' : 'mic'} size={24} color="#ffffff" />
          </Pressable>

          {callType === 'video' && (
            <Pressable
              onPress={() => setCameraOff((c) => !c)}
              style={[styles.ctrlBtn, cameraOff && styles.ctrlActive]}
            >
              <Ionicons name={cameraOff ? 'videocam-off' : 'videocam'} size={24} color="#ffffff" />
            </Pressable>
          )}

          <Pressable
            onPress={() => setSpeaker((s) => !s)}
            style={[styles.ctrlBtn, speaker && styles.ctrlActive]}
          >
            <Ionicons name={speaker ? 'volume-high' : 'volume-medium'} size={24} color="#ffffff" />
          </Pressable>

          <Pressable onPress={onEndCall} style={styles.endBtn}>
            <Ionicons name="call" size={26} color="#ffffff" style={{ transform: [{ rotate: '135deg' }] }} />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'space-between', paddingVertical: 64, paddingHorizontal: 24 },
  mockBanner: { alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(29,155,240,0.2)' },
  mockText: { color: '#60B8FF', fontSize: 12, fontFamily: FONTS.semibold },
  center: { alignItems: 'center', gap: 12 },
  name: { color: '#ffffff', fontSize: 22, fontFamily: FONTS.displayExtrabold },
  timer: { color: '#9CA3AF', fontSize: 14, fontFamily: FONTS.medium },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 20 },
  ctrlBtn: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#1E2024', alignItems: 'center', justifyContent: 'center' },
  ctrlActive: { backgroundColor: '#1D9BF0' },
  endBtn: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#E11D48', alignItems: 'center', justifyContent: 'center' },
});
