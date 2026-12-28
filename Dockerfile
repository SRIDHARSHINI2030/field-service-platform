# The website in a container. What is only needed for building stays behind in the first parts.

# The image of the version that is running until now. Its pages stay open in many browsers for a while and may still
# ask for their scripts. So the new version brings these files too, and leaves out what is older than 30 days.
ARG BEFORE=nothing
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS nothing
RUN mkdir -p /app/.next/static
FROM ${BEFORE} AS before
FROM nothing AS earlier
COPY --from=before /app/.next/static /app/.next/static
RUN find /app/.next/static -type f -mtime +30 -delete

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Next.js writes this number behind the address of each script. With it a gateway can send the browser to the version
# that the page came from, and a page notices by itself that it is older than the server.
ARG VERSION=
RUN SMALL_COPY=yes NEXT_DEPLOYMENT_ID="$VERSION" npm run build

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
# npm and yarn are not needed to run the website, and what is not there needs no security updates.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/.next/standalone ./
COPY --from=earlier /app/.next/static ./.next/static
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/assets ./assets
# The same image also brings the tables up to date: node scripts/migrate.ts
COPY --from=build /app/db ./db
COPY --from=build /app/scripts/migrate.ts /app/scripts/owner.ts ./scripts/
USER 1000
EXPOSE 3000
CMD ["node", "server.js"]
