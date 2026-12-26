import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ScrollView, Alert, Platform, Linking, AppState } from 'react-native';
import {
  Card,
  Button,
  Text,
  List,
  Divider,
  Badge,
  Avatar,
  Surface,
  SegmentedButtons,
} from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { useTabBarOverlap } from '../../navigation/useTabBarOverlap';
import { ScreenHeader } from '../../components/ScreenHeader';
import { isIOS } from '../../theme/platform';
import Constants from 'expo-constants';
import { useAuth } from '../../hooks/useAuth';
import { useSync } from '../../hooks/useSync';
import { EmailAuthForm, useEmailAuth } from '../../components/EmailAuthForm';
import { NativeForm, type FormSection } from '../../components/form/NativeForm';
import { KeyboardAvoidingForm } from '../../components/form/KeyboardAvoidingForm';
import { DeleteAccountDialog } from '../../components/DeleteAccountDialog';
import { deleteAccount, AccountDeletionError } from '../../services/accountDeletion';
import { useAppTheme } from '../../theme/useAppTheme';
import { saveLanguage, getReminderSettings, DEFAULT_REMINDER_SETTINGS, LONG_RUN_OPTIONS, type ReminderSettings } from '../../utils/storage';
import {
  getReminderPermission,
  notificationsSupported,
  requestReminderPermission,
  updateReminderSettings,
  type NotificationPermission,
} from '../../services/reminders';
import { isUsingFirebaseEmulator } from '../../config/firebase';
import { appColors } from '../../theme';
import {
  signInWithEmail,
  signUpWithEmail,
  signInAnonymouslyUser,
  signInWithGoogleCredential,
  useGoogleAuth,
  getAccountKind,
} from '../../services/auth';
import { contentColumn } from '../../theme/layout';
import { NightRedSheet } from '../../components/NightRedSheet';
import { PageHeader, SquareButton, StatusBarScrim, useSnackbar } from '../../components/gt';
import { AdBanner, adsSupported, initAds, showPrivacyOptions, useEntitlements, usingTestAds } from '../../monetization';
import { FONT } from '../../theme/tokens';
import { useThemePreference } from '../../contexts/ThemePreferenceContext';
import { useFuelUnitPreference } from '../../contexts/FuelUnitContext';
import type { FuelUnit } from '../../utils/units';
import type { ThemePreference } from '../../utils/storage';

// Read once from the app config so the About section never lags behind app.json.
const APP_VERSION = Constants.expoConfig?.version ?? '';

