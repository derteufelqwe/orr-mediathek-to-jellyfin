# Development Jellyfin

A throwaway Jellyfin in Docker, so that development never touches the real server. It is set
up like that one: libraries on `/media/movies` and `/media/shows`, and a read-only `/media`.

```sh
pnpm dev:jellyfin         # start it and set it up (safe to run again)
pnpm dev                  # the app now uses it
pnpm dev:jellyfin:stop    # stop it, keeping its data
```

- Jellyfin: <http://localhost:8096>, user `dev`, password `dev`. Reachable from this PC only.
- Downloads land in `dev/media/`, the app's queue and history in `dev/data/`.
- The setup writes `.env.development.local` in the project root. Only `pnpm dev` reads it, and
  it overrides `.env`. Delete it to develop with the settings from `.env` again.
- Realtime monitoring is off, as on the real server. The app starts a scan after downloading.
  For files you copy in yourself, use the scan button in the app.
- Is port 8096 taken? Set `JELLYFIN_PORT` in your shell before running `pnpm dev:jellyfin`.

## Start over

```sh
docker compose -f dev/docker-compose.yml down -v
```

Then delete `dev/media`, `dev/data` and `.env.development.local`.
