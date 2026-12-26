import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, Alert, Pressable, Platform } from 'react-native';
import { TextInput, Button, HelperText } from 'react-native-paper';
import * as Haptics from 'expo-haptics';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useTranslation } from 'react-i18next';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/types';
import type { MaintenanceTask, ServiceRecord } from '../../models/types';
import { getGenerators, getMaintenanceTasks, getServiceRecords, getWorkSessions } from '../../utils/storage';
import { recordService, removeService } from '../../services/maintenance';
import { engineHoursOf, formatDate, generateId, parseLocalDate, toLocalDateString } from '../../utils/calculations';
import { useAppTheme } from '../../theme/useAppTheme';
import { DeleteConfirmDialog } from '../../components/DeleteConfirmDialog';
import { ScreenHeader } from '../../components/ScreenHeader';
import { NativeForm, type FormSection } from '../../components/form/NativeForm';
import { KeyboardAvoidingForm } from '../../components/form/KeyboardAvoidingForm';
import { FilterChips, GtText } from '../../components/gt';
import { isIOS } from '../../theme/platform';
import { contentColumn } from '../../theme/layout';

type Props = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'AddServiceRecord'>;
  route: RouteProp<RootStackParamList, 'AddServiceRecord'>;
};

const OTHER = 'other';
const parseNumber = (text: string) => parseFloat(text.replace(',', '.'));

/**
 * One entry of the service history (3.4): what was done, when, at how many engine hours, and
 * optionally what it cost. A record of a task keeps the task's "last service" in step
 * (services/maintenance.ts).
 */
