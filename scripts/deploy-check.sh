#!/usr/bin/env bash
# The first step of the deploy workflow (.github/workflows/deploy.yml). It stops at once when a
# secret or a variable is missing, and names each one. It never prints a value: it only asks
# whether each name is set and not empty. docs/deploy.md says where each one comes from.
#
# Its first line says which place this run reads from: the environment "production", or no
# environment (only the repository's own secrets and variables). The workflow passes the
# repository variable DEPLOY_ENVIRONMENT for that. It is not a secret. GitHub compares the
# name without regard to case when it picks the environment, so this does the same.
set -euo pipefail

place="${DEPLOY_ENVIRONMENT:-}"
if [[ "${place,,}" == "production" ]]; then
  in_environment=1
  echo "This run reads from the environment production (the repository variable DEPLOY_ENVIRONMENT is production)."
else
  in_environment=0
  if [[ -z "$place" ]]; then
    why="the repository variable DEPLOY_ENVIRONMENT is not set"
  else
    why="the repository variable DEPLOY_ENVIRONMENT is \"$place\", not production"
  fi
  echo "This run uses no environment, so it reads only the repository's own secrets and variables: $why."
fi

SECRETS=(
  CLOUDFLARE_API_TOKEN
  CLOUDFLARE_ACCOUNT_ID
  DATABASE_URL
  ANTHROPIC_API_KEY
  HQ_ACCESS_DB_PASSWORD
  HQ_GUEST_DB_PASSWORD
  HQ_RECORD_DB_PASSWORD
  R2_ACCESS_KEY_ID
  R2_SECRET_ACCESS_KEY
)
VARIABLES=(
  CF_ACCESS_TEAM_DOMAIN
  CF_ACCESS_AUD
)

# Not needed to deploy. HQ_SERPER_KEY may already be set in Cloudflare on hq-work, and the deploy
# never overwrites it with an empty value.
OPTIONAL_SECRETS=(
  HQ_SERPER_KEY
)
for name in "${OPTIONAL_SECRETS[@]}"; do
  if [[ -z "${!name:-}" ]]; then
    echo "Note: $name is not in GitHub. The deploy keeps the one set in Cloudflare on hq-work, if any."
  fi
done

missing_secrets=()
for name in "${SECRETS[@]}"; do
  if [[ -z "${!name:-}" ]]; then missing_secrets+=("$name"); fi
done
missing_variables=()
for name in "${VARIABLES[@]}"; do
  if [[ -z "${!name:-}" ]]; then missing_variables+=("$name"); fi
done

if ((${#missing_secrets[@]} == 0 && ${#missing_variables[@]} == 0)); then
  echo "All ${#SECRETS[@]} secrets and ${#VARIABLES[@]} variables are set."
  exit 0
fi

echo "The deploy stopped before it did anything. Nothing was changed."
for name in "${missing_secrets[@]}"; do
  echo "Missing secret: $name"
done
for name in "${missing_variables[@]}"; do
  echo "Missing variable: $name (a variable or a secret, either works)"
done
if ((in_environment == 1)); then
  echo "Add each one in GitHub: Settings, Environments, production. Secrets under Environment"
  echo "secrets, variables under Environment variables. The name exactly as written."
else
  echo "Do one of these:"
  echo "  1. Set the repository variable DEPLOY_ENVIRONMENT to production: Settings, Secrets and"
  echo "     variables, Actions, the Variables tab, Repository variables. Not inside the"
  echo "     environment: the environment's own variables cannot be read while the workflow is"
  echo "     choosing the environment. Then the secrets saved in the environment production are used."
  echo "  2. Or add each missing name as a repository secret (Settings, Secrets and variables,"
  echo "     Actions, the Secrets tab)."
fi
echo "docs/deploy.md, step 10, says which, and where each value comes from."
exit 1
