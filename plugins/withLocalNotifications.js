// expo-notifications is used for LOCAL reminders only (src/services/notifier.native.ts).
// Its own config plugin also adds the iOS push entitlement (aps-environment), which would
// require the Push Notifications capability in the provisioning profile. This plugin applies
// only the Android half: the status-bar icon and its colour.
const { withNotificationsAndroid } = require('expo-notifications/plugin/build/withNotificationsAndroid');

module.exports = function withLocalNotifications(config, props = {}) {
  return withNotificationsAndroid(config, props);
};
