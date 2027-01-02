# Tech Stack & Commands

<!-- MACHINE_BLOCK_START -->
## Tech Stack
| Layer | Technology |
|-------|------------|
| Language | 100% TypeScript (`.ts` and `.tsx` only in `frontend/src`, `backend/src`, and `mobile/src`) |
| Backend | Node.js + Express + Drizzle ORM + PostgreSQL 16 (local `:5000`, prod on Railway) |
| Web Frontend | React 19 + TypeScript + TailwindCSS + Radix UI + React Context API (`craco`, prod on Vercel) |
| Mobile App | React Native `0.88.2` + Expo SDK 58 (`expo ~58.1.5`, `expo-dev-client`, `expo-router`, `expo-audio`, `expo-image`, `expo-secure-store`, `expo-system-ui`, `react-native-webview`, `@react-navigation/native`, `@react-native-google-signin/google-signin`, `@react-native-async-storage/async-storage`, `@react-native-community/slider`) |
| Mobile Auth | Native in-app Google Sign-In (`@react-native-google-signin/google-signin`, Firebase Android `com.auravibe.mobile`, Firebase Auth REST `accounts:signInWithIdp` exchange, verified by `backend/src/services/auth.service.ts`), guarded with `TurboModuleRegistry.get` for Expo Go safety; zero demo login tokens |
| Web Audio | Dual-engine: HTML5 Audio (rock-steady 1.45x Web Audio soft-knee `4:1` limiter, `MAX_LOUDNESS_TRIM = 1.0`) + YouTube IFrame fallback; instant pre-warming via `frontend/src/lib/prewarm.ts` |
| Mobile Audio | `expo-audio` (`useAudioPlaylist` + `useAudioPlaylistStatus` with `loop: "all"`, `interruptionMode: "doNotMixPersistent"`, `POST_NOTIFICATIONS` + `requestNotificationPermissionsAsync()`, `enableBackgroundPlayback: true`) + persistent Kotlin patch `mobile/scripts/patch-expo-audio.mjs` (`postinstall`, Media3 `MediaSessionLegacyStub` fix, `128 MB` `SimpleCache`, `WAKE_MODE_NETWORK`, `forceRefreshMetadata()`) streaming CloudMaster `/api/music/stream/cloudmaster?v=4` |
| Donations | Ko-fi `$1` One-Time Donation (`https://ko-fi.com/lyshandave`, PayPal + Visa/Mastercard + Maya/GCash cards): dedicated `/support` transparency screen (`support.tsx`) → clean white `KofiDonationSheet` (`WebView`, `kofi-donation-sheet.tsx`) on Mobile; clean new tab on Desktop (`Support.tsx`, `SupportModal.tsx`, `Settings.tsx`, `Sidebar.tsx`); Backend `donation.routes.ts` (`@stripe/stripe-react-native` removed) |
| State Contexts | Web: `AuthContext`, `PlayerContext`, `DataContext`, `UIContext`, `LanguageContext` (`en`, `fil`, `es`, `fr`); Mobile: `AuthContext`, `DataContext`, `PlayerContext` + split `PlayerProgressContext`, `ThemeContext` |
| Database GUI | pgAdmin 4 (`http://localhost:5050`) |
| Hosting | Web on Vercel (`auravibe-app.vercel.app`), Backend on Railway (`auravibe-production-3bb1.up.railway.app`) — deploy only on explicit user request |

## Common Commands
```powershell
# Start full local dev environment (root)
npm run dev

# Backend typecheck & build
cd backend; npx tsc --noEmit
cd backend; npm run build

# Web frontend typecheck & production build
cd frontend; npx tsc --noEmit
cd frontend; npm run build

# Mobile typecheck & Expo Go Metro (current dev mode)
cd mobile; npx tsc --noEmit
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"; $env:PATH = "$env:ANDROID_HOME\platform-tools;$env:PATH"; adb reverse tcp:8081 tcp:8081; adb reverse tcp:5000 tcp:5000; cd mobile; npx expo start --go --clear

# Backend lyrics cache CLI (audit / list / clear / shift / set in PostgreSQL)
cd backend; npx tsx src/scripts/lyrics-cache.ts audit

# Build & install native Android Dev Client / Release APK (after native dependency/config changes)
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"; $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"; cd mobile\android; .\gradlew.bat installDebug --no-daemon
```

## Environment Notes
- OS: Windows (PowerShell 5.1; use `;` instead of `&&` when chaining commands).
- Wi-Fi LAN IP: `192.168.100.6` (`192.168.63.1` is VMware VMnet8, `172.27.80.1` is WSL).
- Android Emulator: AVD `Medium_Phone_API_37.0` (`emulator-5554`, `x86_64`). Launch silently with `ProcessStartInfo.CreateNoWindow = $true`. If Android 17 snapshot corrupts (black screen on Settings/app launch), cold-boot with `-no-snapshot-load`.
- Windows Native Build (CMake 260-char fix & Universal ABIs): Keep `reactNativeArchitectures=armeabi-v7a,arm64-v8a` in `mobile/android/gradle.properties` (universal 64-bit + 32-bit Android phone support), `arguments "-DCMAKE_OBJECT_PATH_MAX=220"` (`128`/`180` fail on `RNCSlider` in `RelWithDebInfo`), and `buildStagingDirectory file("C:/a/c")` in `mobile/android/app/build.gradle`. Never pass `-Pandroid.*` flags on Gradle CLI (set them in `mobile/android/gradle.properties` instead). Keep `C:\Users\Dave\.android\debug.keystore` synced to `mobile/android/app/debug.keystore` for Firebase SHA-1 parity.
- Persistent `expo-audio` Patch: **Never delete** `mobile/scripts/patch-expo-audio.mjs` (wired to `"postinstall"` in `mobile/package.json`). It disables `expo-audio`'s precompiled AAR and patches `AudioControlsService.kt`, `MetadataInjectingPlayer.kt`, and `AudioPlaylist.kt` idempotently so Media3 Control Center/Lock Screen controls & `SimpleCache` survive `npm install`.
- Local LAN APK Server (`:8088`): `serve_apk.js` serves strictly from `scratch\apk-server\auravibe-mobile.apk` (inside the `apk-server/` subfolder, NOT `scratch/auravibe-mobile.apk`). Always copy built APKs there and verify `versionName`/`versionCode` via `aapt2 dump badging`.
- Railway CLI: Live at `7179373c` + `seed.ts` cache-prefix fix (`Auravibe` project, `YOUTUBE_COOKIES_B64` active with `24` parsed cookies, permanent *Patient Zero* 45-line LRC saved in live Postgres). Because the Railway service Root Directory is `/backend`, run `railway up --ci --project ... --environment ... --service ...` from the **repo root** with root `.railwayignore` (and no `[PATH]` arg on Windows CLI v4).
- Optional Backend YouTube Auth Cookies: Loaded from gitignored `backend/yt-cookies.txt` (or `YOUTUBE_COOKIES` / `YOUTUBE_COOKIES_B64` env vars). Never commit cookie files to git.
- Mobile npm installs: Use `--legacy-peer-deps` if needed due to React 19 peer version alignment (`react@19.3.0` vs `react-dom@19.3.1`).
- Note: `craco build` in Windows PowerShell can keep the wrapper shell open after printing `Compiled successfully.`; check build output rather than assuming a hang.
- Never downgrade from PostgreSQL, reintroduce MongoDB, or add raw SQL string concatenation.
<!-- MACHINE_BLOCK_END -->

<!-- USER_BLOCK_START -->
## Additional Notes
<!-- User-editable section -->
<!-- USER_BLOCK_END -->
