import { forwardRef, useState, type ComponentRef } from 'react';
import { Pressable, type PressableProps } from 'react-native';
import Animated, { FadeInDown, FadeOut, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Shared touch feedback. Existing handlers, disabled states and accessibility stay intact. */
export const MotionPressable = forwardRef<ComponentRef<typeof Pressable>, PressableProps>(function MotionPressable(
  { style, disabled, onPressIn, onPressOut, ...props }, ref,
) {
  const [pressed, setPressed] = useState(false);
  const scale = useSharedValue(1);
  const animated_style = useAnimatedStyle(() => ({ transform: [{ scale: disabled ? 1 : scale.get() }] }));
  return <AnimatedPressable {...props} ref={ref} disabled={disabled}
    onPressIn={event => {
      setPressed(true);
      scale.set(withTiming(0.955, { duration: 85, reduceMotion: ReduceMotion.System }));
      onPressIn?.(event);
    }}
    onPressOut={event => {
      setPressed(false);
      scale.set(withSpring(1, { damping: 14, stiffness: 320, reduceMotion: ReduceMotion.System }));
      onPressOut?.(event);
    }}
    style={[typeof style === 'function' ? style({ pressed: !disabled && pressed, hovered: false }) : style, animated_style]}
  />;
});

/** Only overlay content animates; the map and camera remain mounted underneath. */
export function MotionPanel(props: React.ComponentProps<typeof Animated.View>) {
  return <Animated.View entering={FadeInDown.duration(220).reduceMotion(ReduceMotion.System)}
    exiting={FadeOut.duration(120).reduceMotion(ReduceMotion.System)} {...props} />;
}
