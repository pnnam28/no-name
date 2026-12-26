import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, ReduceMotion, ZoomIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlobeBackdrop } from '@/components/GlobeBackdrop';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { useThemeTokens } from '@/hooks/use-theme';

export function WelcomeScreen({ onSignIn, onSignUp }: { onSignIn: () => void; onSignUp: () => void }) {
  const tokens = useThemeTokens();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: tokens.colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Animated.View
          entering={FadeInDown.duration(360).reduceMotion(ReduceMotion.System)}
          style={styles.brand_row}>
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.35}
            style={[styles.brand, { color: tokens.colors.text_primary }]}>
            no-name
          </Text>
          <View style={[styles.brand_dot, { backgroundColor: tokens.colors.accent }]} />
        </Animated.View>
        <Animated.View
          entering={ZoomIn.delay(80).springify().damping(14).stiffness(190).reduceMotion(ReduceMotion.System)}
          style={styles.hero}>
          <GlobeBackdrop />
        </Animated.View>
        <View style={styles.copy}>
          <Animated.Text
            entering={FadeInDown.delay(180).duration(420).reduceMotion(ReduceMotion.System)}
            style={[styles.title, { color: tokens.colors.text_primary }]}>
            Little trips,{'\n'}kept cozy.
          </Animated.Text>
          <Animated.Text
            entering={FadeInDown.delay(260).duration(420).reduceMotion(ReduceMotion.System)}
            style={[styles.note, { color: tokens.colors.text_muted }]}>
            Routes, photos, and notes saved offline right on your phone.
          </Animated.Text>
          <Animated.View
            entering={FadeInDown.delay(340).duration(420).reduceMotion(ReduceMotion.System)}
            style={styles.actions}>
            <PrimaryButton label="Get started" onPress={onSignUp} />
            <PrimaryButton label="I have an account" onPress={onSignIn} secondary />
          </Animated.View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 24,
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    justifyContent: 'space-between',
  },
  brand_row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  brand: { fontFamily: 'Nunito', fontSize: 23, fontWeight: '900', letterSpacing: -0.4 },
  brand_dot: { width: 8, height: 8, borderRadius: 4, marginTop: 2 },
  hero: { flex: 1, justifyContent: 'center', alignItems: 'center', minHeight: 280, paddingVertical: 16 },
  copy: { gap: 10 },
  title: {
    fontFamily: 'Nunito',
    fontWeight: '900',
    fontSize: 32,
    lineHeight: 37,
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  note: {
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 22,
    maxWidth: 280,
    alignSelf: 'center',
    marginBottom: 8,
  },
  actions: { gap: 10 },
});
