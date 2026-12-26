#!/usr/bin/env bash
set -euo pipefail

PREV_TAG=$(git rev-parse HEAD)
echo "Deploying from $PREV_TAG..."

if ! docker compose up -d --build; then
  echo "Build failed — rolling back to $PREV_TAG"
  git checkout "$PREV_TAG"
  docker compose up -d --build
  exit 1
fi

sleep 5
if ! curl -sf http://localhost/api/health > /dev/null; then
  echo "Healthcheck failed — rolling back to $PREV_TAG"
  git checkout "$PREV_TAG"
  docker compose up -d --build
  exit 1
fi

echo "Deployment healthy!"
