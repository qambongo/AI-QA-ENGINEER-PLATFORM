# Playwright worker — isolated browser container (spec §9).
# Each worker process runs browsers inside this container; containers are
# disposable and hold no state beyond a single process lifetime.
# v1.46-jammy ships Node 20: enable native WebSocket (required by supabase-js realtime)
FROM mcr.microsoft.com/playwright:v1.46.0-jammy
ENV NODE_OPTIONS=--experimental-websocket

# npm install avoids corepack's signature-key staleness bug
RUN npm install -g pnpm@9.7.0

WORKDIR /app

# Workspace manifests first for layer caching
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY packages/shared/package.json packages/shared/
COPY services/worker/package.json services/worker/

RUN pnpm install --frozen-lockfile --filter @ai-qa/worker...

COPY packages/shared packages/shared
COPY services/worker services/worker

# Non-root user provided by the Playwright base image
USER pwuser

WORKDIR /app/services/worker
CMD ["pnpm", "start"]
