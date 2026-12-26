// expo-notifications is used for LOCAL reminders only (src/services/notifier.native.ts).
// Its own config plugin also adds the iOS push entitlement (aps-environment), which requires the
// Push Notifications capability in the provisioning profile — and Expo applies that plugin
// automatically to every project that has the package installed.
//
// This plugin applies only the Android half (status-bar icon and its colour) and registers itself
// under the package's name, so the automatic one is skipped ("run once" by name). As a safety
// net it also removes the entitlement if anything else adds it.
const { createRunOncePlugin, withEntitlementsPlist } = require('expo/config-plugins');
const { withNotificationsAndroid } = require('expo-notifications/plugin/build/withNotificationsAndroid');
const { version } = require('expo-notifications/package.json');

const withLocalNotifications = (config, props = {}) => {
  config = withNotificationsAndroid(config, props);
  return withEntitlementsPlist(config, mod => {
    delete mod.modResults['aps-environment'];
    return mod;
  });
};

module.exports = createRunOncePlugin(withLocalNotifications, 'expo-notifications', version);
