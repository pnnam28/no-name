import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { createVideoPlayer, type VideoThumbnail } from 'expo-video';

export interface MemoryThumbnailProps {
  uri: string | null | undefined;
  is_video?: boolean;
  cache_key?: string | null;
  size: number;
  border_radius?: number;
}

/**
 * Renders a photo thumbnail directly or generates a first-frame thumbnail for
 * videos using expo-video v58's built-in `generateThumbnailsAsync`.
 */
export function MemoryThumbnail({
  uri,
  is_video = false,
  cache_key,
  size,
  border_radius = 12,
}: MemoryThumbnailProps) {
  const [thumbnail, setThumbnail] = useState<VideoThumbnail | null>(null);

  useEffect(() => {
    if (!is_video || !uri) {
      return;
    }
    let active = true;
    let player: ReturnType<typeof createVideoPlayer> | null = null;
    try {
      player = createVideoPlayer(uri);
      void player
        .generateThumbnailsAsync([0.1], { maxWidth: 160, maxHeight: 160 })
        .then((frames) => {
          if (active && frames[0]) {
            setThumbnail(frames[0]);
          }
        })
        .catch(() => {
          // Keep fallback play badge if thumbnail extraction fails.
        });
    } catch {
      // Ignore invalid URIs and render the fallback badge.
    }
    return () => {
      active = false;
      try {
        player?.release();
      } catch {
        // Already released.
      }
    };
  }, [is_video, uri]);

  const container_style = {
    width: size,
    height: size,
    borderRadius: border_radius,
  };

  const image_style = {
    width: size,
    height: size,
  };

  if (is_video) {
    return (
      <View style={[styles.frame, container_style]}>
        {thumbnail ? (
          <Image
            source={thumbnail}
            contentFit="cover"
            style={image_style}
          />
        ) : null}
        <View style={styles.play_badge}>
          <Text style={styles.play_icon}>▶</Text>
        </View>
      </View>
    );
  }

  if (uri) {
    return (
      <View style={[styles.frame, container_style]}>
        <Image
          source={{ uri, cacheKey: cache_key || uri }}
          cachePolicy="memory-disk"
          contentFit="cover"
          style={image_style}
        />
      </View>
    );
  }

  return (
    <View style={[styles.frame, container_style]}>
      <Text style={styles.fallback_icon}>⌖</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    backgroundColor: '#F1E8DA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  play_badge: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(43, 36, 31, 0.56)',
    borderWidth: 1.25,
    borderColor: 'rgba(255, 253, 249, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  play_icon: {
    color: '#FFFDF9',
    fontSize: 9,
    marginLeft: 1.5,
  },
  fallback_icon: {
    color: '#75685D',
    fontSize: 16,
    fontWeight: '700',
  },
});
