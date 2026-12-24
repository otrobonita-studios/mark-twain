#!/bin/sh
# Publish agents/social-comment/state to the social-comment-state branch.
# Refuses to rewrite a checkout unless CI sets SOCIAL_COMMENT_PERSIST_STATE=true.
#
# Stay on the job checkout. A linked worktree takes the state commit, so a
# dirty working tree cannot block the publish. After .gitattributes started
# matching *.mp3, *.wav and *.m4a, Actions checkouts with lfs:false can leave
# those blobs looking locally modified; git checkout then refuses to switch
# to social-comment-state, which does not carry the audio files.
set -eu

if [ "${SOCIAL_COMMENT_PERSIST_STATE:-}" != "true" ]; then
  echo "social-comment: state persist is for CI. Set SOCIAL_COMMENT_PERSIST_STATE=true to publish the social-comment-state branch."
  exit 0
fi

repo="$(git rev-parse --show-toplevel)"
cd "$repo"
STATE_DIR="agents/social-comment/state"
if [ ! -f "$STATE_DIR/agent-state.json" ]; then
  echo "social-comment: no agent-state.json to persist."
  exit 0
fi

git fetch origin social-comment-state || true

wt="$(mktemp -d "${TMPDIR:-/tmp}/twain-persist-XXXXXX")"
rmdir "$wt"

cleanup() {
  git -C "$repo" worktree remove --force "$wt" >/dev/null 2>&1 || true
  rm -rf "$wt"
}
trap cleanup EXIT

if git rev-parse --verify --quiet origin/social-comment-state >/dev/null; then
  git worktree add --detach "$wt" origin/social-comment-state
elif git show-ref --verify --quiet refs/heads/social-comment-state; then
  git worktree add --detach "$wt" social-comment-state
else
  git worktree add --orphan -b social-comment-state "$wt"
fi

mkdir -p "$wt/$STATE_DIR"
cp -a "$STATE_DIR"/. "$wt/$STATE_DIR/"
if [ -f agents/social-comment/state-branch-vercel.json ]; then
  cp agents/social-comment/state-branch-vercel.json "$wt/vercel.json"
fi

git -C "$wt" config user.email "social-comment@otrobonita.com"
git -C "$wt" config user.name "Twain social comment"
git -C "$wt" add -f "$STATE_DIR"
if [ -f "$wt/vercel.json" ]; then
  git -C "$wt" add vercel.json
fi

if git -C "$wt" diff --cached --quiet; then
  echo "social-comment: state unchanged."
  exit 0
fi

git -C "$wt" commit -m "Record social-comment decisions"
git -C "$wt" push origin HEAD:social-comment-state
