# Release Notes 3.4.0

**Date:** 2026-12-26
**Version:** 3.4.0

## Overview
Generator Tracker now remembers every service, reminds you about the important things and can follow the hour meter
on the generator itself.

## ✨ What's New
- **Service history**: "Done" no longer erases the previous service. Every oil change or filter replacement is kept
  with its date, engine hours, cost and a note. Open the generator → Maintenance → Service history. You can add past
  services by hand, edit them and delete them.
- **Reminders on your phone**: service is due; fuel is running low (about 30 minutes left); the generator has been
  running for 12 hours — in case you forgot to press Stop. The reminders work without internet. Turn each one on or
  off in Settings → Reminders.
- **Hour meter**: enter the reading from the generator's own meter in the generator form. Engine hours, maintenance
  and reminders count from it. Your sessions stay as they are.

## 🐛 Fixed
- iOS 27: the app no longer closes when you save a form while the keyboard is open.
- The App Store now shows that the app is available in Ukrainian as well as English.
- "Done" pressed while the generator is running counts the hours of the running session.
- Hours with a decimal comma are accepted in the maintenance form.

## Technical
- New synced record type `ServiceRecord`; local notifications through `expo-notifications` (no push, no server).
- Details: `docs/PLAN_3.4.0.md`.
