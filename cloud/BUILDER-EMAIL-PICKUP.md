# Builder email and hipages pickup without the box

Status: not deployed. Setup and deploy notes for the owner.

## What it does

Alex's Gmail forwards the matching emails to the Heartwood "Job email" address in CallUp
(`heartwood-<8 characters>@inbound.callupapp.com.au`). Resend receives them and calls
`inboundEmailWebhook`. The function:

1. Checks the Resend (Svix) signature with `RESEND_INBOUND_WEBHOOK_SECRET`. A bad or old signature gets a 401 and nothing is written.
2. Reads the email body from Resend with the existing `RESEND_API_KEY`.
3. For the Heartwood address only:
   - Builder mail (Orbit, Torsion, Silkwood: the same domains as before) is kept only if it passes the same "just job emails" filter the box used,
     is matched to jobs by PO / job number (`J123456`, `PO 1234567`, `SILK1234`) or by lot + street, and is written to `inbox/{id}` as an unread row.
   - hipages (`support@mg.hipages.com.au` only): lead emails (New Job / Reminder / Be the first to accept / New message) are remembered so the Job ID can be found.
     An accepted "hipages Job Details - <name>" email creates ONE unscheduled job, `hp<JobID>` (or `hpm<id>` if no lead is found). It is create-only, never overwrites,
     and is skipped when the customer's phone is already on a job. A "has hired you for their job" email adds one dated "Hired on hipages" note to the single matching hipages job.
   - Prices are stripped from everything crew can read (job description, notes, Q&A). hipages jobs carry no money fields.
4. Dedupes by the Resend email id and by the email's own Message-ID, so a re-delivery or a re-forward does nothing.
5. Mail from a saved supervisor on other companies' addresses behaves exactly as before. Other companies never get builder mail.

Portals (Orbit, Torsion) are not touched. No email is sent. No rules change, no new index.

The app no longer says anything about a job-system sync. Older jobs keep their stored fields (job number, status) and the app still reads them.

## Things to know before you rely on it

- The app shows a simple Inbox again for Heartwood admins, managers and supervisors (crew never see it). It lists unread rows and the last 30 days from `inbox/{id}`: sender, subject, date, a matched job, and the snippet with prices stripped. Mark imported and Create job (the new-job form, filled with address, builder, PO and date) are the only actions. No reply and no send. Another company sees the screen only when it already has inbox rows. The existing rules already allow those reads and the mark-imported update. Nothing was added to the rules.
- Rows from the new path use the Resend id as the document id. Old rows used the Gmail id. They cannot clash. They carry no Gmail link.
- The existing `RESEND_API_KEY` must be able to read received emails. If it is a "Sending access" key, Resend refuses and the function answers 503 (Resend retries and the log says `inbound fetch failed`). Fix by using a Full access key for the secret.
- Gmail filters forward only new mail. Nothing old is back-filled.
- The match checks Firestore for jobs in the last 120 days (and any job whose PO matches), not every job ever. A very old job will not be linked to a new email.

## What Alex must do (plain words)

### A. In CallUp (1 minute)
1. Sign in as admin. Open the side menu and tap **Job email**.
2. If there is no address, tap **Create forwarding address**. Tap **Copy**. (If one is already there, just copy it.)

### B. In Resend (Alex or whoever owns the Resend login)
3. Resend dashboard, Domains, add or open the receiving domain `inbound.callupapp.com.au`. Resend lists the DNS records to add (see C).
4. Resend dashboard, Webhooks, Add webhook:
   - Endpoint URL: `https://australia-southeast1-heartwood-9f37f.cloudfunctions.net/inboundEmailWebhook`
   - Event: `email.received` (only that one)
5. Resend then shows a signing secret that starts `whsec_`. Copy it. Do not paste it in chat, email or the repo.

### C. DNS (only the `inbound` subdomain)
6. Add the records Resend shows for `inbound.callupapp.com.au`: normally one **MX** record on host `inbound` (priority 10, pointing at Resend's inbound server) and, if Resend asks, one **TXT** verification record. Use exactly the values Resend shows.
   - Checked on 29 Nov 2026: `inbound.callupapp.com.au` has no MX or TXT record yet, so this is needed.
   - Leave alone: the root MX records (forwardemail), all TXT / SPF / DKIM / DMARC records, and the `jobs`, `rsend` and `send` CNAMEs.
   - Never put a CNAME on `callupapp.com.au` itself.

### D. Enter the secret (once)
7. In Google Cloud console, project `heartwood-9f37f`, Secret Manager, create the secret named `RESEND_INBOUND_WEBHOOK_SECRET` and paste the `whsec_` value as its first version.
   (Or, from a terminal that is signed in to Firebase: `firebase functions:secrets:set RESEND_INBOUND_WEBHOOK_SECRET --project heartwood-9f37f` and paste when asked.)
   The function cannot be deployed until this secret exists.

### E. In Gmail (alex@heartwoodew.com)
8. Settings (gear) > See all settings > **Forwarding and POP/IMAP** > **Add a forwarding address**. Paste the CallUp address, Next, Proceed, OK.
9. Gmail sends a confirmation email to that address. The code appears in CallUp on the **Job email** page under "Confirm forwarding" (tap Refresh). Type the code into Gmail and tap **Verify**.
10. Leave the main forwarding choice on **Disable forwarding**. Do NOT forward all mail.
11. Settings > See all settings > **Filters and Blocked Addresses** > **Create a new filter**. In the **From** box paste exactly:
    `orbithomes.com.au OR torsionbuilt.au OR torsionhomes.au OR silkwoodhomes.com.au OR support@mg.hipages.com.au`
12. Tap **Create filter**. Tick **Forward it to** and choose the CallUp address. Tick **Never send it to Spam** if shown. Do not tick Delete or Skip the Inbox. Tap **Create filter**.
13. Check it: the next builder or hipages email should show up (check `inbox/` and the hipages jobs in the Firebase console).

### F. Box tools
14. Once the new path has run side by side for a few days, Alex says go and the old box routines and tools are switched off (box-side, not in this repo).

## Deploy steps (only when Alex says "merge")

1. Merge the PR. Fresh checkout of main.
2. Make sure B and D above are done (webhook secret exists, Resend webhook points at the function).
3. Functions: copy `cloud/functions` into a fresh isolated `functions-deploy/` folder with `.env` and `.env.heartwood-9f37f`, run `npm ci`, and this time KEEP `inboundEmailWebhook` in `index.js`. Deploy:
   `firebase deploy --only functions:inboundEmailWebhook --project heartwood-9f37f` from inside `functions-deploy/` (with its own firebase.json). Never deploy from `cloud/` with `cloud/firebase.json`. Do not touch `INVITE_EMAIL_ENABLED`.
4. Hosting (service worker `callup-shell-v180-service-quote-packs`): `bash tools/build-callup-hosting.sh`, then `firebase deploy --only hosting --config cloud/firebase.hosting.json --project heartwood-9f37f`.
5. No Firestore rules deploy and no index deploy.
6. Smoke test: Resend dashboard, send a test webhook delivery is not needed; forward one real builder email and confirm one `inbox/` row, then the same email again and confirm no second row.

## Tests

- `cloud/test/builder-mail.test.js` (14 unit tests): matching, job filter, hipages parsing, lead lookup, hired note, signature check, dedupe, other company refused.
- `cloud/test/builder-mail.emulator.test.js` (4 emulator tests): real Firestore transactions for inbox rows, PO and lot matching, hipages create-only, phone dedupe, hired note once, record not readable from the app.
- Existing suites updated for the service worker version and the removed sync wording.
