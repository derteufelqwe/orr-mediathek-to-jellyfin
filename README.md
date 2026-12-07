# Mediathek-Loader

Search the [ZDF Mediathek](https://www.zdf.de/), the
[ARD Mediathek](https://www.ardmediathek.de/) and [ARTE](https://www.arte.tv/de/) and download
films, episodes and whole series into your Jellyfin library. The app does not play anything. The interface is in German.

- Search all three at once or only some, browse the seasons of a series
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

- **Qualities.** Resolutions such as `1080p50` come from the adaptive stream. It is downloaded
  with several connections and then merged into an MP4 by ffmpeg without re-encoding. While
  this runs, a hidden `.….segments` folder lies next to the target, so allow for about twice
  the video's size. The other choices are direct files: ZDF's are lower in resolution (the
  `hd` one is a WebM), ARD's `MP4` files go up to 1080p, ARTE has none. Downloads can be
  paused and continue where they stopped. If a title lacks the resolution chosen for a series,
  the closest one is taken.
- **"In Jellyfin"** means: downloaded by this app, and the file is still there. Files you added
  by other means are not recognised.
- **Existing files** are not overwritten, unless the series dialog says so for an episode.
- **Episode numbers.** Videos without one are listed under "Weitere Folgen" and named by air
  date. ARD only has numbers where a title says them. ZDF numbers many shows by year
  (season 2026). Its season list comes from an undocumented API; if that fails, series pages
  show fewer episodes and the log says why.
- **One source per title.** Each Mediathek also lists some of the others' titles. Those are
  left out, so a title comes from the source that publishes it.
- **Differences.** The ARD search has no type for clips, and ARTE's cannot sort by date or
  filter for audio description or subtitles. A source that cannot answer is skipped, and the
  search page says so. ARD titles have no genre. Some titles are only available in certain
  countries, some only late at night (youth protection).
- **ARTE.** Some films have no German audio. They are saved with their original sound, so
  keep subtitles switched on. The series dialog does not offer audio description for ARTE,
  because its lists do not say which episodes have one; single episodes do.
- **Availability.** All of them remove titles after a while. Check that your use complies with their
  terms and German copyright law. The logos are their trademarks and only mark where a title
  comes from.
- **If search or downloads stop working**, a site has probably changed. `pnpm smoke` checks
  search, series and stream resolution against the live APIs and shows where it fails
  (`pnpm smoke --source arte "Karambolage"`).

## Development

```sh
pnpm check    # types
pnpm lint     # Prettier and ESLint
pnpm test     # unit and integration tests, no network
pnpm smoke    # live check against all three sites
```

```
src/lib/shared/             types and rules used by browser and server (naming, quality, queue)
src/lib/server/sources/     one folder per website behind the interface in source.ts, next to
                            what they share: http.ts, items.ts (mapping), streams.ts
src/lib/server/download/    queue and runner; segment and ranged downloads on top of
                            transfer.ts; ffmpeg; the files next to a video
src/lib/server/             composition root, catalog, request validation, Jellyfin, library,
                            JSON files on disk
src/lib/client/             browser state
src/lib/components/         UI
src/routes/                 pages and the JSON API
```

To add a website, implement `Source` (search, details, streams), describe what its search
offers in `src/lib/shared/sources.ts`, add a logo to `SourceLogo.svelte` and register it in
`src/lib/server/sources/index.ts`.

The ZDF access is a TypeScript reimplementation of the Python tool ZDF-LinkFinder.
`mockup/index.html` is the design this app was built from.
