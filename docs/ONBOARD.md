# Onboarding hosts — serving the agent installer

Hosts join Ibrahim with one command copied from **Fleet Agents → Connect**:

```bash
# Linux / macOS
curl -fsSL https://<plane>/api/v1/agent/install.sh | sudo sh -s -- \
  --url https://<plane>/api/v1 --join-token ibrjoin_… --environment production
```

```powershell
# Windows (Administrator PowerShell)
& ([scriptblock]::Create((irm https://<plane>/api/v1/agent/install.ps1))) `
  -Url https://<plane>/api/v1 -JoinToken ibrjoin_… -Environment production
```

For that command to work, the plane (ibrahim-service) needs something to serve: the
installer scripts (`install.sh`, `install.ps1`) and the agent binaries. They come from one
of two sources. Set up **one** of them.

| | Option A — object storage | Option B — local folder |
|---|---|---|
| Use for | Production | Local development, or a plane without S3 |
| Needs | `S3_*` configured on the backend | The `agent-go/dist` folder on the backend machine |
| Setup | Run a publish command once per release | One env var + restart |

Where the files come from in the first place:

- Scripts: `agent-go/install/install.sh` and `install.ps1` (the source of truth).
- `agent-go/build.sh` builds the binaries and copies both scripts into `agent-go/dist/`.

---

## Option A: object storage (use this for production)

If your backend has S3/MinIO configured (`S3_*` env), you do not need `AGENT_DIST_DIR` at all.

### Where to run it

Run it inside the `ibrahim-service` folder, on a machine whose environment matches the plane
you want to serve from. The command reads three things:

- **Database + vault key.** The release signing key lives in the vault in Postgres. Signing
  against a different database produces a release the plane will reject.
- **`S3_*` settings.** The scripts and binaries are uploaded to that bucket.
- **The `agent-go/dist` folder.** The files that get uploaded.

In practice:

- **Local dev** — on your laptop, with your local `.env`.
- **Production** — either on your laptop with production values (`DATABASE_URL`, the vault
  key, `S3_*`), which is easiest because `dist/` is already there; or on the production
  server/container after copying `agent-go/dist` onto it.

### Commands

```bash
cd ibrahim-service

# the agent version in dist/VERSION is already published (it is listed under
# Fleet Agents → Updates): attach only the installer scripts to it
npm run agent:release -- ../agent-go/dist --installers-only

# or, the version is not published yet: publish binaries and scripts together
npm run agent:release -- ../agent-go/dist
```

This uploads the scripts and binaries to the bucket, signed with the plane's release key,
and the plane serves them from there. **The production server does not need the `agent-go`
folder.**

A script whose bytes do not match its signature is never served, so editing an object in
the bucket by hand breaks the installer rather than changing it.

---

## Option B: local folder (dev, or a plane without S3)

Add this to the backend `.env`, pointing at the `dist` folder of your `agent-go` checkout:

```bash
AGENT_DIST_DIR=/absolute/path/to/backend-service/agent-go/dist
```

- Point it at **`dist`**, not the `agent-go` root. `dist` is where the binaries, `VERSION`
  and both scripts are.
- **Restart the backend** after adding it.
- This only works if that folder exists on the machine running the backend. A deployed
  server will not have it unless you copy `dist/` there.

If both sources are set up, the plane serves whichever has the newer version.

---

## Check that it works

```bash
curl https://<plane>/api/v1/agent/installer-status
```

A working plane answers with both scripts listed and a version for each build:

```json
{
  "builds": [{ "os": "linux", "arch": "amd64", "version": "2.9.0-go" }, …],
  "installers": ["install.sh", "install.ps1"]
}
```

If `installers` is empty or the versions are `null`, neither source is set up yet. The
Connect wizard shows a warning above the install command in that case, and the command
itself stops on the host with the same message.

---

## Releasing a change to the agent or the scripts

1. Edit the code in `agent-go` (scripts live in `agent-go/install/`).
2. Bump `agentVersion` in `agent-go/version.go` if the binary changed — releases are
   immutable, so a version can be published only once.
3. Build: `cd agent-go && ./build.sh`.
4. Publish: Option A → `npm run agent:release -- ../agent-go/dist` (or `--installers-only`
   for a script-only change to an existing version). Option B → nothing to do; the plane
   reads `dist/` on each request.

Already-installed hosts are upgraded from **Fleet Agents → Updates**, not by re-running the
installer (re-running is safe, though — the host keeps its identity).

---

## Troubleshooting

| Symptom on the host | Cause | Fix |
|---|---|---|
| `the plane has no agent release for linux/amd64` | Nothing published, or no build for that OS/CPU | Set up Option A or B; check `installer-status` |
| `checksum mismatch … refusing to install` | The download differs from what the plane advertised (proxy, truncated download) | Re-run; if it persists, check any proxy between host and plane |
| `run as root` | Command was piped into `sh` without `sudo` | Use `… \| sudo sh -s -- …` |
| `enrollment before install failed` | Join token already used, expired, or wrong `--url` | Create a new one from Connect; for a rotated credential add `--reenroll` |
| Windows: `windows_agent_disabled` | Plane has Windows agents switched off | Set `AGENT_WINDOWS_ENABLED=1` on the backend |
