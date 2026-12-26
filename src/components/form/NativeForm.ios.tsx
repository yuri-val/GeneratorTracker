import React, { createContext, useContext, useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  Host,
  Form,
  Section,
  TextField,
  SecureField,
  LabeledContent,
  DatePicker,
  Text,
  Button,
  Picker,
  HStack,
  useNativeState,
  type TextFieldProps,
} from '@expo/ui/swift-ui';
import {
  accessibilityIdentifier,
  foregroundStyle,
  keyboardType,
  lineLimit,
  multilineTextAlignment,
  pickerStyle,
  scrollDismissesKeyboard,
  tag,
  textInputAutocapitalization,
  autocorrectionDisabled,
  tint,
  monospacedDigit,
  disabled,
  scrollContentBackground,
  background,
  listRowBackground,
  font,
} from '@expo/ui/swift-ui/modifiers';
import { useAppTheme } from '../../theme/useAppTheme';
import { contentColumn } from '../../theme/layout';
import { parseLocalDate, toLocalDateString } from '../../utils/calculations';
import type { FormField, FormSection } from './types';

export type { FormField, FormSection } from './types';

const KEYBOARD = {
  default: 'default',
  decimal: 'decimal-pad',
  number: 'numeric',
  email: 'email-address',
} as const;

const timeToDate = (time: string): Date => {
  const [hours, minutes] = time.split(':').map(Number);
  const date = new Date();
  date.setHours(hours || 0, minutes || 0, 0, 0);
  return date;
};

