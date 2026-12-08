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
  const autoReply = String(env.SOCIAL_COMMENT_AUTO_REPLY || "").trim().toLowerCase() !== "false";
  return { tier, mode, allowAny: false, autoReply };
}

function replyAllowed(item, policy = {}) {
  if (policy.standalone) return true;
  if (item?.protected || item?.replyLimited) return false;
  const enterprise = policy.tier === "enterprise";
  if (policy.mode === "quote" && !enterprise) return false;
  if (policy.allowAny && enterprise) return true;
  if (item?.source !== "x") return false;
  if (policy.autoReply === false) return false;
  if (enterprise) return true;
  return Boolean(item?.summoned);
}

function intentReplyUrl(tweetId, text) {
  return `https://x.com/intent/tweet?in_reply_to=${encodeURIComponent(String(tweetId))}&text=${encodeURIComponent(text)}`;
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
  if (policy.standalone) return {};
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
  intentReplyUrl,
  conversationUsed,
};
