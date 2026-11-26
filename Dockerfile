FROM node:26-bookworm-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.21.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/core/package.json packages/core/package.json
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps apps
RUN pnpm build

FROM node:26-bookworm-slim
RUN apt-get update \
	&& apt-get install --yes --no-install-recommends chromium chromium-sandbox xvfb ca-certificates fonts-noto-cjk \
	&& rm -rf /var/lib/apt/lists/* \
	&& npm install --global pnpm@12.21.0
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /data && chown node:node /data
USER node
ENV EM_MONEY_HOST=0.0.0.0 \
	EM_MONEY_PORT=4317 \
	EM_MONEY_CHROMIUM=/usr/bin/chromium \
	EM_MONEY_BROWSER_DIR=/data/bank-profiles \
	EM_MONEY_DATABASE=/data/ledger.sqlite
VOLUME ["/data"]
EXPOSE 4317
CMD ["pnpm", "start"]
