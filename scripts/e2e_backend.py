#!/usr/bin/env python3
"""End-to-end check of the backend against a running local Supabase.

Signs up users, connects a phone with a texted code, sends texts through the fake
phone, and checks notes, tags, lists, reminders, search, the capture link, media,
account deletion, the reminder sender (and the pg_cron job), and that one user can
never see another's data.

Usage: python3 -I scripts/e2e_backend.py      (E2E_SKIP_CRON=1 skips the ~60 s cron wait)
Needs: `npx supabase start` and `npx supabase functions serve --env-file supabase/functions/.env`.
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def supabase_status():
    out = subprocess.run(["npx", "supabase", "status", "-o", "json"], cwd=ROOT,
                         capture_output=True, text=True, check=True).stdout
    return json.loads(out[out.find("{"): out.rfind("}") + 1])


S = supabase_status()
API = S["API_URL"]
ANON = S["PUBLISHABLE_KEY"]
SERVICE = S["SERVICE_ROLE_KEY"]
CRON_SECRET = "local-cron-secret"
PASSWORD = "test-password-123"
TZ = "America/New_York"
RUN = uuid.uuid4().hex[:6]
PHONE_A = f"+1555{int(RUN, 16) % 10_000_000:07d}"
results = []


def call(method, path, body=None, token=None, headers=None, form=False, raw_body=None, apikey=None):
    h = {"apikey": apikey or ANON, "Authorization": f"Bearer {token or ANON}"}
    data = raw_body
    if body is not None:
        if form:
            data = "&".join(f"{k}={urllib.request.quote(str(v))}" for k, v in body.items()).encode()
            h["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            data = json.dumps(body).encode()
            h["Content-Type"] = "application/json"
    h.update(headers or {})
    req = urllib.request.Request(API + path.replace(" ", "%20"), data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, parse(r.read().decode(errors="replace"))
    except urllib.error.HTTPError as e:
        return e.code, parse(e.read().decode(errors="replace"))


def parse(raw):
    try:
        return json.loads(raw) if raw else raw
    except ValueError:
        return raw


def service(method, path, body=None, headers=None):
    return call(method, path, body, token=SERVICE, apikey=SERVICE, headers=headers)


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  → {detail}"))


def signup(email):
    code, body = call("POST", "/auth/v1/signup", {"email": email, "password": PASSWORD,
                                                  "data": {"first_name": "Test"}})
    assert code == 200, (code, body)
    return body["access_token"], body["user"]["id"]


def text(phone, body):
    return call("POST", "/functions/v1/dev-phone", {"from": phone, "body": body})[1].get("reply")


def thread(phone):
    return call("GET", f"/functions/v1/dev-phone?phone={urllib.request.quote(phone)}")[1]["thread"]


def rest(method, path, token, body=None):
    return call(method, "/rest/v1/" + path, body, token=token, headers={"Prefer": "return=representation"})


def search(token, query, **params):
    return call("POST", "/rest/v1/rpc/search_messages", {"p_query": query, **params}, token=token)


def tag_names(m):
    return sorted(t["tags"]["name"] for t in m.get("message_tags", []))


def multipart(fields, files):
    boundary = uuid.uuid4().hex
    parts = []
    for k, v in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    for k, (name, ctype, data) in files:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"; filename="{name}"\r\n'
                     f'Content-Type: {ctype}\r\n\r\n'.encode() + data + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def ago(seconds):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - seconds))


# ---------------------------------------------------------------- sign up and profile
tok_a, id_a = signup(f"a-{RUN}@example.test")
tok_b, id_b = signup(f"b-{RUN}@example.test")
check("two users sign up", tok_a and tok_b)

code, prof = rest("GET", "users_profile?select=*", tok_a)
p = prof[0] if code == 200 and prof else {}
defaults = {"theme": "dark", "ui_theme": "default", "ink_shade": "light", "dashboard_font": "courier",
            "note_text_scale": 100, "tag_order": "created", "default_view_mode": "list",
            "show_date_sections": True, "list_item_behavior": "cross_off", "reminder_after_send": "cross_off",
            "strip_tag_text": False, "time_format": "12h", "timezone": None, "role": "owner",
            "phone_verified": False, "reply_on_save": False, "push_reminders": False}
check("profile row created on sign-up", p.get("id") == id_a and p.get("capture_token"), prof)
check("profile defaults match the contract", all(p.get(k) == v for k, v in defaults.items()),
      {k: p.get(k) for k, v in defaults.items() if p.get(k) != v})

settings = {"timezone": TZ, "theme": "light", "ui_theme": "ink", "ink_shade": "dark", "note_text_scale": 115,
            "default_view_mode": "board", "dashboard_font": "modern", "ink_tag_style": "multi"}
code, body = rest("PATCH", f"users_profile?id=eq.{id_a}", tok_a, settings)
check("settings columns are writable", code == 200 and all(body[0][k] == v for k, v in settings.items()), body)
code, body = rest("PATCH", f"users_profile?id=eq.{id_a}", tok_a, {"ui_theme": "light"})
check("old ui_theme values are rejected", code == 400, body)
code, body = rest("PATCH", f"users_profile?id=eq.{id_b}", tok_b,
                  {"phone": PHONE_A, "phone_verified": True, "role": "member", "capture_token": "x" * 32,
                   "email": "hijack@example.test"})
b0 = body[0] if code == 200 and body else {}
check("server-owned profile columns are locked",
      b0.get("phone") is None and b0.get("phone_verified") is False and b0.get("role") == "owner"
      and b0.get("capture_token") != "x" * 32 and b0.get("email") == f"b-{RUN}@example.test", body)

# ---------------------------------------------------------------- unknown sender
reply = text(PHONE_A, "hello")
check("unknown phone is told to sign up", reply and "isn't connected" in reply, reply)

# ---------------------------------------------------------------- connect phone
code, body = call("POST", "/functions/v1/phone-verify", {"action": "send", "phone": PHONE_A}, token=tok_a)
check("verification code sent", code == 200, body)
sent_code = next(re.match(r"(\d{6}) is your", m["body"]).group(1)
                 for m in reversed(thread(PHONE_A)) if m["dir"] == "out" and "is your" in m["body"])
code, body = call("POST", "/functions/v1/phone-verify", {"action": "check", "phone": PHONE_A, "code": "000000"}, token=tok_a)
check("wrong code rejected", code == 400 and body.get("error") == "wrong_code", body)
code, body = call("POST", "/functions/v1/phone-verify", {"action": "check", "phone": PHONE_A, "code": sent_code}, token=tok_a)
check("right code connects phone", code == 200 and body.get("verified"), body)
code, prof = rest("GET", "users_profile?select=phone,phone_verified,phone_verified_at", tok_a)
check("phone_verified and phone_verified_at set",
      prof and prof[0]["phone"] == PHONE_A and prof[0]["phone_verified"] is True and prof[0]["phone_verified_at"], prof)
code, body = call("POST", "/functions/v1/phone-verify", {"action": "send", "phone": PHONE_A}, token=tok_b)
check("another account can't claim the phone", code == 409, body)

# ---------------------------------------------------------------- tags written by the dashboard
code, health = rest("POST", "tags", tok_a, {"user_id": id_a, "name": "HEALTH"})
code2, fitness = rest("POST", "tags", tok_a, {"user_id": id_a, "name": "FITNESS", "keywords": ["gym"],
                                               "parent_tag_id": health[0]["id"] if code == 201 else None})
check("dashboard creates tags with keywords and a parent", code == 201 and code2 == 201
      and fitness[0]["color"] == "sky" and fitness[0]["position"] is None, (health, fitness))
code, body = rest("POST", "tags", tok_a, {"user_id": id_a, "name": "ÜBER"})
check("Unicode uppercase tag name accepted", code == 201, body)
bad = [rest("POST", "tags", tok_a, {"user_id": id_a, "name": n})[0] for n in ("lower", "A" * 21, "A B", "#X")]
check("non-normalized or 21-char tag names rejected", all(c == 400 for c in bad), bad)
code, body = rest("POST", "tags", tok_a, {"user_id": id_a, "name": "Ä" * 20})
check("20 non-ASCII characters is a valid length", code == 201, body)

# ---------------------------------------------------------------- texts in
text(PHONE_A, "call the vet tomorrow #home")
r_list = text(PHONE_A, "#createlist #groceries\nEggs\nOat milk")
r_add = text(PHONE_A, "#groceries coffee")
r_bare = text(PHONE_A, "Groceries bread\nbutter")
text(PHONE_A, "#café menu ideas")
text(PHONE_A, "#cafe more ideas")
text(PHONE_A, "#movies Dune")
text(PHONE_A, "water the plants #pin #home")
text(PHONE_A, "leg day at the gym")
r_rem = text(PHONE_A, "remind me at 3pm to pick up Maya")
r_rep = text(PHONE_A, "remind me every Monday at 8am to take out the trash #home")
text(PHONE_A, "read later https://en.wikipedia.org/wiki/Kyoto #travel")
r_help = text(PHONE_A, "HELP")
check("list created reply", r_list and 'List "To Do List" created with 2 items' in r_list, r_list)
check("#name append reply", r_add and "Added 1 item to To Do List (3 total)" in r_add, r_add)
check("bare-keyword append reply (case-insensitive, 2 lines)", r_bare and "Added 2 items to To Do List (5 total)" in r_bare, r_bare)
check("one-off reminder reply", r_rem and r_rem.startswith("Reminder set: pick up Maya"), r_rem)
check("repeating reminder reply", r_rep and "Every Monday at 8:00 AM" in r_rep, r_rep)
check("HELP reply", r_help and "#createlist" in r_help, r_help)

cols = ("id,body,title,content_type,todo_items,sms_keywords,source,pinned,pinned_at,contains_url,"
        "extracted_url,extracted_urls,link_previews,media_url,media_urls,message_tags(tags(name))")
code, msgs = rest("GET", f"messages?select={cols}&order=sent_at.asc", tok_a)
by_body = {m["body"]: m for m in msgs}
check("8 notes saved (list appends and reminders add none)", len(msgs) == 8, [m["body"] for m in msgs])
check("no 'reminder' notes", all(m["content_type"] in ("note", "todo") for m in msgs), {m["content_type"] for m in msgs})
vet = by_body.get("call the vet tomorrow #home")
check("body keeps its #tags; tag stored uppercase", vet and tag_names(vet) == ["HOME"], vet)
lst = next((m for m in msgs if m["content_type"] == "todo"), None)
items = (lst or {}).get("todo_items") or []
check("list is a todo titled 'To Do List' with keyword and tag",
      lst and lst["title"] == "To Do List" and lst["body"] == "To Do List" and lst["sms_keywords"] == ["groceries"]
      and tag_names(lst) == ["GROCERIES"], lst)
check("list items appended in order, unchecked, with ids",
      [i["text"] for i in items] == ["Eggs", "Oat milk", "coffee", "bread", "butter"]
      and all(i["checked"] is False and isinstance(i["id"], str) for i in items)
      and len({i["id"] for i in items}) == 5, items)
cafes = [m for m in msgs if "ideas" in m["body"]]
check("#café and #cafe file into one tag CAFÉ", len(cafes) == 2 and all(tag_names(m) == ["CAFÉ"] for m in cafes),
      [(m["body"], tag_names(m)) for m in cafes])
movies = by_body.get("#movies Dune")
check("#name with no matching list is a normal tagged note",
      movies and movies["content_type"] == "note" and tag_names(movies) == ["MOVIES"], movies)
pin = by_body.get("water the plants #home")
check("#pin pins the note and is not a tag", pin and pin["pinned"] is True and pin["pinned_at"]
      and tag_names(pin) == ["HOME"], pin)
gym = by_body.get("leg day at the gym")
check("keyword auto-tag applies the child and its parent", gym and tag_names(gym) == ["FITNESS", "HEALTH"], gym)
check("source recorded as sms", all(m["source"] == "sms" for m in msgs), {m["source"] for m in msgs})
code, tags_a = rest("GET", "tags?select=name", tok_a)
names_a = sorted(t["name"] for t in tags_a)
check("tags created uppercase, no PIN/CREATELIST tag",
      {"HOME", "GROCERIES", "CAFÉ", "MOVIES", "TRAVEL"} <= set(names_a)
      and not {"PIN", "CREATELIST", "CAFE"} & set(names_a), names_a)
kyoto = next((m for m in msgs if "Kyoto" in m["body"]), None)
check("URL fields derived from the body", kyoto and kyoto["contains_url"] is True
      and kyoto["extracted_url"] == "https://en.wikipedia.org/wiki/Kyoto"
      and kyoto["extracted_urls"] == ["https://en.wikipedia.org/wiki/Kyoto"], kyoto)

code, rems = rest("GET", "reminders?select=id,body,remind_at,rule_id,channel,sent,message_id,reminder_tags(tags(name))", tok_a)
check("2 reminders stored, 1 repeating, no note", len(rems) == 2 and sum(1 for r in rems if r["rule_id"]) == 1
      and all(r["message_id"] is None and r["channel"] == "sms" for r in rems), rems)
rep = next((r for r in rems if r["rule_id"]), {})
check("#tags on a reminder go to reminder_tags", [t["tags"]["name"] for t in rep.get("reminder_tags", [])] == ["HOME"], rep)
code, rules = rest("GET", "reminder_rules?select=*", tok_a)
rule = rules[0] if rules else {}
check("repeating rule stored as flat columns",
      len(rules) == 1 and rule["freq"] == "weekly" and rule["interval"] == 1 and rule["by_weekday"] == [1]
      and rule["hour"] == 8 and rule["minute"] == 0 and rule["timezone"] == TZ and rule["active"] is True
      and rule["summary"] == "Every Monday at 8:00 AM" and rule["sent_count"] == 0 and rule["ends_at"]
      and rule["body"] == "take out the trash" and rule["channel"] == "sms", rules)

# ---------------------------------------------------------------- link preview (async)
prev = {}
for _ in range(10):
    time.sleep(1.5)
    code, link = rest("GET", f"messages?select=link_previews&id=eq.{kyoto['id']}", tok_a)
    prev = (link[0]["link_previews"] if link else None) or {}
    if prev:
        break
entry = prev.get("https://en.wikipedia.org/wiki/Kyoto") if isinstance(prev, dict) else None
check("link preview stored as a map keyed by URL", entry and entry.get("title") and entry.get("url"), prev)

# ---------------------------------------------------------------- derived fields and enums
code, body = rest("POST", "messages", tok_a, {"user_id": id_a, "body": "see https://example.com/a.",
                                              "contains_url": False, "extracted_urls": ["https://evil.test"]})
own = body[0] if code == 201 else {}
check("client can't set URL fields (trigger recomputes them)", own.get("contains_url") is True
      and own.get("extracted_url") == "https://example.com/a" and own.get("extracted_urls") == ["https://example.com/a"]
      and own.get("source") is None and own.get("content_type") == "note", body)
code, body = rest("PATCH", f"messages?id=eq.{own.get('id')}", tok_a, {"body": "no links now"})
check("editing the body clears URL fields", code == 200 and body[0]["contains_url"] is False
      and body[0]["extracted_url"] is None and body[0]["extracted_urls"] is None, body)
bad = [rest("POST", "messages", tok_a, {"user_id": id_a, **v})[0]
       for v in ({"content_type": "reminder"}, {"content_type": "list"}, {"source": "web"})]
check("old content_type/source values rejected", all(c == 400 for c in bad), bad)
code, body = rest("POST", "messages", tok_a, {"user_id": id_a, "source": "app", "content_type": "todo",
                                              "todo_items": [{"id": "x1", "text": "Kiwi", "checked": False, "indent": 1}]})
check("dashboard writes a todo with source app", code == 201, body)

# ---------------------------------------------------------------- search
code, found = search(tok_a, "vet")
check("search finds the vet note", code == 200 and [f["body"] for f in found] == ["call the vet tomorrow #home"], found)
code, found = search(tok_a, "#home")
check("search by #tag", code == 200 and sorted(f["body"] for f in found)
      == ["call the vet tomorrow #home", "water the plants #home"], found)
code, found = search(tok_a, "#Fitness")
check("search by #tag matches the tag, not just the text", code == 200 and [f["body"] for f in found] == ["leg day at the gym"], found)
code, found = search(tok_a, "oat")
check("search matches list item text", code == 200 and len(found) == 1 and found[0]["content_type"] == "todo", found)
code, found = search(tok_a, "kiwi")
check("search matches dashboard list items", code == 200 and len(found) == 1, found)
for i in range(3):
    rest("POST", "messages", tok_a, {"user_id": id_a, "body": f"zebra {i + 1} {RUN}", "sent_at": ago(300 - i * 60)})
code, page = search(tok_a, "zebra", p_from=0, p_to=1)
check("search offsets: 0..1 = the 2 newest", code == 200 and [f["body"][:7] for f in page] == ["zebra 3", "zebra 2"], page)
code, page = search(tok_a, "zebra", p_from=2, p_to=2)
check("search offsets: 2..2 = the third", code == 200 and [f["body"][:7] for f in page] == ["zebra 1"], page)
code, page = search(tok_a, "zebra", p_from=0, p_to=0, p_ascending=True)
check("search ascending", code == 200 and [f["body"][:7] for f in page] == ["zebra 1"], page)
z3 = next(m for m in rest("GET", "messages?select=id,body&body=like.zebra 3*", tok_a)[1])
rest("PATCH", f"messages?id=eq.{z3['id']}", tok_a, {"archived": True, "archived_at": ago(0)})
code, live = search(tok_a, "zebra")
code2, arch = search(tok_a, "zebra", p_archived=True)
check("search filters archived = p_archived", len(live) == 2 and [f["id"] for f in arch] == [z3["id"]], (live, arch))

# ---------------------------------------------------------------- capture link and token rotation
old_token = p["capture_token"]
code, body = call("POST", "/functions/v1/capture", {"text": "idea from my shortcut #ideas"}, headers={"x-capture-token": old_token})
check("capture token saves a note", code == 200 and body.get("kind") == "note", body)
code, body = call("POST", "/functions/v1/capture", {"text": f"clip {RUN}", "source": "extension"}, headers={"x-capture-token": old_token})
code2, body2 = call("POST", "/functions/v1/capture", {"text": f"typed {RUN}", "source": "extension"}, token=tok_a)
srcs = {m["body"]: m["source"] for m in rest("GET", "messages?select=body,source&or=(body.like.*ideas,body.like.clip*,body.like.typed*)", tok_a)[1]}
check("capture sources: token → api / extension, signed in → app",
      srcs.get("idea from my shortcut #ideas") == "api" and srcs.get(f"clip {RUN}") == "extension"
      and srcs.get(f"typed {RUN}") == "app", srcs)
code, body = call("POST", "/functions/v1/capture", {"text": "nope"}, headers={"x-capture-token": "wrong-token-123456789"})
check("bad capture token rejected", code == 401, body)
code, new_token = call("POST", "/rest/v1/rpc/rotate_capture_token", {}, token=tok_a)
check("rotate_capture_token returns a new token", code == 200 and isinstance(new_token, str)
      and len(new_token) >= 16 and new_token != old_token, (code, new_token))
code, body = call("POST", "/functions/v1/capture", {"text": "after rotate"}, headers={"x-capture-token": old_token})
code2, body2 = call("POST", "/functions/v1/capture", {"text": "after rotate"}, headers={"x-capture-token": new_token})
check("old token stops working, new one works", code == 401 and code2 == 200, (code, body, code2, body2))
code, body = call("POST", "/rest/v1/rpc/rotate_capture_token", {})
check("rotate_capture_token needs a signed-in user", code >= 400, (code, body))

png = b"\x89PNG\r\n\x1a\n" + b"0" * 64
data, ctype = multipart({"text": f"photos {RUN}"}, [("file", ("a.png", "image/png", png)), ("file", ("b.pdf", "application/pdf", b"%PDF-1.4 x"))])
code, body = call("POST", "/functions/v1/capture", raw_body=data, headers={"x-capture-token": new_token, "Content-Type": ctype})
code, media = rest("GET", f"messages?select=media_url,media_urls,media_content_type&body=eq.photos {RUN}", tok_a)
mm = media[0] if media else {}
check("capture stores files under <uid>/ as paths",
      (mm.get("media_url") or "").startswith(f"{id_a}/") and mm["media_url"].endswith(".png")
      and mm.get("media_content_type") == "image/png" and len(mm.get("media_urls") or []) == 1
      and mm["media_urls"][0].startswith(f"{id_a}/") and mm["media_urls"][0].endswith(".pdf"), media)
code, _ = call("GET", f"/storage/v1/object/authenticated/message-media/{mm.get('media_url')}", token=tok_a)
code_b, _ = call("GET", f"/storage/v1/object/authenticated/message-media/{mm.get('media_url')}", token=tok_b)
code_pub, _ = call("GET", f"/storage/v1/object/public/message-media/{mm.get('media_url')}")
check("media is private: owner reads, others and public URLs can't", code == 200 and code_b >= 400 and code_pub >= 400,
      (code, code_b, code_pub))

# ---------------------------------------------------------------- privacy between users
leaks = {t: rest("GET", f"{t}?select=*", tok_b)[1] for t in ("messages", "tags", "reminders", "reminder_rules", "reminder_tags", "message_tags")}
check("user B sees none of A's rows", all(v == [] for v in leaks.values()), {k: len(v) for k, v in leaks.items()})
code, other = search(tok_b, "vet", p_user_id=id_a)
check("user B can't search A's notes", code == 200 and other == [], other)
code, body = rest("POST", "message_tags", tok_b, {"message_id": vet["id"], "tag_id": str(uuid.uuid4())})
check("user B can't tag A's note", code >= 400, (code, body))
code, body = rest("PATCH", f"messages?id=eq.{vet['id']}", tok_b, {"body": "hacked"})
check("user B can't edit A's note", code == 200 and body == [], body)
code, body = rest("GET", "outbound_messages?select=id", tok_a)
check("server-only tables hidden", code == 200 and body == [], body)

# ---------------------------------------------------------------- reminders go out
lst_id = lst["id"]
rest("POST", "reminders", tok_a, {"user_id": id_a, "body": f"due-now-{RUN}", "remind_at": ago(60)})
rest("POST", "reminders", tok_a, {"user_id": id_a, "body": f"shop-{RUN}", "remind_at": ago(60),
                                  "message_id": lst_id, "send_list": True})
code, r_rule = rest("POST", "reminder_rules", tok_a, {"user_id": id_a, "body": f"water-{RUN}", "freq": "daily",
                                                      "hour": 7, "minute": 0, "summary": "Every day at 7:00 AM",
                                                      "timezone": TZ})
rule_id = r_rule[0]["id"] if code == 201 else None
code, r_due = rest("POST", "reminders", tok_a, {"user_id": id_a, "body": f"water-{RUN}", "remind_at": ago(60), "rule_id": rule_id})
rest("POST", "reminder_tags", tok_a, {"reminder_id": r_due[0]["id"], "tag_id": health[0]["id"]})
code, body = call("POST", "/functions/v1/send-reminders", {}, headers={"x-cron-secret": "wrong"})
check("send-reminders needs the cron secret", code == 401, body)
code, body = call("POST", "/functions/v1/send-reminders", {}, headers={"x-cron-secret": CRON_SECRET})
check("send-reminders runs", code == 200 and body.get("failed") == 0, body)
time.sleep(1)
outs = [m["body"] for m in thread(PHONE_A) if m["dir"] == "out"]
check("reminder text arrives on the phone", any(f"due-now-{RUN}" in b for b in outs), outs[-5:])
shop = next((b for b in outs if f"shop-{RUN}" in b), "")
check("list reminder includes the unchecked items", "• Eggs" in shop and "• butter" in shop, shop)
code, sent_rows = rest("GET", f"reminders?select=sent,sent_at&body=eq.due-now-{RUN}", tok_a)
check("cross_off keeps the sent row", len(sent_rows) == 1 and sent_rows[0]["sent"] is True and sent_rows[0]["sent_at"], sent_rows)
code, chain = rest("GET", f"reminders?select=id,sent,remind_at,reminder_tags(tag_id)&rule_id=eq.{rule_id}&order=remind_at", tok_a)
code, rr = rest("GET", f"reminder_rules?select=sent_count,active&id=eq.{rule_id}", tok_a)
nxt = [c for c in chain if not c["sent"]]
check("repeating rule: next unsent row inserted (with tags), sent_count 1",
      len(chain) == 2 and len(nxt) == 1 and nxt[0]["remind_at"] > ago(0) and nxt[0]["reminder_tags"]
      and rr and rr[0]["sent_count"] == 1 and rr[0]["active"] is True, (chain, rr))
rest("PATCH", f"users_profile?id=eq.{id_a}", tok_a, {"reminder_after_send": "delete"})
rest("POST", "reminders", tok_a, {"user_id": id_a, "body": f"delete-me-{RUN}", "remind_at": ago(60)})
call("POST", "/functions/v1/send-reminders", {}, headers={"x-cron-secret": CRON_SECRET})
code, gone = rest("GET", f"reminders?select=id&body=eq.delete-me-{RUN}", tok_a)
check("reminder_after_send=delete removes the sent row",
      gone == [] and any(f"delete-me-{RUN}" in m["body"] for m in thread(PHONE_A) if m["dir"] == "out"), gone)
rest("PATCH", f"users_profile?id=eq.{id_a}", tok_a, {"reminder_after_send": "cross_off"})

# ---------------------------------------------------------------- delete account
tok_c, id_c = signup(f"c-{RUN}@example.test")
call("POST", f"/storage/v1/object/message-media/{id_c}/x.txt", raw_body=b"bye", token=tok_c,
     headers={"Content-Type": "text/plain"})
call("POST", f"/storage/v1/object/message-media/{id_c}/sub/y.txt", raw_body=b"bye", token=tok_c,
     headers={"Content-Type": "text/plain"})
rest("POST", "messages", tok_c, {"user_id": id_c, "body": "soon gone"})
_, before = service("POST", "/storage/v1/object/list/message-media", {"prefix": id_c, "limit": 100})
check("test files uploaded under the user's folder", sorted(f["name"] for f in before) == ["sub", "x.txt"], before)
code, body = call("POST", "/functions/v1/delete-account", {"password": PASSWORD}, token=tok_c)
check("delete-account needs confirm: DELETE", code == 400 and body.get("error") == "confirm_required", body)
code, body = call("POST", "/functions/v1/delete-account", {"confirm": "DELETE", "password": "wrong-password"}, token=tok_c)
check("delete-account rejects a wrong password", code == 400 and body.get("error") == "wrong_password", body)
code, body = call("POST", "/functions/v1/delete-account", {"confirm": "DELETE", "password": PASSWORD})
check("delete-account needs a signed-in user", code == 401, body)
code, body = call("POST", "/functions/v1/delete-account", {"confirm": "DELETE", "password": PASSWORD}, token=tok_c)
check("delete-account succeeds", code == 200 and body == {"ok": True}, body)
code, body = call("POST", "/auth/v1/token?grant_type=password", {"email": f"c-{RUN}@example.test", "password": PASSWORD})
check("deleted user can't sign in", code == 400, (code, body))
_, rows = service("GET", f"/rest/v1/messages?select=id&user_id=eq.{id_c}")
_, profs = service("GET", f"/rest/v1/users_profile?select=id&id=eq.{id_c}")
_, files = service("POST", "/storage/v1/object/list/message-media", {"prefix": id_c, "limit": 100})
_, sub = service("POST", "/storage/v1/object/list/message-media", {"prefix": f"{id_c}/sub", "limit": 100})
check("rows and files are gone", rows == [] and profs == [] and files == [] and sub == [], (rows, profs, files, sub))

# ---------------------------------------------------------------- pg_cron sends without help
if os.environ.get("E2E_SKIP_CRON") != "1":
    code, body = rest("POST", "reminders", tok_a, {"user_id": id_a, "body": f"cron-{RUN}", "remind_at": ago(1)})
    cron_id = body[0]["id"] if code == 201 else None
    flipped, waited = False, 0
    while waited < 90 and not flipped:
        time.sleep(5)
        waited += 5
        flipped = bool(rest("GET", f"reminders?select=sent&id=eq.{cron_id}", tok_a)[1][0]["sent"])
    check(f"pg_cron job sent a due reminder (after ~{waited} s)", flipped
          and any(f"cron-{RUN}" in m["body"] for m in thread(PHONE_A) if m["dir"] == "out"), waited)

passed = sum(ok for _, ok in results)
print(f"\n{passed}/{len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
