import { Tabs } from 'expo-router';
import type { ComponentRef, Ref } from 'react';
import { View, type ColorValue } from 'react-native';
import { MotionPressable } from '@/features/MotionPressable';
import { useThemeTokens } from '@/hooks/use-theme';

function TabIcon({ kind, color }: { kind: 'map' | 'camera' | 'trips'; color: ColorValue }) {
  return (
    <View accessible={false} style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
      {kind === 'map' ? (
        <View style={{ flexDirection: 'row' }}>
          {[0, 1, 2].map((index) => (
            <View
              key={index}
              style={{
                width: 6,
                height: 15,
                borderWidth: 1.7,
                borderColor: color,
                borderRadius: 1.5,
                transform: [{ skewY: index === 1 ? '16deg' : '-16deg' }],
              }}
            />
          ))}
        </View>
      ) : kind === 'camera' ? (
        <View
          style={{
            width: 20,
            height: 15,
            borderWidth: 1.8,
            borderColor: color,
            borderRadius: 5,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <View
            style={{
              position: 'absolute',
              top: -4,
              width: 8,
              height: 4,
              borderWidth: 1.6,
              borderColor: color,
              borderBottomWidth: 0,
              borderTopLeftRadius: 2.5,
              borderTopRightRadius: 2.5,
            }}
          />
          <View style={{ width: 7, height: 7, borderRadius: 3.5, borderWidth: 1.6, borderColor: color }} />
        </View>
      ) : (
        <View
          style={{
            width: 16,
            height: 18,
            borderWidth: 1.8,
            borderColor: color,
            borderRadius: 4,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <View style={{ position: 'absolute', right: 4, top: 0, bottom: 0, width: 1.6, backgroundColor: color }} />
        </View>
      )}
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
          tabBarIcon: ({ color }) => <TabIcon kind="map" color={color ?? tokens.colors.text_muted} />,
        }}
      />
      <Tabs.Screen
        name="camera"
        options={{
          title: 'Camera',
          tabBarIcon: ({ color }) => <TabIcon kind="camera" color={color ?? tokens.colors.text_muted} />,
        }}
      />
      <Tabs.Screen
        name="trips"
        options={{
          title: 'Trips',
          tabBarIcon: ({ color }) => <TabIcon kind="trips" color={color ?? tokens.colors.text_muted} />,
        }}
      />
      {/*<Tabs.Screen name="friends" options={{ title: 'Friends', tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 22 }}>👥</Text> }}/>*/}
    </Tabs>
  );
}
