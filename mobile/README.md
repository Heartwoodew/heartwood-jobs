# CallUp phone app

Android (and an iOS scaffold) that opens the same CallUp site the crew already use, and can keep sharing a location while a worker is clocked on. This is not a Trusted Web Activity. A TWA cannot run a background location service.

The page it loads is `https://app.callupapp.com.au/app/`. Sign-in is the same email and password form. Nothing in this folder is deployed, uploaded, or submitted from the branch that added it.

Package name, same as the TWA: `com.callupapp.app`.

## Upgrade from the TWA

The Play listing is the existing app on the org account "Call up", version 1.0.0, built 16 November 2026. This project is an update to that listing, not a second app.

1. The application id stays `com.callupapp.app`, so Play offers it as an update.
2. `versionCode` is 2 and `versionName` is 1.1.0. If Play Console already shows a version code of 2 or higher, raise `versionCode` in `android/app/build.gradle` before you upload. Play rejects an upload that is not higher than the current code.
3. Sign the bundle with the upload key already enrolled for this app (alias `callup`). The upload certificate SHA-256 already recorded for the TWA is `4C:39:7A:2B:8C:D3:E3:F2:26:20:06:2C:0B:61:9A:55:77:1A:FA:F5:BB:2A:B3:31:E8:A5:39:8C:46:D7:BD:BA`. Play App Signing still re-signs with Google's app signing key. That key's SHA-256 was never added to `assetlinks.json`. This WebView app does not need Digital Asset Links to hide a browser bar.
4. Do not commit the keystore, `keystore.properties`, or any password. The example file is `android/keystore.properties.example`. The real file stays on the build machine, outside the repo.
5. People who installed the TWA will update in place. They sign in once on the new app. The TWA used Chrome's profile, and this app has its own WebView profile, so the old session does not carry over. Jobs and clock status are the same server data.
6. Once this build is the one in production, the Bubblewrap TWA project can be retired. Leave `assetlinks.json` in place until then so an old TWA install can still open full screen.

Heartwood's GitHub Pages host (`https://jobs.heartwoodew.com/app/`) serves the same shell. The Play app opens the CallUp host, which is what the TWA opened.

## What the location share does

Sharing starts only after the person is clocked on, has agreed, and has the staff toggle on.

- First open of a clocked-on shift in this app explains it: share while clocked on, only while CallUp is open, or don't share.
- "Share while I'm clocked on" asks for location while the app is open, then for Android's Allow all the time. The notification permission is requested so the ongoing notice can show.
- If they only allow location while the app is in use, CallUp keeps the existing page watch and does not start the background service. Locking the phone stops that watch.
- If they allow all the time, a foreground service shows a persistent notification: "CallUp is sharing your location while you're clocked on". It writes the same live-location document the crew map already reads (one position, `updatedAt` as last seen). It does not store a trail.
- The service reads the timesheet before each write. Clock off on this phone, an admin clocking them off, clock off on another device, or the shift closing stops the service and marks the live doc clocked off. A failed sign-in token stops the service without marking the shift clocked off.
- The service is not sticky. If Android kills the process, sharing does not resume until CallUp is opened again and the shift is still open.
- Updates are about once a minute, balanced accuracy, including when the person has not moved, so last seen stays current. The token is kept in memory only.
- The staff toggle "Share my location while I'm clocked on" stops updates. Admins and supervisors already see "Sharing location" or "Not sharing" on each Staff card. A fix that was already sent stays as the last position until clock off, which is the existing rule.

A browser tab still cannot share after the phone locks. The timesheet itself still stores one fix on each clock tap. That sentence is unchanged.

## Build the Android bundle

Needs JDK 21 and Android SDK 35. From `mobile/`:

```
npm ci
npx cap sync android
```

On the build machine, copy `android/keystore.properties.example` to `android/keystore.properties` and point `storeFile` at the upload keystore. That file is gitignored.

```
cd android
./gradlew bundleRelease
```

The bundle is `android/app/build/outputs/bundle/release/app-release.aab`. Do not commit it.

`npx cap sync android` copies `www/` into the project. The installed app does not run that copy. `capacitor.config.json` sets `server.url` to the hosted CallUp app, so the phone runs whatever is deployed at that address. Background sharing in the installed app starts only after this web shell is deployed. Do not deploy from this branch.

## Play Console

On the existing "Call up" app, upload the bundle to a test track first. In the declaration for background location, use:

Location is collected in the background only while the worker is clocked on. A foreground service shows a persistent notification. The service stops on clock-off. Workers who grant while-in-use only are shared while CallUp is open, and not after the phone locks.

The foreground service type is `location`. The permission is `ACCESS_BACKGROUND_LOCATION`. The app does not request photos, contacts, or microphone.

Privacy text for the listing and the data-safety form:

CallUp collects precise location only while a worker is clocked on to a shift, so their company's admins and supervisors can see the live crew map. A notification stays visible for the whole shift. Clocking off stops collection, including when an admin clocks them off, they clock off on another device, or the shift closes. CallUp does not keep a location history or a route. The latest position remains so managers can see where someone last was. Location is not sold, not used for advertising, and not shared outside that company's CallUp account.

Data safety: precise location, collected, required for the crew map, shared only with that company's admins and supervisors inside CallUp, not sold, not used for advertising.

## iOS scaffold

`ios/` is a Capacitor project with the same bundle id. It was not compiled here: CocoaPods and Xcode are not on this machine, and `pod install` was skipped. On a Mac, from `mobile/`:

```
npm ci
npx cap sync ios
cd ios/App && pod install
```

Open `ios/App/App.xcworkspace` in Xcode, then archive. Do not submit it.

Alex's iPhone SE (2nd generation, 2020, and 3rd generation, 2022) is a 4.7-inch phone, 375 points wide. The storyboard opens at that size. The deployment target is iOS 15, which those phones run. The original iPhone SE also runs iOS 15.

App Store needs an Apple Developer Program membership, a Mac to archive, and a privacy nutrition label for precise location used for app functionality and linked to the staff account. It is not tracking in Apple's advertising sense. The review note should say location runs only while the person is clocked on, and that iOS shows the system location indicator the whole time. Background mode is `location`. The usage strings are in `ios/App/App/Info.plist`.

The iOS plugin mirrors the Android service: it starts only for Always permission, re-reads the shift, and stops when the shift closes. While-in-use does not enable background updates.
