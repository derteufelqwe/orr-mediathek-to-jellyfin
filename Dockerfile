# Corepack provides the pnpm version named in package.json
FROM node:24-alpine AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml ./

FROM base AS build
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm run build

# The build is self-contained: there are no runtime dependencies to install
FROM node:24-alpine
# The same version as in development (src/lib/server/download/ffmpeg-binary.ts). Alpine has no 7.1
COPY --from=mwader/static-ffmpeg:7.1 /ffmpeg /usr/local/bin/ffmpeg
WORKDIR /app
COPY package.json ./
COPY --from=build /app/build ./build

# The live update connection never ends by itself; close it quickly so that the queue is
# saved before Docker runs out of patience
ENV NODE_ENV=production \
	HOST=0.0.0.0 \
	PORT=3000 \
	DOWNLOAD_DIR=/media \
	DATA_DIR=/data \
	FFMPEG_PATH=/usr/local/bin/ffmpeg \
	SHUTDOWN_TIMEOUT=1

# Writable for whichever user the container is started as
RUN mkdir -p /media /data && chmod 1777 /media /data
USER node
VOLUME ["/media", "/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s \
	CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/status').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "build"]
