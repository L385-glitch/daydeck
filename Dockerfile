# Client: plain JS/CSS, the same on every CPU, so it's built once on the
# build machine's own platform. (Building it under QEMU emulation for arm64
# crashed esbuild/rollup with "Illegal instruction" now and then.)
FROM --platform=$BUILDPLATFORM node:22-alpine AS client
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --workspace client
COPY client client
RUN npm run build --workspace client

# Server dependencies for the target platform (better-sqlite3 is native).
FROM node:22-alpine AS deps
RUN apk add --no-cache python3 make g++
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --omit=dev --workspace server

FROM node:22-alpine
# Shown in Settings (GET /api/version); set by release.yml / docker.yml.
ARG DAYDECK_VERSION=""
ARG DAYDECK_COMMIT=""
ARG DAYDECK_CHANNEL=""
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data \
    DAYDECK_VERSION=$DAYDECK_VERSION DAYDECK_COMMIT=$DAYDECK_COMMIT DAYDECK_CHANNEL=$DAYDECK_CHANNEL
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./package.json
COPY server ./server
COPY --from=client /app/client/dist ./client/dist
VOLUME ["/data"]
EXPOSE 3000
CMD ["node", "server/src/index.js"]
