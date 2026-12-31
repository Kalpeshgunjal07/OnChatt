import { Ionicons } from '@expo/vector-icons';

export function VerifiedBadge({ size = 14, color = '#1D9BF0' }) {
  return <Ionicons name="checkmark-circle" size={size} color={color} />;
}
