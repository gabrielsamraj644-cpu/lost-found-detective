# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# 1. Install every dependency once (cached on package-lock.json).
# ---------------------------------------------------------------------------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---------------------------------------------------------------------------
# 2. Build the SPA (dist/) and compile the API (build/).
# ---------------------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---------------------------------------------------------------------------
# 3. Runtime: production dependencies, built assets, no toolchain.
# ---------------------------------------------------------------------------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY --from=build /app/build ./build

# Cloud Run supplies PORT. Runtime state and uploads live in the writable /tmp.
ENV PORT=8080 \
    UPLOAD_DIR=/tmp/uploads \
    STATE_FILE=/tmp/data/state.json

EXPOSE 8080
USER node

CMD ["node", "build/server/index.js"]
