#!/bin/sh
# Pull the posted-log and review queue published by the scheduled workflow.
set -eu
cd "$(git rev-parse --show-toplevel)"

git fetch origin social-comment-state || true
if ! git rev-parse --verify --quiet origin/social-comment-state >/dev/null; then
  echo "social-comment: no social-comment-state branch yet."
  exit 0
fi

mkdir -p agents/social-comment/state
git ls-tree -r --name-only origin/social-comment-state -- agents/social-comment/state | while read -r file; do
  mkdir -p "$(dirname "$file")"
  git show "origin/social-comment-state:$file" > "$file"
done
echo "social-comment: restored state from social-comment-state."
