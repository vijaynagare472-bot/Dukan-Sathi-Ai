# Dukan Sathi AI - Mobile App (Flutter)

Flutter mobile app for shopkeepers and hotel owners. Material 3, Hindi/English UI,
dark mode, connected to the NestJS backend over REST.

## Modules in the app

- **Login** - identifier + password (Firebase OTP backend endpoint ready)
- **Dashboard** - today/month sales, expenses, net profit, pending dues, low stock
- **New Bill (POS)** - product picker, cart, qty +/-, payment method (CASH/UPI/CARD/CREDIT)
- **Products** - list + add product, low-stock chips
- **AI Assistant** - Hindi chat with suggestion chips (`/ai/chat`)
- **Expenses / Customers** - list + add forms
- **Restaurant** - tables grid (busy/free), open KOT list, close bill
- **More** - dark mode, language toggle (hi/en), logout

## Run locally

```bash
cd mobile
flutter pub get
flutter run
```

### Backend base URL

Default is `http://10.0.2.2:3000` (Android emulator -> host machine's localhost).
It can be changed inside the app and is persisted in device preferences.

Start the backend first:

```bash
# repo root
docker compose up -d && npm install && cp .env.example .env
npx prisma migrate dev && npm run start:dev
```

## Build APK

```bash
flutter build apk --release
# output: build/app/outputs/flutter-apk/app-release.apk
```

CI also builds a release APK on every push/PR via
`.github/workflows/build-apk.yml` - download it from the run's **Artifacts**
section (`dukan-sathi-apk`).

## Quality

- `flutter analyze` - 0 issues
