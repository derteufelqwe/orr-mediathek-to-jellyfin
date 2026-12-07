# Mediathek-Loader

Search the [ZDF Mediathek](https://www.zdf.de/) and download films, episodes and whole series
into your Jellyfin library. The app does not play anything. The interface is in German.

- Search for titles, browse the seasons of a series
- Films and single episodes: quality, audio track (also audio description), subtitles, file
  name, folder and metadata
- Whole series, seasons or hand-picked episodes with a naming pattern, as one batch
- Queue with pause, retry, reordering and resume after a restart
- Jellyfin folder layout, optional NFO files and posters, library scan after downloading

There is **no login**. Run it in your home network only.

With Jellyfin set up, the app starts a library scan once nothing is left to download. A whole
season is scanned once, at the end.

## Run with Docker

```sh
cp .env.example .env    # set MEDIA_DIR, JELLYFIN_URL, JELLYFIN_API_KEY
docker compose up -d --build
```

Open <http://localhost:3000>.

- `MEDIA_DIR` is the folder on the host that receives the downloads. It must be writable by
  `PUID`/`PGID` (default 1000).
- Inside the container, `localhost` is the container itself. Use your server's address for
  `JELLYFIN_URL`, for example `http://192.168.1.10:8096`.

## Run locally

Needs Node.js 24 or newer and [pnpm](https://pnpm.io/). On Windows, `pnpm install` also puts
ffmpeg 7.1 into `.ffmpeg/` (retry with `pnpm setup:ffmpeg`). Elsewhere, install ffmpeg 7.1
yourself.

```sh
pnpm install
cp .env.example .env
pnpm dev                     # development server on http://localhost:5173
pnpm build && pnpm start     # production build on http://127.0.0.1:3000
```

## Develop against a local Jellyfin

```sh
pnpm dev:jellyfin    # starts and sets up a throwaway Jellyfin in Docker
pnpm dev             # now uses it
```

Your own server and your `.env` are not touched. See [dev/README.md](dev/README.md).

## Configuration

| Variable                 | Default           | Meaning                                        |
| ------------------------ | ----------------- | ---------------------------------------------- |
| `DOWNLOAD_DIR`           | required          | Library root                                   |
| `MOVIES_FOLDER`          | `movies`          | Folder for films inside it                     |
| `SHOWS_FOLDER`           | `shows`           | Folder for series                              |
| `CLIPS_FOLDER`           | `clips`           | Folder for clips                               |
| `DATA_DIR`               | `./data`          | Queue and download history                     |
| `JELLYFIN_URL`           | empty             | Jellyfin server, for the status light and scan |
| `JELLYFIN_API_KEY`       | empty             | Jellyfin Dashboard → API Keys                  |
| `MAX_PARALLEL_DOWNLOADS` | `2`               | Downloads running at the same time (1–8)       |
| `DOWNLOAD_CONNECTIONS`   | `4`               | Parallel connections per download (1–16)       |
| `FFMPEG_PATH`            | see above         | Another ffmpeg executable                      |
| `HOST`, `PORT`           | `0.0.0.0`, `3000` | Address of the production server               |

The Docker image sets `DOWNLOAD_DIR`, `DATA_DIR`, `FFMPEG_PATH` and `HOST` itself.

In Jellyfin, add the movies folder as a movie library and the shows folder as a show library.

## Good to know

- **Qualities.** Resolutions such as `1080p50` come from ZDF's adaptive stream. Its segments
  are downloaded in parallel and then merged into an MP4 by ffmpeg without re-encoding. While
  this runs, a hidden `.….segments` folder lies next to the target, so allow for about twice
  the video's size. The "direct files" are lower in resolution; the `hd` file is a WebM. Both
  kinds can be paused and continue where they stopped.
- **"In Jellyfin"** means: downloaded by this app, and the file is still there. Files you added
  by other means are not recognised.
- **Existing files** are not overwritten, unless the series dialog says so for an episode.
- **Episode numbers.** ZDF has none for many shows. Those episodes are listed under "Weitere
  Folgen" and named by air date.
- **Availability.** ZDF removes titles after a while. Check that your use complies with ZDF's
  terms and German copyright law.
- **If search or downloads stop working**, ZDF has probably changed its site. `pnpm smoke`
  checks search, series and stream resolution against the live API and shows where it fails.

## Development

```sh
pnpm check    # types
pnpm lint     # Prettier and ESLint
pnpm test     # unit and integration tests, no network
pnpm smoke    # live check against ZDF
```

```
src/lib/shared/             types and rules used by browser and server (naming, quality, queue)
src/lib/server/zdf/         ZDF API: token, search, series, streams
src/lib/server/download/    segment and ranged downloads, ffmpeg, queue, NFO, subtitles
src/lib/server/             composition root, request validation, Jellyfin, library
src/lib/client/             browser state
src/lib/components/         UI
src/routes/                 pages and the JSON API
```

The ZDF access is a TypeScript reimplementation of the Python tool ZDF-LinkFinder.
`mockup/index.html` is the design this app was built from.