export default function SettingsScreen() {
  const theme = useAppTheme();
  const tabBarOverlap = useTabBarOverlap();
  const { t, i18n } = useTranslation();
  const { user, signOut } = useAuth();
  const { syncStatus, pendingCount, performInitialSync, performManualSync } = useSync();

  const [signingIn, setSigningIn] = useState(false);
  const { preference: themePreference, setPreference: setThemePreference } = useThemePreference();
  const { unit: fuelUnit, setUnit: setFuelUnit } = useFuelUnitPreference();
  const [nightRedOpen, setNightRedOpen] = useState(false);
  const nightRed = <NightRedSheet visible={nightRedOpen} onClose={() => setNightRedOpen(false)} />;
  const { request, response, promptAsync, available: googleAvailable } = useGoogleAuth();
  const purchases = usePurchasesSection();
  const reminders = useRemindersSection();

  const handleLanguageChange = async (newLang: string) => {
    await i18n.changeLanguage(newLang);
    await saveLanguage(newLang);
  };

  useEffect(() => {
    if (response?.type === 'success') {
      const { id_token } = response.params;
      const idToken = id_token || response.authentication?.idToken;
      if (idToken) {
        handleGoogleSignIn(idToken);
      } else {
        console.error('No ID token found in OAuth response:', response.params);
        Alert.alert(t('common.error'), t('auth.failedToGetToken'));
      }
    } else if (response?.type === 'error') {
      console.error('OAuth error:', response.error);
      Alert.alert(t('common.error'), response.error?.message || t('auth.authFailed'));
    }
  }, [response]);

  const handleGoogleSignIn = async (idToken: string) => {
    try {
      setSigningIn(true);
      const signedIn = await signInWithGoogleCredential(idToken);
      await performInitialSync(signedIn.uid);
      Alert.alert(t('common.success'), t('settings.signedInSuccess'));
    } catch (error: any) {
      console.error('Google sign in error:', error);
      Alert.alert(t('common.error'), error.message || t('auth.failedToSignInWithGoogle'));
    } finally {
      setSigningIn(false);
    }
  };

  const handleAnonymousSignIn = async () => {
    try {
      setSigningIn(true);
      const signedIn = await signInAnonymouslyUser();
      await performInitialSync(signedIn.uid);
      Alert.alert(t('common.success'), t('settings.signedInAnonymously'));
    } catch (error: any) {
      console.error('Anonymous sign in error:', error);
      Alert.alert(t('common.error'), error.message || t('auth.failedToSignInAnonymously'));
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      Alert.alert(t('common.success'), t('settings.signedOutSuccess'));
    } catch (error: any) {
      console.error('Sign out error:', error);
      Alert.alert(t('common.error'), error.message || t('auth.failedToSignOut'));
    }
  };

  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const [deleting, setDeleting] = useState(false);

  const deletionMessage = (error: unknown): string => {
    const stage = error instanceof AccountDeletionError ? error.stage : 'cloud';
    return {
      password: t('settings.deleteAccountWrongPassword'),
      reauth: t('settings.deleteAccountReauth'),
      cloud: t('settings.deleteAccountCloudFailed'),
      account: t('settings.deleteAccountAccountFailed'),
    }[stage];
  };

  const runAccountDeletion = async (password?: string) => {
    setDeleting(true);
    setDeleteError(undefined);
    try {
      await deleteAccount({ password });
      setDeleteDialogVisible(false);
      Alert.alert(t('common.success'), t('settings.accountDeleted'));
    } catch (error) {
      console.error('Account deletion error:', error);
      const message = deletionMessage(error);
      if (error instanceof AccountDeletionError && error.stage === 'password') {
        setDeleteError(message); // keep the dialog open to retry
      } else {
        setDeleteDialogVisible(false);
      }
      Alert.alert(t('common.error'), message);
    } finally {
      setDeleting(false);
    }
  };

  /** iOS: system alert, then a secure-text prompt for email accounts; elsewhere a Material dialog. */
  const handleDeleteAccount = () => {
    const needsPassword = getAccountKind() === 'password';
    if (!isIOS) {
      setDeleteError(undefined);
      setDeleteDialogVisible(true);
      return;
    }
    Alert.alert(t('settings.deleteAccountTitle'), t('settings.deleteAccountMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.deleteAccountConfirm'),
        style: 'destructive',
        onPress: () => {
          if (!needsPassword) {
            runAccountDeletion();
            return;
          }
          Alert.prompt(
            t('settings.deleteAccountPasswordTitle'),
            t('settings.deleteAccountPasswordMessage', { email: user?.email ?? '' }),
            [
              { text: t('common.cancel'), style: 'cancel' },
              { text: t('settings.deleteAccountConfirm'), style: 'destructive', onPress: (value?: string) => runAccountDeletion(value ?? '') },
            ],
            'secure-text'
          );
        },
      },
    ]);
  };

  const handleManualSync = async () => {
    try {
      await performManualSync();
      Alert.alert(t('common.success'), t('settings.syncCompleted'));
    } catch (error: any) {
      console.error('Manual sync error:', error);
      Alert.alert(t('common.error'), error.message || t('settings.syncFailed'));
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    try {
      const signedIn = await signInWithEmail(email, password);
      await performInitialSync(signedIn.uid);
      Alert.alert(t('common.success'), t('settings.signedInSuccess'));
    } catch (error: any) {
      console.error('Email sign in error:', error);
      Alert.alert(t('common.error'), error.message || t('auth.failedToSignIn'));
      throw error;
    }
  };

  const handleEmailSignUp = async (email: string, password: string) => {
    try {
      const signedIn = await signUpWithEmail(email, password);
      await performInitialSync(signedIn.uid);
      Alert.alert(t('common.success'), t('settings.accountCreatedSuccess'));
    } catch (error: any) {
      console.error('Email sign up error:', error);
      Alert.alert(t('common.error'), error.message || t('auth.failedToCreateAccount'));
      throw error;
    }
  };

  const getSyncIcon = () => {
    switch (syncStatus) {
      case 'syncing': return 'cloud-sync';
      case 'synced': return 'cloud-check';
      case 'error': return 'cloud-alert';
      default: return 'cloud-outline';
    }
  };

  const getSyncColor = () => {
    switch (syncStatus) {
      case 'syncing': return theme.colors.primary;
      case 'synced': return theme.colors.tertiary;
      case 'error': return theme.colors.error;
      default: return theme.colors.onSurfaceVariant;
    }
  };

  const getSyncText = () => {
    switch (syncStatus) {
      case 'syncing': return t('settings.syncing');
      case 'synced': return t('settings.synced');
      case 'error': return t('settings.syncError');
      default: return t('settings.idle');
    }
  };

  if (isIOS) {
    return (
      <SettingsIOS
        user={user}
        syncText={getSyncText()}
        syncTone={syncStatus === 'error' ? 'error' : syncStatus === 'synced' ? 'accent' : 'muted'}
        syncing={syncStatus === 'syncing'}
        pendingCount={pendingCount}
        signingIn={signingIn}
        onAnonymousSignIn={handleAnonymousSignIn}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onSignOut={handleSignOut}
        onDeleteAccount={handleDeleteAccount}
        deleting={deleting}
        onSync={handleManualSync}
        language={i18n.language.split('-')[0]}
        onLanguageChange={handleLanguageChange}
        themePreference={themePreference}
        onThemeChange={setThemePreference}
        fuelUnit={fuelUnit}
        onFuelUnitChange={setFuelUnit}
        onNightRed={() => setNightRedOpen(true)}
        nightRed={nightRed}
        purchases={purchases}
        reminders={reminders}
      />
    );
  }

  // 3.0: flat sections with a hairline border instead of elevated rounded cards.
  // 3.0: the selected segment is ink-filled like FilterChips, not Material's tinted container.
  const inkSegments = (current: string, buttons: { value: string; label: string; testID: string }[]) =>
    buttons.map(b => ({
      ...b,
      checkedColor: theme.gt.bg,
      uncheckedColor: theme.gt.text,
      style: b.value === current ? { backgroundColor: theme.gt.text } : undefined,
    }));

  const sectionColors = { backgroundColor: 'transparent', borderColor: theme.gt.dark ? theme.gt.ruleStrong : theme.gt.rule };

  return (
    <View style={[styles.container, { backgroundColor: theme.gt.bg }]}>
      <KeyboardAvoidingForm>
        <ScrollView
          contentContainerStyle={[styles.content, contentColumn, { paddingBottom: tabBarOverlap + 16 }]}
        >
          <PageHeader title={t('settings.title')} summary={t('settings.appName') + ' ' + APP_VERSION} />
          <AdBanner />
          <Animated.View entering={FadeInDown.delay(0).springify()}>
            <List.Section>
              <List.Subheader style={[styles.sectionTitle, { color: theme.gt.textMuted }]}>{t('settings.account')}</List.Subheader>

              {!user ? (
                <Surface elevation={0} style={[styles.sectionCard, sectionColors]}>
                  <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 16 }}>
                    {t('settings.syncDescription')}
                  </Text>

                  <EmailAuthForm
                    onSignIn={handleEmailSignIn}
                    onSignUp={handleEmailSignUp}
                  />

                  {/* Google: native on Android, browser on web, not on iOS (guideline 4.8). Anonymous sign-in
                      stays hidden on Android (docs/STABILIZATION_PLAN.md S-14). */}
                  {(googleAvailable || Platform.OS !== 'android') && (
                    <>
                      <View style={styles.divider}>
                        <Divider style={styles.dividerLine} />
                        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, paddingHorizontal: 12 }}>
                          {t('common.or')}
                        </Text>
                        <Divider style={styles.dividerLine} />
                      </View>

                      {googleAvailable && (
                        <Button
                          mode="elevated"
                          icon="google"
                          onPress={() => promptAsync()}
                          disabled={!request || signingIn}
                          loading={signingIn}
                          style={styles.authButton}
                          contentStyle={styles.authButtonContent}
                        >
                          {t('settings.signInWithGoogle')}
                        </Button>
                      )}

                      {Platform.OS !== 'android' && (
                        <Button
                          mode="outlined"
                          icon="incognito"
                          onPress={handleAnonymousSignIn}
                          disabled={signingIn}
                          style={styles.authButton}
                          contentStyle={styles.authButtonContent}
                        >
                          {t('settings.signInAnonymously')}
                        </Button>
                      )}
                    </>
                  )}
                </Surface>
              ) : (
                <Surface elevation={0} style={[styles.sectionCard, sectionColors]}>
                  <Card mode="contained" style={{ backgroundColor: 'transparent' }}>
                    <Card.Title
                      title={user.email || t('settings.anonymousUser')}
                      subtitle={user.displayName || undefined}
                      titleVariant="titleMedium"
                      left={(props) => (
                        <Avatar.Text
                          {...props}
                          label={(user.email?.[0] || 'A').toUpperCase()}
                          style={{ backgroundColor: theme.colors.primary }}
                          color={theme.colors.onPrimary}
                        />
                      )}
                    />
                  </Card>

                  <Button
                    mode="outlined"
                    icon="logout"
                    onPress={handleSignOut}
                    style={styles.authButton}
                    contentStyle={styles.authButtonContent}
                    testID="sign-out"
                  >
                    {t('settings.signOut')}
                  </Button>
                  <Button
                    mode="text"
                    textColor={theme.colors.error}
                    icon="account-remove"
                    onPress={handleDeleteAccount}
                    disabled={deleting}
                    style={styles.authButton}
                    testID="delete-account"
                  >
                    {t('settings.deleteAccount')}
                  </Button>
                </Surface>
              )}
            </List.Section>
          </Animated.View>

          {user && (
            <Animated.View entering={FadeInDown.delay(100).springify()}>
              <List.Section>
                <List.Subheader style={[styles.sectionTitle, { color: theme.gt.textMuted }]}>{t('settings.sync')}</List.Subheader>
                <Surface elevation={0} style={[styles.sectionCard, sectionColors]}>
                  <List.Item
                    title={t('settings.status')}
                    description={getSyncText()}
                    left={(props) => (
                      <List.Icon {...props} icon={getSyncIcon()} color={getSyncColor()} />
                    )}
                  />
                  {pendingCount > 0 && (
                    <List.Item
                      title={t('settings.pendingChanges')}
                      description={t('settings.itemsWaitingSync', { count: pendingCount })}
                      left={(props) => <List.Icon {...props} icon="cloud-upload" />}
                      right={() => (
                        <Badge style={{ backgroundColor: theme.colors.primary, alignSelf: 'center' }}>
                          {pendingCount}
                        </Badge>
                      )}
                    />
                  )}
                  <Button
                    mode="contained"
                    icon="sync"
                    onPress={handleManualSync}
                    loading={syncStatus === 'syncing'}
                    disabled={syncStatus === 'syncing'}
                    style={{ marginTop: 8 }}
                    contentStyle={styles.authButtonContent}
                    testID="sync-now"
                  >
                    {t('settings.syncNow')}
                  </Button>
                </Surface>
              </List.Section>
            </Animated.View>
          )}

          <Animated.View entering={FadeInDown.delay(125).springify()}>
            <List.Section>
              <List.Subheader style={[styles.sectionTitle, { color: theme.gt.textMuted }]}>{t('settings.appearance')}</List.Subheader>
              <Surface elevation={0} style={[styles.sectionCard, sectionColors]}>
                <Text variant="labelLarge" style={{ marginBottom: 8 }}>
                  {t('settings.theme')}
                </Text>
                <SegmentedButtons
                  value={themePreference}
                  onValueChange={value => setThemePreference(value as ThemePreference)}
                  buttons={inkSegments(themePreference, [
                    { value: 'system', label: t('settings.themeSystem'), testID: 'theme-system' },
                    { value: 'light', label: t('settings.themeLight'), testID: 'theme-light' },
                    { value: 'dark', label: t('settings.themeDark'), testID: 'theme-dark' },
                  ])}
                />
                <Text variant="labelLarge" style={{ marginTop: 16, marginBottom: 8 }}>
                  {t('settings.fuelUnits')}
                </Text>
                <SegmentedButtons
                  value={fuelUnit}
                  onValueChange={value => setFuelUnit(value as FuelUnit)}
                  buttons={inkSegments(fuelUnit, [
                    { value: 'L', label: t('settings.fuelUnitLitres'), testID: 'fuel-unit-litres' },
                    { value: 'gal', label: t('settings.fuelUnitGallons'), testID: 'fuel-unit-gallons' },
                  ])}
                />
                <List.Item
                  title={t('settings.nightRed')}
                  onPress={() => setNightRedOpen(true)}
                  right={props => <List.Icon {...props} icon="chevron-right" />}
                  style={{ marginTop: 8, paddingHorizontal: 0 }}
                  testID="night-red"
                />
              </Surface>
            </List.Section>
          </Animated.View>

          {reminders && (
            <Animated.View entering={FadeInDown.delay(135).springify()}>
              <List.Section>
                <List.Subheader style={[styles.sectionTitle, { color: theme.gt.textMuted }]}>{t('settings.reminders')}</List.Subheader>
                <Surface elevation={0} style={[styles.sectionCard, sectionColors]} testID="reminders-section">
                  {reminders.permission !== 'granted' && (
                    <View style={{ gap: 8, marginBottom: 16 }}>
                      {reminders.permission === 'denied' && (
                        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                          {t('settings.remindersDenied')}
                        </Text>
                      )}
                      <SquareButton
                        kind="primary"
                        label={reminders.permission === 'denied' ? t('settings.remindersOpenSettings') : t('settings.remindersAllow')}
                        onPress={reminders.allow}
                        height={48}
                        testID="reminders-allow"
                      />
                    </View>
                  )}
                  <Text variant="labelLarge" style={{ marginBottom: 8 }}>
                    {t('settings.remindersMaintenance')}
                  </Text>
                  <SegmentedButtons
                    value={reminders.settings.maintenance ? 'on' : 'off'}
                    onValueChange={value => reminders.change({ maintenance: value === 'on' })}
                    buttons={inkSegments(reminders.settings.maintenance ? 'on' : 'off', [
                      { value: 'on', label: t('settings.remindersOn'), testID: 'reminders-maintenance-on' },
                      { value: 'off', label: t('settings.remindersOff'), testID: 'reminders-maintenance-off' },
                    ])}
                  />
                  <Text variant="labelLarge" style={{ marginTop: 16, marginBottom: 8 }}>
                    {t('settings.remindersLowFuel')}
                  </Text>
                  <SegmentedButtons
                    value={reminders.settings.lowFuel ? 'on' : 'off'}
                    onValueChange={value => reminders.change({ lowFuel: value === 'on' })}
                    buttons={inkSegments(reminders.settings.lowFuel ? 'on' : 'off', [
                      { value: 'on', label: t('settings.remindersOn'), testID: 'reminders-fuel-on' },
                      { value: 'off', label: t('settings.remindersOff'), testID: 'reminders-fuel-off' },
                    ])}
                  />
                  <Text variant="labelLarge" style={{ marginTop: 16, marginBottom: 8 }}>
                    {t('settings.remindersLongRun')}
                  </Text>
                  <SegmentedButtons
                    value={String(reminders.settings.longRunHours)}
                    onValueChange={value => reminders.change({ longRunHours: Number(value) })}
                    buttons={inkSegments(
                      String(reminders.settings.longRunHours),
                      LONG_RUN_OPTIONS.map(hours => ({
                        value: String(hours),
                        label: hours === 0 ? t('settings.remindersOff') : t('settings.remindersHoursOption', { hours }),
                        testID: `reminders-long-run-${hours}`,
                      })),
                    )}
                  />
                  <Text variant="bodySmall" style={{ marginTop: 12, color: theme.colors.onSurfaceVariant }}>
                    {t('settings.remindersHint')}
                  </Text>
                </Surface>
              </List.Section>
            </Animated.View>
          )}

          {purchases && (
            <Animated.View entering={FadeInDown.delay(120).springify()}>
              <List.Section>
                <List.Subheader style={[styles.sectionTitle, { color: theme.gt.textMuted }]}>{t('settings.purchases')}</List.Subheader>
                <Surface elevation={0} style={[styles.sectionCard, sectionColors, { gap: 12 }]} testID="purchases-section">
                  <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="purchases-status">
                    {purchases.status ?? t('settings.purchasesHint')}
                  </Text>
                  {!purchases.ownedAll && (
                    <SquareButton kind="primary" label={t('settings.purchasesOpen')} onPress={purchases.open} height={48} testID="open-upgrade" />
                  )}
                  <SquareButton kind="outline" label={t('settings.restorePurchases')} onPress={purchases.restore} disabled={purchases.busy} height={44} testID="restore-purchases-settings" />
                  {purchases.privacyOptions && (
                    <List.Item
                      title={t('settings.privacyOptions')}
                      onPress={showPrivacyOptions}
                      right={props => <List.Icon {...props} icon="chevron-right" />}
                      style={{ paddingHorizontal: 0 }}
                      testID="ad-privacy-options"
                    />
                  )}
                </Surface>
              </List.Section>
            </Animated.View>
          )}

          <Animated.View entering={FadeInDown.delay(150).springify()}>
            <List.Section>
              <List.Subheader style={[styles.sectionTitle, { color: theme.gt.textMuted }]}>{t('settings.language')}</List.Subheader>
              <Surface elevation={0} style={[styles.sectionCard, sectionColors]}>
                <SegmentedButtons
                  value={i18n.language.split('-')[0]}
                  onValueChange={handleLanguageChange}
                  buttons={inkSegments(i18n.language.split('-')[0], [
                    { value: 'en', label: t('settings.english'), testID: 'lang-en' },
                    { value: 'uk', label: t('settings.ukrainian'), testID: 'lang-uk' },
                  ])}
                />
              </Surface>
            </List.Section>
          </Animated.View>

          <Animated.View entering={FadeInDown.delay(200).springify()}>
            <List.Section>
              <List.Subheader style={[styles.sectionTitle, { color: theme.gt.textMuted }]}>{t('settings.about')}</List.Subheader>
              <Surface elevation={0} style={[styles.sectionCard, sectionColors]}>
                <List.Item
                  title={t('settings.appName')}
                  description={t('settings.version', { version: APP_VERSION })}
                  left={(props) => <List.Icon {...props} icon="information" />}
                />
                {purchases && usingTestAds && (
                  <List.Item
                    title={t('settings.testAdsTitle')}
                    description={t('settings.testAdsDescription')}
                    left={(props) => <List.Icon {...props} icon="test-tube" color={appColors.warning} />}
                  />
                )}
                {isUsingFirebaseEmulator && (
                  <List.Item
                    title={t('settings.emulatorTitle')}
                    description={t('settings.emulatorDescription')}
                    left={(props) => <List.Icon {...props} icon="test-tube" color={appColors.warning} />}
                  />
                )}
              </Surface>
            </List.Section>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingForm>
      <StatusBarScrim />
      {nightRed}
      <DeleteAccountDialog
        visible={deleteDialogVisible}
        email={user?.email}
        needsPassword={!!user && getAccountKind() === 'password'}
        busy={deleting}
        error={deleteError}
        onDismiss={() => setDeleteDialogVisible(false)}
        onConfirm={runAccountDeletion}
      />
    </View>
  );
}

