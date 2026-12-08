"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

/**
 * Push the state file onto social-comment-state without switching the
 * working checkout. Used immediately after a refresh-token rotation so a
 * later crash cannot lose the only copy of the new token.
 */
function publishStateFile(repoRoot) {
  if (process.env.SOCIAL_COMMENT_PERSIST_STATE !== "true") {
    return { published: false, reason: "not CI" };
  }
  let hasBranch = true;
  try {
    git(["fetch", "origin", "social-comment-state"], repoRoot);
    git(["rev-parse", "--verify", "--quiet", "origin/social-comment-state"], repoRoot);
  } catch {
    hasBranch = false;
  }
  if (!hasBranch) {
    return { published: false, reason: "state branch will be created at the end of the job" };
  }

  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "twain-x-state-"));
  git(["worktree", "add", "--detach", wt, "origin/social-comment-state"], repoRoot);
  try {
    const rel = "agents/social-comment/state/agent-state.json";
    const dest = path.join(wt, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, rel), dest);
    const marker = path.join(repoRoot, "agents/social-comment/state-branch-vercel.json");
    const toAdd = [rel];
    if (fs.existsSync(marker)) {
      fs.copyFileSync(marker, path.join(wt, "vercel.json"));
      toAdd.push("vercel.json");
    }
    git(["add", "-f", ...toAdd], wt);
    const staged = git(["diff", "--cached", "--name-only"], wt).trim();
    if (!staged) return { published: false, reason: "unchanged" };
    git(["config", "user.email", "social-comment@otrobonita.com"], wt);
    git(["config", "user.name", "Twain social comment"], wt);
    git(["commit", "-m", "Store rotated X token"], wt);
    git(["push", "origin", "HEAD:social-comment-state"], wt);
    return { published: true };
  } finally {
    try {
      git(["worktree", "remove", "--force", wt], repoRoot);
    } catch {
      /* the job's later persist step still has the file on disk */
    }
  }
}

module.exports = { publishStateFile };
