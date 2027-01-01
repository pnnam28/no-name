const { createRunOncePlugin } = require('expo/config-plugins');
const withAndroidWidgets =
  require('expo-widgets/plugin/build/android/withAndroidWidgets').default;
const withIosWidgets =
  require('expo-widgets/plugin/build/ios/withIosWidgets').default;
const expo_widgets_pkg = require('expo-widgets/package.json');

// Wraps expo-widgets so Android-only widgets don't get broken by @expo/config
// turning `ios: null` into `ios: {}` (which emits invalid Swift `.supportedFamilies([.])`).
const withPlatformWidgets = (config, props = {}) => {
  const all_widgets = Array.isArray(props.widgets) ? props.widgets : [];
  const android_widgets = all_widgets.filter((widget) => Boolean(widget?.android));
  const ios_widgets = all_widgets.filter(
    (widget) =>
      Array.isArray(widget?.ios?.supportedFamilies) &&
      widget.ios.supportedFamilies.length > 0,
  );

  let next_config = config;
  if (props.enableAndroid) {
    next_config = withAndroidWidgets(next_config, {
      enablePushNotifications: props.enablePushNotifications ?? false,
      widgets: android_widgets,
    });
  }

  return withIosWidgets(next_config, {
    bundleIdentifier: props.bundleIdentifier,
    groupIdentifier: props.groupIdentifier,
    enablePushNotifications: props.enablePushNotifications ?? false,
    frequentUpdates: props.frequentUpdates ?? false,
    widgets: ios_widgets,
  });
};

module.exports = createRunOncePlugin(
  withPlatformWidgets,
  expo_widgets_pkg.name,
  expo_widgets_pkg.version,
);