export default function AddServiceRecordScreen({ navigation, route }: Props) {
  const theme = useAppTheme();
  const { t, i18n } = useTranslation();
  const { generatorId, recordId } = route.params;
  const isEditing = !!recordId;

  const [tasks, setTasks] = useState<MaintenanceTask[]>([]);
  const [taskId, setTaskId] = useState<string>(OTHER);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(toLocalDateString());
  const [hours, setHours] = useState('0');
  const [cost, setCost] = useState('');
  const [notes, setNotes] = useState('');
  const [existing, setExisting] = useState<ServiceRecord | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const [allTasks, records, sessions, generators] = await Promise.all([
          getMaintenanceTasks(generatorId),
          getServiceRecords(generatorId),
          getWorkSessions(generatorId),
          getGenerators(),
        ]);
        setTasks([...allTasks].sort((a, b) => a.title.localeCompare(b.title)));
        const record = recordId ? records.find(r => r.id === recordId) : undefined;
        if (record) {
          setExisting(record);
          setTaskId(record.taskId && allTasks.some(task => task.id === record.taskId) ? record.taskId : OTHER);
          setTitle(record.title);
          setDate(record.date);
          setHours(String(record.engineHours));
          setCost(record.cost != null ? String(record.cost) : '');
          setNotes(record.notes ?? '');
        } else {
          // A new record defaults to "now": today at the current engine hours.
          setHours(String(engineHoursOf(generators.find(g => g.id === generatorId) ?? {}, sessions)));
        }
      } catch (error) {
        console.error('Error loading service record:', error);
        Alert.alert(t('common.error'), t('service.loadError'));
      }
    };
    load();
  }, [generatorId, recordId]);

  const selectTask = (id: string) => {
    setTaskId(id);
    const task = tasks.find(m => m.id === id);
    if (task) setTitle(task.title);
  };

  const hoursValue = parseNumber(hours);
  const hoursInvalid = isNaN(hoursValue) || hoursValue < 0;
  const costValue = parseNumber(cost);
  const costInvalid = cost.trim() !== '' && (isNaN(costValue) || costValue < 0);
  const titleMissing = !title.trim();

  const handleSave = async () => {
    setSubmitted(true);
    if (titleMissing || hoursInvalid || costInvalid) return;
    try {
      const now = new Date().toISOString();
      const record: ServiceRecord = {
        ...(existing ?? {}),
        id: existing?.id ?? generateId(),
        generatorId,
        // A record whose task was deleted keeps pointing at it unless the user picks another one.
        taskId: taskId !== OTHER ? taskId : existing?.taskId && !tasks.some(task => task.id === existing.taskId) ? existing.taskId : undefined,
        title: title.trim(),
        date,
        engineHours: Math.round(hoursValue * 10) / 10,
        cost: cost.trim() ? costValue : undefined,
        notes: notes.trim() || undefined,
        createdAt: existing?.createdAt ?? now,
        lastModified: now,
        syncStatus: 'pending',
      };
      await recordService(record);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigation.goBack();
    } catch (error) {
      console.error(error);
      Alert.alert(t('common.error'), t('service.saveError'));
    }
  };

  const handleDelete = async () => {
    setShowDeleteDialog(false);
    if (!existing) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      await removeService(existing);
      navigation.goBack();
    } catch (error) {
      console.error(error);
      Alert.alert(t('common.error'), t('service.deleteError'));
    }
  };

  const onDateChange = (_event: DateTimePickerEvent, selected?: Date) => {
    setShowDatePicker(Platform.OS === 'ios');
    if (selected) setDate(toLocalDateString(selected));
  };

  const header = (
    <ScreenHeader
      title={isEditing ? t('service.editTitle') : t('service.addTitle')}
      leading="close"
      onLeadingPress={() => navigation.goBack()}
      actions={[{ key: 'save', label: t('common.save'), icon: 'save', variant: 'done', onPress: handleSave, testID: 'save-service-record' }]}
      scrollEdge={isIOS}
    />
  );

  const deleteDialog = (
    <DeleteConfirmDialog
      visible={showDeleteDialog}
      title={t('service.deleteTitle')}
      message={t('service.deleteConfirm')}
      onDismiss={() => setShowDeleteDialog(false)}
      onConfirm={handleDelete}
    />
  );

  const validationError =
    submitted && titleMissing
      ? t('service.titleRequired')
      : submitted && hoursInvalid
        ? t('service.hoursInvalid')
        : submitted && costInvalid
          ? t('service.costInvalid')
          : undefined;

  if (isIOS) {
    const sections: FormSection[] = [
      {
        key: 'what',
        footer: tasks.length > 0 ? t('service.taskHint') : undefined,
        error: submitted && titleMissing ? t('service.titleRequired') : undefined,
        fields: [
          ...(tasks.length > 0
            ? [
                {
                  kind: 'picker' as const,
                  key: 'task',
                  label: t('service.taskLabel'),
                  value: taskId,
                  options: [...tasks.map(task => ({ value: task.id, label: task.title })), { value: OTHER, label: t('service.other') }],
                  onChange: selectTask,
                },
              ]
            : []),
          {
            kind: 'text',
            key: 'title',
            label: t('form.whatDone'),
            value: title,
            onChange: setTitle,
            placeholder: t('service.titlePlaceholder'),
            testID: 'input-service-title',
          },
        ],
      },
      {
        key: 'when',
        error: submitted && !titleMissing ? validationError : undefined,
        fields: [
          { kind: 'date', key: 'date', label: t('form.date'), value: date, onChange: setDate },
          {
            kind: 'text',
            key: 'hours',
            label: t('form.engineHours'),
            value: hours,
            onChange: setHours,
            keyboard: 'decimal',
            suffix: t('common.hoursAbbr'),
            testID: 'input-service-hours',
          },
          {
            kind: 'text',
            key: 'cost',
            label: t('form.cost'),
            value: cost,
            onChange: setCost,
            placeholder: t('form.optional'),
            keyboard: 'decimal',
            testID: 'input-service-cost',
          },
        ],
      },
      {
        key: 'notes',
        title: t('form.notes'),
        fields: [{ kind: 'notes', key: 'notes', value: notes, onChange: setNotes, placeholder: t('service.notesPlaceholder') }],
      },
    ];
    if (isEditing) {
      sections.push({
        key: 'delete',
        fields: [{ kind: 'button', key: 'delete', label: t('service.deleteButton'), destructive: true, onPress: () => setShowDeleteDialog(true), testID: 'delete-service-record' }],
      });
    }
    return (
      <>
        {header}
        <NativeForm sections={sections} />
        {deleteDialog}
      </>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {header}
      <KeyboardAvoidingForm>
        <ScrollView contentContainerStyle={[styles.content, contentColumn]} keyboardShouldPersistTaps="handled">
          {tasks.length > 0 && (
            <View style={styles.taskPicker}>
              <GtText variant="caption" color={theme.gt.textMuted}>
                {t('service.taskLabel')}
              </GtText>
              <FilterChips
                options={[...tasks.map(task => ({ key: task.id, label: task.title })), { key: OTHER, label: t('service.other') }]}
                value={taskId}
                onChange={selectTask}
                accessibilityLabel={t('service.taskLabel')}
              />
              <GtText variant="caption" color={theme.gt.textMuted}>
                {t('service.taskHint')}
              </GtText>
            </View>
          )}

          <TextInput
            mode="outlined"
            label={t('service.titleLabel')}
            value={title}
            onChangeText={setTitle}
            placeholder={t('service.titlePlaceholder')}
            left={<TextInput.Icon icon="wrench" />}
            error={submitted && titleMissing}
            testID="input-service-title"
            style={styles.input}
          />

          <Pressable onPress={() => setShowDatePicker(true)}>
            <View pointerEvents="none">
              <TextInput
                mode="outlined"
                label={t('form.date')}
                value={formatDate(date, i18n.language)}
                left={<TextInput.Icon icon="calendar-check" />}
                style={styles.input}
                editable={false}
              />
            </View>
          </Pressable>
          {showDatePicker && (
            <DateTimePicker
              value={parseLocalDate(date)}
              mode="date"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={onDateChange}
              maximumDate={new Date()}
            />
          )}

          <TextInput
            mode="outlined"
            label={t('service.hoursLabel')}
            value={hours}
            onChangeText={setHours}
            keyboardType="decimal-pad"
            left={<TextInput.Icon icon="engine" />}
            right={<TextInput.Affix text={t('common.hoursAbbr')} />}
            error={submitted && hoursInvalid}
            testID="input-service-hours"
            style={styles.input}
          />

          <TextInput
            mode="outlined"
            label={t('service.costLabel')}
            value={cost}
            onChangeText={setCost}
            keyboardType="decimal-pad"
            left={<TextInput.Icon icon="cash" />}
            error={submitted && costInvalid}
            testID="input-service-cost"
            style={styles.input}
          />

          <HelperText type="error" visible={!!validationError} testID="service-error">
            {validationError ?? ''}
          </HelperText>

          <TextInput
            mode="outlined"
            label={t('workSession.notesLabel')}
            value={notes}
            onChangeText={setNotes}
            placeholder={t('service.notesPlaceholder')}
            left={<TextInput.Icon icon="note-text" />}
            multiline
            numberOfLines={4}
            testID="input-service-notes"
            style={styles.input}
          />

          {isEditing && (
            <Button
              mode="contained"
              buttonColor={theme.colors.error}
              textColor={theme.colors.onError}
              icon="delete"
              onPress={() => setShowDeleteDialog(true)}
              style={styles.deleteButton}
              contentStyle={styles.deleteButtonContent}
              testID="delete-service-record"
            >
              {t('service.deleteButton')}
            </Button>
          )}
        </ScrollView>
      </KeyboardAvoidingForm>
      {deleteDialog}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingTop: 24 },
  taskPicker: { gap: 6, marginBottom: 16 },
  input: { marginBottom: 8 },
  deleteButton: { marginTop: 16, marginBottom: 24 },
  deleteButtonContent: { paddingVertical: 4 },
});