interface SettingsIOSProps {
  user: ReturnType<typeof useAuth>['user'];
  syncText: string;
  syncTone: 'accent' | 'muted' | 'error';
  syncing: boolean;
  pendingCount: number;
  signingIn: boolean;
  onAnonymousSignIn: () => void;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (email: string, password: string) => Promise<void>;
  onSignOut: () => void;
  onDeleteAccount: () => void;
  deleting: boolean;
  onSync: () => void;
  language: string;
  onLanguageChange: (language: string) => void;
  themePreference: ThemePreference;
  onThemeChange: (preference: ThemePreference) => void;
  fuelUnit: FuelUnit;
  onFuelUnitChange: (unit: FuelUnit) => void;
  onNightRed: () => void;
  nightRed: React.ReactNode;
  purchases: PurchasesSection | null;
  reminders: RemindersSection | null;
}

interface RemindersSection {
  settings: ReminderSettings;
  permission: NotificationPermission;
  change: (patch: Partial<ReminderSettings>) => void;
  /** Ask for the permission, or open the system settings once it was refused. */
  allow: () => void;
}

/** Reminder settings and the notification permission; null where local notifications do not exist (web). */
function useRemindersSection(): RemindersSection | null {
  const [settings, setSettings] = useState<ReminderSettings>(DEFAULT_REMINDER_SETTINGS);
  const [permission, setPermission] = useState<NotificationPermission>('undetermined');
  useEffect(() => {
    if (!notificationsSupported) return;
    getReminderSettings().then(setSettings);
    const refresh = () => getReminderPermission().then(setPermission);
    refresh();
    // Coming back from the system settings (or the system prompt) may have changed the permission.
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, []);
  if (!notificationsSupported) return null;
  return {
    settings,
    permission,
    change: patch => {
      const next = { ...settings, ...patch };
      setSettings(next);
      updateReminderSettings(next).catch(error => console.error(error));
    },
    allow: () => {
      if (permission === 'denied') Linking.openSettings().catch(() => undefined);
      else requestReminderPermission().then(setPermission).catch(error => console.error(error));
    },
  };
}

interface PurchasesSection {
  /** Owned-state line, or null while nothing is owned (the hint is shown instead). */
  status: string | null;
  ownedAll: boolean;
  busy: boolean;
  privacyOptions: boolean;
  open: () => void;
  restore: () => void;
}

/** The lite edition's Purchases section state; null in the full edition (no section at all). */
function usePurchasesSection(): PurchasesSection | null {
  const { t } = useTranslation();
  const navigation = useNavigation<any>();
  const snackbar = useSnackbar();
  const { lite, entitlements, busy, restore } = useEntitlements();
  const [privacyOptions, setPrivacyOptions] = useState(false);
  useEffect(() => {
    if (!lite || !adsSupported || entitlements.noAds) return;
    initAds().then(s => setPrivacyOptions(s.privacyOptionsRequired));
  }, [lite, entitlements.noAds]);
  if (!lite) return null;
  const ownedAll = entitlements.noAds && entitlements.unlimited;
  const status = ownedAll
    ? t('settings.purchasesOwnedAll')
    : entitlements.noAds
      ? t('settings.purchasesOwnedAds')
      : entitlements.unlimited
        ? t('settings.purchasesOwnedLimits')
        : null;
  return {
    status,
    ownedAll,
    busy,
    privacyOptions,
    open: () => navigation.navigate('Upgrade'),
    restore: async () => {
      try {
        const count = await restore();
        snackbar.show({ message: count > 0 ? t('upgrade.restored') : t('upgrade.nothingToRestore'), testID: 'snackbar-restored' });
      } catch (error) {
        console.warn('Restore failed:', error);
        Alert.alert(t('common.error'), t('upgrade.purchaseError'));
      }
    },
  };
}

/** iOS: the Reminders section of the native form. */
function remindersFormSection(r: RemindersSection, t: (key: string, options?: Record<string, unknown>) => string): FormSection {
  const onOff = [
    { value: 'on', label: t('settings.remindersOn') },
    { value: 'off', label: t('settings.remindersOff') },
  ];
  return {
    key: 'reminders',
    title: t('settings.reminders'),
    footer: r.permission === 'denied' ? `${t('settings.remindersDenied')} ${t('settings.remindersHint')}` : t('settings.remindersHint'),
    fields: [
      ...(r.permission !== 'granted'
        ? [
            {
              kind: 'button' as const,
              key: 'allow',
              label: r.permission === 'denied' ? t('settings.remindersOpenSettings') : t('settings.remindersAllow'),
              onPress: r.allow,
              testID: 'reminders-allow',
            },
          ]
        : []),
      {
        kind: 'picker',
        key: 'remindersMaintenance',
        label: t('settings.remindersMaintenance'),
        value: r.settings.maintenance ? 'on' : 'off',
        options: onOff,
        onChange: value => r.change({ maintenance: value === 'on' }),
      },
      {
        kind: 'picker',
        key: 'remindersLowFuel',
        label: t('settings.remindersLowFuel'),
        value: r.settings.lowFuel ? 'on' : 'off',
        options: onOff,
        onChange: value => r.change({ lowFuel: value === 'on' }),
      },
      {
        kind: 'picker',
        key: 'remindersLongRun',
        label: t('settings.remindersLongRun'),
        value: String(r.settings.longRunHours),
        options: LONG_RUN_OPTIONS.map(hours => ({
          value: String(hours),
          label: hours === 0 ? t('settings.remindersOff') : t('settings.remindersHoursOption', { hours }),
        })),
        onChange: value => r.change({ longRunHours: Number(value) }),
      },
    ],
  };
}

/** iOS: Settings as a native grouped form (SwiftUI Form) under the large-title bar. */
function SettingsIOS(props: SettingsIOSProps) {
  const { t } = useTranslation();
  const { gt } = useAppTheme();
  const { user } = props;
  const emailAuth = useEmailAuth({ onSignIn: props.onEmailSignIn, onSignUp: props.onEmailSignUp });
  const busy = emailAuth.loading || props.signingIn;
  // The lite edition's banner sits between the bar and the form. A transparent bar would put it under
  // the large title (the native bar tracks only a scroll view that comes first), so with a possible
  // banner the bar is opaque and the content starts below it. Decided up front, not when an ad loads,
  // so the bar does not change style under the user.
  const { lite, entitlements } = useEntitlements();
  const mayShowBanner = lite && !entitlements.noAds && adsSupported;

  const sections: FormSection[] = user
    ? [
        {
          key: 'account',
          title: t('settings.account'),
          fields: [
            { kind: 'info', key: 'user', label: user.email || t('settings.anonymousUser'), value: user.displayName || '' },
            {
              kind: 'button',
              key: 'signOut',
              label: t('settings.signOut'),
              destructive: true,
              systemImage: 'rectangle.portrait.and.arrow.right',
              onPress: props.onSignOut,
              testID: 'sign-out',
            },
          ],
        },
        {
          key: 'deleteAccount',
          footer: t('settings.deleteAccountMessage'),
          fields: [
            {
              kind: 'button',
              key: 'deleteAccount',
              label: t('settings.deleteAccount'),
              destructive: true,
              systemImage: 'trash',
              disabled: props.deleting,
              onPress: props.onDeleteAccount,
              testID: 'delete-account',
            },
          ],
        },
        {
          key: 'sync',
          title: t('settings.sync'),
          fields: [
            { kind: 'info', key: 'status', label: t('settings.status'), value: props.syncText, tone: props.syncTone },
            ...(props.pendingCount > 0
              ? [
                  {
                    kind: 'info' as const,
                    key: 'pending',
                    label: t('settings.pendingChanges'),
                    value: String(props.pendingCount),
                  },
                ]
              : []),
            {
              kind: 'button',
              key: 'syncNow',
              label: t('settings.syncNow'),
              systemImage: 'arrow.clockwise',
              disabled: props.syncing,
              onPress: props.onSync,
              testID: 'sync-now',
            },
          ],
        },
      ]
    : [
        {
          key: 'account',
          title: emailAuth.isSignUp ? t('auth.createAccount') : t('auth.signInEmail'),
          footer: t('settings.syncDescription'),
          fields: [
            {
              kind: 'text',
              key: 'email',
              label: t('auth.email'),
              value: emailAuth.email,
              onChange: emailAuth.setEmail,
              placeholder: 'name@example.com',
              keyboard: 'email',
              testID: 'input-email',
            },
            {
              kind: 'text',
              key: 'password',
              label: t('auth.password'),
              value: emailAuth.password,
              onChange: emailAuth.setPassword,
              placeholder: t('form.required'),
              secure: true,
              testID: 'input-password',
            },
            {
              kind: 'button',
              key: 'submit',
              label: emailAuth.isSignUp ? t('auth.createAccount') : t('auth.signIn'),
              disabled: busy,
              onPress: emailAuth.submit,
              testID: 'auth-submit',
            },
            {
              kind: 'button',
              key: 'toggle',
              label: emailAuth.isSignUp ? t('auth.alreadyHaveAccount') : t('auth.dontHaveAccount'),
              disabled: busy,
              onPress: emailAuth.toggleMode,
              testID: 'auth-toggle-mode',
            },
          ],
        },
        {
          key: 'otherSignIn',
          fields: [
            {
              kind: 'button',
              key: 'anonymous',
              label: t('settings.signInAnonymously'),
              disabled: busy,
              onPress: props.onAnonymousSignIn,
            },
          ],
        },
      ];

  if (props.purchases) {
    const p = props.purchases;
    sections.push({
      key: 'purchases',
      title: t('settings.purchases'),
      footer: p.status ?? t('settings.purchasesHint'),
      fields: [
        ...(p.ownedAll ? [] : [{ kind: 'button' as const, key: 'open', label: t('settings.purchasesOpen'), onPress: p.open, testID: 'open-upgrade' }]),
        { kind: 'button', key: 'restore', label: t('settings.restorePurchases'), disabled: p.busy, onPress: p.restore, testID: 'restore-purchases-settings' },
        ...(p.privacyOptions ? [{ kind: 'button' as const, key: 'privacy', label: t('settings.privacyOptions'), onPress: () => showPrivacyOptions() }] : []),
      ],
    });
  }

  sections.push(
    {
      key: 'appearance',
      title: t('settings.appearance'),
      fields: [
        {
          kind: 'picker',
          key: 'theme',
          label: t('settings.theme'),
          value: props.themePreference,
          options: [
            { value: 'system', label: t('settings.themeSystem') },
            { value: 'light', label: t('settings.themeLight') },
            { value: 'dark', label: t('settings.themeDark') },
          ],
          onChange: value => props.onThemeChange(value as ThemePreference),
        },
        {
          kind: 'picker',
          key: 'fuelUnit',
          label: t('settings.fuelUnits'),
          value: props.fuelUnit,
          options: [
            { value: 'L', label: t('settings.fuelUnitLitres') },
            { value: 'gal', label: t('settings.fuelUnitGallons') },
          ],
          onChange: value => props.onFuelUnitChange(value as FuelUnit),
        },
        { kind: 'button', key: 'nightRed', label: t('settings.nightRed'), onPress: props.onNightRed, testID: 'night-red' },
      ],
    },
    ...(props.reminders ? [remindersFormSection(props.reminders, t)] : []),
    {
      key: 'language',
      fields: [
        {
          kind: 'picker',
          key: 'language',
          label: t('settings.language'),
          value: props.language,
          options: [
            { value: 'en', label: t('settings.english') },
            { value: 'uk', label: t('settings.ukrainian') },
          ],
          onChange: props.onLanguageChange,
        },
      ],
    },
    {
      key: 'about',
      title: t('settings.about'),
      footer: isUsingFirebaseEmulator ? t('settings.emulatorDescription') : props.purchases && usingTestAds ? t('settings.testAdsDescription') : undefined,
      fields: [{ kind: 'info', key: 'version', label: t('settings.appName'), value: APP_VERSION }],
    }
  );

  return (
    <>
      <ScreenHeader title={t('settings.title')} largeTitle scrollEdge={!mayShowBanner} barBackground={gt.bg} />
      {mayShowBanner && <AdBanner />}
      <NativeForm sections={sections} />
      {props.nightRed}
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerTitle: {
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: 20,
  },
  sectionTitle: {
    fontSize: 13,
    fontFamily: FONT.sans500,
    paddingHorizontal: 0,
  },
  sectionCard: {
    borderRadius: 0,
    borderWidth: 1,
    padding: 16,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
  },
  dividerLine: {
    flex: 1,
  },
  authButton: {
    marginTop: 8,
  },
  authButtonContent: {
    paddingVertical: 4,
  },
});
