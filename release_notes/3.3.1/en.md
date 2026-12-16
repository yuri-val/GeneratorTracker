# Release Notes 3.3.1

**Date:** 2026-12-07
**Version:** 3.3.1

## Overview
A bug-fix release for Android, based on feedback from Google Play.

## 🐛 Fixed
- **No more freezes on the generator screen.** On slower Android phones the screen could stop responding, mostly
  while a generator was running. Now only the clock updates every second, and the rest of the screen updates once a
  minute.
- **The keyboard no longer hides the field you type in.** In the forms for work sessions, refills, maintenance tasks
  and generators, and in the sign-in form in Settings, the field you type in now stays above the keyboard.

## Technical
- Number and date formatters are reused instead of created for every row (`src/utils/format.ts`).
- Android forms use `KeyboardAvoidingForm` because edge-to-edge mode no longer resizes the window for the keyboard.
