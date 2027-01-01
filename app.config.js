const google_ios_url_scheme = process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME?.trim();

const plugins = [
  'expo-router',
  [
    'expo-build-properties',
    {
      android: {
        minSdkVersion: 26,
      },
    },
  ],
  [
    'expo-splash-screen',
    {
      backgroundColor: '#F8F2E8',
      image: './assets/images/splash-icon.png',
      imageWidth: 76,
    },
  ],
  'expo-secure-store',
  'expo-sqlite',
  'expo-apple-authentication',
  './plugins/with-windows-cmake',
  [
    'expo-image-picker',
    {
      photosPermission:
        'Allow no name to select photos for your avatar and trip memories.',
      cameraPermission: 'Allow no name to take photos and record videos for your trip memories.',
      microphonePermission: 'Allow no name to record audio in trip memory videos.',
    },
  ],
  [
    'expo-camera',
    {
      cameraPermission: 'Allow no name to take photos and record videos for your trip memories.',
      microphonePermission: 'Allow no name to record audio in trip memory videos.',
      recordAudioAndroid: true,
    },
  ],
  'expo-video',
  [
    'expo-notifications',
    {
      color: '#D46D44',
      defaultChannel: 'default',
      enableRemoteNotifications: true,
      enableBackgroundRemoteNotifications: false,
    },
  ],
  '@rnmapbox/maps',
  [
    './plugins/with-expo-widgets',
    {
      bundleIdentifier: 'com.nonamev1.vivu.widgets',
      groupIdentifier: 'group.com.nonamev1.vivu',
      enablePushNotifications: false,
      enableAndroid: true,
      widgets: [
        {
          name: 'TripTrackingWidget',
          displayName: 'Trip Tracking',
          description: 'Shows your active trip, motion state, GPS accuracy, and recorded points.',
          android: {
            minWidth: 200,
            minHeight: 80,
            targetCellWidth: 4,
            targetCellHeight: 2,
            resizeMode: 'both',
            initialLayout: './src/map/tracking-widget.android.tsx',
          },
        },
      ],
    },
  ],
  [
    'expo-location',
    {
      locationWhenInUsePermission:
        'Allow no name to show your location on the map while you use the app.',
      locationAlwaysPermission:
        'Allow no name to track your trip route in the background while tracking is turned on.',
      locationAlwaysAndWhenInUsePermission:
        'Allow no name to track your trip route in the background while tracking is turned on.',
      motionUsagePermission:
        'Allow no name to detect walking, running, biking, driving, and flights so GPS tracking saves battery.',
      locationFullAccuracyPermission: false,
      isAndroidMotionActivityEnabled: true,
      isIosBackgroundLocationEnabled: true,
      isAndroidBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
    },
  ],
];

if (google_ios_url_scheme) {
  plugins.push([
    '@react-native-google-signin/google-signin',
    {
      iosUrlScheme: google_ios_url_scheme,
    },
  ]);
}

module.exports = {
  expo: {
    name: 'no-name',
    slug: 'vivu',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/images/icon.png',
    scheme: 'noname',
    userInterfaceStyle: 'automatic',
    updates: {
      url: "https://u.expo.dev/80b9fa53-2d26-4112-a790-5969a2204bf3",
    },

    runtimeVersion: {
      policy: "appVersion",
    },
    ios: {
      icon: './assets/images/icon.png',
      bundleIdentifier: 'com.nonamev1.vivu',
      usesAppleSignIn: true,
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        NSAppTransportSecurity: {
          NSAllowsLocalNetworking: true,
        },
      },
    },
    android: {
      package: 'com.nonamev1.vivu',
      adaptiveIcon: {
        backgroundColor: '#F8F2E8',
        foregroundImage: './assets/images/android-icon-foreground.png',
        backgroundImage: './assets/images/android-icon-background.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
      permissions: [
        'android.permission.CAMERA',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.ACCESS_FINE_LOCATION',
      ],
    },
    web: {
      output: 'static',
      favicon: './assets/images/favicon.png',
    },
    plugins,
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
    extra: {
      a: {
        asyncRoutes: {
          web: true,
        },
      },
      eas: {
        projectId: '80b9fa53-2d26-4112-a790-5969a2204bf3',
      },
    },
    owner: 'no-name-v1',
  },
};
