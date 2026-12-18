"""Loads a Convex export (zip, made with --include-file-storage) into Supabase and Cloudflare R2.

    python -I scripts/migrate/import_backup.py <backup.zip> [--only-data | --only-files]

Reads credentials from .env.migrate.local, or else .env.local (both git-ignored), never from the command line:
    SUPABASE_URL=https://<ref>.supabase.co
    SUPABASE_SERVICE_ROLE_KEY=...
    R2_ACCOUNT_ID=...  R2_ACCESS_KEY_ID=...  R2_SECRET_ACCESS_KEY=...  R2_BUCKET=...

Safe to run more than once: rows are upserted by _id, and files already in R2
with the same size are skipped. Convex ids are kept, so every reference between
rows and every storage id stays valid. Python standard library only.
"""
import datetime, hashlib, hmac, json, os, sys, urllib.error, urllib.parse, urllib.request, zipfile

# Convex Auth tables replaced by the new login (sessions, codes, rate limits): not imported.
SKIP = {"_tables", "_storage", "authSessions", "authRefreshTokens", "authVerificationCodes", "authVerifiers", "authRateLimits", "r2Files", "aiConversations", "aiSafetyEvents"}
# aiConversations / aiSafetyEvents: the AI assistant was removed; its old rows stay in the backup only.
BATCH = 200


def load_env():
    path = next((p for p in (".env.migrate.local", ".env.local") if os.path.exists(p)), None)
    if not path:
        sys.exit("No .env.migrate.local or .env.local with the Supabase and R2 keys.")
    env = {}
    with open(path, encoding="utf-8-sig") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.split(" #")[0].strip().strip('"').strip("'")
    missing = [k for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET") if not env.get(k)]
    if missing:
        sys.exit(f"{path} is missing: {', '.join(missing)}")
    env["SUPABASE_URL"] = env["SUPABASE_URL"].rstrip("/")
    return env


def request(method, url, headers, body=None):
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


# ---------- Supabase (PostgREST) ----------

def table_columns(env):
    """Column names per table, from the PostgREST OpenAPI description."""
    status, body = request("GET", env["SUPABASE_URL"] + "/rest/v1/", supabase_headers(env, accept="application/openapi+json"))
    if status != 200:
        sys.exit(f"Could not read the Supabase schema (HTTP {status}): {body[:300]!r}")
    spec = json.loads(body)
    defs = spec.get("definitions") or spec.get("components", {}).get("schemas", {})
    return {name: set(d.get("properties", {}).keys()) for name, d in defs.items()}


def supabase_headers(env, accept="application/json"):
    key = env["SUPABASE_SERVICE_ROLE_KEY"]
    return {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json", "Accept": accept}


def upsert(env, table, rows):
    url = env["SUPABASE_URL"] + "/rest/v1/" + urllib.parse.quote(table) + "?on_conflict=_id"
    headers = supabase_headers(env)
    headers["Prefer"] = "resolution=merge-duplicates,return=minimal"
    status, body = request("POST", url, headers, json.dumps(rows).encode("utf-8"))
    if status not in (200, 201, 204):
        sys.exit(f"Insert into {table} failed (HTTP {status}): {body[:500]!r}")


def import_data(env, z):
    columns = table_columns(env)
    tables = sorted({n.split("/")[0] for n in z.namelist() if n.endswith("/documents.jsonl")} - SKIP)
    total = 0
    for table in tables:
        docs = [json.loads(l) for l in z.read(f"{table}/documents.jsonl").splitlines() if l.strip()]
        if not docs:
            continue
        cols = columns.get(table)
        if cols is None:
            sys.exit(f"Table {table} is in the backup but not in Supabase. Apply the migrations first.")
        dropped = sorted({k for d in docs for k in d} - cols)
        if dropped:
            sys.exit(f"{table}: fields {dropped} have no column in Supabase; nothing was skipped silently, fix the schema first.")
        # PostgREST bulk inserts need the same keys on every row: absent fields become null.
        rows = [{c: d.get(c) for c in sorted(cols)} for d in docs]
        for i in range(0, len(rows), BATCH):
            upsert(env, table, rows[i : i + BATCH])
        total += len(rows)
        print(f"  {table}: {len(rows)} rows")
    print(f"Data: {total} rows in {len(tables)} tables.")


# ---------- Cloudflare R2 (S3 API, SigV4) ----------

def _sign(key, msg):
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def r2_request(env, method, key, body=b"", content_type=None):
    host = f"{env['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com"
    path = "/" + urllib.parse.quote(env["R2_BUCKET"]) + "/" + urllib.parse.quote(key)
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date, date = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(body).hexdigest()
    headers = {"host": host, "x-amz-content-sha256": payload_hash, "x-amz-date": amz_date}
    if content_type:
        headers["content-type"] = content_type
    signed = ";".join(sorted(headers))
    canonical = "\n".join([method, path, "", "".join(f"{k}:{headers[k]}\n" for k in sorted(headers)), signed, payload_hash])
    scope = f"{date}/auto/s3/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical.encode()).hexdigest()])
    k = _sign(("AWS4" + env["R2_SECRET_ACCESS_KEY"]).encode(), date)
    for part in ("auto", "s3", "aws4_request"):
        k = _sign(k, part)
    signature = hmac.new(k, to_sign.encode(), hashlib.sha256).hexdigest()
    headers["Authorization"] = f"AWS4-HMAC-SHA256 Credential={env['R2_ACCESS_KEY_ID']}/{scope}, SignedHeaders={signed}, Signature={signature}"
    del headers["host"]
    req = urllib.request.Request(f"https://{host}{path}", data=body if method == "PUT" else None, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers)


def import_files(env, z):
    metas = [json.loads(l) for l in z.read("_storage/documents.jsonl").splitlines() if l.strip()]
    blobs = {n.split("/", 1)[1].split(".", 1)[0]: n for n in z.namelist() if n.startswith("_storage/") and not n.endswith(".jsonl")}
    uploaded = skipped = 0
    missing = []
    rows = []
    for m in metas:
        name = blobs.get(m["_id"])
        if not name:
            missing.append(m["_id"])
            continue
        data = z.read(name)
        status, headers = r2_request(env, "HEAD", m["_id"])
        if status == 200 and int(headers.get("Content-Length", -1)) == len(data):
            skipped += 1
        else:
            status, _ = r2_request(env, "PUT", m["_id"], data, m.get("contentType") or "application/octet-stream")
            if status != 200:
                sys.exit(f"R2 upload of {m['_id']} failed (HTTP {status}). Check the R2 key and bucket name.")
            uploaded += 1
        rows.append({"_id": m["_id"], "_creationTime": m["_creationTime"], "contentType": m.get("contentType"), "size": m["size"], "sha256": m.get("sha256")})
    for i in range(0, len(rows), BATCH):
        upsert(env, "files", rows[i : i + BATCH])
    print(f"Files: {uploaded} uploaded, {skipped} already in R2, {len(missing)} missing from the backup.")
    if missing:
        print("  Missing:", ", ".join(missing))


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    env = load_env()
    z = zipfile.ZipFile(sys.argv[1])
    flags = set(sys.argv[2:])
    if "--only-files" not in flags:
        import_data(env, z)
    if "--only-data" not in flags:
        import_files(env, z)


if __name__ == "__main__":
    main()
