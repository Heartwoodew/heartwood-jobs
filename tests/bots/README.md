# CallUp Playwright functional bots

These bots drive the real CallUp UI against a **local** Firebase emulator (`demo-heartwood`) and a static file server. They never talk to production Firebase or customer data.

## Commands

From the repo root:

```sh
npm --prefix cloud install   # once
npm run test:bots            # all 7 bots
npm run test:bot1            # AU office admin and dispatch (desktop)
npm run test:bot2            # US owner and region mode (desktop + mobile)
npm run test:bot3            # field crew operator (mobile 390×844)
npm run test:bot4            # safety, compliance, timesheets (desktop + mobile)
npm run test:bot5            # price isolation, security, edge cases
npm run test:bot6            # new-user signup, onboarding, first job
npm run test:bot7            # truck profile, hazard pins, alternative routes
```

The runner starts Auth, Firestore and Storage emulators with production rules if they are not already running, then serves the repo on `127.0.0.1`. The app switches to the emulator automatically on localhost.

## What each bot covers

1. **Bot 1 — AU Office Admin & Dispatch.** AU signup (ABN, Suburb, Postcode, GST), job create/edit, tap-to-assign, capacity/clash warnings, Ready to invoice, office quoting and invoicing.
2. **Bot 2 — US Owner & Region Mode.** `?region=US` signup, AU ↔ US in Company Settings, EIN / City / State / ZIP, sales tax, US dates, phones, License plate, Pickup, Daily schedule, Daily inspection, JSA, OSHA Card, miles/feet/gallons, US spelling. A company with no `region` field still opens as Australia.
3. **Bot 3 — Field Crew Operator.** Today view, Next Stop card, 3-button job action bar and overflow, daily inspection (All pass, pre-filled meter, failed item), diary draft recovery, photo badges, job completion.
4. **Bot 4 — Safety, Compliance & Timesheets.** SWMS (AU) and JSA (US), White Card / OSHA Card tickets, fleet records, crew clock-on and office timesheet review.
5. **Bot 5 — Price isolation, security, edge cases.** Crew never see prices, rates, quotes or `jobMoney`. Empty states, invalid forms, rapid view switching, reload persistence, and no uncaught page errors on core routes.
6. **Bot 6 — New-user signup, onboarding, first job.** AU signup requires an ABN. US signup accepts a blank EIN and still checks 9 digits when filled. Desktop and mobile. First client and job, settings edits survive a redraw, tenant isolation, crew never see prices, and no CSP, CORS or page errors.
7. **Bot 7 — Truck hazard routing.** Truck and trailer profile, mocked OSM/Overpass routes, easiest-path cards, hazard checklist, alternative switching, and no prices on the route sheet.
