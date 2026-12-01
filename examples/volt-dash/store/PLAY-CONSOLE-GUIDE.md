# Volt Dash: Google Play Console checklist

Step-by-step for publishing **Volt Dash** (`com.kk.voltdash`, version 1.0.0, versionCode 1) as a new app.
Answers to paste are in `code` or quoted. Console menus move around; if a label differs, search for it in Console.
Prepared 1 December 2026. Rules marked "check Console" could not be re-verified from this build machine.

Files you need:

| What | Where |
|---|---|
| App bundle to upload | `out/release/volt-dash-1.0.0.aab` (signed with your upload key) |
| Upload certificate | `release-keys/upload_certificate.pem` (git-ignored, on the build machine) |
| Upload keystore + password | `release-keys/upload-keystore.jks` + `release-keys/KEEP-SECRET.txt` (git-ignored) |
| Store text (English + Thai) | `store/listing.md` |
| Icon, feature graphic, screenshots | `store/*.png`, `store/*.jpg` |
| Privacy policy | `PRIVACY.md`, published on GitHub (URL in step 8) |
| Phone test build | `out/release/volt-dash-1.0.0-test.apk` (the release build, debug-signed) and `out/debug/volt-dash-1.0.0-debug.apk` (test build with debug tools, installs next to the store app) |

## 0. Before anything: back up the upload key

1. Copy `release-keys/upload-keystore.jks` and `release-keys/KEEP-SECRET.txt` to two safe places that are NOT the GitHub repo (for example a password manager plus an encrypted USB drive).
2. The repo is public. Never commit `release-keys/`. It is in `.gitignore`; `git status` must never list it.
3. If the upload key is ever lost or leaked, Play App Signing lets you ask Google for an upload key reset (Play Console > Test and release > App integrity > App signing > "Request upload key reset"). Your app keeps working because Google holds the app signing key.

## 1. Developer account

