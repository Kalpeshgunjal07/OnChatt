import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { AVATAR_LIST, DEFAULT_AVATAR } from '../../assets/avatars';
import { DEFAULT_API_URL, resolveMediaUrl } from '../data/seedData';

function pickDefaultAvatarSvg(person) {
  const seed = String(person?.id || person?.name || '');
  if (!seed) return DEFAULT_AVATAR;
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_LIST[hash % AVATAR_LIST.length];
}

export function Avatar({
  person,
  size = 44,
  online = false,
  theme,
  apiUrl = DEFAULT_API_URL,
}) {
  const [failedUri, setFailedUri] = useState('');
  const rawPhoto =
    person?.avatar_url ||
    person?.photoUrl ||
    (typeof person?.avatar === 'string' &&
    (person.avatar.startsWith('/') ||
      person.avatar.startsWith('http') ||
      person.avatar.startsWith('data:') ||
      person.avatar.startsWith('file:'))
      ? person.avatar
      : '');
  const photoUri = rawPhoto ? resolveMediaUrl(rawPhoto, apiUrl) : '';
  const showPhoto = Boolean(photoUri && failedUri !== photoUri);

  const borderColor = theme?.surface || '#ffffff';
  const green = theme?.green || '#16a34a';
  const innerSize = Math.max(0, size - 4);

  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: 'transparent',
          borderColor,
        },
      ]}
    >
      <View
        style={[
          styles.innerCircle,
          {
            width: innerSize,
            height: innerSize,
            borderRadius: innerSize / 2,
          },
        ]}
      >
        {showPhoto ? (
          <Image
            source={{ uri: photoUri }}
            style={styles.photo}
            resizeMode="cover"
            onError={() => setFailedUri(photoUri)}
          />
        ) : (
          <SvgXml
            xml={pickDefaultAvatarSvg(person)}
            width={innerSize}
            height={innerSize}
          />
        )}
      </View>
      {online && (
        <View
          style={[
            styles.onlineDot,
            {
              width: Math.max(10, Math.round(size * 0.25)),
              height: Math.max(10, Math.round(size * 0.25)),
              borderRadius: Math.max(5, Math.round(size * 0.125)),
              backgroundColor: green,
              borderColor,
            },
          ]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    position: 'relative',
  },
  innerCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  onlineDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    borderWidth: 2,
  },
});