const dateToTime = (date: Date): string =>
  `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;

type Blurrable = { blur: () => Promise<void> };
/** The text field of this form that has the keyboard, if any (see the `beforeRemove` handler in NativeForm). */
const FocusedFieldContext = createContext<React.MutableRefObject<Blurrable | null> | null>(null);

/**
 * A SwiftUI text field bound to React state: typing reports through onChange, and a
 * value changed from outside (e.g. loaded for editing) is pushed into the native state.
 */
function BoundTextField({
  value,
  onChange,
  placeholder,
  secure,
  modifiers,
  axis,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  secure?: boolean;
  modifiers: TextFieldProps['modifiers'];
  axis?: 'vertical';
}) {
  const state = useNativeState(value);
  const lastReported = useRef(value);
  const fieldRef = useRef<Blurrable | null>(null);
  const focusedField = useContext(FocusedFieldContext);
  const setFieldRef = (field: Blurrable | null) => {
    fieldRef.current = field;
  };
  const handleFocusChange = (focused: boolean) => {
    if (!focusedField) return;
    if (focused) focusedField.current = fieldRef.current;
    else if (focusedField.current === fieldRef.current) focusedField.current = null;
  };

  useEffect(() => {
    if (value !== lastReported.current) {
      lastReported.current = value;
      state.value = value;
    }
  }, [value, state]);

  const handleChange = (text: string) => {
    lastReported.current = text;
    onChange(text);
  };

  return secure ? (
    <SecureField ref={setFieldRef} text={state} placeholder={placeholder} onTextChange={handleChange} onFocusChange={handleFocusChange} modifiers={modifiers} />
  ) : (
    <TextField ref={setFieldRef} text={state} placeholder={placeholder} onTextChange={handleChange} onFocusChange={handleFocusChange} modifiers={modifiers} axis={axis} />
  );
}

function Field({ field }: { field: FormField }) {
  const theme = useAppTheme();

  switch (field.kind) {
    case 'text': {
      const modifiers = [
        multilineTextAlignment('trailing'),
        keyboardType(KEYBOARD[field.keyboard ?? 'default']),
        ...(field.keyboard === 'email' || field.secure || field.autoCapitalize === false
          ? [textInputAutocapitalization('never'), autocorrectionDisabled()]
          : []),
        ...(field.testID ? [accessibilityIdentifier(field.testID)] : []),
      ];
      const input = (
        <BoundTextField
          value={field.value}
          onChange={field.onChange}
          placeholder={field.placeholder}
          secure={field.secure}
          modifiers={modifiers}
        />
      );
      return (
        <LabeledContent label={field.label}>
          {field.suffix ? (
            <HStack spacing={4}>
              {input}
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{field.suffix}</Text>
            </HStack>
          ) : (
            input
          )}
        </LabeledContent>
      );
    }
    case 'notes':
      return (
        <BoundTextField
          value={field.value}
          onChange={field.onChange}
          placeholder={field.placeholder}
          axis="vertical"
          modifiers={[lineLimit({ min: 3, max: 8 }), ...(field.testID ? [accessibilityIdentifier(field.testID)] : [])]}
        />
      );
    case 'date':
      return (
        <DatePicker
          title={field.label}
          selection={parseLocalDate(field.value)}
          displayedComponents={['date']}
          range={{ end: field.maxDate ?? new Date() }}
          onDateChange={date => field.onChange(toLocalDateString(date))}
        />
      );
    case 'time':
      return (
        <DatePicker
          title={field.label}
          selection={timeToDate(field.value)}
          displayedComponents={['hourAndMinute']}
          onDateChange={date => field.onChange(dateToTime(date))}
        />
      );
    case 'info': {
      const color =
        field.tone === 'accent' ? theme.colors.primary : field.tone === 'error' ? theme.colors.error : undefined;
      return (
        <LabeledContent label={field.label}>
          <Text
            modifiers={[
              monospacedDigit(),
              foregroundStyle(color ?? { type: 'hierarchical', style: 'secondary' }),
            ]}
          >
            {field.value}
          </Text>
        </LabeledContent>
      );
    }
    case 'button':
      return (
        <Button
          label={field.label}
          systemImage={field.systemImage}
          role={field.destructive ? 'destructive' : 'default'}
          onPress={field.onPress}
          modifiers={[
            ...(field.disabled ? [disabled(true)] : []),
            ...(field.testID ? [accessibilityIdentifier(field.testID)] : []),
          ]}
        />
      );
    case 'picker':
      return (
        <Picker
          label={field.label}
          selection={field.value}
          onSelectionChange={value => field.onChange(String(value))}
          modifiers={[pickerStyle('menu')]}
        >
          {field.options.map(option => (
            <Text key={option.value} modifiers={[tag(option.value)]}>
              {option.label}
            </Text>
          ))}
        </Picker>
      );
  }
}

/**
 * iOS: a native grouped form (SwiftUI `Form` in an `@expo/ui` Host) filling the screen.
 * Put it under a transparent navigation bar (ScreenHeader `scrollEdge`); the form's own
 * scroll view takes the bar and keyboard insets from UIKit's safe area.
 */
export function NativeForm({ sections }: { sections: FormSection[] }) {
  const theme = useAppTheme();
  const { gt } = theme;
  // 3.0: the form sits on the app's paper / OLED background instead of the system grouped grey, with
  // rows a step lighter (light) or the raised surface (dark), and IBM Plex Sans as the text font.
  const rowBackground = gt.dark ? '#121211' : '#FBFAF7';

  // Leaving the screen while a field has the keyboard removes the rows of a SwiftUI list that still
  // holds the first responder — UIKit asserts and the app crashes (iOS 27). Give the keyboard back
  // first, then repeat the navigation action.
  const navigation = useNavigation();
  const focusedField = useRef<Blurrable | null>(null);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', event => {
        const field = focusedField.current;
        if (!field) return;
        event.preventDefault();
        focusedField.current = null;
        const leave = () => setTimeout(() => navigation.dispatch(event.data.action), 50);
        field.blur().then(leave, leave);
      }),
    [navigation]
  );

  return (
    // Centred readable column on iPad; the page background fills the rest.
    <FocusedFieldContext.Provider value={focusedField}>
    <View style={{ flex: 1, backgroundColor: gt.bg }}>
      <Host style={[{ flex: 1 }, contentColumn]}>
        <Form
          modifiers={[
            tint(theme.colors.primary),
            scrollDismissesKeyboard('interactively'),
            scrollContentBackground('hidden'),
            background(gt.bg),
            font({ family: 'IBMPlexSans-Regular', size: 17 }),
          ]}
        >
          {sections.map(section => (
            <Section
              key={section.key}
              modifiers={[listRowBackground(rowBackground)]}
              header={
                section.title ? (
                  <Text modifiers={[font({ family: 'IBMPlexSans-Medium', size: 13 }), foregroundStyle(gt.textMuted)]}>{section.title}</Text>
                ) : undefined
              }
              footer={
                section.error ? (
                  <Text modifiers={[font({ family: 'IBMPlexSans-Regular', size: 13 }), foregroundStyle(theme.colors.error)]}>{section.error}</Text>
                ) : section.footer ? (
                  <Text modifiers={[font({ family: 'IBMPlexSans-Regular', size: 13 }), foregroundStyle(gt.textMuted)]}>{section.footer}</Text>
                ) : undefined
              }
            >
              {section.fields.map(field => (
                <Field key={field.key} field={field} />
              ))}
            </Section>
          ))}
        </Form>
      </Host>
    </View>
    </FocusedFieldContext.Provider>
  );
}
