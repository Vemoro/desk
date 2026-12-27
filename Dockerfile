FROM oven/bun:1.4.5 AS build
WORKDIR /desk
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
ARG DESK_BUILD_COMMIT
ARG DESK_SOURCE_URL
RUN bun run build

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b
# Apply available Alpine security updates while keeping the verified Bun version.
RUN apk upgrade --no-cache
WORKDIR /desk
COPY --from=build --chown=bun:bun /desk/LICENSE ./LICENSE
COPY --from=build --chown=bun:bun /desk/.output ./.output
COPY --from=build --chown=bun:bun /desk/migrations ./migrations
COPY --from=build --chown=bun:bun /desk/src/server/migration-files.ts ./src/server/migration-files.ts
COPY --from=build --chown=bun:bun /desk/scripts/migrate.ts ./scripts/migrate.ts
COPY --from=build --chown=bun:bun /desk/scripts/admin.ts ./scripts/admin.ts
COPY --from=build --chown=bun:bun /desk/scripts/haben-contact-origin.ts ./scripts/haben-contact-origin.ts
COPY --from=build --chown=bun:bun /desk/scripts/oidc.ts ./scripts/oidc.ts
COPY --from=build --chown=bun:bun /desk/scripts/zammad-confirm.ts ./scripts/zammad-confirm.ts
COPY --from=build --chown=bun:bun /desk/src/server/database-url.ts ./src/server/database-url.ts
COPY --from=build --chown=bun:bun /desk/src/server/db.ts ./src/server/db.ts
COPY --from=build --chown=bun:bun /desk/src/server/accounts.ts ./src/server/accounts.ts
COPY --from=build --chown=bun:bun /desk/src/server/oidc-accounts.ts ./src/server/oidc-accounts.ts
COPY --from=build --chown=bun:bun /desk/src/server/oidc-discovery.ts ./src/server/oidc-discovery.ts
COPY --from=build --chown=bun:bun /desk/src/server/errors.ts ./src/server/errors.ts
COPY --from=build --chown=bun:bun /desk/src/server/remote.ts ./src/server/remote.ts
COPY --from=build --chown=bun:bun /desk/src/server/zammad-ticket-link.ts ./src/server/zammad-ticket-link.ts
COPY --from=build --chown=bun:bun /desk/src/server/zammad-legacy-confirmation.ts ./src/server/zammad-legacy-confirmation.ts
COPY --from=build --chown=bun:bun /desk/src/server/haben-contact-origin.ts ./src/server/haben-contact-origin.ts
COPY --from=build --chown=bun:bun /desk/node_modules/zod ./node_modules/zod
USER bun
EXPOSE 3000
CMD ["bun", ".output/server/index.mjs"]
