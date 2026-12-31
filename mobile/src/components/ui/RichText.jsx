import { Linking, Text } from 'react-native';

const TOKEN_RE = /(#[\w\u0900-\u097F]+|@[a-zA-Z0-9._]+|https?:\/\/[^\s]+)/g;

export function RichText({ text = '', style, accentColor = '#1D9BF0', onPressHashtag, onPressMention, numberOfLines }) {
  const raw = String(text || '');
  const parts = raw.split(TOKEN_RE);

  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (part.startsWith('#') && part.length > 1) {
          return (
            <Text
              key={idx}
              style={{ color: accentColor, fontWeight: '600' }}
              onPress={() => onPressHashtag?.(part.slice(1))}
            >
              {part}
            </Text>
          );
        }
        if (part.startsWith('@') && part.length > 1) {
          return (
            <Text
              key={idx}
              style={{ color: accentColor, fontWeight: '600' }}
              onPress={() => onPressMention?.(part.slice(1))}
            >
              {part}
            </Text>
          );
        }
        if (part.startsWith('http://') || part.startsWith('https://')) {
          return (
            <Text
              key={idx}
              style={{ color: accentColor, textDecorationLine: 'underline' }}
              onPress={() => Linking.openURL(part).catch(() => {})}
            >
              {part}
            </Text>
          );
        }
        return <Text key={idx}>{part}</Text>;
      })}
    </Text>
  );
}
