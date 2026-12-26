import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ScrollView, Alert, Pressable, Platform } from 'react-native';
import { TextInput, HelperText } from 'react-native-paper';
import * as Haptics from 'expo-haptics';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { RootStackParamList } from '../../navigation/types';
import { Generator } from '../../models/types';
import { saveGenerator, getGenerators, getWorkSessions } from '../../utils/storage';
import { generateId, formatDate, toLocalDateString, parseLocalDate, engineHoursOf, offsetForMeterReading } from '../../utils/calculations';
import { sessionElapsedMs } from '../../services/sessions';
import type { WorkSession } from '../../models/types';
import { useAppTheme } from '../../theme/useAppTheme';
import { ScreenHeader } from '../../components/ScreenHeader';
import { NativeForm } from '../../components/form/NativeForm';
import { KeyboardAvoidingForm } from '../../components/form/KeyboardAvoidingForm';
import { isIOS } from '../../theme/platform';
import { contentColumn } from '../../theme/layout';
import { useFuelFormat } from '../../contexts/FuelUnitContext';
import { roundDisplay, toDisplay, toStoredLitres } from '../../utils/units';
import { canAddGenerator, useEntitlements } from '../../monetization';

type AddGeneratorScreenProps = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'AddGenerator'>;
  route: RouteProp<RootStackParamList, 'AddGenerator'>;
};

