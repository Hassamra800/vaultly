# Vaultly

**Your money, locked in.** A private, offline personal budget tracker — Android app (Capacitor) and installable PWA.

- Track money received and spent, each with a category and a purpose
- Insights: spending by category, daily trend, 6-month income vs expenses, savings rate
- Monthly budgets per category with warnings
- Username + password account; all data encrypted on-device (AES-256-GCM, PBKDF2-SHA256 600k)
- Fingerprint unlock (Android): data key sealed in the hardware Keystore, released only on a strong-biometric match; invalidated if a new fingerprint is added
- Backup/restore (JSON) and CSV export
- No accounts, no servers, no tracking — data never leaves the device

## Develop

```bash
npm install
npm run dev        # web dev server
npm test           # logic + security tests
npm run build      # production web build -> dist/
```

## Android APK

Requires JDK 21 and Android SDK 36.

```bash
npm run build && npx cap sync android
cd android && ./gradlew assembleRelease
# -> android/app/build/outputs/apk/release/app-release.apk
```

Release signing reads `~/.android-keys/vaultly.properties` (never committed). Use release builds for real use:
debug builds are debuggable, so Android exposes WebView DevTools. `./gradlew assembleDebug -Pe2e` makes a test build
with screenshots and DevTools enabled, for automated testing only.
