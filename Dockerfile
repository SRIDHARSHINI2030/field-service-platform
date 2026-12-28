# The website in a container. What is only needed for building stays behind in the first part.
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN SMALL_COPY=yes npm run build

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
# npm and yarn are not needed to run the website, and what is not there needs no security updates.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/assets ./assets
# The same image also brings the tables up to date: node scripts/migrate.ts
COPY --from=build /app/db ./db
COPY --from=build /app/scripts/migrate.ts /app/scripts/owner.ts ./scripts/
USER 1000
EXPOSE 3000
CMD ["node", "server.js"]
