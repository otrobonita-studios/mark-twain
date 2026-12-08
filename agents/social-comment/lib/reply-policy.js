"use strict";

/**
 * Self-serve X API (pay-per-use, and the old Free/Basic/Pro tiers) rejects a
 * reply unless the author @mentioned the replier or quoted one of their posts.
 * Quote-posts are Enterprise-only as well. This module decides whether a
 * write is allowed before we spend a request that X would refuse.
 */

function accountHandle(config) {
  return String(config?.account || "@TwainMkII").replace(/^@/, "").trim();
}

function replyPolicyFromEnv(env) {
  const tier = String(env.X_API_TIER || "").trim().toLowerCase() === "enterprise"
    ? "enterprise"
    : "self-serve";
  const mode = String(env.X_REPLY_MODE || "reply").trim().toLowerCase() === "quote"
    ? "quote"
    : "reply";
  return { tier, mode, allowAny: false };
}

function replyAllowed(item, policy = {}) {
  if (item?.protected || item?.replyLimited) return false;
  const enterprise = policy.tier === "enterprise";
  if (policy.mode === "quote" && !enterprise) return false;
  if (policy.allowAny && enterprise) return true;
  if (item?.source !== "x") return false;
  if (enterprise) return true;
  return Boolean(item?.summoned);
}

function holdReason(item, policy = {}) {
  if (policy.mode === "quote" && policy.tier !== "enterprise") {
    return "Quote-posts are not available on the self-serve X API. They require Enterprise. Nothing was sent.";
  }
  if (item?.source !== "x") {
    return "This item is not an X post, so there is no post to reply to.";
  }
  return "X will not publish an unsolicited reply on a self-serve plan. The author did not mention or quote @TwainMkII. Reply by hand from the X app, or set X_API_TIER=enterprise.";
}

function replyMeta(item, policy = {}) {
  if (policy.mode === "quote" && policy.tier === "enterprise") {
    return { quoteTweetId: item.id };
  }
  return { inReplyToTweetId: item.id };
}

function conversationUsed(state, conversationId) {
  if (!conversationId) return false;
  const posts = state.posts || [];
  const reviews = state.reviews || [];
  return posts.some((post) => post.conversationId === conversationId)
    || reviews.some((review) => review.conversationId === conversationId);
}

module.exports = {
  accountHandle,
  replyPolicyFromEnv,
  replyAllowed,
  holdReason,
  replyMeta,
  conversationUsed,
};
