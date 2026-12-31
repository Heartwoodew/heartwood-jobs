## Quote company on new CallUp companies (v234)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent. Do not deploy rules, functions, hosting, or Storage until Alex approves. Do not modify production Firebase from this branch.

A new CallUp company could open Quotes, but Save draft wrote `companyId` Heartwood. The quotes screen loads its own copy of company settings, and that copy never received the signed-in company. Firestore then refused the write, and the office saw `permission-denied`. Quote save, quote lists, and jobs created from an accepted quote now use the signed-in company id from the app. Crew still never see prices.

Service worker for this change is `callup-shell-v234-quote-company`.

## Security hardening (v232)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent. Do not deploy rules, functions, hosting, or Storage until Alex approves. Do not modify production Firebase from this branch.

- GitHub: Dependabot covers npm lockfiles and GitHub Actions weekly. CodeQL scans JavaScript/TypeScript on push/PR to `main` and weekly.
- Job money: `syncJobCreateOk` / `syncJobUpdateOk` now deny every `jobMoneyKeys()` field on `jobs`. The sync user may still delete a leftover copy. In-repo writers already send prices to `jobMoney/{jobId}`. The Heartwood box workers live outside this repo; after this rules change they must write `poAmount` to `jobMoney` as well.
- Auth: new self-serve company sign-ups send a verification email. The office sees a reminder banner. Heartwood and platform-owner accounts are not locked out.
- App Check: `appCheckSiteKey` in `app/firebase-config.js` stays empty, so `initializeAppCheck` does not run. CSP now also allows the reCAPTCHA hosts App Check needs. GoatCounter hosts stay on the allowlist.

App Check console activation (do this only after this hosting build is live):
1. Firebase Console → App Check → register the CallUp web app with reCAPTCHA Enterprise (or v3). Put that site key in `appCheckSiteKey`, set `appCheckProvider` to `"enterprise"` or `"v3"`, then deploy hosting.
2. After the new shell is live, turn on enforcement for Authentication, Cloud Firestore, and Storage in App Check.

Service worker for this change is `callup-shell-v234-quote-company`.

## Performance and smoothness (v231)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent. Do not deploy rules, functions, hosting, or Storage until Alex approves.

The jobs app now loads a committed esbuild bundle of the static startup graph (`app/app.bundle.js`). Source modules stay readable. `loadFeaturePack()` and other dynamic `import()` calls still fetch their own files. `tools/bundle-app.mjs` rebuilds the bundle; `tools/build-callup-hosting.sh` runs that step before copying files. GitHub Pages serves the committed bundle.

`paintApp` skips an identical `#app` rewrite, restores scroll and the focused field after a real rewrite, and snapshot-driven `renderAdmin` / `renderOperator` calls coalesce on `requestAnimationFrame`. Unbounded admin and platform-owner listeners now have `limit()` caps. Today and tomorrow job windows stay uncapped. The service worker no longer precaches `vendor/pdf-lib.min.js` or the duplicate `./` entry; pdf-lib caches on first use.

The `/` → `/app/` redirect stays. The PWA manifest, service-worker scope, invite links, billing returns, and mobile/desktop wrappers all use `/app/`. Relative app paths would break if the shell moved to `/`.

GoatCounter and the hosting security headers are unchanged.

Service worker for this change is `callup-shell-v231-perf`.

## GoatCounter analytics (v230)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent. Do not deploy rules, functions, hosting, or Storage until Alex approves.

The CallUp web app loads privacy-friendly GoatCounter from `https://gc.zgo.at/count.js` and sends pageviews to `https://callup.goatcounter.com/count`. Hosting CSP and the app meta CSP allow those hosts. The SPA records later screen changes without counting the first load twice. Invite, ticket, referral, and similar query tokens are stripped from the tracked path.

Service worker for this change is `callup-shell-v230-goatcounter`.

## Code clean (v229)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent. Do not deploy rules, functions, hosting, or Storage until Alex approves.

Unused imports, unreachable helpers, two unused Civil Foreman modules (`foreman/dates.js`, `foreman/state.js`), and committed Python bytecode are removed. Live job, pricing, AU/US region, permission, and Firestore rules behaviour is unchanged. Crew still never see prices.

Service worker for this change is `callup-shell-v229-code-clean`.

## Truck and trailer hazard routing (v227)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent. Do not deploy rules, functions, hosting, or Storage until Alex approves.

Best route now lets office and crew pick a truck and trailer profile, compare up to three alternative routes, and see clearance, tight-turn, grade and surface hazards. Default routing stays on free OpenStreetMap (OSRM / OpenRouteService `driving-hgv` when the existing proxy answers, plus Overpass). HERE Routing API v8 is a switch when a HERE key is saved on the device. Alternative routes are ranked with an inverted Ease Score: clearance, weight or width violations stay below clear routes, and among clear routes the default preference is Easiest for rig. Map clearance data can be incomplete. Drivers must obey posted signs.

Company routing documents live at `companies/{companyId}/routing/profile` and never store a HERE key or a price. Hosting CSP allows `overpass-api.de`, `overpass.kumi.systems` and `router.hereapi.com` without relaxing the v225 hardening.

This branch also keeps the Company Settings draft fix and Playwright Bot 6 for new-user signup from `main`. The truck-routing Playwright coverage is Bot 7.

Service worker for this change is `callup-shell-v228-us-mapping`.

## Company settings keep typed details (v226)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent. Do not deploy rules, functions, hosting, or Storage until Alex approves.

A new office user who switches Australia ↔ United States, or who types company details, could lose those edits when a jobs or client-error snapshot redrew the Company screen. The form then submitted the old tax ID and address. Company Settings now keeps the typed draft until Save, and a background redraw does not replace the open form.

This branch also adds Playwright coverage for new-user AU and US signup, optional US EIN, first client and job, tenant isolation, and crew price privacy.

Service worker for this change is `callup-shell-v226-settings-draft`.

## Security audit and hardening (v225)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent. Do not deploy rules, functions, hosting, or Storage until Alex approves.

Heartwood crew could read every `clients/{id}` document, including another company's builder contacts, because the Heartwood read did not check `companyId`. Heartwood admins could also write any client document. Those reads and writes are now Heartwood-only. A missing `companyId` still counts as Heartwood on get. Heartwood client lists now filter `companyId == heartwood`. New Heartwood clients write `companyId: "heartwood"`. Existing Heartwood clients with no `companyId` stay readable by id and drop out of the Clients list until they are backfilled.

Quote depot Maps links now accept only `https:` URLs, in the app and in quote-rates rules. Hosting for the jobs app and the marketing site sends CSP, `nosniff`, frame denial, Referrer-Policy and Permissions-Policy. Public invite and billing callables use an origin allowlist. Invite preview/accept have a per-instance rate limit. The route proxy ignores a non-HeiGIT `ORS_BASE_URL`.

This branch also keeps the Playwright bots and bug fixes from the office, crew, region and price-isolation bots, and the optional US EIN signup and settings change. Australian ABN stays required. Firestore still allows an empty `abn` only when `region` is `US`.

Service worker for this change is `callup-shell-v225-security-hardening`.

Manual steps after approval, from a fresh clone, and not from `cloud/firebase.json`:
1. Backfill `companyId: "heartwood"` on Heartwood `clients` documents that have no `companyId`. Do not change other companies' clients.
2. Publish `cloud/firestore.production.rules` only (never the emulator rules).
3. Publish Storage rules from `cloud/production/storage.rules` if photo/chat tenant matching should follow `companyId` first.
4. Deploy functions whose CORS or invite/route checks changed: `previewStaffInvite`, `acceptStaffInvite`, `ensureReferralCode`, `attachSignupReferral`, `deleteCompanyAccount`, `routeProxy`.
5. `bash tools/build-callup-hosting.sh`, then hosting with `--config cloud/firebase.hosting.json`.
6. Marketing site hosting from `callup-site/` with that folder's `firebase.json`.

No production data was changed by this branch.

## US EIN optional on signup and company settings (v224)

Not deployed to hosting. Do not run a Firebase hosting deploy from this change. Do not deploy from this branch. Do not deploy to prod Firebase (`heartwood-9f37f`).

United States company signup and Company Settings no longer require an EIN. A blank EIN is stored as an empty string. A filled EIN is still checked as 9 digits, with an optional hyphen. Australian ABN stays required, including on a trial. Firestore company writes allow an empty `abn` only when `region` is `US`. Quotes, invoices and PDFs already omit a blank tax ID.

Service worker for this change is `callup-shell-v224-us-ein-optional`.

## CallUp olive, orange and clipboard branding (v221)

Not deployed to hosting. Do not run a Firebase hosting deploy from this change. Do not deploy from this branch.

CallUp app icons, favicon, PWA manifest, top bar and wordmark now use the olive (`#191b14`), orange (`#f05a16`) and brown clipboard (`#362012`) look from `callup-site/` and callupapp.com.au. Heartwood Earthworx still shows as the signed-in company name and logo under the CallUp wordmark. Help tutorial videos 11, 19, 22 and 24 now follow the same screen permissions as the app: the live crew map is manager/admin, and invoicing, subcontracting and old-job cleanup are admin-only.

Service worker for this change is `callup-shell-v224-settings-region`.

## Home weather matches Field Helper (v220)

Not deployed to hosting. Do not run a Firebase hosting deploy from this change. Do not deploy from this branch.

Home still shows a five-day forecast and a rain map for every role. The numbers now come from the Open-Meteo daily forecast used by Civcorp Field Helper: weather icon, maximum, minimum, rain millimetres, rain chance and gusts in km/h. A day is Wet at 5 mm or a 60% chance, and Wind when gusts reach 40 km/h. The card header is the place and the time it was updated, with a Place button under the five days. Place search is an Australian suburb list. Use this phone reads the device location. The choice is stored in localStorage under the signed-in user id, so two logins on one phone keep different places. It is not written to Firestore.

The rain map is RainViewer’s public radar frames on OpenStreetMap, the same source and tile path as Field Helper, with plus and minus zoom. It opens on the latest observation. Previous, Play and Next step through the last two hours and the nowcast. Job pins still use the MET Norway forecast. No Firestore rules or Cloud Functions change. The marketing site is unchanged.

Service worker for this change is `callup-shell-v220-field-weather`.

## Invoice row opens the job (v219)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent.

Tapping a job on Invoices opens that job. The tick, the price boxes, the invoice description, and Remove / Restore / Email supervisor stay as they are. Prices stay on jobMoney. Xero invoices stay drafts. No functions change. No rules change.

Service worker for this change is `callup-shell-v219-invoice-open`.

After review, from a fresh clone of the merge commit:

`bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v219-invoice-open`.

No functions deploy. No rules deploy.

## Send to Xero price and worker load (v218)

Not deployed. Do not run a Firebase deploy from this change. Do not merge it from the agent.

Send to Xero shows the PO amount (ex GST) when no invoice price is saved, and the office confirms or edits that figure before a DRAFT is queued. A disabled button says why. Early stops (not an admin, the wrong company, Civil Foreman mode, a test company, no price, nothing ticked, already sent, still queued, a failed numbering) stay on the Invoices screen. `xeroQueueWorker` still creates DRAFT invoices with LineAmountTypes Exclusive. Prices stay on jobMoney. Jobber imports do not set an invoice price or queue Xero.

`cloud/functions` no longer imports `app/features/civil-mode.js`. The chat-push check is vendored at `cloud/functions/shared/civil-mode.js`, and `npm test` in that folder fails if the copy drifts. `cloud/firebase.json` still refuses a live deploy. Do not remove that hook. Do not deploy `pro/xero-queue.js`.

Service worker for this change is `callup-shell-v218-xero-send`.

After review, from a fresh clone of the merge commit, and not from `cloud/firebase.json`:

1. Copy `cloud/functions` (including `shared/civil-mode.js`, `.env` and `.env.heartwood-9f37f`) into a fresh isolated `functions-deploy/` folder. `npm ci` there. Deploy only these two names, in australia-southeast1, on heartwood-9f37f: `firebase deploy --only functions:xeroQueueWorker,functions:tomorrowJobsPush --project heartwood-9f37f`. Do not deploy the rest of the functions codebase.
2. `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v218-xero-send`.

No rules deploy. No index deploy. No Storage change. No Stripe change.

## Home forecast, rain map, search and crew clock (v217)

Not deployed to hosting. Do not run a Firebase hosting deploy from this change. Do not deploy from this branch.

Home shows a five-day MET Norway forecast for every role, plus a NASA GIBS rain map on OpenStreetMap. The place defaults to this phone, then Brisbane, and is remembered on the device. The last forecast stays in localStorage so it still shows offline. No Firestore rules or Cloud Functions change. Open-Meteo and RainViewer are not used.

On a wide Home screen the header search is the only search box. It also covers builder, suburb and Jobber number, and it drives the Home status and invoice filters. The phone Home keeps its own search box.

Sidebar groups start collapsed when this device has no saved state. A group the person opened stays open, and the group for the current page stays open.

Crew Home (no money role) has Clock on / Clock off at the top. It uses the existing timesheet punch, including location, break and machine. No prices.

Service worker for this change is `callup-shell-v217-home-weather`.

## Foreman roster and daily diary (v216)

Not deployed to hosting. Do not run a Firebase hosting deploy from this change. Do not deploy from this branch.

Civil Foreman mode keeps a site roster at `companies/{companyId}/foreman/roster/people/{id}`. A contact needs a name. Role, company, phone and notes are optional. Nothing is emailed or invited, and no login is created. The dispatch board lists those contacts next to staff. Allocating one writes `assignedNames` and `rosterIds` on the job. An empty roster shows Add starter contacts. That button adds Connor, Nick, Jack, Ryan and Angus once. It does not run by itself.

The daily diary is `companies/{companyId}/foreman/diary/days/{jobId_YYYY-MM-DD}`. The date defaults to today in Australia/Brisbane. Each row is a person from the roster, from staff, or the signed-in foreman, with start, finish, break minutes, calculated hours and what they did. Day notes are free text. The page saves as you type and has Save. Copy as text shows one line per person. Save to job notes appends that text, headed `Daily report <date>`, to the job's `notes` field (the Office notes box). Existing notes stay.

Service worker for this change is `callup-shell-v216-roster-diary`.

Rules change is `cloud/firestore.production.rules` only: `people` and `days` nested under `companies/{companyId}/foreman/{docId}`. No new root helpers. Do not publish `cloud/emulator/firestore.rules`. No functions deploy. No index change.

## Home weather (v215)

Not deployed to hosting. Do not run a Firebase hosting deploy from this change. Do not deploy from this branch.

Civil Foreman companies see a compact weather card on Home. It uses the MET Norway locationforecast already in the app (CC BY 4.0, cached for 3 hours) and shows the credit line "Forecast from MET Norway". The card is not tied to one company. Open-Meteo and RainViewer are not used.

The location is the address an admin saves on the Company page, read through `orgSettings().address` (the same source as the depot). That save writes `companies/{companyId}.address` and, when the street parts change, `companies/{companyId}.addressParts`. The card does not read `companies/{companyId}.address` unless the settings address is empty, in which case it uses the address already loaded on the company record. The geocode is cached in the browser and is dropped when that address changes. The card does not write to Firestore. If the address cannot be geocoded, an admin sees a short note to set the company address. Crew see nothing in that case. No prices are shown.

Service worker for this change is `callup-shell-v215-home-weather`.

No rules change. No functions deploy. No index change.

## Civil Foreman mode (v211)

Not deployed to hosting. Do not run a Firebase hosting deploy from this change.

Civil Foreman mode is a company setting at `companies/{companyId}/foreman/settings` (`kind: "settings"`, `enabled`). It is off until an admin turns it on under Company. Turning it off brings the hidden screens back. The code is not deleted.

Hidden while the mode is on: invoicing (lists, create and send, Xero draft and check queues, ready-to-invoice prompts), inbox and job email, clients (the client picker is optional; address and builder name stay plain fields; client colour badges are hidden), leave, capacity, quotes, team chat (including chat push), reimbursements and the receipt ledger, clean up old jobs, God's eye, send-to-a-company subcontract, and owner reports. The Home crew map is hidden. Weather stays the existing CallUp forecast. Dispatch, best route and job maps stay.

Staff is labelled Subcontractors only in this mode. The same screen lists crew and a subcontractor directory (company, contact, trade, ABN, plant, documents). There is no rates document and no ticket or insurance expiry register. The dispatch board reuses the existing board and adds those directory rows. Cards show name, trade and plant.

New field tools: guide, calculators, QA logs on a job (CSV and print), and a quiz. Safety keeps incidents and adds civil daily checks, plant prestarts, permits and toolbox prompts. The SWMS list is an empty catalogue titled "Awaiting employer SWMS". Heartwood's official SWMS documents are not changed. No SWMS body text is invented.

Service worker for this change is `callup-shell-v214-civil-foreman`.

