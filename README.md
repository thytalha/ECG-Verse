# ECGverse

Interactive ECG learning — master the language of the heart.

**Learn · Practice · Master**

An interactive ECG learning tool: live scrolling ECG traces,
an animated cutaway heart with visible chambers (RA, LA, RV, LV), a
searchable library of 75 rhythms and pathologies, 9 chapters, 13 worked
cases, 22 practice ECGs, a quiz, frozen-beat diagrams with calipers and
PR / QRS / QT / QTc / R–R measurements, and a full 12-lead view.

Created by Dr. Safeer Hussain Pasha. Software maintained by Talha Pasha.
For educational purposes only — not a diagnostic device.

## Features

- Search-first home screen: type any rhythm, e.g. AF, MI, WPW
- Live ECG trace with play/pause, speed and paper-speed controls
- Compare any rhythm with Normal Sinus Rhythm
- Freeze a beat and measure it with draggable calipers
- Light / dark mode (single sun/moon button)
- Measurement boxes each with their own colour; limb leads blue, chest
  leads green, selected lead red

## Stack

- HTML + CSS + JavaScript (`index.html`, `style.css`, `data.js`, `app.js`)
- Java + Android WebView for the app (from increment 22)

## Run it

Open `index.html` in any modern browser, keeping `style.css`, `data.js` and
`app.js` in the same folder. No build step, no server needed.

## Contact

| Dr. Safeer Hussain Pasha | Talha Pasha |
|---|---|
| Email: [thysafeer@gmail.com](mailto:thysafeer@gmail.com) | Email: [mtpasha007@gmail.com](mailto:mtpasha007@gmail.com) |
| Instagram: [@thysafeer](https://www.instagram.com/thysafeer) | Instagram: [@thytalha](https://www.instagram.com/thytalha) |
| LinkedIn: [linkedin.com/in/thysafeer](https://www.linkedin.com/in/thysafeer) | LinkedIn: [linkedin.com/in/thytalha](https://www.linkedin.com/in/thytalha) |

## Android app

The app is a WebView wrapper around `index.html` (package
`com.drsafeer.ecgverse`, minSdk 24 / Android 7.0+, targetSdk 34).

### Download

Get the latest APK from the
[Releases](https://github.com/thytalha/ECG-Verse/releases) page — download
`ECGverse.APK` from **ECGverse v1.2** and install it on Android 7.0 or
later. Android may ask you to allow installs from your browser or file
manager the first time.

### Build the APK

Prerequisites: JDK 17 and Android SDK 34 (build-tools 34.0.0).

```sh
export ANDROID_SDK_ROOT=$HOME/android-sdk
export JAVA_HOME=$HOME/jdk17
./build.sh
```

This compiles with aapt2 / javac / d8, aligns with zipalign and signs the
APK. The signing keystore is **not** in this repo — keep your own
`debug.keystore` next to `build.sh` (it is git-ignored) and never publish it:
anyone holding it could sign updates as ECGverse.

## Releases

- **v1.0** — Android WebView wrapper (increment 23)
- **v1.1** — first full release with changelog (increment 29)
- [**v1.2**](https://github.com/thytalha/ECG-Verse/releases/tag/v1.2) —
  footer links open in the external browser; topic headings stay
  visible below "Back to search" (increment 33)