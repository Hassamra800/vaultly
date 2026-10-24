# Vaultly

**Your money, locked in.** A private, offline personal budget tracker — Android app (Capacitor) and installable PWA.

- Track money received and spent, each with a category and a purpose
- Insights: spending by category, daily trend, 6-month income vs expenses, savings rate
- Monthly budgets per category with warnings
- Optional passcode: data encrypted on-device (AES-256-GCM, PBKDF2-SHA256 600k)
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
cd android && ./gradlew assembleDebug
# -> android/app/build/outputs/apk/debug/app-debug.apk
```
