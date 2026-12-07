# Development

This file describes how you can develop and test this tool.

## Starting a custom Jellyfin instance

To develop and test again a real jellyfin instance, you can run `pnpm dev:jellyfin` to automatically start a jellyfin
docker container and expose its media files to `./dev`.
It will automatically create a `.env.development.local` file, which the webserver (started with `pnpm dev`) automatically picks up.
That env file already configures the Jellyfin URL, API key etc.

Run `pnpm dev:jellyfin:stop` to stop the docker container.
