# Jaunt executor. Build from the repo root so the SDK workspace is included:
#   docker build -f executor/Dockerfile -t jaunt-executor .
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY sdk/package.json sdk/
COPY executor/package.json executor/
COPY contracts/package.json contracts/
COPY mcp/package.json mcp/
COPY app/package.json app/
RUN npm ci --workspace executor --include-workspace-root=false --omit=dev --ignore-scripts && npm cache clean --force
COPY sdk sdk
COPY executor executor
WORKDIR /app/executor
# Keep intents on a mounted volume so waiting payments survive restarts.
ENV STORE_PATH=/data/intents.json PORT=8787
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--experimental-strip-types", "src/server.ts"]
