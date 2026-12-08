#!/bin/sh
# Publish agents/social-comment/state to the social-comment-state branch.
# Refuses to rewrite a checkout unless CI sets SOCIAL_COMMENT_PERSIST_STATE=true.
set -eu

if [ "${SOCIAL_COMMENT_PERSIST_STATE:-}" != "true" ]; then
  echo "social-comment: state persist is for CI. Set SOCIAL_COMMENT_PERSIST_STATE=true to publish the social-comment-state branch."
  exit 0
fi

cd "$(git rev-parse --show-toplevel)"
STATE_DIR="agents/social-comment/state"
if [ ! -f "$STATE_DIR/agent-state.json" ]; then
  echo "social-comment: no agent-state.json to persist."
  exit 0
fi

tmp="$(mktemp -d)"
cp -a "$STATE_DIR"/. "$tmp/"
rm -rf "$STATE_DIR"
marker="$(mktemp)"
if [ -f agents/social-comment/state-branch-vercel.json ]; then
  cp agents/social-comment/state-branch-vercel.json "$marker"
fi

git config user.email "social-comment@otrobonita.com"
git config user.name "Twain social comment"
git fetch origin social-comment-state || true

if git rev-parse --verify --quiet origin/social-comment-state >/dev/null; then
  git checkout -B social-comment-state origin/social-comment-state
else
  git checkout --orphan social-comment-state
  git rm -rf --cached . >/dev/null 2>&1 || true
fi

mkdir -p "$STATE_DIR"
cp -a "$tmp"/. "$STATE_DIR/"
git add -f "$STATE_DIR"
if [ -s "$marker" ]; then
  cp "$marker" vercel.json
  git add vercel.json
fi

if git diff --cached --quiet; then
  echo "social-comment: state unchanged."
  exit 0
fi

git commit -m "Record social-comment decisions"
git push origin social-comment-state