export default function AddGeneratorScreen({ navigation, route }: AddGeneratorScreenProps) {
  const theme = useAppTheme();
  const { t, i18n } = useTranslation();
  const fuel = useFuelFormat();
  const { generatorId } = route.params || {};
  const isEdit = !!generatorId;
  const { lite, entitlements } = useEntitlements();

  const [name, setName] = useState('');
  const [model, setModel] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(toLocalDateString());
  const [tankText, setTankText] = useState('');
  // The tank as loaded (text shown + stored litres): an untouched field keeps the stored litres exactly.
  const [loadedTank, setLoadedTank] = useState<{ text: string; litres: number } | null>(null);
  const [existingGenerator, setExistingGenerator] = useState<Generator | null>(null);
  // Hour meter (3.4): typed as the generator's own reading, stored as an offset to the recorded sessions.
  const [meterText, setMeterText] = useState('');
  const [loadedMeter, setLoadedMeter] = useState('');
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);

  const onDateChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    setShowDatePicker(Platform.OS === 'ios');
    if (selectedDate) {
      setPurchaseDate(toLocalDateString(selectedDate));
    }
  };

  useEffect(() => {
    if (generatorId) {
      loadGenerator();
    }
  }, [generatorId]);

  const loadGenerator = async () => {
    try {
      const generators = await getGenerators();
      const gen = generators.find(g => g.id === generatorId);
      if (gen) {
        setExistingGenerator(gen);
        setName(gen.name);
        setModel(gen.model || '');
        setPurchaseDate(gen.purchaseDate);
        if (gen.tankCapacity) {
          const text = String(fuel.unit === 'gal' ? roundDisplay(toDisplay(gen.tankCapacity, 'gal')) : gen.tankCapacity);
          setTankText(text);
          setLoadedTank({ text, litres: gen.tankCapacity });
        } else {
          setTankText('');
        }
        const genSessions = await getWorkSessions(gen.id);
        setSessions(genSessions);
        // Shown only once a reading was entered; otherwise the field stays empty (hours = recorded sessions).
        if (gen.hoursOffset !== undefined) {
          const running = genSessions.find(s => s.isActive);
          const live = running ? sessionElapsedMs(running) / 3_600_000 : 0;
          const text = String(Math.round((engineHoursOf(gen, genSessions) + live) * 10) / 10);
          setMeterText(text);
          setLoadedMeter(text);
        }
      }
    } catch (error) {
      console.error('Error loading generator:', error);
      Alert.alert(t('common.error'), t('generator.loadError'));
    }
  };

  // Tank capacity (3.0) is optional; without it the fuel estimate is hidden.
  // Typed in the user's fuel unit, stored in litres.
  const tankValue = parseFloat(tankText.replace(',', '.'));
  const tankLitres = isNaN(tankValue) ? NaN : toStoredLitres(tankValue, fuel.unit);
  const tankInvalid = tankText.trim() !== '' && (isNaN(tankValue) || tankValue <= 0 || tankLitres > 10000);
  const tankCapacity =
    tankText.trim() && !tankInvalid ? (loadedTank && loadedTank.text === tankText ? loadedTank.litres : tankLitres) : undefined;

  const meterValue = parseFloat(meterText.replace(',', '.'));
  const meterInvalid = meterText.trim() !== '' && (isNaN(meterValue) || meterValue < 0 || meterValue > 1_000_000);
  /** Untouched field keeps the stored offset; a new reading is converted; an emptied field removes it. */
  const hoursOffsetToSave = (): number | undefined => {
    if (!meterText.trim() || meterInvalid) return undefined;
    if (meterText === loadedMeter) return existingGenerator?.hoursOffset;
    const running = sessions.find(s => s.isActive);
    return offsetForMeterReading(meterValue, sessions, running ? sessionElapsedMs(running) / 3_600_000 : 0);
  };

  const handleSave = async () => {
    setSubmitted(true);
    if (!name.trim() || tankInvalid || meterInvalid) {
      return;
    }

    // Lite edition: the limit applies to new generators only (Home normally stops earlier).
    if (!isEdit && !canAddGenerator(lite, entitlements, (await getGenerators()).length)) {
      navigation.replace('Upgrade', { reason: 'generators' });
      return;
    }

    try {
      const now = new Date().toISOString();
      const generator: Generator = {
        // Keep fields this version does not know about (written by a newer app on another device).
        ...(isEdit && existingGenerator ? existingGenerator : {}),
        id: isEdit && existingGenerator ? existingGenerator.id : generateId(),
        name: name.trim(),
        model: model.trim() || undefined,
        purchaseDate,
        tankCapacity: tankCapacity,
        hoursOffset: hoursOffsetToSave(),
        createdAt: isEdit && existingGenerator ? existingGenerator.createdAt : now,
        lastModified: now,
        syncStatus: 'pending',
      };

      await saveGenerator(generator);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigation.goBack();
    } catch (error) {
      Alert.alert(t('common.error'), t('generator.saveError'));
      console.error(error);
    }
  };

  const header = (
    <ScreenHeader
      title={isEdit ? t('generator.editTitle') : t('generator.addTitle')}
      leading="close"
      onLeadingPress={() => navigation.goBack()}
      actions={[
        { key: 'save', label: t('common.save'), icon: 'save', variant: 'done', onPress: handleSave, testID: 'save-generator' },
      ]}
      scrollEdge={isIOS}
    />
  );

  if (isIOS) {
    return (
      <>
        {header}
        <NativeForm
          sections={[
            {
              key: 'generator',
              error: submitted && !name.trim() ? t('generator.nameRequired') : undefined,
              fields: [
                {
                  kind: 'text',
                  key: 'name',
                  label: t('form.name'),
                  value: name,
                  onChange: setName,
                  placeholder: t('form.required'),
                  testID: 'input-generator-name',
                },
                {
                  kind: 'text',
                  key: 'model',
                  label: t('form.model'),
                  value: model,
                  onChange: setModel,
                  placeholder: t('form.optional'),
                  testID: 'input-generator-model',
                },
                { kind: 'date', key: 'purchaseDate', label: t('form.purchaseDate'), value: purchaseDate, onChange: setPurchaseDate },
              ],
            },
            {
              key: 'tank',
              footer: t('generator.tankHint'),
              error: submitted && tankInvalid ? t('generator.tankInvalid') : undefined,
              fields: [
                {
                  kind: 'text',
                  key: 'tank',
                  label: t('generator.tankLabel', { unit: fuel.unitLabel }),
                  value: tankText,
                  onChange: setTankText,
                  placeholder: t('form.optional'),
                  keyboard: 'decimal',
                  suffix: fuel.unitLabel,
                  testID: 'input-generator-tank',
                },
              ],
            },
            {
              key: 'meter',
              footer: t('generator.meterHint'),
              error: submitted && meterInvalid ? t('generator.meterInvalid') : undefined,
              fields: [
                {
                  kind: 'text',
                  key: 'meter',
                  label: t('form.meter'),
                  value: meterText,
                  onChange: setMeterText,
                  placeholder: t('form.optional'),
                  keyboard: 'decimal',
                  suffix: t('common.hoursAbbr'),
                  testID: 'input-generator-meter',
                },
              ],
            },
          ]}
        />
      </>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {header}

      <KeyboardAvoidingForm>
        <ScrollView contentContainerStyle={[styles.content, contentColumn]}>
          <TextInput
            mode="outlined"
            label={t('generator.nameLabel')}
            value={name}
            onChangeText={setName}
            placeholder={t('generator.namePlaceholder')}
            left={<TextInput.Icon icon="engine" />}
            error={submitted && !name.trim()}
            testID="input-generator-name"
            style={styles.input}
          />
          <HelperText type="error" visible={submitted && !name.trim()}>
            {t('generator.nameRequired')}
          </HelperText>

          <TextInput
            mode="outlined"
            label={t('generator.modelLabel')}
            value={model}
            onChangeText={setModel}
            placeholder={t('generator.modelPlaceholder')}
            left={<TextInput.Icon icon="tag" />}
            style={styles.input}
            testID="input-generator-model"
          />

          <Pressable onPress={() => setShowDatePicker(true)}>
            <View pointerEvents="none">
              <TextInput
                mode="outlined"
                label={t('generator.purchaseDateLabel')}
                value={formatDate(purchaseDate, i18n.language)}
                placeholder="YYYY-MM-DD"
                left={<TextInput.Icon icon="calendar" />}
                style={styles.input}
                editable={false}
              />
            </View>
          </Pressable>

          <TextInput
            mode="outlined"
            label={t('generator.tankLabel', { unit: fuel.unitLabel })}
            value={tankText}
            onChangeText={setTankText}
            keyboardType="decimal-pad"
            left={<TextInput.Icon icon="fuel" />}
            right={<TextInput.Affix text={fuel.unitLabel} />}
            error={submitted && tankInvalid}
            style={[styles.input, { marginTop: 4 }]}
            testID="input-generator-tank"
          />
          <HelperText type={submitted && tankInvalid ? 'error' : 'info'} visible>
            {submitted && tankInvalid ? t('generator.tankInvalid') : t('generator.tankHint')}
          </HelperText>

          <TextInput
            mode="outlined"
            label={t('generator.meterLabel')}
            value={meterText}
            onChangeText={setMeterText}
            keyboardType="decimal-pad"
            left={<TextInput.Icon icon="counter" />}
            right={<TextInput.Affix text={t('common.hoursAbbr')} />}
            error={submitted && meterInvalid}
            style={[styles.input, { marginTop: 4 }]}
            testID="input-generator-meter"
          />
          <HelperText type={submitted && meterInvalid ? 'error' : 'info'} visible>
            {submitted && meterInvalid ? t('generator.meterInvalid') : t('generator.meterHint')}
          </HelperText>

          {showDatePicker && (
            <DateTimePicker
              value={parseLocalDate(purchaseDate)}
              mode="date"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={onDateChange}
              maximumDate={new Date()}
            />
          )}
        </ScrollView>
      </KeyboardAvoidingForm>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingTop: 24,
  },
  input: {
    marginBottom: 4,
  },
});
