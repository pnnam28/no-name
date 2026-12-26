import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useThemeTokens } from '@/hooks/use-theme';

interface MiniScene {
  sky: string;
  sun: string;
  hill_back: string;
  hill_front: string;
  water?: string;
}

const polaroid_scenes: MiniScene[] = [
  // Sage & terracotta hills (matches the camera's own hero print)
  { sky: '#F5E9D6', sun: '#EFC96E', hill_back: '#CF8462', hill_front: '#8FAA86' },
  // Quiet coastal bay
  { sky: '#D9E8EE', sun: '#F2CA74', hill_back: '#94B28F', hill_front: '#6997B0', water: '#7EB0C7' },
  // Warm pine sunset ridge
  { sky: '#F7DFCF', sun: '#E89B6E', hill_back: '#7C9B7A', hill_front: '#4E6B50' },
];

// Normalized positions measured from assets/images/clay/camera-base.png (512x512).
const flash_norm = { cx: 0.757, cy: 0.34, size: 0.14 };
const globe_norm = { cx: 0.514, cy: 0.494, size: 0.352 };
const slot_norm = { left: 0.278, width: 0.478, top: 0.768 };

// Animated instant camera-globe hero: globe sheen, real flash burst, and looping Polaroid print + drop.
export function GlobeBackdrop({ expanded = false }: { stickers?: boolean; expanded?: boolean }) {
  const tokens = useThemeTokens();
  const [scene_index, setSceneIndex] = useState(0);
  const timer_ref = useRef<ReturnType<typeof setInterval> | null>(null);

  const stage_size = expanded ? 248 : 226;
  const frame_size = expanded ? 268 : 244;
  const photo_width = stage_size * slot_norm.width;
  const photo_height = Math.round(photo_width * 0.74);

  const flash_opacity = useSharedValue(0);
  const flash_ring_scale = useSharedValue(0.6);
  const flash_ring_opacity = useSharedValue(0);
  const camera_squish = useSharedValue(1);
  const sheen_x = useSharedValue(-1);
  const print_y = useSharedValue(-photo_height - 14);
  const print_rotate = useSharedValue(0);
  const print_opacity = useSharedValue(0);

  const runFlashBurst = useCallback(() => {
    flash_opacity.set(
      withSequence(
        withTiming(1, { duration: 65, reduceMotion: ReduceMotion.System }),
        withTiming(0, { duration: 280, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System }),
      ),
    );
    flash_ring_scale.set(0.55);
    flash_ring_scale.set(
      withTiming(2.4, { duration: 360, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }),
    );
    flash_ring_opacity.set(
      withSequence(
        withTiming(0.85, { duration: 60, reduceMotion: ReduceMotion.System }),
        withTiming(0, { duration: 310, reduceMotion: ReduceMotion.System }),
      ),
    );
    camera_squish.set(
      withSequence(
        withTiming(0.965, { duration: 75, reduceMotion: ReduceMotion.System }),
        withSpring(1, { damping: 14, stiffness: 320, reduceMotion: ReduceMotion.System }),
      ),
    );
  }, [camera_squish, flash_opacity, flash_ring_opacity, flash_ring_scale]);

  const runPrintCycle = useCallback(
    (next_index: number) => {
      setSceneIndex(next_index);
      const drop_tilt = next_index % 2 === 0 ? 10 : -10;
      runFlashBurst();

      // Slide Polaroid smoothly out of slot, pause briefly, then tilt & drop away.
      print_rotate.set(0);
      print_opacity.set(1);
      print_y.set(-photo_height - 10);
      print_y.set(
        withDelay(
          180,
          withSequence(
            withTiming(0, { duration: 760, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }),
            withTiming(0, { duration: 1150, reduceMotion: ReduceMotion.System }),
            withTiming(76, { duration: 650, easing: Easing.in(Easing.cubic), reduceMotion: ReduceMotion.System }),
          ),
        ),
      );
      print_rotate.set(
        withDelay(
          2090,
          withTiming(drop_tilt, { duration: 650, easing: Easing.in(Easing.quad), reduceMotion: ReduceMotion.System }),
        ),
      );
      print_opacity.set(
        withDelay(
          2240,
          withTiming(0, { duration: 480, reduceMotion: ReduceMotion.System }),
        ),
      );
    },
    [photo_height, print_opacity, print_rotate, print_y, runFlashBurst],
  );

  useEffect(() => {
    // Gentle continuous sheen gliding over the round globe lens.
    sheen_x.set(
      withRepeat(
        withTiming(1.35, { duration: 3200, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
        -1,
        false,
      ),
    );
    let step = 0;
    const first_tick = setTimeout(() => {
      runPrintCycle(step);
      step += 1;
      timer_ref.current = setInterval(() => {
        runPrintCycle(step % polaroid_scenes.length);
        step += 1;
      }, 3900);
    }, 350);

    return () => {
      clearTimeout(first_tick);
      if (timer_ref.current) clearInterval(timer_ref.current);
    };
  }, [runPrintCycle, sheen_x]);

  const camera_style = useAnimatedStyle(() => ({
    transform: [{ scale: camera_squish.get() }],
  }));
  const flash_core_style = useAnimatedStyle(() => ({
    opacity: flash_opacity.get(),
  }));
  const flash_ring_style = useAnimatedStyle(() => ({
    opacity: flash_ring_opacity.get(),
    transform: [{ scale: flash_ring_scale.get() }],
  }));
  const sheen_style = useAnimatedStyle(() => ({
    transform: [{ translateX: sheen_x.get() * (stage_size * globe_norm.size) }, { rotate: '-24deg' }],
  }));
  const print_style = useAnimatedStyle(() => ({
    opacity: print_opacity.get(),
    transform: [{ translateY: print_y.get() }, { rotate: `${print_rotate.get()}deg` }],
  }));

  const scene = polaroid_scenes[scene_index];
  const flash_px = stage_size * flash_norm.size;
  const globe_px = stage_size * globe_norm.size;

  return (
    <View style={styles.stage}>
      <View
        style={[
          styles.halo,
          {
            width: frame_size + 24,
            height: frame_size + 24,
            borderRadius: (frame_size + 24) / 2,
            backgroundColor: tokens.colors.accent_soft,
          },
        ]}
      />
      <View
        style={[
          styles.frame,
          {
            width: frame_size,
            height: frame_size,
            borderRadius: frame_size / 2,
            backgroundColor: tokens.colors.surface,
            borderColor: tokens.colors.border,
          },
        ]}>
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel="Instant camera globe. Tap to take a quick flash photo."
          onPress={runFlashBurst}
          style={{ width: stage_size, height: stage_size }}>
          <Animated.View style={[{ width: stage_size, height: stage_size }, camera_style]}>
            {/* Polaroid slot clip layer sits right below the real dark slot line */}
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: stage_size * slot_norm.left,
                top: stage_size * slot_norm.top,
                width: photo_width,
                height: photo_height + 92,
                overflow: 'hidden',
                alignItems: 'center',
                zIndex: 3,
              }}>
              <Animated.View
                style={[
                  styles.polaroid,
                  {
                    width: photo_width - 2,
                    height: photo_height,
                    backgroundColor: '#F6EFE3',
                    borderColor: '#E1D5C3',
                  },
                  print_style,
                ]}>
                <View style={[styles.polaroid_art, { backgroundColor: scene.sky }]}>
                  <View style={[styles.mini_sun, { backgroundColor: scene.sun }]} />
                  <View style={[styles.mini_hill_back, { backgroundColor: scene.hill_back }]} />
                  <View style={[styles.mini_hill_front, { backgroundColor: scene.hill_front }]} />
                </View>
              </Animated.View>
            </View>

            {/* Grounded matte 3D clay camera body */}
            <Image
              source={require('../../assets/images/clay/camera-base.png')}
              style={{ width: stage_size, height: stage_size, zIndex: 2 }}
              resizeMode="contain"
            />

            {/* Soft moving light sheen clipped cleanly inside the globe lens */}
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: stage_size * globe_norm.cx - globe_px / 2,
                top: stage_size * globe_norm.cy - globe_px / 2,
                width: globe_px,
                height: globe_px,
                borderRadius: globe_px / 2,
                overflow: 'hidden',
                zIndex: 4,
              }}>
              <Animated.View style={[styles.globe_sheen, { height: globe_px * 1.6 }, sheen_style]} />
            </View>

            {/* Exact camera flash burst over the top-right butter-yellow bulb */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.flash_ring,
                {
                  left: stage_size * flash_norm.cx - flash_px / 2,
                  top: stage_size * flash_norm.cy - flash_px / 2,
                  width: flash_px,
                  height: flash_px,
                  borderRadius: flash_px / 2,
                },
                flash_ring_style,
              ]}
            />
            <Animated.View
              pointerEvents="none"
              style={[
                styles.flash_core,
                {
                  left: stage_size * flash_norm.cx - flash_px * 0.42,
                  top: stage_size * flash_norm.cy - flash_px * 0.42,
                  width: flash_px * 0.84,
                  height: flash_px * 0.84,
                  borderRadius: flash_px * 0.42,
                },
                flash_core_style,
              ]}
            />
          </Animated.View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center', justifyContent: 'center', width: '100%', minHeight: 280 },
  halo: { position: 'absolute', opacity: 0.65 },
  frame: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  globe_sheen: {
    position: 'absolute',
    top: -18,
    left: 0,
    width: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.36)',
    borderRadius: 9,
  },
  flash_core: {
    position: 'absolute',
    backgroundColor: '#FFFDF5',
    zIndex: 6,
  },
  flash_ring: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 240, 178, 0.55)',
    zIndex: 5,
  },
  polaroid: {
    borderRadius: 6,
    borderWidth: 1,
    padding: 5,
    paddingBottom: 14,
  },
  polaroid_art: {
    flex: 1,
    borderRadius: 3,
    overflow: 'hidden',
    position: 'relative',
  },
  mini_sun: {
    position: 'absolute',
    right: 10,
    top: 7,
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  mini_hill_back: {
    position: 'absolute',
    right: -12,
    bottom: -14,
    width: 72,
    height: 36,
    borderRadius: 36,
  },
  mini_hill_front: {
    position: 'absolute',
    left: -14,
    bottom: -16,
    width: 80,
    height: 34,
    borderRadius: 34,
  },
});
