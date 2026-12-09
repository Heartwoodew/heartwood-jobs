// Entry for a deploy of only xeroQueueWorker and tomorrowJobsPush.
// package.json in the repo stays "main": "index.js". tools/deploy-xero-push.sh
// points a copy's main at this file. Do not import index.js from here:
// index.js registers Stripe, Resend, and route secrets that this deploy
// must not ask Secret Manager for.
export { xeroQueueWorker } from "../xero-queue-worker.js";
export { tomorrowJobsPush } from "../tomorrow-jobs.js";
