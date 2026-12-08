# Mediathek-Loader

A self-hosted web app that searches the ZDF, ARD and ARTE Mediatheken and downloads films and
series into your Jellyfin library. You can also upload your own videos. The interface is in
German.

There is **no login**, so run it in your home network only.

## Installation

### Docker

Create a `docker-compose.yml`:

```yaml
services:
  mediathek-loader:
    image: ghcr.io/derteufelqwe/orr-mediathek-to-jellyfin:latest
    restart: unless-stopped
    user: '1000:1000' # owner of your media folder
    ports:
      - '3000:3000'
    environment:
      JELLYFIN_URL: http://192.168.1.10:8096
      JELLYFIN_API_KEY: your-api-key
    volumes:
      - /path/to/media:/media
      - data:/data
      - /path/on/ssd/staging:/staging # temporary folder for downloads and uploads

volumes:
  data:
```

`/staging` is where videos are downloaded and uploaded to before they go into the library, so
mount a folder on a fast disk there. Create it first and give it to the user the container runs
as, otherwise Docker creates it for root and the app cannot write to it:

```sh
mkdir -p /path/on/ssd/staging
chown 1000:1000 /path/on/ssd/staging
```

Run `docker compose up -d` and open <http://localhost:3000>.

### From source

Needs Node.js 24, [pnpm](https://pnpm.io/) and ffmpeg 7.1 (installed automatically on Windows).

```sh
cp .env.example .env    # adjust the settings
pnpm install
pnpm build
pnpm start
```

### Jellyfin

Add the `movies` folder as a movie library and the `shows` folder as a show library.

## The pipeline

Every video takes two steps:

1. It is downloaded from the Mediathek, or uploaded from your computer, into the staging folder.
2. It is moved into the library. H.264 and H.265 videos are copied unchanged. All other formats
   are converted to H.265 (x265, CRF 20, on the CPU), one at a time. This can take hours.

Then the staged file is deleted. `PIPELINE_PARALLEL_LIMIT` caps how many videos are on their
way at once. Paused and failed videos keep their staged files until you remove them.

An upload waits for its turn like a download, so keep the browser tab open until the file has
been sent. If you run the app behind a reverse proxy, it must allow requests of 8 MB or more.

## Settings

All settings are environment variables.

| Variable                  | Default       | What it does                                                    |
| ------------------------- | ------------- | --------------------------------------------------------------- |
| `JELLYFIN_URL`            | empty         | Address of your Jellyfin server, for status and scans           |
| `JELLYFIN_API_KEY`        | empty         | API key from Jellyfin (Dashboard → API Keys)                    |
| `MOVIES_FOLDER`           | `movies`      | Folder for films inside the library                             |
| `SHOWS_FOLDER`            | `shows`       | Folder for series                                               |
| `CLIPS_FOLDER`            | `clips`       | Folder for clips                                                |
| `PIPELINE_PARALLEL_LIMIT` | `2`           | Videos in the pipeline at the same time (1–8)                   |
| `DOWNLOAD_CONNECTIONS`    | `4`           | Parallel connections per download (1–16)                        |
| `DOWNLOAD_DIR`            | required      | Library folder (preset to `/media` in Docker)                   |
| `STAGING_DIR`             | in `DATA_DIR` | Staging folder, best on an SSD (preset to `/staging` in Docker) |
| `DATA_DIR`                | `./data`      | Pipeline and download history (preset to `/data` in Docker)     |
| `FFMPEG_PATH`             | automatic     | Use a different ffmpeg (preset in Docker)                       |
| `FFPROBE_PATH`            | automatic     | Use a different ffprobe                                         |
| `BODY_SIZE_LIMIT`         | `512K`        | Must be `16M` for uploads (preset in Docker)                    |
| `HOST`                    | `0.0.0.0`     | Address the server listens on (from source only)                |
| `PORT`                    | `3000`        | Port the server listens on (in Docker, change `ports`)          |

`PIPELINE_PARALLEL_LIMIT` replaces the former `MAX_PARALLEL_DOWNLOADS`, which is now ignored.

## Fair use

Please use this tool responsibly. The Mediatheken are a free public service: download only what
you actually want to watch, don't mass-download whole catalogues and keep the parallel download
settings low. Downloads are for your private use. Follow the broadcasters' terms and copyright
law.

This project is not affiliated with ZDF, ARD or ARTE. Their logos are their trademarks.

## Disclaimer

AI was involved in developing this tool (which, in 2026, is a codeword for "It was fully vibe coded"). But it does work very well for me, so it might also work fine for you. If not you are welcome to open a PR or create an issue.
