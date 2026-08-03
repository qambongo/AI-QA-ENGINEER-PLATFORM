# AI service — no browsers, no Playwright. Talks only to OpenAI, Supabase and Redis.
# Node 22: supabase-js realtime requires native WebSocket.
FROM node:22-slim

RUN npm install -g pnpm@9.7.0

WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY packages/shared/package.json packages/shared/
COPY services/ai-service/package.json services/ai-service/

RUN pnpm install --frozen-lockfile --filter @ai-qa/ai-service...

COPY packages/shared packages/shared
COPY services/ai-service services/ai-service

USER node
WORKDIR /app/services/ai-service
EXPOSE 4001
CMD ["pnpm", "start"]