Rules change is `cloud/firestore.production.rules` only: `companies/{companyId}/foreman/{docId}`. Do not publish `cloud/emulator/firestore.rules`. No functions deploy. No index change. Chat push skips a company whose foreman settings document is enabled. There is no scheduled job-invoice worker in this repo; the phone no longer queues Xero checks or drafts while the mode is on.

## QLD hash and St No street numbers (v213)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Two stored addresses stopped auto-pinning after v211 even though the lot and the street number are different, so the equal-number rule did not apply. "Lot 3 Eagle Street #7 Plainland" left `#7` on the suburb, which became locality "7 Plainland", and stored only lot 3. "Lot No 69 St No 9 GOLDENRAY STREET REDBANK PLAINS" left "St No 9" on the street name, and stored only lot 69. The v211 check then refused the locator hit for street 7 or street 9, because that number was not the lot, and the job stayed ambiguous. `#7` and `St No 9` are now the street number. The query is lot 3 and street 7 on Eagle Street, Plainland, and lot 69 and street 9 on Goldenray Street, Redbank Plains. "Lot 60 (60) Peony Lane, Deebing Heights" still requires 60 and does not pin 62 Peony Lane.

Service worker for this change is `callup-shell-v213-qld-street-no`.

No rules change. No index change.

Deploy, after review, from a fresh clone of the merge commit. Do not deploy rules. Do not deploy from `cloud/`.

1. Functions. Copy `cloud/functions` (it includes `shared/qld-globe.js`) into a fresh isolated functions folder, run `npm ci` there, and deploy only `qldGlobeVerify`: `firebase deploy --only functions:qldGlobeVerify --project heartwood-9f37f`. No other function.
2. Hosting, from that same commit, so phones pick up `callup-shell-v213-qld-street-no`.

## Restore photo check (v212)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Restore photos (no stamp) was leaving some files as 9-byte objects with content type image/jpeg. The gallery showed a broken tile (`photo-notimage kind=unknown type=image/jpeg size=9`). Only some of a batch rendered, and choosing the same photos again created another object, because each restore used a new random name.

`uploadBytesResumable` in Firebase JS 10.14.1 stores the 9-byte text `undefined` when the value is not a Blob, Uint8Array or ArrayBuffer. The multipart upload builds `new Blob([header, missingPart, footer])`, and the Blob constructor stringifies a missing part with `String(undefined)`. The file input was removed before the photo bytes were copied, so the File from that input could be detached before the upload. Restore does not convert HEIC and does not draw the photo onto a canvas.

The chosen files are now read in full while the input is still on the page. The upload is a new File built from those bytes. The object name is `p` plus the first 16 hex characters of the SHA-256 of those bytes, so a second restore of the same file hits the same object. If that object is already the same size, it is left as it is. If the size does not match, it is overwritten. After the upload, the stored size must equal the file size. The toast that stays on screen names any file that failed.

A stored photo smaller than 64 bytes is not shown. An admin sees how many unreadable photos were hidden. Crew do not see that note. The objects stay in Storage. This does not delete them.

Service worker for this change is `callup-shell-v212-photo-restore-verify`.

No rules change. No functions deploy. No index change. Hosting is what phones pick up. `cloud/functions/shared/cloud-storage.js` is the same file as the hosting copy, so the 64-byte hide is in both. A later functions deploy would also leave those objects out of a job email. This branch does not deploy functions.

## QLD lot equal to the street number (v211)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

A stored address such as "Lot 60 (60) Peony Lane, Deebing Heights" repeats one number as the lot and the street number. The address query kept the suburb and the street and dropped both numbers, so it searched the whole street. A nearby parcel, 62 Peony Lane (lot 66 on SP350906), could then be saved as the pin. When the two numbers are the same, the query now requires that lot or that street number: lot 60, or street number 60. A result whose lot and street number are both a different number is not auto-pinned. "Lot 59 (62) Peony Lane" still pins to 62 / 59SP350906. "Lot 3 (7) Eagle St" still pins to 7. The other auto-pin rules are unchanged.

Service worker for this change is `callup-shell-v211-qld-lot-fix`.

No rules change. No index change. The backfill script uses the same matcher. It is not a Cloud Function.

Deploy, after review, from a fresh clone of the merge commit. Do not deploy rules. Do not deploy from `cloud/`.

1. Functions. Copy `cloud/functions` (it includes `shared/qld-globe.js`) into a fresh isolated functions folder, run `npm ci` there, and deploy only `qldGlobeVerify`: `firebase deploy --only functions:qldGlobeVerify --project heartwood-9f37f`. No other function.
2. Hosting, from that same commit, so phones pick up `callup-shell-v211-qld-lot-fix`.

## Jobber completed tick (v210)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Some Heartwood jobs are imported from Alex's Joyful Drops Jobber schedule. They stay ordinary CallUp jobs (`source: "app"`). There is no Jobber id column yet. `isJobberJob` / `jobberRef` in `app/features/jobber-complete.js` recognise a Firestore id that starts with `j_jobber_` (for example `j_jobber_909_royal`, `j_jobber_966_cma`) or a Jobber job number in notes (`From Jobber #909`, `Jobber job #966`).

Optional `jobber` map on the job: `number`, `kind` (`assessment` or `visit`), `url`, `title`, `scheduledDate`. Assessments are the Jobber calendar items whose title says Assessment and whose popup has a Completed checkbox. When `kind` is omitted and the title, description or notes say Assessment, the reference is an assessment.

`jobberComplete` is the tick queue: `state` (`pending`, `done`, `failed`, `cancelled`), `requestedAt`, `requestedBy`, `requestedByName`, and, once the bot has finished, `doneAt` and `note`. Marking a Jobber job Done, from Complete job (`opAction` `done`, including the offline `queueWrite`), from the office job form when status becomes Done, from starting a job that reopens it, or from Helper `job-status`, sets `state: "pending"`. Leaving Done while that tick is still pending sets `state: "cancelled"`. A tick that is already `done` is left alone. No price field is written. Crew do not see the chip.

Office and admin see a chip on the job card and on the dispatch card: `Jobber: waiting to tick`, `Jobber: ticked complete <time>`, or `Jobber: needs attention - <note>`.

`tools/jobber_complete_queue.py` is the bot's queue. `list` prints pending rows as JSON (job id, Jobber number, kind, title, address, date, PO). `mark <jobId> done|failed --note ...` writes only `jobberComplete.state`, `jobberComplete.doneAt` and `jobberComplete.note`. It uses the Firebase Admin SDK with Application Default Credentials (the bot's existing service account). It does not tick Jobber itself.

Service worker for this change is `callup-shell-v210-jobber-complete`.

Rules change is `cloud/firestore.production.rules` only. Heartwood admins and another company's office can already write `jobber` and `jobberComplete` on a job update (those keys are not money and not `dumpedWeight`). Assigned crew may set `jobberComplete.state` to `pending` only in the same write that marks the job Done, or to `cancelled` only when a pending tick is reopened. They cannot set `done` or `failed`, and they cannot write the `jobber` map. Do not publish `cloud/emulator/firestore.rules`. The deploy guard is unchanged.

No functions deploy. No index change. Helper's `job-status` write is in the repo for the next functions deploy, which this branch does not run.

## Emails sent from a job (v209)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Sending an email from a job records who it went to. CallUp sends (`sendJobEmail`, `sendCustomerQuote`, `sendCertificateEmail`) write the row after Resend accepts the message (`sent`) or rejects it (`failed`). A mailto link or share sheet records `opened-in-mail-app` and the screen says "Opened email to …". It does not claim the message was sent. Photo sends still update `photosEmailedCount`.

The row is `{ type: "email", to, cc, subject, kind, sentBy, sentByName, at, status }`. Photos, job, certificate, SWMS, supervisor and incident rows are `emailsSent` on the job. PO, invoice and quote rows, and any subject with a price, are `emailsSent` on `jobMoney/{jobId}`. Crew can append one opened non-money row. They cannot read jobMoney. The job shows an Emails list, and the latest line on the job summary. Crew never see a money email.

Service worker for this change is `callup-shell-v209-job-emails`.

Rules change is the crew `emailsSent` field and `jobMoney.emailsSent` in `cloud/firestore.production.rules`. Do not publish `cloud/emulator/firestore.rules`.

After review, and only when the owner says merge:

1. Firestore rules, the same isolated dry-run as the other rules sections, then without `--dry-run`.
2. Functions `sendJobEmail`, `sendCustomerQuote` and `sendCertificateEmail` only. No other function.
3. Hosting, from a fresh clone of the merge commit, so phones pick up `callup-shell-v209-job-emails`.
## Weather onsite label (v207)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

The job site tools button that loads the latest scene is labelled Weather onsite. The preview alt text and the status lines that titled that tool Sentinel-2 use the same label. The Copernicus credit on a loaded scene is unchanged. The scene request is unchanged.

On an existing job, the office job card puts that panel on a Site tab, next to Details and Photos. The address, the verified note and Get directions stay on the job. A new job still shows the panel on the form, because that form has no tabs. The crew job screen has the same Site tab for the map they already had, the rain line and the access note. Crew do not get the office tools. Get directions stays on the job actions.

Service worker for this change is `callup-shell-v207-weather-onsite`.

No rules change. No functions deploy. No index change.

## Queensland Globe auto-verify (v206)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. `cloud/scripts/refuse-live-deploy.js` still refuses `firebase deploy` from `cloud/`. Do not edit that guard.

Saving a job always searches Queensland Globe. A confident match (one point at 90 or above with nothing else at 85 or above, one lot-on-plan, or one lot on that street and locality, including "Lot 57 Peony Lane" with no suburb) is stored on `geo` with source `qld-globe`. The typed `address` is left as entered. The official label and lot/plan show on the office badge and the crew "Verified by QLD Globe" line. A Nominatim house pin can still sit on the crew map, and it is not called verified.

`qldGlobeVerify` is the v2 Firestore trigger on `jobs/{jobId}` in `australia-southeast1`. It runs when the address is new or changed and the job has no pin for that address. It writes only `geo`, `geoCheckedAt` and `geoStatus` (`verified`, `several`, `not-found`, `suburb-only`). It does not overwrite a manual pin or a `qld-globe` pin for the same address, and it skips TEST and demo companies. A suburb-only address such as "Springfield Lakes QLD 4300" is marked `suburb-only` and is not pinned.

Service worker for this change is `callup-shell-v206-qld-verify`.

No rules change. Office can already patch `geo`.

Deploy, after review, from a fresh clone of the merge commit. Do not deploy rules.

1. Functions. Copy `cloud/functions` (it includes `shared/qld-globe.js`) into a fresh isolated functions folder, run `npm ci` there, and deploy only the new function: `firebase deploy --only functions:qldGlobeVerify --project heartwood-9f37f`. Do not deploy from `cloud/` with `cloud/firebase.json`.
2. Hosting. `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v206-qld-verify`.
3. Rules. No change. Do not deploy Firestore rules.
4. Backfill. Dry run first and read the list: `node tools/backfill-qld-geo.mjs --project heartwood-9f37f`. It writes nothing. Only then, with a backup path: `node tools/backfill-qld-geo.mjs --project heartwood-9f37f --apply --backup /path/qld-geo-backup.json`.

## Restore photos without a stamp (v205)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Company admins and the company owner get Restore photos (no stamp) on the job Photos tab. Crew, supervisors and managers do not. The chosen files are checked as real JPEG, PNG or WebP, then uploaded as they are: no stamp, no resize and no EXIF rewrite. The Storage path and metadata match a normal job photo, including expiresAfter from the job's existing expiry (a completed job keeps completion date plus 3 months, not today's date). photosEmailedCount is not increased and the email prompt is not shown. One diary line records the restore. Existing photo objects are not replaced. A photo that cannot be shown names itself on a red tile, and Download cloud copy leaves that photo out.

Service worker for this change is `callup-shell-v205-photo-restore`.

No rules change. Storage already allows an admin to create `tenants/{tenantId}/jobs/{jobId}/photos/{file}` with job-photo metadata, and expiresAfter is an extra metadata field the rules do not reject. No functions deploy. No index change.

## Site clean dumped weight (v204)

Not deployed. Do not deploy from this branch. Do not merge it from the agent.

A site clean shows the weight tipped from the dump receipts on that job: `Dumped: X.XX t from N receipts`, with each receipt's weight under it. A receipt whose weight could not be read is marked `weight not read`. The total is `job.dumpedWeight` (`tonnes`, `receiptCount`, `unreadCount`, `updatedAt`, and a line per receipt). That field is weight, not money. Assigned crew can read it. Receipt dollar amounts stay on the receipt. Crew still cannot read someone else's receipt. Nothing is copied into `jobMoney`.

`dumpWeightOnReceipt` runs when a receipt is written. There is no image OCR in this repo. It reads net weight from docket text already stored on the receipt (`ocrText`, `text`, `rawText`, or `extracted`), including gross minus tare, and converts kg to tonnes. If that text has no net weight, it uses the tonnes entered with the photo. It stores `weightTonnes`, `weightSource: "receipt"`, and `confidence` on the receipt. An admin can type or correct the weight (`weightSource: "manual"`); that correction is kept. A receipt flagged duplicate (`duplicate`, `flaggedDuplicate`, `status: "duplicate"`, or `duplicateOf`) is ignored. A Veolia receipt whose amount is $1 is a test and is ignored. Other receipts, such as a Bunnings docket with no weight, are not dump receipts.

Service worker for this change is `callup-shell-v204-dump-weight`.

Rules change is only `cloud/firestore.production.rules`. A client cannot write `dumpedWeight`. An admin can update only the weight fields on a receipt in their own company. Do not publish `cloud/emulator/firestore.rules`.

No new index. Receipts for a job are loaded with `where("jobId", "==", jobId)`, which already has a single-field index.

After review, and only when the owner says so, in this order:

1. Cloud Functions. Deploy only `dumpWeightOnReceipt` (region `australia-southeast1`). Do not deploy the rest of this branch.

```
firebase deploy --only functions:dumpWeightOnReceipt --project heartwood-9f37f
```

2. Firestore rules. Copy `cloud/firestore.production.rules` at the merge commit into a fresh isolated `firestore-deploy/rules/firestore.rules` with a `firebase.json` that points only at it. Dry run first:

```
firebase deploy --only firestore:rules --dry-run --project heartwood-9f37f --config firebase.json
```

When the dry run is clean, run the same command without `--dry-run`.

3. Hosting, from a fresh clone of the merge commit, so phones pick up `callup-shell-v204-dump-weight`.

No index deploy. No Storage rules deploy.

## Completed note on the dispatch week board (v203)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

A finished job on the dispatch week board shows a Completed badge and a muted card. Under the address, the card shows the finish note: the last diary line (`log` text) saved by Complete job, or `completionNote`, `completionNotes`, `finishNote`, `completeNote`, or `completionSummary` when that field is already stored. The note is clamped to two lines. The full text is in the title. Prices are removed unless that login can already see money. Crew still cannot open the dispatch board.

Service worker for this change is `callup-shell-v203-completed-note`.

No rules change. No functions deploy. No index change.

## Crew map date control and legend (v202)

The Home Crew card and the Crew map already had a date control, but on a narrow iPhone the native date field was squeezed off-screen (`input` is width 100% in a flex row, and the page hides horizontal overflow). God's eye had Previous / date / Next / Today in the sidebar, under a tall map on a phone. This change makes a labelled Date field, with Previous, Today and Next buttons, sit above the map on the Home Crew card, the Crew map, and God's eye. Changing the date still shows that day's jobs. Crew dots stay the current last-known positions (grey when you are not on today). There is no stored location history, so there is no trail for a past day. Prices stay off the map. Crew roles still cannot open the crew map or God's eye.

