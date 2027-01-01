# Learning: Mobile Native Google Sign-In, Windows CMake 260-Char Fix & Smooth UI Architecture

Date: 2027-01-01

## 1. Windows 260-Char Ninja Path Limit on Expo Prebuild (`RNCSlider`)
- **Problem**: Building the native Android Dev Client on Windows (`.\gradlew.bat installDebug`) failed in `:app:buildCMakeDebug` with `ninja: error: Stat(...react_codegen_RNCSlider...ComponentDescriptors.cpp.o): Filename longer than 260 characters`.
- **What did NOT work**:
  - `subst M:` drive mapping broke `settings.gradle` node/cmd module resolution.
  - Overriding `subprojects { layout.buildDirectory }` broke `:expo:generateInlineModules` (which requires a path inside an `android` folder) and was ignored by `RNCSlider` codegen.
- **Working Fix**: In `mobile/android/app/build.gradle`, configure CMake directly:
  - `android.defaultConfig.externalNativeBuild.cmake { arguments "-DCMAKE_OBJECT_PATH_MAX=180" }` (forces CMake to MD5-hash long `.cpp.o` object paths).
  - `android.externalNativeBuild.cmake { buildStagingDirectory file("C:/a/c") }` (shortens the `.cxx` staging root).
  - Set `reactNativeArchitectures=x86_64` in `mobile/android/gradle.properties` for fast single-ABI local emulator builds.

## 2. 100% Native In-App Google Sign-In (Zero Browser Popup)
- **Requirement**: Mobile Sign In and Switch Account must stay inside the app using Android's native account chooser (no Chrome/Custom Tab redirect) and work with the existing Firebase/Google backend auth.
- **Implementation**:
  - Use `@react-native-google-signin/google-signin` + `expo-dev-client` + `mobile/google-services.json` (`com.auravibe.mobile`).
  - In `mobile/src/context/auth-context.tsx`, call `GoogleSignin.signOut()` right before `GoogleSignin.signIn()` so Switch Account always opens the native account picker, then exchange `idToken` at `POST /api/auth/google`.
  - Whitelist the Firebase Web Client ID in `validAudiences` inside `backend/src/services/auth.service.ts` so `googleClient.verifyIdToken(...)` accepts mobile tokens cleanly.
  - Note: After `npx expo prebuild`, run `adb reverse tcp:8081 tcp:8081; adb reverse tcp:5000 tcp:5000` and `npx expo start --dev-client --clear`, then launch `com.auravibe.mobile` with `auravibe://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081`.

## 3. Smooth Native Tactile Feel, Zero White Flash & Clean Architecture
- **No white flash on Android Back**: Wrap root navigation in `@react-navigation/native` `ThemeProvider`, sync root window color via `expo-system-ui` `SystemUI.setBackgroundColorAsync`, use `fade` (180ms), and set `softwareKeyboardLayoutMode: "pan"` + 180ms delayed dock reveal on keyboard close.
- **Lightweight taps & toggles**: Replace scale-sinking pressables with `mobile/src/components/tap.tsx` (`TouchableOpacity`, `activeOpacity={0.68}`, `delayPressIn={0}`) and custom 60fps `ToggleSwitch` (`interactive={false}` for full-row taps).
- **Zero Metro require cycles**: Extract `mobile/src/lib/song-sheet-bus.ts` so `player-context.tsx` and `song-action-sheet.tsx` never circularly import each other.
