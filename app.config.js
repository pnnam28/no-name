const google_ios_url_scheme = process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME?.trim();

const plugins = [
  'expo-router',
  [
    'expo-splash-screen',
    {
      backgroundColor: '#208AEF',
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
  '@rnmapbox/maps',
  [
    'expo-location',
    {
      locationWhenInUsePermission:
        'Allow no name to show your location on the map while you use the app.',
      locationAlwaysPermission:
        'Allow no name to track your trip route in the background while tracking is turned on.',
      locationAlwaysAndWhenInUsePermission:
        'Allow no name to track your trip route in the background while tracking is turned on.',
      motionUsagePermission: false,
      locationFullAccuracyPermission: false,
      isAndroidMotionActivityEnabled: false,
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
    userInterfaceStyle: 'light',
    ios: {
      icon: './assets/expo.icon',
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
        backgroundColor: '#E6F4FE',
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
