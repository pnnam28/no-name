import { Tabs } from 'expo-router';
import { Image } from 'expo-image';
import type { ComponentRef, Ref } from 'react';
import { View } from 'react-native';
import { MotionPressable } from '@/features/MotionPressable';
import { useThemeTokens } from '@/hooks/use-theme';

const tab_icons = {
  map: require('../../../../assets/images/clay/map-spot.png'),
  camera: require('../../../../assets/images/clay/camera-spot.png'),
  trips: require('../../../../assets/images/clay/journal-spot.png'),
} as const;

function TabIcon({
  kind,
  focused,
}: {
  kind: 'map' | 'camera' | 'trips';
  focused: boolean;
}) {
  return (
    <View
      accessible={false}
      style={{
        width: 28,
        height: 28,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: focused ? 1 : 0.55,
        transform: [{ scale: focused ? 1.08 : 0.95 }],
      }}>
      <Image
        source={tab_icons[kind]}
        contentFit="contain"
        style={{ width: 26, height: 26 }}
      />
    </View>
  );
}

export default function MainTabs() {
  const tokens = useThemeTokens();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarButton: ({ ref: tab_ref, ...props }) => (
          <MotionPressable
            {...props}
            ref={tab_ref as Ref<ComponentRef<typeof MotionPressable>>}
            style={[props.style, { borderRadius: 18, overflow: 'hidden' }]}
          />
        ),
        tabBarActiveTintColor: tokens.colors.accent,
        tabBarInactiveTintColor: tokens.colors.text_muted,
        tabBarActiveBackgroundColor: tokens.colors.accent_soft,
        tabBarStyle: {
          backgroundColor: tokens.colors.surface,
          borderTopWidth: 1,
          borderTopColor: tokens.colors.border,
          paddingTop: 5,
        },
        tabBarItemStyle: {
          borderRadius: 18,
          marginHorizontal: 8,
          marginVertical: 4,
        },
        tabBarLabelStyle: {
          fontFamily: 'Nunito',
          fontWeight: '800',
          fontSize: 12,
        },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Map',
          tabBarIcon: ({ focused }) => <TabIcon kind="map" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="camera"
        options={{
          title: 'Camera',
          tabBarIcon: ({ focused }) => <TabIcon kind="camera" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="trips"
        options={{
          title: 'Trips',
          tabBarIcon: ({ focused }) => <TabIcon kind="trips" focused={focused} />,
        }}
      />
      {/*<Tabs.Screen name="friends" options={{ title: 'Friends', tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 22 }}>👥</Text> }}/>*/}
    </Tabs>
  );
}