The legend chips (Clocked on, Stale, Clocked off, Today's job) no longer collapse to empty ovals on iPhone Safari: each item is a non-shrinking chip, and the job mark stays a visible square.

Service worker for this change is `callup-shell-v202-crew-date`.

No rules change. No functions deploy. No index change. Hosting, from a fresh clone of the merge commit, so phones pick up `callup-shell-v202-crew-date`.

## God's eye and site inspect (v201)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Office (admin, manager, supervisor) get a full-screen map for one day. It shows who is clocked on, with last seen and their current or next job, that day's jobs in the builder colours, each person's planned route and the nearest tip, dump sites, and the Queensland layers. Road lines use the existing routeProxy when that filter is on. Tapping a job shows status, crew, a navigate link, and opens the job for photos and documents. Prices stay off this screen. A reassign list saves through the existing job patch when that person can already edit jobs. The list refreshes from the live listeners, and the last-seen text refreshes every 30 seconds.

Site inspect opens from a job or from an address or lot/plan. It uses the Queensland address lookup, draws the lot, and samples the public QldDem service for a fall across the lot. Koala habitat, acid sulfate soils and easements are toggled from services that answered on 1 December 2026. Powerlines are not on those public services, so they stay an access note. Saving writes a PDF onto the job documents, or a pre-quote site check on the client when there is no job yet. Crew can open site inspect read-only on a job they are assigned to. They do not see prices.

Service worker for this change is `callup-shell-v201-gods-eye`.

Rules change is `companies/{companyId}/siteChecks/{checkId}` in `cloud/firestore.production.rules`. Office can create and read. No update and no delete. No prices. Do not publish `cloud/emulator/firestore.rules`.

After review, and only when the owner says merge:

1. Firestore rules, the same isolated dry-run as the other rules sections, then without `--dry-run`.
2. Hosting, from a fresh clone of the merge commit, so phones pick up `callup-shell-v201-gods-eye`.

No functions deploy. No index deploy.

## Background location while clocked on (v200)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Do not upload the Android bundle and do not submit the iOS app. Nothing here writes to production.

The CallUp phone app is a Capacitor shell at `mobile/` with package `com.callupapp.app`, the same id as the Trusted Web Activity. It loads `https://app.callupapp.com.au/app/` and the same sign-in. A foreground service shares a location only while that worker's shift is clocked on, including when an admin or another device clocks them off or the shift closes. The notification is "CallUp is sharing your location while you're clocked on". The write is the existing live-location document. There is no location history. While-in-use permission falls back to sharing only while the app is open. A staff toggle can pause sharing. Admins and supervisors still see who is sharing on the Staff cards. Build, signing, the Play background-location declaration, and the iPhone SE App Store notes are in `mobile/README.md`. Do not commit a keystore or a password. Service worker for this change is `callup-shell-v200-background-location`.

No rules change. No functions deploy except that the location-reminder sentence now mentions the phone app. No index change. Hosting, when the owner says so, is the same hosting command as the section below, so phones pick up `callup-shell-v200-background-location`. The installed phone app runs that hosted page. Ship the Android bundle separately, with the existing Play upload key, and only when the owner says so.

## Queensland layers and address fallback (v199)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Dispatch Best route, the Home crew map, and the job detail map (when the job already has a pin) can show Queensland property boundaries, the latest State aerial imagery, contours, and the flood-check overlay. The layers are off until someone turns them on. The choice is remembered on that phone. Tiles are not requested until a layer is on. A tap with property boundaries on names the lot and plan, the stated area when the service sends it, and the locality, with a link to Queensland Globe on that spot.

A job address that Google or the current geocoder cannot place, or that only matches a street or suburb, is checked against the Queensland address locator and the cadastre. Lot 63 (54) Peony Lane and Lot 63 on SP123456 are understood. The office picks a match or drops a pin on the aerial. Crew can read the pin and open directions. They cannot move it unless they can already edit the job. Saved coordinates are what Get directions, Open in Google Maps, Best route, and My jobs use. The address and lot stay on the card as the label.

Contours are the public Elevation/Contours service (10 m, 5 m and 1 m). It answered. No new Firestore rules. The route proxy from v198 stays.

Service worker for this change is `callup-shell-v199-qld-layers`.

After review, and only when the owner says merge:

1. Hosting only, from a fresh clone of the merge commit. `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v199-qld-layers`.

No rules deploy. No functions deploy. No index deploy. No Storage deploy. The `routeProxy` function from v198 is already on main.

## Best route uses the OpenRouteService proxy (v198)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Best route asks OpenRouteService for road times and the road line. The old host `api.openrouteservice.org` answers HTTP 410. The base is `https://api.heigit.org/openrouteservice`, the same value as `routeConfig.orsUrl`. Directions geojson is requested with `Accept: application/geo+json`. The API key is the Functions secret `ORS_API_KEY`. It is not in the app. The phone calls the `routeProxy` callable. A signed-in company member (operator, labourer, supervisor, manager, or admin) can call it. Only `driving-car` and `driving-hgv` matrix and directions requests are forwarded, with at most 25 locations. Each company is limited to the free quota: matrix 500 a day and 40 a minute, directions 2000 a day and 40 a minute. The function returns the OpenRouteService JSON unchanged. If the call fails, the map keeps the straight-line estimate at 40 km/h. The route view credits © openrouteservice.org by HeiGIT, OpenStreetMap contributors, CC BY-SA 4.0. Service worker for this change is `callup-shell-v198-ors-proxy`.

No rules change. No index change. Quota is written by the Admin SDK at `routeQuota/{companyId}`.

After review, and only when the owner says merge:

1. Secret, once, if it is not already in Secret Manager:

```
firebase functions:secrets:set ORS_API_KEY --project heartwood-9f37f
```

2. This function only. From `cloud/`:

```
firebase deploy --only functions:routeProxy --project heartwood-9f37f
```

3. Hosting, from a fresh clone of the merge commit, so phones pick up `callup-shell-v198-ors-proxy`:

```
bash tools/build-callup-hosting.sh
firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f
```

No rules deploy. No other functions deploy. No index deploy.

## Best route on the dispatch board (v197)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Dispatch Board, day view, has a Best route button. Week view has a Route button on each day. It draws a driving path for that day's jobs on a Leaflet map, with numbered stops in the builder colours. A verified QLD Globe pin is used when the address still matches. Otherwise a stored geocode is used. A job with no pin is listed as not on route. The path starts at the company address. Finish at the base is optional. If the company address is blank, the path starts at the first job and the screen says to set one in Company settings. Jobs with a set start time stay in time order. Jobs with no set time fill the gaps. The order is nearest-neighbour, then 2-opt, and for eight or fewer stops every order that keeps the times is checked. Nothing on the job is written.

Road times and the road line use OpenRouteService when `routeConfig.orsApiKey` is set. HeiGIT's Standard plan allows commercial use. The results are CC BY-SA 4.0: © openrouteservice by HeiGIT, data © OpenStreetMap contributors. The public OSRM demo is not called for this screen. It is not licensed for commercial use. With no key, or if OpenRouteService does not answer, the line and the times are a straight-line estimate at 40 km/h and the screen says so. Open in Google Maps opens the ordered drive in Google Maps. That is a link, not the Directions API.

Crew can open Best route on My jobs (today, and each upcoming day) and on the Home crew map when that map is on screen. Dispatch Board still has it for people who can open the board. A crew route is only the jobs assigned to them that day. Office can still choose All or one person. Open in Google Maps is on the same screen. No prices.

Add tip-off inserts a company dump site between two jobs. The default gap is the one that adds the least drive. The end of the day is a separate choice. One tip-off per gap. For the chosen gap, the company's sites are listed by the extra drive (job A to the site to job B, against A straight to B). The shortest is selected and marked best. The others show their added minutes and kilometres. A site can say what it accepts (spoil, clean fill, green waste, concrete, mixed) and its opening hours. If the job just left implies one of those loads, sites that list other loads are hidden. A site with no list stays. If none match, every site is shown and the screen says so. The added minutes and kilometres are on the route. The same stop is on the Google Maps link, with a diamond marker.

Admins add, remove and import sites. Anyone in the company, including crew, can read `companies/{companyId}/dumpSites/{siteId}`. Only an admin can write. No prices. Nothing is seeded in the app: Veolia Wattleglen and Remondis are named on receipts, and no street address for them is stored here. After merge, Heartwood's regular sites can be imported from a JSON file with `node tools/seed-dump-sites.mjs --company heartwood --file sites.json` (add `--write` to save; the Admin SDK needs credentials that are already on that machine). An admin can also import the same JSON from the Best route screen.

The Home crew map has a day control (previous, next, and a date). It plots that day's jobs. Each pin has a short job-type label. The pin uses the builder colour. Crew positions stay live for today and are grey on other days. Crew only see jobs assigned to them. Prices are not on the pins.

Service worker for this change is `callup-shell-v197-best-route`.

Rules change is only `cloud/firestore.production.rules` (the dumpSites match). Do not publish `cloud/emulator/firestore.rules`. No functions change. No index change.

After review, and only when the owner says merge, in this order:

1. Firestore rules. Copy `cloud/firestore.production.rules` at the merge commit into a fresh isolated `firestore-deploy/rules/firestore.rules` with a `firebase.json` that points only at it. Dry run first:

```
firebase deploy --only firestore:rules --dry-run --project heartwood-9f37f --config firebase.json
```

When the dry run is clean, run the same command without `--dry-run`.

2. Hosting. From a fresh clone of the merge commit, `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v197-best-route`.

No functions deploy. No index deploy. No Storage rules deploy.

## Builder colours on the planner (v196)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Each builder has one colour on the Dispatch Board (day and week), the Jobs list, Home, My jobs, and the crew-map job pins. The colour is chosen from a fixed palette by the company and the builder name, so it stays the same until an admin changes it. On Clients, an admin can pick a colour or set it back to Automatic. The colour is stored on that company's client as `color` (`#rrggbb`). Crew see the colour. Prices are not added to the cards, the legend, or the map. A late job still says "Runs past finish time" with the orange ring. A completed job is grey and says Done. Service worker for this change is `callup-shell-v196-builder-colours`.

Rules change is only `cloud/firestore.production.rules`. A client `color` must be absent or `#rrggbb`. Crew of a non-Heartwood company can list that company's own clients, which is how they see a saved colour. They still cannot list another company's clients. Heartwood supervisors still cannot read clients. Do not publish `cloud/emulator/firestore.rules`. No functions change. No index change.

After review, and only when the owner says merge, in this order:

1. Firestore rules. Copy `cloud/firestore.production.rules` at the merge commit into a fresh isolated `firestore-deploy/rules/firestore.rules` with a `firebase.json` that points only at it. Dry run first:

```
firebase deploy --only firestore:rules --dry-run --project heartwood-9f37f --config firebase.json
```

When the dry run is clean, run the same command without `--dry-run`.

2. Hosting. From a fresh clone of the merge commit, `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v196-builder-colours`.

No functions deploy. No index deploy. No Storage rules deploy.

## 3D site on keyless terrain (v195)

Not deployed. No rules change. No functions change. Nothing here writes to production.

3D site on the aerial card loads one Terrarium elevation tile from AWS Open Data when the office taps it. It is not downloaded with the app shell. No Cesium ion key and no Google key. The flat aerial map stays as it is if the tile fails. Service worker for this change is `callup-shell-v195-site-3d`.

Deploy hosting only, after v194. `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`.

## Rain, Sentinel-2, measure and straight runs (v194)

Not deployed. No rules change. No functions change. Nothing here writes to production.

Office maps can show straight lines between today's pinned stops, measure length and area on the aerial, and fetch a recent Sentinel-2 scene for the lot. A MET Norway forecast flags a pinned job that looks likely to be rained out. Help answers "which jobs are in the rain?" from those flags and does not ask helperAsk, so crew are not shown prices. Open-Meteo and RainViewer free tiers are not used: they are not licensed for this commercial app. Service worker for this change is `callup-shell-v194-site-weather`.

Deploy hosting only, after v193. `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`.

## Queensland Globe layers and verified job pins (v193)

Not deployed. No rules change. No functions change. No index change. Nothing here writes to production.

Office users can turn on Queensland property boundaries, aerial imagery, contours and flood hazard on the crew map, and can check a job address against the public Queensland address and cadastre services. A single confident match is saved on the job when the office saves it. Crew do nothing new: Get directions, the dispatch address and the crew-map popup open Google Maps driving directions to that pin. An address Queensland cannot match keeps the old address search. Service worker for this change is `callup-shell-v193-qld-globe`.

Deploy hosting only, from a fresh clone of the merge commit. `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v193-qld-globe`. No rules deploy. No functions deploy. No index deploy.

## Remove a person from the company (v192)

Not deployed. Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

An admin (or the company owner) can remove someone from their own company. Managers, supervisors and crew cannot. An admin cannot remove themselves, Alex, Patrick, the box login, or the last admin. The person is marked removed (`removedAt`, `removedBy`) and loses access straight away. Their login is not deleted. Past timesheets, jobs, photos, receipts and leave stay. Future jobs drop that person. Pending invites can be cancelled with the same button. Removed staff are listed and can be added back.

Stripe extra-staff quantity (`syncStripeStaff`, and the count used by `createBillingCheckout`) skips removed people. Heartwood, friend trials and test companies still never call Stripe. `companies.staffCount` on the company document is unchanged.

Live before this change is `callup-shell-v191-guided-quote` (main `3bbf872`). Service worker for this change is `callup-shell-v192-remove-staff`. Rules change is only `cloud/firestore.production.rules`. Do not publish `cloud/emulator/firestore.rules`.

After review, and only when the owner says merge, in this order:

1. Firestore rules. Copy `cloud/firestore.production.rules` at the merge commit into a fresh isolated `firestore-deploy/rules/firestore.rules` with a `firebase.json` that points only at it. Dry run first:

```
firebase deploy --only firestore:rules --dry-run --project heartwood-9f37f --config firebase.json
```

When the dry run is clean, run the same command without `--dry-run`.

2. Functions. Copy `cloud/functions` at the merge commit into a fresh isolated `functions-deploy/` folder, including `cloud/functions/.env` and `cloud/functions/.env.heartwood-9f37f`. In the isolated `index.js` only, remove the `inboundEmailWebhook` block and the `RESEND_INBOUND_WEBHOOK_SECRET` defineSecret if that secret is not in Secret Manager, as in the v184 deploy. Then `npm ci --omit=dev` in `functions-deploy/` and deploy only:

```
firebase deploy --only functions:removeCompanyStaff,functions:restoreCompanyStaff,functions:syncStripeStaff,functions:createBillingCheckout --project heartwood-9f37f
```

Do not deploy from `cloud/` with `cloud/firebase.json`. Do not deploy `helperAsk`, `inboundEmailWebhook`, `stripeWebhook`, `inviteEmailWorker` or any other function. Do not change `INVITE_EMAIL_ENABLED`, and do not set `INVITE_EMAIL_HEARTWOOD`.

3. Hosting. From a fresh clone at the merge commit, `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v192-remove-staff`.

No index deploy. No Storage rules deploy.

## Tutorial 12: Make a guided quote (v191)

Not deployed. No rules change.

Tutorial 12, "Make a guided quote" (`https://youtu.be/JxdJoLF8SzY`), is in the Help list for supervisors, managers and admins. Crew never see it. The playlist stays `PLC1dxOmUBvjs`. Links stay plain youtu.be links. Service worker for this change is `callup-shell-v191-guided-quote`. Deploying needs hosting plus a `helperAsk` function redeploy so the function's copy of the list includes video 12. `helperAsk` stays hard-off until it is switched on.

## Tutorial videos point at the new uploads (v190)

Not deployed. No rules change. No functions behaviour change.

Tutorials 1 to 10 use the re-uploaded YouTube videos. Tutorial 11, "Live crew map", is in the Help list for office viewers. The playlist stays `PLC1dxOmUBvjs`. Links stay plain youtu.be links. `helperAsk` is still hard-off. Service worker for this change is `callup-shell-v190-tutorial-videos`.

Create your CallUp company (`https://youtu.be/DvWc6O-Keq4`, office), Invite your crew (`https://youtu.be/ftywiJMuqlI`, office), Install the app (`https://youtu.be/KEkXIp8eoyM`), Turn on phone alerts (`https://youtu.be/GvZ84q2Qkmg`), Add a client and book a job (`https://youtu.be/aJs2Gsunet0`, office), Today and the planner (`https://youtu.be/jHNTdyxts5U`), Start times and who's free (`https://youtu.be/j7sGIRRXNkA`, office), Job photos and documents (`https://youtu.be/K3C_Mi3q8_8`), Email a job to the client (`https://youtu.be/sQLnh8dBD1s`), Recurring jobs (`https://youtu.be/bgo_WB5diDU`, office), and Live crew map (`https://youtu.be/jJ2RLxS-QrQ`, office).

## Jobs without a PO no longer need attention (v189)

Not deployed. No rules change. No functions behaviour change.

Home Needs attention no longer lists or counts jobs that have no PO number. The PO field, PO lookup, and invoicing are unchanged. Service worker for this change is `callup-shell-v189-no-po-attention`.

## Cleanup: unused code only (v188)

Not deployed. No rules change. No functions behaviour change. No index change. Nothing here writes to production.

Unused helpers are removed. Stored job fields from the old job system (`sm8JobNo`, `sm8Status`, and the rest) are still read. Service worker for this change is `callup-shell-v188-cleanup`.

## Boot fix: declare owed receipt helpers (v187)

Hosting only. No rules change. No functions change. No index change.

v186 (main `a460cfc`) assigned `owedReceiptRows` and `jobReceiptsSectionHtml` inside `loadFeaturePack()` without top-level declarations. `app.js` is a module, so that assignment throws, the feature pack never finishes loading, and the owner Home stays on Still connecting… Stuck at: company.

Live before this change is `callup-shell-v186-reimb-visibility` (main `a460cfc`). Service worker for this change is `callup-shell-v187-boot-owed-fix`.

Deploy hosting only, from a fresh clone of the merge commit. `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v187-boot-owed-fix`. No rules deploy. No functions deploy. No index deploy.

## Friend invite email, Revoke, 14-day expiry, name taken (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. Alex says "merge" first.

Master → **Friend trial invite** gets an optional **Friend's email** box. With an email, CallUp emails the friend a **Start your friend trial** button (`https://app.callupapp.com.au/app?friend=CODE&email=…`) from `CallUp <noreply@callupapp.com.au>`, reply-to `admin@callupapp.com.au`, through the same Resend path as staff invites (`friendInviteEmailWorker`, trigger on `friendInvites/{code}`). Blank email behaves as before (Copy link only). The card shows Email queued / Emailed / not sent / failed, with **Resend email** and **Revoke** buttons. Codes expire 14 days after creation (rules and UI; older invites without `expiresAt` run 14 days from `createdAt`). The signup page prefills the login email from the link and says "That company name is already taken" on a clash.

The friend mail is not subject to the Heartwood hold (a friend company is never Heartwood). Heartwood staff invites stay held. `INVITE_EMAIL_ENABLED` (already `true`) and `INVITE_EMAIL_ALLOW_TO` still apply. Do not set `INVITE_EMAIL_HEARTWOOD`. Only the platform owner can create invites or bump `mailRequestedAt`, and the worker only mails invites whose `createdBy` is Alex.

Live before this change is `callup-shell-v184-cleanup-old-jobs` (main `c2937b8`, Firestore ruleset `5e49bab2-7171-4cd0-9a6c-d03c6b775361`). Service worker for this change is `callup-shell-v187-boot-owed-fix`. Rules change is only `cloud/firestore.production.rules`. Do not publish `cloud/emulator/firestore.rules`. Never release `c093559b-3562-4919-a4d0-eb2350d48e64` or `a928d062`.

After review, and only when Alex says merge, in this order:

1. Firestore rules. Copy `cloud/firestore.production.rules` at the merge commit into a fresh isolated `firestore-deploy/rules/firestore.rules` with a `firebase.json` that points only at it. Dry run first:

```
firebase deploy --only firestore:rules --dry-run --project heartwood-9f37f --config firebase.json
```

When the dry run is clean, run the same command without `--dry-run`. Note the new ruleset id; the rollback is `5e49bab2-7171-4cd0-9a6c-d03c6b775361`.

2. Functions. Copy `cloud/functions` at the merge commit into a fresh isolated `functions-deploy/` folder, including `cloud/functions/.env` and `cloud/functions/.env.heartwood-9f37f`. In the isolated `index.js` only, remove the `inboundEmailWebhook` block and the `RESEND_INBOUND_WEBHOOK_SECRET` defineSecret (that secret is not in Secret Manager), as in the v184 deploy. Then `npm ci --omit=dev` in `functions-deploy/` and deploy only the new worker:

```
firebase deploy --only functions:friendInviteEmailWorker --project heartwood-9f37f
```

Do not deploy from `cloud/` with `cloud/firebase.json`. Do not deploy `inviteEmailWorker`, `helperAsk`, Stripe functions or `inboundEmailWebhook`. Do not change `INVITE_EMAIL_ENABLED`, and do not set `INVITE_EMAIL_HEARTWOOD` or `JOB_CLEANUP_ALLOW_HEARTWOOD`.

3. Hosting. From a fresh clone at the merge commit, `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v187-boot-owed-fix`.

No index deploy. No Storage rules deploy. No Stripe change. No test invites in production; the first real use is Alex's own invite to his friend.

## Reimbursement visibility (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

The Reimbursements screen lists unpaid paid-personally job receipts next to claims, with Mark paid. Receipt-ledger listeners start on admin boot. The to-reimburse pill and the Home Needs attention row keep using `#fabwrap` so the done-today pill cannot tear them down. No Firestore or Storage rules change. Shared `claims.js` and `receipts.js` stay in step with the webpage modules; no functions are deployed for this change.

Live before this change is `callup-shell-v184-cleanup-old-jobs` (main `c2937b8`). Service worker for this change is `callup-shell-v187-boot-owed-fix` (hosting only).

After review, and only when the owner says merge:

1. Hosting. From a fresh clone, `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v187-boot-owed-fix`.

No rules deploy. No functions deploy. No index deploy. No Storage rules deploy. No Stripe change.

## Clean up old jobs (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. The page never deletes on its own, and `cleanupOldJobs` is not scheduled.

An admin opens **Jobs → Clean up old jobs**, sees the count and the list, downloads a zip, then types the confirmation. The callable checks the caller is an admin of that company, the download is theirs and unused, and every job is finished, old, and has that company id. It copies each job into `jobCleanupArchive` and copies its Storage files under `tenants/{company}/jobCleanupArchive/` before it deletes the live job, its chat and its files. Jobs with no company id are never deleted. On the live project, Heartwood deletes stay off unless `JOB_CLEANUP_ALLOW_HEARTWOOD` is the string `true`. That switch is not set here.

Live before this change is `callup-shell-v183-supervisor-field` (main `8f23d18`). Dispatch drag (`callup-shell-v181-dispatch-drag`) and the job-supervisor rule (`callup-shell-v182-job-supervisor`) stay. Service worker for this change is `callup-shell-v184-cleanup-old-jobs` (hosting). Rules change is only `cloud/firestore.production.rules`. Do not publish `cloud/emulator/firestore.rules`.

After review, and only when the owner says merge:

1. Firestore rules. Copy `cloud/firestore.production.rules` into a fresh isolated `firestore-deploy/` folder. Dry run first:

```
firebase deploy --only firestore:rules --dry-run --project heartwood-9f37f --config firebase.json
```

When the dry run is clean, run the same command without `--dry-run`.

2. Functions. Copy `cloud/functions` into a fresh isolated `functions-deploy/` folder, including `cloud/functions/.env` and `cloud/functions/.env.heartwood-9f37f`. Then `npm ci` in `functions-deploy/` and deploy only this name:

```
firebase deploy --only functions:cleanupOldJobs --project heartwood-9f37f
```

Do not deploy from `cloud/` with `cloud/firebase.json`. Do not deploy `helperAsk`, Stripe, invite functions, or `inboundEmailWebhook`. Do not set `JOB_CLEANUP_ALLOW_HEARTWOOD`.

3. Hosting. From a fresh clone, `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v184-cleanup-old-jobs`.

No index deploy. No Storage rules deploy. No Stripe change.

## Heartwood supervisors: same field writes as operators (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Live is `callup-shell-v182-job-supervisor` (PR 50, main `60308b9`). Dispatch drag stays as it landed (`callup-shell-v181-dispatch-drag`, PR 135). The site-supervisor rule on `/jobs` stays: a Heartwood supervisor or manager may change only the contact fields (name, mobile, email). This change does not replace that rule.

On top of it, a Heartwood supervisor can field-update a Heartwood job they are assigned to (status, diary, loads, completion, photos), file their own receipt, report their own incident, and read Heartwood SWMS PDFs. Signing SWMS, reading Heartwood jobs, and other companies' field work were already on main. A manager does not gain these field writes. Crew and Heartwood supervisors still cannot read `jobMoney` or `meta/quoteRates`. Supervisors could already read quotes.

**Open decision, left closed.** `match /clients/{cid}` read is still `isWorker() && notOtherCompany()` with no company check on the document. Heartwood supervisors get no client read. Do not widen it, and do not scope it, until someone decides and legacy Heartwood clients are backfilled.

Service worker `callup-shell-v183-supervisor-field`. No functions deploy. No index deploy. No Storage deploy. Never publish `cloud/emulator/firestore.rules`. Never publish rulesets c093559b or a928d062.

After review, and only when the owner says merge:

1. Firestore rules. From a fresh clone, copy `cloud/firestore.production.rules` into an isolated `firestore-deploy/` folder whose `firebase.json` points `firestore.rules` at that copy. Dry run first, inside that folder:

```
firebase deploy --only firestore:rules --dry-run --project heartwood-9f37f --config firebase.json
```

When the dry run is clean, run the same command without `--dry-run`.

2. Hosting, so phones pick up `callup-shell-v183-supervisor-field`. From a fresh clone, `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`.

## Add a supervisor from the job ticket (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. No Stripe change. No functions change. No index change. No Storage change.

Office (admin, manager, supervisor) can set the site supervisor on a job: name, mobile and email. Crew (operator and labourer) cannot, and they still never see prices. A Heartwood supervisor or manager may change only those contact fields. They cannot write money fields or another company's job. Saving the person onto the client's contacts stays with whoever can already write clients (Heartwood rules-admins, and another company's office).

Service worker `callup-shell-v182-job-supervisor`. Dispatch drag-and-drop stays as it landed on main (`callup-shell-v181-dispatch-drag`, PR 135). Live before this change is that v181 shell.

After review, and only when the owner says merge:

1. Firestore rules. Copy `cloud/firestore.production.rules` into a fresh isolated `firestore-deploy/` folder. The rules file must be that production file, not `cloud/emulator/firestore.rules`. Dry run first:

```
firebase deploy --only firestore:rules --dry-run --project heartwood-9f37f --config firebase.json
```

When the dry run is clean, run the same command without `--dry-run`.

2. Hosting. From a fresh clone, `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v182-job-supervisor`.

3. Functions. Do not deploy functions. No function in this change.

## Subcontract a job to another CallUp company (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. No Stripe change. `INVITE_EMAIL_ENABLED` is not changed. No email is sent unless that switch is already `"true"`. Test mail goes only to `callup932+` addresses.

One CallUp company can link to another and send a job. The other admin accepts or declines. On accept, a Cloud Function creates a normal job in the receiver's company and copies the selected files. Status, date changes and completion photos mirror back. Crew names do not. The agreed price, or "to be quoted", is a separate admin-only record. Customer name and PO are off unless ticked on that job. A TEST or FRIEND company cannot link to a real company. A company that is not on CallUp is shown the trial link `https://app.callupapp.com.au/app/?signup=1`.

Links, offers and prices share one collection, `companies/{companyId}/partners/{id}`. The phone cannot write it.

Service worker `callup-shell-v181-dispatch-drag` (hosting). PR 156's crew-map change is already on main.

After review, and only when the owner says merge:

1. Firestore indexes. From the repo, copy `cloud/firestore.indexes.json` into a fresh isolated `firestore-deploy/` folder (with a `firebase.json` whose `firestore.indexes` points at that file and whose `firestore.rules` points at a copy of `cloud/firestore.production.rules`). Deploy indexes only:

```
firebase deploy --only firestore:indexes --project heartwood-9f37f --config firebase.json
```

Run that inside `firestore-deploy/`. Wait until the new `partners` collection-group index (`kind` + `code`) shows Enabled. The connect-code lookup needs it.

2. Firestore rules. Still inside that isolated `firestore-deploy/` folder, the rules file must be `cloud/firestore.production.rules` and not `cloud/emulator/firestore.rules`. Dry run first:

```
firebase deploy --only firestore:rules --dry-run --project heartwood-9f37f --config firebase.json
```

When the dry run is clean, run the same command without `--dry-run`. Never publish rulesets c093559b or a928d062.

3. Functions. Copy `cloud/functions` into a fresh isolated `functions-deploy/` folder, including `cloud/functions/.env` and `cloud/functions/.env.heartwood-9f37f`. In that isolated copy only, delete the `export const inboundEmailWebhook` block from `index.js` (from that export through to, but not including, `export const supportTicketCreated`) so this deploy cannot republish the inbound webhook. Then `npm ci` in `functions-deploy/` and deploy only these names:

```
firebase deploy --only functions:createConnectCode,functions:requestCompanyLink,functions:respondCompanyLink,functions:sendSubcontractJob,functions:respondSubcontractJob,functions:subcontractJobSync --project heartwood-9f37f
```

Do not deploy from `cloud/` with `cloud/firebase.json`. Do not deploy `helperAsk`, Stripe, invite functions, or `inboundEmailWebhook`. Do not change `INVITE_EMAIL_ENABLED`.

4. Hosting. From a fresh clone, `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v181-dispatch-drag`.

## Crew map: drop the blue/grey/amber sentence (merged as PR 156)

The Home crew card no longer shows the sentence under the map that explained blue, grey and amber dots. The chip row stays: Clocked on, Stale, Clocked off, Today's job. Real status messages stay: map load failures, the crew-list-unavailable line, the notice when nobody is sharing a position, and the note when today's jobs have an address but no pin. When there is nothing to say, that line is hidden and takes no space.

That change is on main. The current service worker is `callup-shell-v181-dispatch-drag`.

## Remove Inbox from the app (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Alex asked to take Inbox off the app. The side-menu item, unread badge, Home attention/stat cards, operator More button, and the import-from-builder-email screen are gone for every role and company. `#inbox` and any leftover `view`/`opTab` of inbox fall back to Home (today, for crew). The app no longer subscribes to the `inbox` collection.

Job email (forwarded inbound mail) is unchanged. `features/inbox-import.js` stays in the shell because Job email still parses with `parseInboxEmail`, and `canImportInbox` still gates who can open Job email. Firestore rules, functions, and the box-side `tools/sync_inbox.py` / hipages sync are not changed. Existing jobs can still show "Linked to a builder email" when they have `inboxId`. The in-app import-jobs-from-email flow is gone; new jobs are created with New Job or approved from Job email.

Service worker `callup-shell-v175-remove-inbox` (hosting only). v169–v174 are reserved for parallel PRs. Deploy only when the owner says merge: build a fresh folder with `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config firebase.hosting.json --project heartwood-9f37f`. No rules deploy. No functions deploy. No Storage, index, Stripe or production data change.

## Job detail action bar fits a phone (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

On a ~375pt iPhone the job card's sticky footer was a single non-wrapping flex row, so Email job was clipped on the left and the row could overflow. Secondary actions (Email job, Start Take 5 when it is on and not already done, Quote this job for people who can quote) now wrap in a compact grid above Close and a prominent Save Job. The bar respects the iOS safe-area inset, does not scroll sideways, and on phones and tablets sits below the scroll area so it cannot cover the form. The quote wizard footer is unchanged. Crew job screens still use their own stacked buttons.

Service worker `callup-shell-v174-job-action-bar` (hosting). v169–v173 are reserved for parallel PRs. Deploy only when the owner says merge: hosting from a fresh folder with `bash tools/build-callup-hosting.sh` and `--config cloud/firebase.hosting.json --project heartwood-9f37f`. No rules deploy. No functions deploy.

## Heartwood SWMS November 2026 Coral pack (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production Firestore, Storage, Hosting, or Functions. No email is sent. Official SWMS PDFs are not in git.

Heartwood's catalogue is the seven documents sent to Coral Homes on 26 Nov 2026 (HEW-SWMS-001 to 007, signed 25 Nov 2026). `SWMS_VERSION` is `2026-11`, so a signature stored as `2026-07` shows as an old version until that person signs again. Other companies still start with no SWMS. `tools/upload_swms_chunks.py` prints a dry-run and a backup plan. `--apply` refuses. `APPLY_SWMS_CHUNKS` does not enable a write.

Service worker `callup-shell-v173-swms-coral` (hosting). Deploy only when the owner says merge, and only after a backup of `swmsChunks` and an explicit go-ahead to upload the PDFs. No functions deploy. The signature allow-list now names all seven ids (`excavation-earthworks` and `site-cleaning` added to the original five) in `firestore.production.rules`, `emulator/firestore.rules`, and `production/firestore.swms.rules`. Do not publish that ruleset from this change. After merge, and only when the owner says so, publish `cloud/firestore.production.rules` with a dry run first so the two new documents can be signed.

## Job requirements are a plain list, not a tick list (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Alex (29 Nov 2026): the Requirements tab should show what the job standard is. Items do not need to be ticked. The four full-width Up / Down / Edit / Delete buttons per item were cluttered.

What changed:
- Crew and office both see a clean read-only list of job standards. There are no checkboxes and no completion state in the UI.
- Stored `done`, `doneBy` and `doneAt` fields are left on existing items and still preserved when a template is applied again. The tab no longer reads or writes them.
- Office roles that could already edit (admin, manager, supervisor, including Heartwood supervisors on requirements) get an "Edit requirements" toggle that reveals compact inline up / down / edit / delete buttons. Apply template, add a line, and notes stay available.
- No "requirements not ticked" warning or gate was found on close, Take 5, or anywhere else, so none was removed.
- No PDF or email currently prints requirements. A shared `requirementsListHtml` helper is the plain list to use if one is added later.
- Firestore rules are unchanged. Assigned crew can still tick at the rules layer; the UI no longer does. No rules or functions deploy.

Service worker `callup-shell-v172-req-readonly` (hosting only). v169–v171 are reserved for parallel PRs. Deploy only when the owner says merge: hosting from a fresh clone with `bash tools/build-callup-hosting.sh` and `--config cloud/firebase.hosting.json`. No Firestore rules, Storage rules, or functions.

## Job card quick edit for date and crew (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

On the job detail card, tapping When or Staff opens a quick editor (date, start time and hours; or a multi-select of active staff). Saving uses the same `writeJob` path and fields as Save Job on the Details form (`date`, `time`, `durationHrs`, `timeSource`, `assigned`, `assignedNames`, `editedInApp`, `updatedAt`, `updatedBy`, and `seriesException` on a series occurrence), then refreshes the header, the Details fields, and the planner via `queueDispatchPersist`. The overlay is drawn inside the job dialog so it works on iPhone Safari. Tiles are tappable only when `canUpdateJobs()` is true: Heartwood admin only; other companies admin, manager, or supervisor. Crew see the tiles read-only. No prices are shown. Firestore rules are unchanged.

Service worker `callup-shell-v171-job-card-edit` (hosting). v169 and v170 are reserved for parallel PRs. Deploy only when the owner says merge: hosting from a fresh clone with `bash tools/build-callup-hosting.sh` and `--config cloud/firebase.hosting.json`. No rules or functions deploy.

## Crew map: drop the sharing-limit paragraph, keep the map key (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

The Home crew map card no longer shows the paragraph above the map that explained why a phone browser stops sharing when the screen is locked, and that a faded dot is the last reported position. The map itself, the note under the map (blue / grey / amber dots), the legend chips (Clocked on, Stale, Clocked off, Today's job), and the crew list stay as they are. The unused `LIVE_LIMIT_NOTE` string is removed. `.crew-note` stays, because the status line, loading state, empty list and paused-company message still use it.

Service worker `callup-shell-v170-crew-map-text`. Main is `callup-shell-v168-profile-lock`. A parallel fix PR is taking `callup-shell-v169-bounded-lists`, so this shell is v170 so they do not clash.

After review, and only when the owner says merge: hosting only. Build a fresh folder with `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`. No rules deploy, no functions deploy, no index deploy, no Storage change, no Stripe change, no backfill.

## Stress-test fixes: permissions gap, duplicate customer emails, slow loading (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production, and no email was sent while building it. The branch also carries the emulator-only stress harness (`npm run stress`), which found these.

Service worker `callup-shell-v169-bounded-lists` (hosting).

- F2 permissions gap. Firestore rules no longer treat a profile with no `tenantId` as Heartwood when its `companyId` names another company. `hxAdmin`, `tsHeartwoodAdmin`, `tsFleetReader`, the Heartwood leave and reimbursement-claim reads, and every `tenants/*` caller-tenant helper (chats, fleet, servicing, service plans, prestarts, policies, invites) now use `docCompany(profile())` (companyId, else tenantId, else heartwood) through a new `profileTenant()` helper. Heartwood profiles with no company fields still read as Heartwood. The PR 147 profile lock is unchanged. Same change in `emulator/firestore.rules`, `production/firestore.timesheet.rules` and `production/firestore.fleet.rules`. New test `test/tenant-default.emulator.test.js`.
- F1 duplicate quote and certificate emails. `sendCustomerQuote` and `sendCertificateEmail` claim the send in a Firestore transaction (`mailSendClaims/{key}`, server only; the catch-all rule already denies clients) and pass a Resend Idempotency-Key, so two quick taps send one email. A failed send releases the claim so the person can try again. New `functions/shared/send-once.js`, tests `test/send-once.test.js` and `test/send-once.emulator.test.js`.
- F4 slow loading. The office's Done jobs listener keeps the last 90 days live; older Done jobs load from "Load older completed jobs" (Completed and Invoices), when a Performance period reaches back further, and automatically at start-up when the server counts show an older Done job that is not invoiced and not removed, or a Done job with no date. Crew list their assigned jobs from the last 45 days, plus undated and still-open ones. Hours exports list the latest 20. A repeating job's series lookup reads only that series. Any windowed query that fails (index still building, offline) falls back to the old full query. Crew still never read prices. Still unbounded, on purpose: open and stale-open jobs (active work) and `jobMoney` (no date field; needs a migration). New `app/features/job-lists.js`, five composite indexes on `jobs`, tests `test/job-lists.test.js` and `test/job-lists.emulator.test.js`.

After review, and only when the owner says merge:

1. Firestore indexes: `firebase deploy --only firestore:indexes` from an isolated `firestore-deploy/` folder holding `firestore.indexes.json` (wait until they show Enabled; the app falls back safely while they build).
2. Firestore rules: publish `cloud/firestore.production.rules` only, from the isolated `firestore-deploy/` folder with a dry run first. Never the emulator rules, never rulesets c093559b or a928d062.
3. Functions: isolated `functions-deploy/` folder with `npm ci`, deploy only `sendCustomerQuote` and `sendCertificateEmail`. Do not change `INVITE_EMAIL_ENABLED`.
4. Hosting: `bash tools/build-callup-hosting.sh`, then deploy with `--config cloud/firebase.hosting.json` so phones pick up `callup-shell-v169-bounded-lists`.

## Profile lock: Alex, Patrick and the box sync user stay Heartwood (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

On 28 Nov 2026 an old copy of the app (a cached phone app or tab from before callup-shell-v166) ran the PR 143 signup recovery and wrote Alex a `users/{uid}` profile for the Yard demo test company at 9:35pm, after the first copy had been deleted. That profile pointed the app at the wrong company, so Patrick's timesheet (filed under `heartwood`) did not show.

This change: `firestore.production.rules` and `emulator/firestore.rules` refuse to create or update `users/{uid}` for Alex (`1JKLsoxk...`), Patrick (`R7t41e54...`) and the box sync user (`38SU5waA...`) unless the profile is Heartwood (`companyId` heartwood or absent, `tenantId` heartwood or absent). The check `lockedProfileOk(uid)` is added to the self-signup create, the box sync create/update, Heartwood admin create/update, the platform-owner test-company create/update and the staff-edit update. Reads and deletes are not changed, so a stray profile can still be removed. New emulator test `test/profile-lock.emulator.test.js` (also in `npm run test:emulator`).

Service worker `callup-shell-v176-floating-help` (hosting). Deploy only when the owner says merge: Firestore rules through an isolated `firestore-deploy/` folder with a dry run first, publishing `cloud/firestore.production.rules` only (never the emulator rules, never rulesets c093559b or a928d062), then hosting from a fresh clone with `bash tools/build-callup-hosting.sh` and `--config cloud/firebase.hosting.json`. No functions deploy.

## Hours spreadsheet email from the server, and honest queue states (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production, and no email was sent while building it.

Service worker `callup-shell-v167-hours-mail`. An urgent lockout fix is taking `callup-shell-v166`, so this branch uses the next free version. Whoever merges second re-bumps.

What changed:
- New Cloud Functions `hoursExportMailer` (fires when `hoursExports/{id}` is created) and `hoursExportRetry` (every 15 minutes, resends failures up to 5 attempts). They replace the box routine `tools/hours_export_mailer.py` and the Gmail connector. They send through Resend with the existing `RESEND_API_KEY` secret, to Heartwood's accounts@ mailbox for Heartwood and to the company's own accounts address for everyone else. A test or preview company, a bad address, or Heartwood's mailbox for another company is held and never sent. Nothing sends unless `INVITE_EMAIL_ENABLED` is `true` (it already is in production; this change does not touch it) and `INVITE_EMAIL_ALLOW_TO` limits recipients when set.
- Each export is claimed in a Firestore transaction and Resend gets a fixed Idempotency-Key, so a retry or a double trigger cannot send twice. The export is marked `sent` (with `messageId`, `via: "resend"`) or `failed` (with the reason).
- No Firestore rules or Storage rules change. The functions use the Admin SDK.
- App: queued work now says what is really happening. An hours spreadsheet, a Send to Xero, a Check Xero or a Hubdoc filing that has been waiting too long reads "Not emailed yet" or "Not sent to Xero yet" with what to do by hand. Admins get a "Needs doing by hand" strip on Home. Find PO and Find all POs are switched off (`PO_LOOKUP_AUTOMATIC` in `app/features/queue-health.js`); the job form says to type the PO by hand. PR 36 (Check for jobs) is untouched.

After review, and only when the owner says merge:

1. Firebase login has expired on the box. Run `firebase login --reauth` first (Alex signs in; nobody else pastes a code).
2. Functions: copy `cloud/functions` into a fresh isolated `functions-deploy/` folder, run `npm ci` there, and deploy only `hoursExportMailer` and `hoursExportRetry` (`firebase deploy --only functions:hoursExportMailer,functions:hoursExportRetry --project heartwood-9f37f`). Do not deploy from `cloud/` with `cloud/firebase.json`. Do not deploy `helperAsk`, Stripe or invite functions. Do not change `INVITE_EMAIL_ENABLED`.
3. Hosting: build a fresh folder with `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v167-hours-mail`.
4. Rules: none changed, so no firestore-deploy/ step. (If another merged change touches rules, publish `cloud/firestore.production.rules` only, with a dry run first.)
5. First check: with Alex's say-so, queue one export from a TEST company or one addressed to a `callup932+` mailbox (set `INVITE_EMAIL_ALLOW_TO=callup932+` temporarily only if Alex agrees), and confirm the status flips to Emailed.
6. Any hours export left `queued` or `failed` from before the deploy is picked up by the 15 minute sweep, so check Timesheets for old queued rows before deploying and tell accounts if an old week would be sent late.

## Alex locked out: "No company yet" (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

PR 143 added a signup recovery to the boot: a signed-in user with no `users/{uid}` profile who owns a company gets an owner profile written for them. Alex has no profile on purpose and owns TEST companies, so on his first boot it wrote `users/{Alex}` with `companyId` set to one of his test companies (role admin), then threw "Assignment to constant variable" (`const prof`). From then on his profile pointed at a test company, and the rules (`notOtherCompany()`, `incProfileCompany()`) also treat him as that company's staff.

This change: the recovery never runs for Alex, Patrick or the box sync user; a non-Heartwood profile for them is ignored at boot; `prof` is `let`; Alex and Patrick never get the "No company yet" card. Service worker `callup-shell-v166`.

After review, and only when the owner says merge: hosting only (GitHub Pages publishes on merge; Firebase Hosting with `--config firebase.hosting.json`). No rules or functions deploy. Separately, with the owner's OK: back up then delete the stray `users/1JKLsoxkQNfkphBBO0vDz2ziEyj2` document if it has a non-Heartwood `companyId`.

## Invite lock follow-up (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

`acceptStaffInvite` reads the legacy invite lock before it writes. An admin can still cancel or resend a pending invite whose lock is `inviteEmails/{email}` for their own company. Another company cannot read or change that lock. Helper invites still use `inviteEmails/{companyId}:{email}`.

Service worker `callup-shell-v165`.

After review, and only when the owner says merge:

1. Publish `cloud/firestore.production.rules` only. Do not deploy `cloud/emulator/firestore.rules`.
2. Deploy the function `acceptStaffInvite`. Do not deploy `helperAsk`. Do not change `INVITE_EMAIL_ENABLED`. No Stripe deploy.
3. Build a fresh hosting folder with `bash tools/build-callup-hosting.sh`, then deploy hosting so phones pick up `callup-shell-v165`.

## Add a client from New Job (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

On New Job and Edit Job, an admin can choose **+ Add new client** from the client list. The list also offers it when the typed name is not already there, and the sheet opens with that name filled in. The sheet is the same Add client form as the Clients screen: company or client name is required, and contact name, phone, email, address and notes are the same fields. Save uses the same `clients/{id}` write as Clients (`buildClientCreate`, then `setDoc` with merge). The new client is selected on the job. Address, description, date and the other fields already typed stay as they were. Cancel closes the sheet and leaves the job form alone. Crew, supervisors and managers do not see the option. The Clients screen is still admin-only. Firestore rules are unchanged. A client is stored for the company that is open, not another company. Crew still do not see prices.

The Requirements tab (PR 139) and the clock-on fix (PR 140) stay as they are on main. This branch does not edit Firestore rules. Production rules are already over the compiled size limit.

Service worker `callup-shell-v164`. Main is `callup-shell-v162-clock-on-fix` after PR 139 (`callup-shell-v161-requirements`) and PR 140.

After review, and only when the owner says merge:

1. Build a fresh hosting folder with `bash tools/build-callup-hosting.sh`.
2. Deploy hosting with `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` from that fresh folder. Phones pick up `callup-shell-v164`.
3. No Firestore rules deploy. No functions deploy. No index deploy. No Storage change.

## Clock on fix and phone error log (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

- Every clock on threw `ReferenceError: SHARE_MIN_MS is not defined` since the crew map fallback change on 24 Nov. The live-location timer used the constant without importing it. It is imported now, and a live-sharing failure can no longer stop or undo a clock punch. This works with the rules that are live now (ruleset ae98ff5b). It does not need a rules deploy.
- The two timesheet reads in a clock punch now give up after 6 seconds and use this phone's copy, so Checking location… cannot sit there on a stalled connection.
- The "Which machine are you on today?" question takes one tap at a time, uses this phone's copy when there is no signal, queues the answer, and always goes away. Before, a tap on a weak signal could wait with no sign it was taken, and the timesheet does not redraw while that question is on screen.
- The phone now records its own errors in `companies/{companyId}/clientErrors`. A window error, an unhandled rejection, or a failure in the clock punch is written with the time, the person, their role, the app version, the screen, a short message, a short stack, the browser, and whether the phone was online. Prices, tokens, and GPS are stripped. The phone sends at most 20 different messages per visit. While the rules are not published, a denied write stops for that visit: no toast, no retry loop, and no error on screen. An admin sees the latest 100 under Settings once the rules are live. A manager, a supervisor, and crew cannot read them. Nobody can edit or delete one from the phone.

Service worker `callup-shell-v162-clock-on-fix`. PR 139 is on main as `callup-shell-v161-requirements`. Another in-flight change (add a client from the New Job dropdown) may also claim v162, so whichever merges second must bump the service worker.

The `clientErrors` rules are in `cloud/firestore.production.rules` and are not deployed with this change. Production rules are already over the compiled size limit with PR 139's requirements rules (release rejected: compiled executables 269886 bytes, limit 256000). A rules deploy stays blocked until a separate rules-size reduction lands. GitHub Pages for jobs.heartwoodew.com publishes the web files on merge, before any rules deploy, so the clock-on fix must stand on the current live rules.

After review, and only when the owner says merge:

1. Build a fresh hosting folder with `bash tools/build-callup-hosting.sh`.
2. Deploy hosting with `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` from that fresh folder. Phones pick up `callup-shell-v162-clock-on-fix`.
3. Do not deploy Firestore rules with this change. Do not deploy `cloud/emulator/firestore.rules`. `cloud/firebase.json` points Firestore at the emulator file. The `clientErrors` block waits for a rules-size reduction.
4. No functions deploy. No index deploy. No Storage change. No Stripe change. No production data write.

## Job requirements (merged as PR 139)

Office job cards have a Requirements tab after Details. Crew have a Requirements tab beside Job and Chat. The original release showed tick boxes; a later change (callup-shell-v172-req-readonly) made both views a plain list of job standards. A new Coral Homes job, including one saved from the inbox form, copies the Coral pack plus the Heartwood backslab, site-clean and spoil lines. Any other new job copies the Heartwood default checklist. The office can switch template afterwards. Custom lines stay when a template is applied again. There is no Coral call-up parser until a real work-order email exists. The cost-code map is the hook for that later change. Crew do not see prices.

Service worker `callup-shell-v161-requirements`. That rules deploy is what pushed the compiled rules over 256000 bytes. Do not deploy those rules again until the size comes down.

## Staff clock-time corrections (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

A worker can correct clock on and clock off on their own timesheet. The new times count straight away. The first correction stores `originalClockOn` and `originalClockOff`; a later correction does not replace them. Admins see an Edited badge, those original times, and who changed the entry and when. The hours spreadsheet marks the row `Clocked · Edited` (or `Manual · Edited`) and repeats the original times in the note. Crew still do not see prices.

A worker can correct the current pay period, and any earlier period that is not sent and not approved. Clock off must be after clock on. Times cannot be in the future. The correction can change only the time fields and the edit audit. Job, notes, status, and the GPS stamp stay. Another person's sheet stays. An admin can still correct their own sheet after it is sent or approved. Alex can still rewrite a Heartwood timesheet, which is the existing owner rule.

Service worker `callup-shell-v161-requirements`. Main is `callup-shell-v159-help-videos`. Open pull requests are at v156 or below.

After review, and only when the owner says merge:

1. Deploy Firestore rules from `cloud/firestore.production.rules` only. Do not deploy `cloud/emulator/firestore.rules`. `cloud/firebase.json` points Firestore at the emulator file and its predeploy hook still refuses a live deploy. Do not remove that hook.
2. Deploy hosting with `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`. Phones pick up `callup-shell-v161-requirements`.
3. No functions deploy. No index deploy. No Storage change. No Stripe change. No backfill. No production data write.

# Cloud storage, tenant isolation, and 3-month operational retention

This branch is not deployed and must not be merged straight to production. It does not create a Firebase project, a Google account, a Blaze upgrade, a Storage bucket, a Cloud Scheduler job, or any secret. It does not change live Firestore data, live rules, Gmail, or Xero.

Heartwood stays the one existing tenant (`heartwood`) on project `heartwood-9f37f`. Staff with no `tenantId` on their profile remain Heartwood. CallUp Base is jobs, run sheets, private cloud photos, receipts, staff permissions, and guided quotes. Base has no Xero and no invoicing. Heartwood's current Xero buttons and `xeroQueue` documents are unchanged and stay on the existing desktop worker.

## What the webpage does now

New job photos are still emailed to `alex@heartwoodew.com`. The same files are also uploaded, when Storage accepts them, to:

`tenants/{tenant}/jobs/{jobId}/photos/{id}`

New receipts still write `receipts/{id}` and `receiptChunks` exactly as before, with the same queued / Hubdoc / reimbursement behaviour. The JPEG is also uploaded to:

`tenants/{tenant}/receipts/{receiptId}/original`

A Storage failure does not fail the email or the receipt queue. No public download URL is created. Dollar amounts are not written into storage metadata. Staff below supervisor still see no dollar values (`$$` already returns blank unless `canSeeMoney()`). Operators may upload a receipt and are not allowed to read the file back, because the image shows the amount. Supervisors can read their own receipt file. Alex can read Heartwood receipt files. Nobody else can.

The signed-in profile decides the tenant. A tenant id, business id, file name, or path typed by the client is not authority. Existing Heartwood profiles with no `tenantId` resolve to `heartwood`. Alex (no profile doc) and Patrick stay on the same bootstrap UIDs as `app/app.js`.

Admin job cards show an operational expiry date and a **Download cloud copy** button. The zip is built in the browser from data that admin can already see. It is not a public bucket URL. The home screen, for admins only, counts copies inside 14 days of expiry or past it, and says deletion is not scheduled.

## Retention

Operational cloud data is due **3 calendar months** after a whitelisted anchor, in Australia/Brisbane dates (not 90 × 24 hours, and not `updatedAt`).

| Record | Anchor used | If the anchor is missing |
| --- | --- | --- |
| Completed job (`status` Done or `sm8Status` Completed) | `completedAt`, otherwise a real `YYYY-MM-DD` `date` | Not deleted |
| Any other job | Latest of `startedAt`, `photosEmailedAt`, a linked receipt `createdAtIso`, a linked quote `acceptedAt` or `updatedAtIso`, otherwise a real `date` | Not deleted |
| Quote with no job | `acceptedAt`, else `updatedAtIso`, else `createdAt` | Not deleted |
| Receipt with no job | `createdAtIso` or `createdAt` | Not deleted |

Diary strings, `updatedAt`, `createdAt` on a job, and invoice dates are not anchors. A date of 31 Nov plus three months uses the last real day of the target month (30 Nov 2026 → 28 Feb 2027; 30 Nov 2023 → 29 Feb 2024).

Warning window: 14 days before the expiry date (shown in the admin UI only). On the expiry date the runner, **if enabled**, soft-deletes (data still there). 14 days after soft-delete it purges operational fields and files. Before soft-delete an admin of that tenant can cancel (hold). During the grace an admin can restore, which also holds the record so the next sweep does not immediately delete it. After purge, restore is refused.

The runner is idempotent. A storage delete error leaves that record soft-deleted and continues with the others. A second successful run finishes the purge. A third run does nothing to that record.

**Nothing is scheduled.** `SCHEDULING_APPROVED` in `app/features/cloud-retention.js` is `false`. `retentionSweepHandler` returns without writing even if `RETENTION_PURGE_ENABLED`, `RETENTION_SCHEDULING_APPROVED`, and `HEARTWOOD_RETENTION_APPROVED` are all set. There is no `onSchedule` export. Heartwood rows are skipped unless `heartwoodApproved` is also passed, which the handler only does when `HEARTWOOD_RETENTION_APPROVED=true` **and** the source constant is true. Historical Heartwood jobs, photos, receipts, and quotes are not deleted by this branch.

Enabling this later would immediately make old Heartwood jobs eligible. That needs a separate owner decision after a backup export. Do not flip the constant in the same change as the first Storage publish.

### Deleted only when a later approval turns the runner on

- Job operational fields (address, description, notes, diary, embedded quote snapshot, photo flags) and, when no financial field remains, everything except a tombstone (`retention.state = purged`, job number, status).
- Job photo objects and receipt image objects for that tenant.
- Receipt documents and `receiptChunks` tied to the expired job, including `amountInc`. That amount is an operational reimbursement copy, not the accounting record. The manifest says so.
- Quote documents. They are ex GST estimates, not tax invoices. `meta/quoteRates` is not a quote and is kept.

### Never deleted by this policy

These are not silently included. Tests lock the list.

- Invoice fields and dollar amounts on the job: `invoiceNo`, `invoiceAmount`, `invoiceDate`, `invoiceDescription`, `invoiceContact`, `invoiced`, `invoicedAt`, `invoicedBy`, `invoiceExcluded*`, `doNotInvoice`, `poAmount`, `poAmountBasis`, `poAmountSource`, `quoteAmount`.
- Every `xero*` field, the `xeroQueue` collection, `meta/profitHistory`, `meta/invHist_*`.
- `reimbursements` (money owed / paid ledger).
- `timesheets`.
- `users` (sign-in profiles), SWMS chunks and signatures, incidents.
- `meta/quoteRates` (the rate card, not a customer quote).
- `ownerSettings`.
- Any other tenant's documents.
- Gmail messages and Xero accounting records. This code never calls those APIs.

GST is not a separate ledger in this app. Tax invoices and GST live in Xero (`taxType` OUTPUT on the existing queue). Keeping the invoice and Xero fields, and never calling Xero from Base, is the exclusion.

**Australia usually requires business records of transactions to be kept for 5 years (ATO).** A 3-month cloud deletion does **not** meet that. The accounting record remains Xero, Hubdoc, and any authorised financial export the business already keeps. The zip from this branch is an operational copy with those financial fields left out on purpose.

Bucket lifecycle is not the deletion mechanism. `cloud/emulator/PROPOSED_storage_lifecycle.json` only proposes a 7-day delete of a future `_expired/` prefix. It is not applied. It does not match live photos. Firestore records still need the function above, which is disabled.

The sweep does not require a new composite index. It does not assume every document has a timestamp.

## Export

`buildOperationalExport` builds a ZIP (store method) with `manifest.json`, operational job JSON, quote JSON, receipt JSON plus image bytes when the caller has them, and photo bytes when loaded. Manifest states Base, `xero: false`, scheduling not approved, the 5-year accounting note, and every excluded class.

Only a rules-admin of that tenant can build it. An operator or supervisor cannot. A requested tenant id other than the profile tenant fails with no zip. Other tenants' jobs are not packed. Over 32 MiB of file bytes the export refuses instead of truncating.

`issueExportGrant` is the server-side download for a later function. It returns a URL only when the signer supplies a short-lived signed URL (15 minutes, `Expires` or `X-Goog-Expires`). A public URL, a URL with no expiry, or another tenant's path is refused. The webpage download uses a blob URL and revokes it. It does not call `getDownloadURL`.

## Background workers

| Worker | Where | What it does in this branch |
| --- | --- | --- |
| `photoInboxWorker` | `cloud/functions/index.js` | On a new `photoInbox` doc, resolves the mailbox `alex@heartwoodew.com` to Heartwood and writes a hold reason. Ignores a client `tenantId`. Does not call Gmail (`gmail-stub.js` throws if something tries). Does not write job photo flags. |
| `retentionSweepHandler` | same package, **not scheduled** | No-ops while `SCHEDULING_APPROVED` is false. |
| `handleXeroQueue` | `cloud/functions/pro/xero-queue.js`, **not imported by index.js** | CallUp Pro only. Base and the default env do not run it and do not call Xero. Heartwood's queue worker is untouched. |

Region, if these are ever deployed: `australia-southeast1`.

## Rules

`cloud/emulator/storage.rules` and `cloud/production/storage.rules` are the same bytes. The production file is what a reviewed Storage deploy would publish. It has not been deployed.

`cloud/production/firebase.json` has only a `storage` key. Its `rules` path is `storage.rules`, which Firebase resolves from that config's directory, so the file on disk is `cloud/production/storage.rules`. There is no `firestore`, `functions`, `hosting`, or `predeploy` entry. This checkout has no root `firebase.json` and no root `.firebaserc`. `--config cloud/production/firebase.json` sets the Firebase project directory to `cloud/production`, so a root `firebase.json` or a root `.firebaserc` that points at Heartwood is not read.

`cloud/production/.firebaserc` defaults to `demo-heartwood`. Do not run `firebase use heartwood-9f37f` for this config. Pass `--project heartwood-9f37f` only on the reviewed command below.

`cloud/emulator/firestore.rules` is an **emulator model only**. The live Firestore rules are not in this repository. Do not deploy that file, and do not deploy Functions.

`cloud/production/firestore.timesheet.rules` is the clock on / clock off block to paste into the live rules after Alex approves it. It is not deployed. A worker can read and write only `timesheets/{their uid}_{week}`, including the single location fix taken at that tap. Heartwood admins can read every sheet. Deploying the emulator rules file would replace the live jobs, quotes and receipts rules.

The sync admin UID mentioned in `app.js` is not in this repository. It is not guessed. Storage rules do not grant that account access. Add the real UID before a rules deploy if that account must read Storage.

`cloud/.firebaserc` also points at `demo-heartwood`. `cloud/firebase.json` is the emulator and capture config. Its Storage and Functions `predeploy` hooks run `node scripts/refuse-live-deploy.js`, which exits 1. `npm run deploy` in `cloud/` also exits 1. Those guards stay. The production config is separate and has no hook, so the command below is the only prepared Storage path.

Reviewed command, from the repository root, after the default bucket exists and a person has checked the rules. This branch has not run it:

```
firebase deploy --only storage --config cloud/production/firebase.json --project heartwood-9f37f --non-interactive
```

`--only storage` and `--config` are both required. `--dry-run` is not a substitute for review: the CLI says a dry run can still enable APIs on the target project. Checks in this branch use `--project demo-heartwood` only. They show Firestore and Functions do not match this config, and a Storage dry run against the demo project stops before any rules release. No app bootstrap is required for that parse.

## Secrets

No secret values belong in git. This repo does not contain the desktop worker's environment, so the names that worker already uses are **unknown**. Do not create new credentials for Base.

| Name | Needed now? |
| --- | --- |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_INTAKE_ENABLED` | No. Do not create them. Intake stays held. |
| `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET`, `XERO_REFRESH_TOKEN`, `XERO_ORG_ID` | No. Not Base. `XERO_ORG_ID` would be Xero's organisation id, not the CallUp tenant. Existing Heartwood Xero access stays on the current machine. |
| `RETENTION_PURGE_ENABLED`, `RETENTION_SCHEDULING_APPROVED`, `HEARTWOOD_RETENTION_APPROVED` | No. Leave unset. The source constant blocks them anyway. |

## Plan impact

Confirm figures in the Firebase console. They match the public pricing page as checked for this branch (Firebase pricing, Cloud Storage `*.firebasestorage.app` bucket, Cloud Scheduler).

| Item | Spark (current, if still Spark) | Blaze |
| --- | --- | --- |
| Cloud Storage | Not usable for this design. | Alex approved Blaze on `heartwood-9f37f` and billing is enabled. No-cost up to 5 GB stored, 1 GB downloaded/day, 20K uploads/day, 50K downloads/day, then Cloud Storage rates. The default private bucket was still being created when this note was written. |
| Cloud Functions | Not available. | No-cost up to 2M invocations, 400K GB-seconds, 200K CPU-seconds, and 5 GB outbound networking a month, then usage rates. Cloud Build 120 min/day no-cost. |
| Cloud Scheduler | Not created by this branch. | Not created until a later retention approval. A billing account includes 3 jobs free. Extra jobs are $0.10 each per month. How many jobs this billing account already has is **unknown**. |
| Firestore | Existing usage, unchanged by this branch. | Same no-cost quotas (1 GiB, 20K writes/day, 50K reads/day) then usage. Extra queue documents are small. Current headroom is **unknown**. |
| New project, new Google account, Gmail API, new Xero app | Not requested and not done. | Same. |

Heartwood photo volume is likely inside the Storage no-cost quotas. That is an estimate, not a quote. Blaze is already approved; this branch still does not deploy.

## Owner steps before anything goes live

Do these in order. Stop if a step is not approved.

1. Read the deletion table and the 5-year accounting warning above. Confirm Base still has no Xero.
2. Blaze on the existing project `heartwood-9f37f` is approved and billing is enabled. No second Firebase project.
3. Wait until the default private bucket exists (`heartwood-9f37f.firebasestorage.app`, the name already in `app/firebase-config.js`). Do not apply the lifecycle file. Do not upload old photos.
4. After that bucket exists, a person can run the reviewed Storage-only command in the Rules section. Do this before the webpage from this branch is published, so the first uploads are checked rather than landing in an open bucket. This agent has not run that command.
5. Do not deploy Firestore rules or Functions from this branch. `cloud/emulator/firestore.rules` is not a production ruleset. Staff invites add a separate fragment and functions; those are also not deployed. See "Staff invites" below.
6. Publish this branch's webpage only after Storage rules are live. Email and receipt chunks keep working. Storage errors are logged and ignored. The webpage in this branch is unchanged by the Storage deploy path.
7. Leave Functions undeployed until you want `photoInboxWorker`. Deploying it does not enable Gmail and does not delete data.
8. Retention scheduling, Heartwood historical purge, lifecycle, and Pro Xero are separate later approvals. They are not part of steps 1–7.

## Staff invites

CallUp Base can invite an operator or a supervisor. Admin is not an invite role. The Staff screen is for supervisors and admins. Operators cannot see it or write invites. The invitee opens `https://jobs.heartwoodew.com/app?invite=<token>`, sets a password, and the accept function creates the Auth user and `users/{uid}` with the name and role from the invite. The browser never writes `role`.

`invites/{id}` stores name, lowercased email, role, status `pending`, createdBy, createdAt, expiresAt (7 days), token, and tenantId. `inviteEmails/{email}` is the lock that stops a second pending invite for that email. Pending includes an invite whose link has expired; resend or cancel it. Accepted and cancelled invites stay in the list. Resend rotates the token and moves the expiry. Cancel makes the link stop working.

Mail is not sent by the webpage. `inviteEmailWorker` writes `inviteMail` with `delivery: "held"` unless `INVITE_EMAIL_ENABLED` is the string `true`. When that is set, it writes a `mail` document for the Firebase Trigger Email extension (`firestore-send-email`) and still does not open an SMTP connection itself. Tests refuse to queue that live `mail` document. Leave the flag unset.

Nothing in this section has been deployed. `npm run deploy` in `cloud/` still exits 1.

### Manual steps, in order, when you want this live

Do these yourself. This branch has not run them.

1. In the Firebase console for `heartwood-9f37f`, open Firestore rules. Paste the block in `cloud/production/firestore.invites.rules` once, inside the existing `match /databases/{database}/documents`. Do not upload `cloud/emulator/firestore.rules`. That file would replace jobs, quotes, receipts, and the rest of the live rules.
2. Read the pasted block. It lets a rules-admin create an operator or supervisor invite and blocks client writes of `mail` and `inviteMail`. It does not change the live `users` match. Confirm the live `users` rules still deny a client write of `role`, `tenantId`, `customerIds`, and `finance`. Publish the rules from the console after that diff.
3. Deploy these functions to `australia-southeast1` on `heartwood-9f37f` only when you want links to work: `previewStaffInvite`, `acceptStaffInvite`, `inviteEmailWorker`. They need a public invoker because the invitee is not signed in yet. The token is the secret. `cloud/firebase.json` still has a predeploy hook that refuses `firebase deploy` from `cloud/`. Do not remove that hook to deploy the photo or retention workers. A reviewed functions deploy is a separate decision and was not run from here.
4. Leave `INVITE_EMAIL_ENABLED` unset. Admins copy the link from the Staff screen. To send the email later, install Trigger Email on the `mail` collection, set `INVITE_EMAIL_FROM` to a mailbox that extension is allowed to use, then set `INVITE_EMAIL_ENABLED=true` on `inviteEmailWorker` only. Do not set that flag in tests or on a developer machine that points at production.
5. Publish this branch's webpage after steps 1 and 3. Until `acceptStaffInvite` is deployed, the link opens and then says acceptance is not deployed. Saving an invite does not send mail.
6. Email/password sign-in is already how staff log in. No new Firebase project. If an accept call fails after creating the Auth user, delete that user in the console and resend the invite. The function does not attach an invite to an existing login and does not change that login's role.

## Tests

From `cloud/` after `npm install`:

- `npm test` — membership, wrong-tenant refusal, receipt hiding, 3-month boundary, missing timestamps, Heartwood hold, cancel, restore, purge keeping invoice/Xero/reimbursement/rate-card rows, zip contents, signed URL refusal, Gmail and Xero stubs, deploy guard, and the Storage-only config (Firestore and Functions do not match it; demo-project dry run does not release rules).
- `npm run test:browser` — harness clicks with Firebase network stubbed; the jobs page still shows Sign in.
- `npm run test:emulator` — Auth, Firestore, and Storage emulators on `demo-heartwood` only.

`npm run deploy` exits 1.

## Job money off the job document (round 3, Q6, Nov 2026)

Assigned crew can read the whole job document, and their phone keeps an offline copy of it. So the job no longer
carries the PO value or the accepted-quote total.

- New collection `jobMoney/{jobId}`: `jobId`, `companyId` (`tenantId` for companies), `poAmount`, `poAmountBasis`,
  `poAmountSource`, `quoteAmount`, `splitUndoPoAmount`, `migratedAt`, `updatedAt`, `updatedBy`.
  Read/write: Heartwood admins (Alex, Patrick, the box) for Heartwood; company admins and supervisors for their own
  company (supervisors already read quotes). Crew (operators, staff) never. No deletes.
- Jobs rules: app writers (Heartwood admins, company office, the master page) may not add or change `poAmount`,
  `poAmountBasis`, `poAmountSource` or `quoteAmount` on a job, and a job's `quote` copy may not hold `totalEx`, `gst`,
  `totalInc`, `lines`, `priceOverrides` or `ratesSnapshot`. Removing a legacy copy is allowed.
  The box sync user may still write `poAmount` on Heartwood jobs (tools/po_lookup.py, sm8_import.py) until those workers
  are moved to `jobMoney`; the app reads jobMoney first and falls back to the job's own field.
- The app: office lists are merged with `jobMoney`; job form, Find PO "Use this", split/undo split and Accept quote
  write money to `jobMoney` and clear any legacy copy on the job.
- Not moved: invoice fields (`invoiceAmount`, `invoiceNo`, ...). tools/export_completed.py and the Xero queue still read
  and write them on the job. They are only set on Done jobs at invoicing. Moving them needs those box workers changed first.

### Existing jobs: `cloud/scripts/migrate-job-money.mjs` (admin-run, after merge)

Re-run (Nov 2026, full-app test): the script also strips typed dollar amounts from crew-readable text written by the
box or the app: `poLookupMsg` (older Find PO runs wrote "PO ... $N ex GST"; 37 Heartwood jobs on 12 Nov 2026, 33 of
them with crew assigned), `workAmounts[]` and `quote.extraItems[].note/description` (same "[price removed]" rule as
new quotes). `notes` and `description` that people typed are only listed in the report (`textWithPrice`), never
rewritten. Safe to run again: jobs already clean are skipped, and jobMoney values are never overwritten.
The `jobMoney` get rule also allows the office to read a missing doc (a job with no money yet) as "not found", so the
Find PO dialog's live listener no longer fails with permission-denied. Crew still can't read jobMoney at all.

Order: merge the PR, deploy the Firestore rules (firestore.production.rules) and the app (service worker
`callup-shell-v90-job-money`), then run the migration. Dry run is the default and writes nothing.

```
cd cloud
# emulator rehearsal (fake data)
firebase emulators:exec --only firestore --project demo-heartwood "node scripts/migrate-job-money.mjs"
# production: dry run first, read the report (paths and keys only, no amounts), then commit
node scripts/migrate-job-money.mjs --project heartwood-9f37f
node scripts/migrate-job-money.mjs --project heartwood-9f37f --commit
```

Per job it copies the money keys into `jobMoney/{jobId}` (never overwriting a value already there), then deletes them
from the job; strips quote prices from `job.quote` (keeping `quote.totalEx` as `quoteAmount` when that is missing) and
`unitPrice` from `job.quote.extraItems`; moves `splitUndo.poAmount` to `jobMoney.splitUndoPoAmount`. Safe to re-run.
Crew phones drop the old values from their offline cache when the job document next syncs.

### Find PO suggestions off the job (Nov 2026)

`poLookupCandidates` (the Find PO suggestions list: PO, kind, source, confidence and the PO amount) is now a job money
key: it lives on `jobMoney/{jobId}` (office only) like `poAmount`. The app reads it from jobMoney (a legacy list on the
job is a fallback until migrated), the Find PO dialog listens to jobMoney, "Use this" works from it, and Find PO / split
clear the list on jobMoney and remove any copy on the job. Rules: app writers may not add or change
`poLookupCandidates` on a job (removing a legacy copy is allowed); jobMoney accepts it as a list (max 50) for Heartwood
admins, company office and the box. The box sync user is still allowed to write it on a job until the box worker
switches over (tools/po_lookup.py `--suggestions-to-jobmoney`, or the flag file `/home/box/.heartwood_po_suggestions_jobmoney`).

After merge: deploy the rules and the app (service worker `callup-shell-v91-po-suggestions`), switch the box worker
over, then run `scripts/migrate-job-money.mjs` (dry run, then `--commit`): it moves existing suggestion lists off jobs
into jobMoney without overwriting a list already there. It is the same idempotent script as above.


## Invoice price and Xero match off the job document; crew money audit (12 Nov 2026)

Alex: "move it" (invoice price) and "everyone below supervisor can't see dollar amounts". Assigned crew can read the
whole job document, so `invoiceAmount` (the invoice price, ex GST) and `xeroCheck` (the Xero match: `totalEx`,
`amountDue`) now live in the office-only `jobMoney/{jobId}` with the PO value and quote total. The other invoice fields
(`invoiceNo`, `invoiceDescription`, `invoiceDate`, `invoiceContact`, `invoiced`, `xeroCheckPending`, ...) stay on the job.

- App: the Invoices price box and "Assign numbers" write the price to jobMoney (numbering does both writes in one
  transaction) and remove any legacy copy from the job. Office lists already merge jobMoney over the job (`withMoney`),
  so the Invoices screen, Xero queue (`amountEx`), CSV exports, totals and the Check Xero pill read the merged value.
  Service worker `callup-shell-v98-photos-cloud`.
- Rules (`firestore.production.rules`): `invoiceAmount` and `xeroCheck` are in `jobMoneyKeys()`, so app writers may not
  add or change them on a job (removal is allowed). The box sync user may not add or change them on a job either
  (`syncDeniedJobKeys`, `syncJobCreateOk`, `syncJobUpdateOk`). `jobMoneyOk` allows `invoiceAmount` (number or null) and
  `xeroCheck` (map). Crew still can't read jobMoney at all.
- Helper (`helperAsk`): the admin reader merges both from jobMoney; crew answers never include money (unchanged).
- Box workers (not in this repo, /workspace/heartwood-app/tools): `hwfire.JOB_MONEY_KEYS` gets both keys;
  `export_completed.py --invoice-sync` reads/writes the price on jobMoney; `xero_queue.py` writes `xeroCheck` to jobMoney;
  `sm8_push.py` never copies a price onto a moved job.
- Tests: `test/invoice-amount.test.js`, `test/invoice-amount.emulator.test.js`, `test/crew-money.emulator.test.js`
  (every money record an operator could try to read: jobMoney, quotes, rates, invoicing counters, profit, Xero queue,
  reimbursements ledger, other people's receipts/claims, service costs, hours exports, PO lookups).
- Exception kept for Alex to decide: an operator can read the dollar amount on their OWN receipt and their OWN
  reimbursement claim (needed to be paid back).

### Existing jobs: `cloud/scripts/migrate-office-money.mjs`

Dry run is the default and reads only. `--apply` writes a JSON backup first (mode 600, needs `--backup <new file>` on
production), copies each value to jobMoney (never overwriting a value already there; a different value there is a
conflict and that field is left on the job), then deletes the field from the job, then re-reads every job to verify.
Dry run on 12 Nov 2026: 129 jobs scanned; 52 with `invoiceAmount` (all Heartwood; 51 Done + invoiced, 1 Cancelled;
50 with crew assigned) and 1 with `xeroCheck`; 52 jobs to change; 0 conflicts.

Order: merge, put the box worker update in place (it may write jobMoney before the rules change: the sync user already
has full jobMoney access), deploy the Firestore rules, deploy hosting (v97) and `helperAsk`, then run the migration
(`--apply --backup ...`), then a second dry run (expect 0).

```
cd cloud
node scripts/migrate-office-money.mjs --project heartwood-9f37f
node scripts/migrate-office-money.mjs --project heartwood-9f37f --apply --backup /workspace/callup/office-money-backup.json
```

## No ServiceM8 wording; no Heartwood wording for CallUp companies (12 Nov 2026)

- Every user-visible ServiceM8 / SM8 string is gone for every company, Heartwood included (toasts, history lines,
  dispatch notes, quote tag, split/undo errors). Field names (`sm8JobNo`, `sm8Status`, ...) are unchanged.
- Helper: knowledge text, job data (keys `sm8JobNo`/`sm8Status` are sent as `jobNo`/`syncStatus`) and replies have
  ServiceM8 removed for everyone and Heartwood removed for CallUp companies (`neutralText` in helper/prompt.js).
- CallUp companies no longer inherit Heartwood's name, legal name, ABN, address, email or sign-off (`org-settings.js`),
  nor Heartwood's yard as the quote/run-sheet depot, nor Alex's address as the photo email fallback. Invite emails for a
  CallUp company never use Heartwood wording even when the company name is not loaded. The test-company exit button says
  "Exit test company". The Xero queue stub note no longer names Heartwood.
- `test/brand-text.test.js` scans every string literal in app/ and cloud/functions/ (acorn) for ServiceM8/SM8, keeps a
  reviewed list of Heartwood strings (Heartwood-only branches, ids), and renders client-company settings, invite emails,
  timesheet consent, depots and helper prompts to check they are Heartwood-free.

## Four invite roles: labourer, operator, supervisor, admin (12 Nov 2026)

Alex: "there should be 4 different profiles available for new invites". Labourer has exactly the operator's access
(a different label): assigned jobs, own timesheet/leave/receipts, photos and notes on assigned jobs, prestarts and the
fleet meter reading. Labourers are below supervisor, so no dollar amounts anywhere (UI, rules, helper).

- `staff-invites.js` (app and functions copies, identical): `INVITE_ROLES` labourer/operator/supervisor/admin,
  `CREW_ROLES`, `invitableRoles()`. An admin of a CallUp company may invite all four; a supervisor keeps
  labourer/operator/supervisor and never admin; crew invite nobody. Heartwood: no admin invites (Heartwood's admins
  are the fixed UID list in the rules; a Heartwood profile-role admin would get a half-working office). The accept
  function re-checks the inviter's power for the invited role and refuses otherwise. The Staff screen offers only the
  roles the signed-in person may give; the role picker defaults to Operator. (Heartwood admin invites: see the next
  section; they now work through heartwoodAdmins/{uid}.)
- Rules: `isOperator()` takes role operator or labourer. Invites: `inviteRoleOk()` allows labourer/operator/supervisor
  for any invite admin and admin only for a profile-role admin of a CallUp company (`inviteFullAdmin()`), on create,
  resend and cancel. Supervisors cannot read an admin invite (it carries the sign-up token); the app's invite list
  filters by the roles the person may give. Storage rules have no operator role check, so nothing changes there.
- Crew lists (office crew picker, run sheets) include labourers. Helper: "invite labourer|operator|supervisor|admin ...";
  admin only for a CallUp company's rules-admin; labourers get the staff action set and no money.
- There is no role-edit screen in the app (company admins can't write users/{uid} under the rules); roles come only
  from the invite. Changing a role later is still a console / box job.
- Tests: `test/invites.test.js`, `test/helper-actions.test.js`, `test/labourer-role.emulator.test.js` (labourer parity
  with operator on jobs, receipts, prestarts, fleet meter, timesheet; no money; admin/supervisor/crew invite powers;
  supervisor can't read or resend an admin invite), `tests/phone-ui.test.mjs`.
- Deploy: Firestore rules, hosting, and functions `previewStaffInvite`, `acceptStaffInvite`, `inviteEmailWorker`
  (shared/staff-invites.js) and `helperAsk` (helper/actions.js).

## Heartwood admin invites; run sheets per company (12 Nov 2026, Alex's answers)

Kept as is (Alex): crew still see the dollar amount on their OWN receipts and claims; the 4 job notes / 3 descriptions
with a typed $ stay as written (the app hides dollars from crew).

### Heartwood admin invites work
- `isAdmin()` = the fixed UID list (unchanged, Alex / box sync / Patrick) OR `heartwoodAdminGrant()`: a
  `heartwoodAdmins/{uid}` doc with role admin AND that person's users/{uid} is a Heartwood profile with role admin.
- `heartwoodAdmins/{uid}`: written by `acceptStaffInvite` (Admin SDK) for an accepted Heartwood admin invite, or by a
  Heartwood admin for someone else (shape-checked: uid, role admin, companyId heartwood, grantedBy = caller,
  grantedAt = now). Nobody creates or deletes their own grant. No updates. Read: the person and Heartwood admins.
- Invites: a Heartwood admin (fixed list or grant) may invite an admin; supervisors still can't. The accept function
  checks the inviter (fixed list or grant) and writes profile + grant, rolling both back if the claim fails.
- Helper: a Heartwood profile with role admin counts as admin only with the grant (`resolveMembership(heartwoodAdmin)`).
- Still Alex-only or Alex + Patrick by design: reimbursements ledger, owner settings, timesheet office list (isOwner)
  and Xero (xeroUser). An invited admin gets what Patrick gets through isAdmin(); say if they should get more.
- Production check (read only, 12 Nov 2026): no Heartwood profile has role admin today and heartwoodAdmins is empty,
  so nobody gains access when the rules go live.
- Cost: crew requests that hit isAdmin() do one extra document lookup (the grant) after the UID list misses.

### Run sheets belong to one company
- Sheets carry `companyId`. Read: the worker, or an admin of the sheet's company (missing companyId = Heartwood; a
  missing sheet reads as not-there). Write: an admin of their own company, for a worker of their own company, never
  over another company's sheet. The hard-coded Chuwar depot check is gone: depot must be a non-empty string <= 200.
- The app takes the depot from Company settings (`orgSettings().address`); Heartwood's default is still
  208-220 Holdsworth Rd, Chuwar. A client company with no address can't approve and is told to add one.
- Existing sheets have no companyId and read as Heartwood (only Heartwood used run sheets).
- Tests: `test/heartwood-admin-runsheets.emulator.test.js`.

## Sprint 1 — manager, trades, job titles (not deployed)

Do not deploy from this branch until the rules, functions and hosting below are reviewed. `cloud/scripts/refuse-live-deploy.js` still refuses `firebase deploy`. Nothing here writes to production. Heartwood and `callup-test-h2vx` are not migrated by a script: a company with no `trade` field reads as earthworks.

Order after merge:

1. Publish `cloud/firestore.production.rules` (manager on office reads, quote-rate writes, invites up to manager, `companyTrades/{companyId}`, optional `trade` on company create, skill tags on `users/{uid}`). Do not publish `cloud/emulator/firestore.rules` as the live ruleset.
2. Publish `cloud/production/storage.rules` (manager can see office money the same way a supervisor can). Crew still read the amount on their own receipts and claims.
3. Deploy Cloud Functions (`previewStaffInvite`, `acceptStaffInvite`, helper) so a manager invite is accepted and the helper allows manager the same actions as a supervisor, except an admin invite.
4. Deploy hosting. Service worker `callup-shell-v100-multi-trade`. The new module is `app/features/trades.js`.

Sign-up stores `companies/{id}.trades` (a list) and `trade` (the first one). A missing list still reads `trade`, and a company with neither reads as earthworks. No backfill. Admins and managers may later update only `trades`. Reimbursement decisions (approve, decline, mark paid) are manager and admin; supervisors are not.

No Stripe, plan, or timesheet change. No destructive backfill. Job titles and extra trades are written only when a company signs up or an admin/manager saves them.

## Quote packs — landscaping, concreting, fencing (not deployed)

Do not deploy from the pull request until it is merged. No rules change in this batch. No production writes.

Order after merge:

1. Deploy hosting only. Service worker `callup-shell-v101-quote-packs`. New modules: `app/features/packs/money.js`, `landscaping.js`, `concreting.js`, `fencing.js`, `carpentry.js`, `tiling.js`, `plumbing.js`, `electrical.js`, `form.js`.
2. Do not deploy rules, functions or storage for this batch. Placeholder rates live in the app shell. A company default is written to the existing quote-rates doc (`packRates`) when someone chooses “Save as company default”.

Another open branch may also bump `app/sw.js` (a crew map). This name is `callup-shell-v101-quote-packs` so the two version strings conflict on purpose and need a manual pick at merge.

## Phase 3 — capacity and quote revisions (not deployed)

Do not deploy from this branch. Nothing here writes to production. No new composite index: revision lists filter on `companyId` only, and the jobs date query already has `companyId` + `date`.

Order after merge:

1. Publish `cloud/firestore.production.rules` (quote revisions under `quotes/{id}/revisions`, accepted quotes locked, Heartwood supervisor quote read, Heartwood office job read for capacity). Do not publish `cloud/emulator/firestore.rules`.
2. Deploy hosting. Service worker `callup-shell-v10x-phase3`. Other open PRs also change this cache name (crew map, quote packs, staff tab, chat push); keep this name so those conflicts stay visible. New modules: `app/features/capacity.js`, `app/features/quote-revisions.js`.
3. No functions deploy, no Storage rules change, no Stripe change, no index deploy, no backfill. Old quotes have no revisions until the next changed save.

## Bundle merge of PRs 72–77 (15 Nov 2026)

PRs 72 (crew map), 73 (quote packs), 74 (staff tab), 75 (chat and daily job push), 76 (capacity and quote revisions) and 77 (dispatch times) were merged together. One service worker name covers all of them: `callup-shell-v102-phase3-bundle`. The names in the sections above are superseded.

## GPS reminder on the Staff roster (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. Tests use mocks and the Firestore emulator only.

Order after merge:

1. Publish `cloud/firestore.production.rules`. Supervisors of the same company may read `liveLocations` (Heartwood) or `companies/{companyId}/liveLocations` (everyone else) so the Staff roster can show Sharing location or Not sharing. Operators and labourers still cannot read it. The crew map stays manager and admin. `users/{uid}/locationNotices/{noticeId}` is written by `remindLocationSharing` only; the person can read their own company. Do not publish `cloud/emulator/firestore.rules` as the live ruleset.
2. Deploy the function `remindLocationSharing` in australia-southeast1. No new secret. It reads `users/{uid}/fcmTokens`, deletes a token FCM reports as invalid, and writes `users/{uid}/locationNotices/current`. One reminder per person each 30 minutes (`sentAtMs` on that notice).
3. Deploy hosting. Service worker `callup-shell-v141-industries` (includes the GPS reminder and the industries, quotes, recurrence and certificates work). Phones keep the old Staff page until this shell is deployed.

No Storage change, no index deploy, no Stripe change, no backfill.

## Pest control checklists and certificates (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. Existing checklist rows and certificate files stay where they are.

After review, deploy hosting only. Service worker `callup-shell-v144-pest-trade`. The job checklist, checklist settings, and compliance certificates (the job panel and `sendCertificateEmail`) show only when the company's trades include pest control. Heartwood and every other trade keep the Photos tab, the photo steps on a job, quotes, and repeating jobs. `sendCertificateEmail` refuses a company that is not pest control.

No functions deploy until that email refusal is reviewed. No Storage change, no rules deploy, no index deploy, no Stripe change, no backfill.

## Repeat box stays compact until a job repeats (not deployed)

Do not deploy from this branch. Nothing here writes to production.

After review, deploy hosting only. Service worker `callup-shell-v145-repeat-fields`. In the job modal, How often, Every, Unit, End, End date, Visits, and the repeat help text stay hidden until an admin checks This job repeats. A job that already repeats opens with the box checked and those fields visible. Saving a job is unchanged.

No functions deploy, no Storage change, no rules deploy, no index deploy, no Stripe change, no backfill.

## Signup address, Civil trade, one dashboard banner (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. Existing companies keep the single `address` string. No backfill.

After review:

1. Publish `cloud/firestore.production.rules`. Signup and company settings may store `addressParts` (`street`, `suburb`, `state`, `postcode`) as well as the combined `address`. `traffic-control` and `civil-earthworks` are allowed trade ids, and the stored id `traffic-civil` still validates so current companies are not rewritten. The owner profile accepts every selectable trade as `jobTitleId`. Do not publish `cloud/emulator/firestore.rules`.
2. Deploy hosting. Service worker `callup-shell-v146-signup-polish`.

No functions deploy, no Storage change, no index deploy, no Stripe change, no backfill.

## Help tutorial videos

Merged to main as service worker `callup-shell-v147-help-videos`. Help links are plain youtu.be links. `helperAsk` can load `cloud/functions/shared/tutorial-videos.js` when the helper is switched back on. It is still hard-off.

## Crew map, notifications, and live location (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

After review:

1. Build a fresh hosting folder with `bash tools/build-callup-hosting.sh`.
2. Deploy hosting only with `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`. Service worker `callup-shell-v148-crew-map`. This includes the help-video module from v147. No rules deploy and no index deploy.
3. Background push copy is in Cloud Functions (`fcmMessage`). The predeploy hook in `cloud/firebase.json` still refuses a functions deploy. When that hook is lifted for a reviewed release, publish `chatMessagePush`, `dailyJobPush`, `dailyJobChangePush`, `prestartJobPush`, `prestartAssetPush`, `prestartTimesheetPush`, `remindLocationSharing`, and `supportTicketCreated` in australia-southeast1. Until then, phones keep the previous data-only payload.

The Stripe GST PR 118 needs `callup-shell-v149` or later after this one.

## Boot timeout and recovery (not deployed)

Do not deploy from this branch. Nothing here writes to production. No functions, no rules, no indexes.

After review, deploy hosting only. Service worker `callup-shell-v149-boot-timeout`. A startup read that does not answer (profile, Heartwood staff list, platform session, company record) is abandoned and the phone uses its saved copy when it has one. Clearing a company view does not wait more than 5 seconds for the server. If the first screen has not painted after 12 seconds, Retry, Reload and Sign out replace the loading skeleton. Coming back online, or opening the app again, asks Firestore to reconnect. The multi-tab cache is unchanged. iOS single-tab persistence is a follow-up, not this change.

No functions deploy, no Storage change, no rules deploy, no index deploy, no Stripe change, no backfill.

This shell is `callup-shell-v149-boot-timeout`, so the Stripe GST work noted above now needs `callup-shell-v150` or later.

## Help video 5: add a client and book a job (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. No functions, no rules, no indexes, no Firebase change.

After review, deploy hosting only. Service worker `callup-shell-v150-help-video-5`. Video 5, "Add a client and book a job" (`https://youtu.be/aJs2Gsunet0`), is in the Help list for office viewers. Questions about adding a client or customer, or booking or creating a job, link to that video. Links stay plain youtu.be links. `helperAsk` is still hard-off.

No functions deploy, no Storage change, no rules deploy, no index deploy, no Stripe change, no backfill.

This shell is `callup-shell-v150-help-video-5`, so the Stripe GST work noted above now needs `callup-shell-v151` or later.

## Push banner and FCM error codes (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

After review, deploy hosting and the push functions. Service worker `callup-shell-v151-push-banner`. The banner hides once notifications are on, and a failed send logs the FCM error code without the device token.

Functions in australia-southeast1 that send with `fcmMessage`: `chatMessagePush`, `dailyJobPush`, `dailyJobChangePush`, `prestartJobPush`, `prestartAssetPush`, `prestartTimesheetPush`, `remindLocationSharing`, and `supportTicketCreated`.

No rules deploy, no index deploy, no Storage change, no Stripe change, no backfill.

## Crew map job pins (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

After review, deploy hosting only. Service worker `callup-shell-v152-crew-map-jobs`. The crew map plots today's job pins even when nobody is clocked on. An office or admin sign-in geocodes an address that has no pin and saves only `job.geo`.

No functions deploy, no rules deploy, no index deploy, no Storage change, no Stripe change, no backfill.

## Last known crew dots (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. No migration of live location documents.

This applies to every CallUp company, not only Heartwood. Heartwood still stores positions in `liveLocations/{uid}` and every other company in `companies/{companyId}/liveLocations/{uid}`. Clock off keeps the last position (`clockedOn: false`, `clockedOffAt`) instead of deleting it. A clocked-on dot that is older than 10 minutes stays on the map and fades. Service worker `callup-shell-v154-last-seen`. PR 118 also wants v153, so this shell is v154.

After review:

1. Build a fresh hosting folder with `bash tools/build-callup-hosting.sh`.
2. Deploy hosting with `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`.
3. Publish `cloud/firestore.production.rules`. Do not publish `cloud/emulator/firestore.rules` as the live ruleset. `cloud/firebase.json` points Firestore rules at the emulator file, so do not deploy rules with that config.
4. Deploy the `liveLocations` composite index (`companyId` and `clockedOn`) so a supervisor roster query stays allowed for every company: from `cloud/`, `firebase deploy --only firestore:indexes --project heartwood-9f37f`.

No functions deploy, no Storage change, no Stripe change, no backfill.
## Weekday Clock On reminder (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production or sends a push.

There is no existing Clock On reminder. `dailyJobPush` at 06:00 Australia/Brisbane tells people about jobs they are assigned that day. `remindLocationSharing` is a manual GPS nudge. Neither checks whether someone is already clocked on. This adds `clockOnReminderPush` instead of extending either one.

The reminder is on by default for labourer, operator, supervisor and manager in every company. A missing `muteClockOnReminder` means on. The person turns it off in Notifications. An admin turns it off or on for someone else on the Staff screen. Office admins are not reminded. Patrick's profile role in this app is operator, so he is included with no production write. If his live `users/{uid}.role` is `admin`, he is office and is not reminded; an admin does not need to write a flag for an operator.

Each company is checked on its own clock. `companies/{id}.timezone` or `timeZone` is used when it is a real IANA name. Otherwise Australia/Brisbane. The function runs every 15 minutes (`*/15 * * * *`, time zone UTC) and sends when that local time is 06:30 up to, but not including, 07:00, Monday to Friday. `clockOnReminders/{companyId}_{date}_{uid}` is the once-a-day claim. Test companies, archived or suspended companies, owner-paused companies, ended trials, ended friend plans, and paid plans that are not billing active or trialing are skipped. Heartwood is not skipped for those reasons.

Service worker `callup-shell-v156-dispatch-drag`. Main is `callup-shell-v154-last-seen` after PR 133. This shell is v156 so the two do not clash.

After review:

1. Deploy the new function only: `clockOnReminderPush` in australia-southeast1 on heartwood-9f37f. Use the isolated functions deploy. Do not deploy the rest of the functions codebase. `cloud/firebase.json` still refuses `firebase deploy` from `cloud/`. Do not remove that hook.
2. Deploy hosting with `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`.
3. Deploy Firestore rules from `cloud/firestore.production.rules` only. Do not deploy `cloud/emulator/firestore.rules`. The prefs doc may include `muteClockOnReminder`. `clockOnReminders` has no client rule, so the claim stays server-only.
4. No index deploy. No Storage change. No Stripe change. No backfill. No production data write.

## Help videos: Today, start times, photos, email, and repeating jobs (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. No functions, no rules, no indexes, no Firebase change.

After review, deploy hosting only. Service worker `callup-shell-v159-help-videos`. Main is `callup-shell-v158-stop-series`. This branch previously claimed `callup-shell-v157-help-video-6`; that name is not reused. Open PR 135 claims `callup-shell-v156-dispatch-drag`. Videos 6 to 10 are plain youtu.be links: Today and the planner (`https://youtu.be/jHNTdyxts5U`), Start times and who's free (`https://youtu.be/j7sGIRRXNkA`, office), Job photos and documents (`https://youtu.be/K3C_Mi3q8_8`), Email a job to the client (`https://youtu.be/sQLnh8dBD1s`), and Recurring jobs (`https://youtu.be/bgo_WB5diDU`, office). Questions about those screens carry the matching video. `helperAsk` is still hard-off.

No functions deploy, no Storage change, no rules deploy, no index deploy, no Stripe change, no backfill.

## Admin password reset (15 Nov 2026)

Do not deploy from this branch. When it is deployed: hosting (service worker `callup-shell-v108-password-reset`) and the function `adminSendPasswordReset` in australia-southeast1. It uses the same `RESEND_API_KEY` and `INVITE_EMAIL_ENABLED` gate as `inviteEmailWorker`. The reset link is emailed to the staff member and is not returned to the browser. Firestore `passwordResetRate/{uid}` is Admin SDK only (client read and write denied). Rebased onto main's `callup-shell-v106-multi-category-quotes`; this branch stays `callup-shell-v108-password-reset`.

## Stop a repeating series (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

An admin stops a repeating job with Stop this series, on the first job or on a later visit, or by unticking This job repeats. The confirm says how many future visits will be removed and lists future visits that stay because they were edited, skipped, started, completed, or already have notes, photos, documents, a timesheet, an invoice or a purchase order. Visits today and earlier stay. Removed visits are marked Cancelled, the same soft cancel the generator already uses when a visit falls outside the series. The template is marked seriesEnded and its repeat rule is cleared, so the rolling 60-day sweep does not add visits. Skip this visit now sets the visit to In progress and keeps the skipped flag, so it stays on the planner as In progress and the generator still leaves it alone.

Service worker `callup-shell-v158-stop-series`. Main is `callup-shell-v155-clock-on-reminder` after PR 134. Open PRs 135 and 136 already claim v156 and v157, so this shell is v158 so they do not clash.

After review:

1. Deploy hosting with `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`. Phones pick up `callup-shell-v158-stop-series`.
2. Deploy Firestore rules from `cloud/firestore.production.rules` only. Do not deploy `cloud/emulator/firestore.rules`. The change is the admin-only check on seriesEnded, seriesEndedOn, recurrence, seriesRole and seriesId for company job updates.
3. Deploy the repeating-job functions only: `recurrenceOnSave` and `recurrenceSweep` in australia-southeast1. Do not deploy the rest of the functions codebase. `cloud/firebase.json` still refuses `firebase deploy` from `cloud/`.
4. No index deploy. No Storage change. No Stripe change. No backfill. No production data write.

## Builder email and hipages pickup without the box; no job-system sync (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production. No email is sent. Portals are never touched.

Alex's Gmail forwards the builder emails (Orbit, Torsion, Silkwood) and the hipages emails to the Heartwood Job email address (`heartwood-<token>@inbound.callupapp.com.au`). `inboundEmailWebhook` checks the Resend signature (`RESEND_INBOUND_WEBHOOK_SECRET`), then, for Heartwood only:

- Builder mail goes to `inbox/{resend email id}`, matched to jobs by PO or lot and street, with the same job-email filter the box used. It is an unread row. Heartwood office (admin, manager, supervisor) sees those rows on a simple Inbox screen. Crew do not. Mark imported and Create job are the only actions. No reply. The rules already allow the read and the mark. No rules change.
- hipages: lead emails are remembered in `companies/heartwood/builderMail` (Admin SDK only). An accepted "Job Details" email creates one unscheduled job `hp<JobID>` (or `hpm<id>`), create only, skipped when the customer's phone is already on a job. A "has hired you" email adds one dated note to the single matching hipages job. Prices are stripped from everything a crew member can read.
- A message is processed once: by the Resend email id and by the RFC Message-ID.
- Other companies' addresses never take builder mail. Mail from any other sender follows the existing supervisor path.

The app no longer says anything about a job-system sync (history lines, "syncs in ~10 min", "removed at the next sync"). Stored legacy fields on older jobs are still read. No rules change and no new index. Service worker `callup-shell-v181-dispatch-drag`.

Deploy only when the owner says merge, in this order: (1) Resend inbound domain, webhook and `RESEND_INBOUND_WEBHOOK_SECRET` in place (see BUILDER-EMAIL-PICKUP.md); (2) functions, isolated `functions-deploy/` folder, with `inboundEmailWebhook` kept in; (3) hosting. See BUILDER-EMAIL-PICKUP.md for the Gmail steps.

## Service-trade quotes price on Review (not deployed)

Do not deploy from this branch. Do not merge it from the agent. Nothing here writes to production.

Company and the Quotes banner already say "Quote pack ready" for the service trades (civil and earthworks, cleaning, property maintenance, pest control, skip bins, pools, solar and air conditioning, traffic control, and traffic control and civil). Review was still saying "<Category>: Quote pack is not ready." because those packs have no dedicated calculator. A measured pack with pack data now prices through the same measured calculator as the older packs. Blank company rates use the pack defaults. Earthworks stays on the plant wizard. Crew still see quantities only. Prices stay on the quote, which only admins, managers and supervisors can open.

Service worker `callup-shell-v181-dispatch-drag` (hosting only). Live is `callup-shell-v179-no-sync`.

After review, and only when the owner says merge: hosting only. Build a fresh deploy folder with `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f` so phones pick up `callup-shell-v181-dispatch-drag`. No rules deploy. No functions deploy. No index deploy. No Storage change. No Stripe change.