1. Go to https://play.google.com/console/signup with the Google account you want to own the app.
2. Choose **"Yourself"** (personal account) unless you have a registered business (an organization account needs a D-U-N-S number).
3. Pay the one-time **US$25** registration fee.
4. Complete **identity verification**: legal name and address matching a government ID, plus phone number and email verification. Keep the legal name consistent; it is checked against the ID.
5. Android developer verification (Google's 2026 programme for apps installed on certified Android devices) is handled through the same Play Console identity verification for Play developers. If Console shows a separate "developer verification" task, complete it. (Check Console.)

## 2. The new personal account testing rule

Personal developer accounts created after 13 November 2023 must run a **closed test with at least 12 testers who stay opted in for at least 14 days in a row** before they can apply for production access. Internal testing and open testing do not count toward it. (Source: Play Console Help article 14151465, "App testing requirements for new personal developer accounts". The numbers have been 12 testers / 14 days since late 2024; check Console, which shows your live progress on the Dashboard.)

Plan for it: line up 15 or more testers (a margin in case someone opts out) with Google accounts and Android phones before you start step 6.

## 3. Create the app

Play Console > **Home > Create app**:

| Field | Answer |
|---|---|
| App name | `Volt Dash` |
| Default language | `English (United States) - en-US` |
| App or game | `Game` |
| Free or paid | `Free` (a free app can never be changed to paid later) |
| Declarations | Tick: Developer Program Policies, US export laws |

## 4. Play App Signing and the upload key

New apps use Play App Signing automatically: Google creates and keeps the **app signing key**; you sign uploads with your **upload key** (`upload`, CN=KK, RSA 4096).

1. When you create your first release (step 5), Console shows an "App integrity" / "Play App Signing" box. Keep the default **"Use a Google-generated key"** (recommended).
2. Your first uploaded bundle registers its signer as the upload key. `volt-dash-1.0.0.aab` is signed with the upload key, so nothing else is needed.
3. If Console asks you to provide the upload certificate (for example when choosing "upload key" options, or later for a reset), upload `release-keys/upload_certificate.pem`.
4. Check the upload certificate fingerprint in Console (Test and release > App integrity > App signing > "Upload key certificate") matches:
   `SHA-256: 20:0D:D0:2D:AA:7B:FD:42:E0:97:9A:EA:E2:BE:A2:0F:B5:B9:D8:D7:AE:52:CD:22:39:5A:76:DE:B4:0A:A0:7C`

## 5. Internal testing (fast check, optional but recommended)

1. **Test and release > Testing > Internal testing > Create new release**.
2. Upload `out/release/volt-dash-1.0.0.aab`.
3. Release name: `1.0.0 (1)`. Release notes:
   ```
   <en-US>
   First release of Volt Dash.
   </en-US>
   <th>
   Volt Dash เวอร์ชันแรก
   </th>
   ```
4. **Testers** tab: create an email list with your own Google account(s). Save, review, **Start rollout to Internal testing**.
5. Open the opt-in link on your phone, install from Play, and play a run.
   - If you sideloaded `volt-dash-1.0.0-test.apk` before, **uninstall it first**: it is signed with the debug key, so Play cannot update over it. `volt-dash-1.0.0-debug.apk` (package `com.kk.voltdash.debug`, label "Volt Dash Test") can stay installed.
   - Progress does not carry over from older test builds (the old package `com.reatest.voltdash`, or the debug app): the save belongs to each package, so the store app starts fresh.

## 6. Closed testing (the 12-tester / 14-day test)

1. **Testing > Closed testing > Create track** (or use the default "Alpha" track) > **Create new release**.
2. Add the same `volt-dash-1.0.0.aab` from the library (or upload it again). Same release notes.
3. **Testers**: an email list (or a Google Group) with your 12+ testers. Add a feedback email or URL.
4. Countries for the test: at least the countries your testers are in (for example Thailand).
5. Review release > **Start rollout to Closed testing**. Google reviews it (hours to a few days).
6. Send testers the opt-in link. They must accept AND install, and stay opted in for 14 consecutive days.
7. Fix anything they find: raise `android:versionCode` (2, 3, ...) and `versionName` in `android/AndroidManifest.xml`, run `bash build.sh`, upload the new `.aab` to the same closed track.
8. After 14 days with 12+ testers: **Dashboard > Apply for production**, answer the questions about your test honestly (what testers did, what you changed). Google reviews the application (about 7 days or more).

## 7. Store listing

**Grow users > Store presence > Main store listing** (copy from `store/listing.md`):

| Field | Value |
|---|---|
| App name | `Volt Dash: Courier Chase` |
| Short description | from listing.md (English) |
| Full description | from listing.md (English) |
| App icon | `store/icon-512.png` |
| Feature graphic | `store/feature-graphic.jpg` |
| Phone screenshots | `store/phone-01-home.jpg` ... `store/phone-07-crew.jpg` (in order) |
| 7-inch and 10-inch tablet screenshots | `store/tablet-01-home.jpg`, `store/tablet-02-run.jpg` |
| Video | leave empty |

Thai: **Manage translations > Add your own translation text > Thai (th)**, paste the Thai title, short and full description from listing.md. Graphics can stay the same.

**Store settings**: App category `Game` > `Arcade`. Tags: Arcade, Runner, Casual, Single player, Offline (choose what Console offers). Contact details: email `kchantarohit@gmail.com` (your real address; shown publicly). Website and phone optional.

## 8. App content (Policy > App content)

Answer every item; production is blocked until all are done.

### Privacy policy

`https://github.com/kchantarohit/REA-TEST/blob/ccr-b1769641-axhyyt/examples/volt-dash/PRIVACY.md`
(after the branch is merged: `https://github.com/kchantarohit/REA-TEST/blob/main/examples/volt-dash/PRIVACY.md`. If you change it, keep the old URL working or update Console the same day.) First replace `kchantarohit@gmail.com` in PRIVACY.md with your real email and push.

### App access

`All functionality in my app is available without any access restrictions` (no login).

### Ads

`No, my app does not contain ads`.

### Advertising ID

`No` (the app does not use the advertising ID; it requests no permissions).

### Content rating (IARC questionnaire)

- Email: your contact email. Category: **Game** (not "Social, communication" or "Reference").
- Answers:

| Question area | Answer | Why |
|---|---|---|
| Violence (any depiction of violence, including cartoon/fantasy) | `No` | Nobody is hurt or attacked. A robot street-sweeper chases the courier; when it catches up the run ends with a comic "caught" moment. Crashes into obstacles are a stumble, no blood, no injury. |
| Fear / horror | `No` | |
| Sexuality, nudity | `No` | |
| Language (profanity, crude humour) | `No` | |
| Controlled substances (drugs, alcohol, tobacco) | `No` | |
| Gambling: real-money gambling | `No` | |
| Gambling: simulated gambling (casino-style games) | `No` | |
| Random items / loot boxes bought with real money | `No` | The Mystery Parcel and boxes use only Sparks/Gems earned in play. The game has no real-money purchases at all, so this is not a real-money loot box. |
| In-app purchases / digital goods | `No` | |
| Users can interact or exchange content | `No` | Single-player, offline. |
| Shares the user's location | `No` | |
| Shares personal information with third parties | `No` | |
| Unrestricted internet access (browser, search) | `No` | The app has no network access. |

Expected result: lowest ratings (for example PEGI 3, ESRB Everyone, IARC 3+). If a reviewer later considers the Clank chase to be "cartoon or fantasy violence", answering `Yes, mild, cartoon/fantasy, no blood` instead would typically give PEGI 7 / ESRB Everyone; that is the only alternative worth considering.

### Target audience and content

- Target age groups: tick **13-15, 16-17, 18 and over**. Do **not** tick any group under 13.
- "Could your store listing unintentionally appeal to children?" Answer honestly; with cartoon art Google may ask follow-up questions or decide it appeals to children. That is fine: the app has no ads and collects no data.
- Why 13+: choosing any age under 13 puts the app under the **Families policy**: extra review, the "Teacher Approved"/families rules, strict limits on ads SDKs and data, and Designed-for-Families requirements on every future update. Volt Dash would likely pass (no ads, no data, no network), but 13+ avoids that review load. Choose under-13 groups only if you specifically want to market to kids.

### Data safety

- "Does your app collect or share any of the required user data types?" `No`.
  (Progress is saved only on the device and never transmitted; on-device storage is not "collection". Android backup is switched off.)
- Account creation: `My app does not allow users to create an account`.
- Data deletion: not required when nothing is collected.
- Preview the summary: "No data collected", "No data shared".

### Government apps / Financial features / Health / News

- Government app: `No`.
- Financial features: `My app doesn't provide any financial features`.
- Health: `My app does not have any health features`.
- News app: `No`.

### Other declarations, if Console shows them

- Photo and video permissions, foreground services, full-screen intent, exact alarms, accessibility services, VPN: not used (the app requests no permissions).
- Families / COPPA: not applicable with 13+.

## 9. Countries and pricing

- **Production > Countries / regions > Add countries**: `All countries` (or at least Thailand plus the markets you want). The game is in English and Thai; other countries get the English listing.
- **Pricing**: `Free`. No in-app products to set up.

## 10. Pre-launch report

Runs automatically on Google's test devices after each closed/open test upload (Test and release > Pre-launch report). Check:

- Crashes / ANRs: expect none.
- Screenshots: the crawler cannot play a swipe game well, so it will mostly show menus; that is normal.
- Accessibility warnings (touch target sizes, contrast) on WebView content are informational.
- Some emulator devices have weak or missing WebGL; a "Volt Dash needs WebGL" screen on an emulator is not a real-device crash.

## 11. Production rollout

After Google approves production access (step 6.8):

1. **Production > Create new release**, add the latest tested `.aab` (same or higher versionCode than the closed test).
2. Release notes as in step 5.
3. Use a **staged rollout**: start at 20%, watch Android vitals (crashes, ANRs) for a few days, then 50%, then 100%.
4. **Publishing overview**: if "Managed publishing" is on, press **Publish** once review passes.
5. Every later update: bump `versionCode` (must always increase) and `versionName`, run `bash build.sh`, upload the new `out/release/volt-dash-<version>.aab`.

## Quick self-checks before each upload

```
bash build.sh                                 # builds, checks the bundle, signs with the upload key
keytool -printcert -jarfile out/release/volt-dash-1.0.0.aab | grep -E 'Owner|SHA256'   # must say CN=KK, not "Volt Dash Debug"
git status --short --ignored release-keys     # must show "!! release-keys/" (ignored), never "??"
```

Optional, on a machine that can download Google's bundletool (https://github.com/google/bundletool/releases):
`BUNDLETOOL_JAR=/path/to/bundletool-all-1.18.3.jar bash build.sh` also runs `bundletool validate` and `dump manifest`.
