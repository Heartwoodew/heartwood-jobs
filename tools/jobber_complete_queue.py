#!/usr/bin/env python3
"""Jobber completion queue. Does not open Jobber and does not tick anything itself.

CallUp writes jobs/{id}.jobberComplete.state = "pending" when a Jobber job becomes Done.
A Grok Bot routine lists those rows, ticks Completed in Jobber's web app with Alex's login,
then marks the row. This script is that queue.

  jobber_complete_queue.py list
      Prints a JSON list of pending items:
      jobId, number, kind, title, address, date, po.

  jobber_complete_queue.py mark <jobId> done|failed --note ...
      Updates only jobberComplete.state, jobberComplete.doneAt and jobberComplete.note.
      No other fields. No deletes.

Auth is the Firebase Admin SDK with Application Default Credentials, the same
service account the bot routines already run as (GOOGLE_APPLICATION_CREDENTIALS,
or the metadata server). Project defaults to heartwood-9f37f, or GCLOUD_PROJECT /
GOOGLE_CLOUD_PROJECT when set. FIRESTORE_EMULATOR_HOST is honoured and does not
need a key. Prices are not read and not written.
"""
import json, os, re, sys

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
NOTE_NUMBER = re.compile(r"jobber(?:\s+job)?\s*#\s*(\d+)", re.I)
ID_NUMBER = re.compile(r"^j_jobber_(\d+)")
PO_IN_TEXT = re.compile(r"\bPO[\s#:]+([A-Za-z0-9][A-Za-z0-9-]{3,})", re.I)
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PROJECT = "heartwood-9f37f"


def clean_number(value):
    match = re.search(r"\d+", "" if value is None else str(value))
    return match.group(0) if match else ""


def is_jobber_job(job):
    if not isinstance(job, dict):
        return False
    stored = job.get("jobber") if isinstance(job.get("jobber"), dict) else None
    if stored:
        if clean_number(stored.get("number")):
            return True
        if stored.get("kind") in ("assessment", "visit"):
            return True
        if isinstance(stored.get("url"), str) and stored.get("url").strip():
            return True
    if str(job.get("id") or "").startswith("j_jobber_"):
        return True
    return NOTE_NUMBER.search(str(job.get("notes") or "")) is not None


def jobber_ref(job):
    job = job or {}
    stored = job.get("jobber") if isinstance(job.get("jobber"), dict) else {}
    title = str(stored.get("title") or job.get("description") or job.get("client") or "").strip()
    id_match = ID_NUMBER.match(str(job.get("id") or ""))
    note_match = NOTE_NUMBER.search(str(job.get("notes") or ""))
    number = clean_number(stored.get("number")) or (id_match.group(1) if id_match else "") or (note_match.group(1) if note_match else "")
    explicit = str(stored.get("kind") or "").lower()
    blob = "\n".join([title, str(job.get("description") or ""), str(job.get("notes") or ""), str(stored.get("title") or "")])
    if explicit in ("assessment", "visit"):
        kind = explicit
    elif re.search(r"\bassessment\b", blob, re.I):
        kind = "assessment"
    elif re.search(r"\bvisit\b", blob, re.I):
        kind = "visit"
    else:
        kind = ""
    scheduled = str(stored.get("scheduledDate") or "").strip()
    if not DAY.match(scheduled):
        scheduled = str(job.get("date") or "").strip()
    if not DAY.match(scheduled):
        scheduled = ""
    url = stored.get("url").strip() if isinstance(stored.get("url"), str) else ""
    return {"number": number, "kind": kind, "url": url, "title": title, "scheduledDate": scheduled}


def jobber_po(job):
    direct = str((job or {}).get("po") or "").strip()
    if direct:
        return direct
    ref = jobber_ref(job)
    blob = "\n".join([ref["title"], str((job or {}).get("description") or ""), str((job or {}).get("notes") or "")])
    match = PO_IN_TEXT.search(blob)
    return match.group(1) if match else ""


def queue_item(job_id, job):
    """One pending list row. None when the job is not a pending Jobber job."""
    data = dict(job or {})
    data.setdefault("id", job_id)
    if not is_jobber_job(data):
        return None
    complete = data.get("jobberComplete") if isinstance(data.get("jobberComplete"), dict) else {}
    if complete.get("state") != "pending":
        return None
    ref = jobber_ref(data)
    return {
        "jobId": str(job_id or data.get("id") or ""),
        "number": ref["number"],
        "kind": ref["kind"],
        "title": ref["title"],
        "address": str(data.get("address") or ""),
        "date": ref["scheduledDate"],
        "po": jobber_po(data),
    }


