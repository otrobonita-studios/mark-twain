"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const persistScript = path.join(__dirname, "..", "scripts", "persist-state.sh");
const restoreScript = path.join(__dirname, "..", "scripts", "restore-state.sh");
const vercelMarker = path.join(__dirname, "..", "state-branch-vercel.json");

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function runScript(script, cwd, env) {
  return execFileSync("sh", [script], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function initRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "twain-persist-"));
  const remote = path.join(root, "remote.git");
  const repo = path.join(root, "repo");
  fs.mkdirSync(remote);
  fs.mkdirSync(repo);
  git(["init", "--bare", "-b", "main"], remote);
  git(["init", "-b", "main"], repo);
  git(["config", "user.email", "test@example.com"], repo);
  git(["config", "user.name", "Test"], repo);
  git(["remote", "add", "origin", remote], repo);

  write(path.join(repo, ".gitattributes"), "*.mp3 filter=lfs diff=lfs merge=lfs -text\n");
  write(path.join(repo, "public", "sounds", "clip.mp3"), "not-a-pointer-audio-bytes");
  write(path.join(repo, "agents", "social-comment", "state", ".gitkeep"), "");
  write(
    path.join(repo, "agents", "social-comment", "state-branch-vercel.json"),
    fs.readFileSync(vercelMarker, "utf8"),
  );
  write(path.join(repo, "README"), "main\n");
  git(["add", "-A"], repo);
  git(["commit", "-m", "seed main"], repo);
  git(["push", "-u", "origin", "main"], repo);

  git(["checkout", "--orphan", "social-comment-state"], repo);
  git(["rm", "-rf", "--cached", "."], repo);
  for (const entry of fs.readdirSync(repo)) {
    if (entry !== ".git") fs.rmSync(path.join(repo, entry), { recursive: true, force: true });
  }
  write(
    path.join(repo, "agents", "social-comment", "state", "agent-state.json"),
    `${JSON.stringify({ version: 1, posts: [], reviews: [] }, null, 2)}\n`,
  );
  write(path.join(repo, "agents", "social-comment", "state", ".gitkeep"), "");
  write(path.join(repo, "vercel.json"), fs.readFileSync(vercelMarker, "utf8"));
  git(["add", "-f", "agents/social-comment/state", "vercel.json"], repo);
  git(["commit", "-m", "seed state"], repo);
  git(["push", "-u", "origin", "social-comment-state"], repo);
  git(["checkout", "-f", "main"], repo);

  return { root, remote, repo };
}

test("persist is a no-op unless CI asks for it", () => {
  const { repo } = initRepo();
  write(
    path.join(repo, "agents", "social-comment", "state", "agent-state.json"),
    `${JSON.stringify({ version: 1, posts: [{ id: 1 }], reviews: [] }, null, 2)}\n`,
  );
  const output = runScript(persistScript, repo, { SOCIAL_COMMENT_PERSIST_STATE: "" });
  assert.match(output, /state persist is for CI/);
  const published = git(["show", "origin/social-comment-state:agents/social-comment/state/agent-state.json"], repo);
  assert.equal(JSON.parse(published).posts.length, 0);
});

test("persist publishes state from a dirty checkout without switching branches", () => {
  const { repo } = initRepo();
  const nextState = {
    version: 1,
    posts: [{ storyId: "still-human-2026-12-24", quoteId: "330", tweetId: "2136045798299418675" }],
    reviews: [],
  };
  write(
    path.join(repo, "agents", "social-comment", "state", "agent-state.json"),
    `${JSON.stringify(nextState, null, 2)}\n`,
  );
  write(path.join(repo, "public", "sounds", "clip.mp3"), "locally-modified-audio-bytes");

  const before = git(["rev-parse", "--abbrev-ref", "HEAD"], repo);
  runScript(persistScript, repo, { SOCIAL_COMMENT_PERSIST_STATE: "true" });
  assert.equal(git(["rev-parse", "--abbrev-ref", "HEAD"], repo), before);
  assert.equal(fs.readFileSync(path.join(repo, "public", "sounds", "clip.mp3"), "utf8"), "locally-modified-audio-bytes");

  git(["fetch", "origin", "social-comment-state"], repo);
  const published = JSON.parse(
    git(["show", "origin/social-comment-state:agents/social-comment/state/agent-state.json"], repo),
  );
  assert.equal(published.posts[0].tweetId, "2136045798299418675");
  const vercel = JSON.parse(git(["show", "origin/social-comment-state:vercel.json"], repo));
  assert.deepEqual(vercel.git.deploymentEnabled, { "social-comment-state": false });
  assert.equal(git(["ls-tree", "--name-only", "origin/social-comment-state"], repo), "agents\nvercel.json");
});

test("persist leaves the remote branch alone when the posted-log is unchanged", () => {
  const { repo } = initRepo();
  write(
    path.join(repo, "agents", "social-comment", "state", "agent-state.json"),
    `${JSON.stringify({ version: 1, posts: [], reviews: [] }, null, 2)}\n`,
  );
  const before = git(["rev-parse", "origin/social-comment-state"], repo);
  const output = runScript(persistScript, repo, { SOCIAL_COMMENT_PERSIST_STATE: "true" });
  assert.match(output, /state unchanged/);
  git(["fetch", "origin", "social-comment-state"], repo);
  assert.equal(git(["rev-parse", "origin/social-comment-state"], repo), before);
});

test("restore copies the posted-log without checking out the state branch", () => {
  const { repo } = initRepo();
  const output = runScript(restoreScript, repo, {});
  assert.match(output, /restored state/);
  assert.equal(git(["rev-parse", "--abbrev-ref", "HEAD"], repo), "main");
  const restored = JSON.parse(
    fs.readFileSync(path.join(repo, "agents", "social-comment", "state", "agent-state.json"), "utf8"),
  );
  assert.equal(restored.version, 1);
  assert.deepEqual(restored.posts, []);
});
