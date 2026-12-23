FROM node:22-bookworm AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 CONTAINER_BUILD=1
COPY package.json package-lock.json ./
RUN npx --yes npm@11.6.0 ci --include=dev
COPY . .
RUN npm run upstream
RUN npm run licenses && npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build /app/LICENSE /app/THIRD_PARTY_NOTICES.md ./
USER node
EXPOSE 3000
CMD ["node", "server.js"]
