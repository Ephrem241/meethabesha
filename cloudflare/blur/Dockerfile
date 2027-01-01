# Built from the repository root (image_build_context in wrangler.jsonc).
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY convex/imaging ./convex/imaging
COPY lib/head-region.ts ./lib/head-region.ts
COPY cloudflare/blur/server.ts ./cloudflare/blur/server.ts
RUN npm run cf:blur-bundle
# sharp is native: install only it, at the version the site uses.
RUN mkdir /out && cp cloudflare/blur/dist/server.cjs /out/ && cd /out && npm init -y >/dev/null \
  && npm install --no-audit --no-fund "sharp@$(node -p "require('/app/node_modules/sharp/package.json').version")"

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=build /out ./
USER node
EXPOSE 8080
CMD ["node", "server.cjs"]
