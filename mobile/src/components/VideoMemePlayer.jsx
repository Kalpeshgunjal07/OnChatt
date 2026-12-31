import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

export function VideoMemePlayer({
  uri,
  style,
  autoPlay = true,
  paused = false,
  loop = true,
  muted = false,
  nativeControls = true,
  allowsFullscreen = true,
  contentFit = 'cover',
}) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = loop;
    p.muted = muted;
    if (autoPlay && !paused) {
      p.play();
    }
  });

  useEffect(() => {
    try {
      if (paused) {
        player.pause();
      } else if (autoPlay) {
        player.play();
      }
    } catch {
      // Ignore if native player is already released during fast scroll
    }
  }, [paused, autoPlay, player]);

  useEffect(() => {
    try {
      Reflect.set(player, 'muted', muted);
    } catch {
      // Ignore if native player is already released
    }
  }, [muted, player]);

  return (
    <VideoView
      player={player}
      style={[styles.video, style]}
      surfaceType="textureView"
      contentFit={contentFit}
      nativeControls={nativeControls}
      allowsFullscreen={allowsFullscreen}
      allowsPictureInPicture={false}
    />
  );
}

const styles = StyleSheet.create({
  video: {
    width: '100%',
    height: 220,
    backgroundColor: '#0c0d12',
  },
});
