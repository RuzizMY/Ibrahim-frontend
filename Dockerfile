# ibrahim frontend — ONE image for every install.
#
# Next inlines NEXT_PUBLIC_* at build time, so an image built here would otherwise only
# ever talk to the API it was built against. The build therefore bakes PLACEHOLDER
# origins, and docker/entrypoint.mjs swaps them for the real ones when the container
# starts:
#
#   docker build -t ibrahim-frontend .
#   docker run -p 3003:3003 \
#     -e IBRAHIM_API_URL=https://api.example.com \
#     -e IBRAHIM_SITE_URL=https://app.example.com \
#     ibrahim-frontend
#
# To bake real values instead (a single-tenant image), pass them as build args — the
# entrypoint then finds no placeholder and changes nothing:
#
#   docker build --build-arg NEXT_PUBLIC_IBRAHIM_API_URL=https://api.example.com \
#                --build-arg NEXT_PUBLIC_SITE_URL=https://app.example.com .
#
# The placeholders are lowercase on purpose: lib/site-url.ts passes its value through
# `new URL().origin`, which lowercases the host — an uppercase marker would not survive.

ARG NODE_IMAGE=node:22-bookworm-slim

# ---- deps -------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- build: next build (output: 'standalone') ------------------------------------------
FROM deps AS build
ARG NEXT_PUBLIC_IBRAHIM_API_URL=https://ibrahim-api-url.placeholder.invalid
ARG NEXT_PUBLIC_SITE_URL=https://ibrahim-site-url.placeholder.invalid
ENV NEXT_PUBLIC_IBRAHIM_API_URL=${NEXT_PUBLIC_IBRAHIM_API_URL} \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm run build

# ---- runtime ----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3003 \
    HOSTNAME=0.0.0.0
# owned by `node` (uid 1000): the entrypoint rewrites files under .next at start
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --chown=node:node docker/entrypoint.mjs ./docker/entrypoint.mjs
USER node
EXPOSE 3003
# node is PID 1 and the entrypoint imports server.js into the same process, so SIGTERM
# reaches Next directly
CMD ["node", "docker/entrypoint.mjs"]
