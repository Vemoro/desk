#!/usr/bin/env bash

# Keep in sync with the variables interpolated by compose.selfhost*.yaml.
variables=(
  DESK_AUTH_SECRET DESK_BUILD_COMMIT DESK_DB_PASSWORD DESK_IMAGE
  DESK_OIDC_CLIENT_ID DESK_OIDC_CLIENT_SECRET DESK_OIDC_ISSUER
  DESK_ORIGIN DESK_PORT DESK_PROXY_ALIAS DESK_PROXY_NETWORK DESK_SOURCE_URL
  HABEN_COSTS_DIMENSION HABEN_COSTS_TOKEN HABEN_OFFER_TAX_ORIGIN
  HABEN_OFFER_TAX_TREATMENT HABEN_TOKEN HABEN_URL
  ZAMMAD_GROUP ZAMMAD_TOKEN ZAMMAD_URL
)

overrides=()
for name in "${variables[@]}"; do
  if printenv "$name" >/dev/null; then
    overrides+=("$name")
  fi
done

if (( ${#overrides[@]} )); then
  {
    printf 'Exported variables override the Desk environment file. Run in this shell:\n  unset'
    printf ' %s' "${overrides[@]}"
    printf '\n'
  } >&2
  exit 1
fi
