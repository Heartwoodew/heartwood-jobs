#!/usr/bin/env bash
# Deploy only xeroQueueWorker and tomorrowJobsPush.
# Uses a fresh copy so the repo package.json stays pointed at index.js.
# Does not use cloud/firebase.json. Does not edit refuse-live-deploy.js. No --force.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d /tmp/xero-push-deploy.XXXXXX)"
mkdir -p "$work/functions"
tar -C "$root/cloud/functions" --exclude node_modules -cf - . | tar -C "$work/functions" -xf -
node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
const path = process.argv[1];
const pkg = JSON.parse(readFileSync(path, "utf8"));
pkg.main = "entries/xero-push.js";
writeFileSync(path, JSON.stringify(pkg, null, 2) + "\n");
' "$work/functions/package.json"
cat > "$work/firebase.json" << 'EOF'
{
  "functions": { "source": "functions" }
}
EOF
echo "isolated copy: $work"
npm ci --prefix "$work/functions"
(
  cd "$work"
  firebase deploy --only functions:xeroQueueWorker,functions:tomorrowJobsPush --project heartwood-9f37f
)
