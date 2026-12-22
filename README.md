# Ibrahim — frontend

Next.js 15 UI for the Ibrahim operations platform. The API lives in the sibling
`ibrahim-service` repo; see [CLAUDE.md](./CLAUDE.md) for the project map.

## Self-host

The whole platform (this UI included) installs on one server with one command — see
the backend's [install.sh](https://github.com/RuzizMY/Ibrahim-backend#self-host-on-one-server--one-command):

```sh
curl -fsSL https://raw.githubusercontent.com/RuzizMY/Ibrahim-backend/main/install.sh | sudo sh -s -- --domain example.com
```

## Run locally

1. `npm install`
2. Copy `.env.example` to `.env` and point `NEXT_PUBLIC_IBRAHIM_API_URL` at a running
   backend (default `http://localhost:3000`).
3. `npm run dev` — serves on http://localhost:3003.

`next dev` reads `.env` once at startup; restart it after editing.

## Deploy (Vercel)

Set these under Project → Settings → Environment Variables, for Production and Preview:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_IBRAHIM_API_URL` | API origin, e.g. `https://api.recal.my/service-ops` — no `/api/v1` |
| `NEXT_PUBLIC_SITE_URL` | the frontend URL, e.g. `https://ibrahim.ruziz.my` |

Both are `NEXT_PUBLIC_*`, so they are baked in at build time: change one, then redeploy.
A variable that exists in Vercel but is left blank overrides `.env` with an empty string.

The backend must list the frontend origin in `CORS_ORIGINS`. When the frontend and the
API are on different registrable domains, set `COOKIE_SAME_SITE=none` on the backend or
the session cookie is never sent.
