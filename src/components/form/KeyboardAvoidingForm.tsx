import React from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';

/**
 * Keeps an Android form above the soft keyboard (S-37). With edge-to-edge (`edgeToEdgeEnabled`, required
 * for targetSdk 35+) `adjustResize` no longer shrinks the window, so a form's ScrollView kept its full
 * height and fields under the keyboard could not be scrolled into view. Padding by the keyboard height
 * shrinks the ScrollView, which then keeps the focused field visible. iOS and web render the children
 * unchanged (SwiftUI forms / `automaticallyAdjustKeyboardInsets` handle the keyboard there).
 */
export function KeyboardAvoidingForm({ children }: { children: React.ReactNode }) {
  if (Platform.OS !== 'android') return <>{children}</>;
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