def mark_fields(state, note, done_at):
    """The only write this tool performs."""
    if state not in ("done", "failed"):
        raise SystemExit("usage: mark <jobId> done|failed --note ...")
    return {
        "jobberComplete.state": state,
        "jobberComplete.doneAt": done_at,
        "jobberComplete.note": str(note or "")[:500],
    }


def connect():
    """Admin SDK. Application Default Credentials, unless the Firestore emulator is set."""
    import firebase_admin
    from firebase_admin import credentials, firestore
    project = os.environ.get("GCLOUD_PROJECT") or os.environ.get("GOOGLE_CLOUD_PROJECT") or PROJECT
    if not firebase_admin._apps:
        if os.environ.get("FIRESTORE_EMULATOR_HOST"):
            firebase_admin.initialize_app(options={"projectId": project})
        else:
            firebase_admin.initialize_app(credentials.ApplicationDefault(), {"projectId": project})
    return firestore.client()


def list_pending(client):
    items = []
    query = client.collection("jobs").where("jobberComplete.state", "==", "pending")
    for doc in query.stream():
        item = queue_item(doc.id, doc.to_dict() or {})
        if item:
            items.append(item)
    items.sort(key=lambda row: (row.get("date") or "", row.get("number") or "", row.get("jobId") or ""))
    return items


def mark(client, job_id, state, note):
    if not ID_RE.fullmatch(job_id or ""):
        sys.exit("refusing: job id is not a plain id")
    if state not in ("done", "failed"):
        sys.exit("usage: mark <jobId> done|failed --note ...")
    ref = client.collection("jobs").document(job_id)
    snap = ref.get()
    exists = snap.exists() if callable(getattr(snap, "exists", None)) else bool(getattr(snap, "exists", False))
    if not exists:
        sys.exit("refusing: job not found")
    data = snap.to_dict() or {}
    data["id"] = job_id
    if not is_jobber_job(data):
        sys.exit("refusing: not a Jobber job")
    from datetime import datetime, timezone
    done_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    fields = mark_fields(state, note, done_at)
    ref.update(fields)
    print("ok", job_id, state)


def self_test():
    assessment = {
        "id": "j_jobber_909_royal",
        "source": "app",
        "notes": "From Jobber #909",
        "address": "1 Royal St, Brisbane",
        "date": "2026-12-02",
        "description": "Site Clean 1 - PO LKY211371-144SIT-O04 Assessment",
        "poAmount": 900,
        "invoiceAmount": 1200,
        "jobberComplete": {"state": "pending", "requestedBy": "alex"},
    }
    item = queue_item(assessment["id"], assessment)
    assert item["jobId"] == "j_jobber_909_royal"
    assert item["number"] == "909"
    assert item["kind"] == "assessment"
    assert item["po"] == "LKY211371-144SIT-O04"
    assert item["address"] == "1 Royal St, Brisbane"
    assert item["date"] == "2026-12-02"
    assert "poAmount" not in item and "invoiceAmount" not in item
    notes_only = {"id": "abc123", "notes": "Jobber job #966", "client": "CMA", "jobberComplete": {"state": "pending"}}
    other = queue_item("abc123", notes_only)
    assert other["number"] == "966"
    assert other["title"] == "CMA"
    assert queue_item("j_jobber_1_x", {"id": "j_jobber_1_x", "jobberComplete": {"state": "done"}}) is None
    assert queue_item("plain", {"id": "plain", "notes": "no import", "jobberComplete": {"state": "pending"}}) is None
    stored = {"id": "custom", "jobber": {"number": "42", "kind": "visit", "title": "Tap visit", "scheduledDate": "2026-12-03", "url": "https://secure.getjobber.com/jobs/42"}, "po": "PO-9", "jobberComplete": {"state": "pending"}}
    visit = queue_item("custom", stored)
    assert visit["kind"] == "visit" and visit["number"] == "42" and visit["po"] == "PO-9" and visit["date"] == "2026-12-03"
    fields = mark_fields("failed", "popup had no Completed box", "2026-12-02T05:24:00Z")
    assert list(fields) == ["jobberComplete.state", "jobberComplete.doneAt", "jobberComplete.note"]
    assert fields["jobberComplete.state"] == "failed"
    try:
        mark_fields("pending", "", "t")
    except SystemExit:
        pass
    else:
        raise SystemExit("mark_fields accepted a state other than done or failed")
    print("ok")


if __name__ == "__main__":
    argv = sys.argv[1:]
    if argv[:1] == ["self-test"]:
        self_test()
    elif argv[:1] == ["list"]:
        print(json.dumps(list_pending(connect()), indent=1))
    elif argv[:1] == ["mark"] and len(argv) >= 3:
        note = ""
        if "--note" in argv:
            note = " ".join(argv[argv.index("--note") + 1:])
        mark(connect(), argv[1], argv[2], note)
    else:
        sys.exit(__doc__)
