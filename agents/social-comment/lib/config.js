"use strict";

const fs = require("fs");
const path = require("path");

function liveEnabled(env, argv) {
  const args = argv || [];
  if (args.includes("--dry-run")) return false;
  if (args.includes("--live")) return true;
  return String(env.SOCIAL_COMMENT_ENABLED || "").trim() === "true";
}

function optionalNumber(value, name) {
  if (value == null || String(value).trim() === "") return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new Error(`${name} must be a whole number of at least 1.`);
  }
  return number;
}

function loadConfig(env, root) {
  const configPath = (env.SOCIAL_COMMENT_CONFIG || "").trim() || path.join(root, "config.json");
  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (err) {
    throw new Error(`Could not read social-comment config at ${configPath}. ${err.message}`);
  }

  if ((env.SOCIAL_COMMENT_SOURCE || "").trim()) {
    config.source = env.SOCIAL_COMMENT_SOURCE.trim();
  }
  if ((env.SOCIAL_COMMENT_ITEMS_FILE || "").trim()) {
    config.itemsFile = env.SOCIAL_COMMENT_ITEMS_FILE.trim();
  }

  const cap = optionalNumber(env.SOCIAL_COMMENT_DAILY_CAP, "SOCIAL_COMMENT_DAILY_CAP");
  if (cap != null) config.dailyPostCap = cap;
  const maxItems = optionalNumber(env.SOCIAL_COMMENT_MAX_ITEMS, "SOCIAL_COMMENT_MAX_ITEMS");
  if (maxItems != null) config.maxItems = maxItems;

  if (!Number.isInteger(config.dailyPostCap) || config.dailyPostCap < 1) {
    throw new Error("dailyPostCap must be a whole number of at least 1.");
  }
  if (!Number.isInteger(config.maxItems) || config.maxItems < 1) {
    throw new Error("maxItems must be a whole number of at least 1.");
  }
  config.maxPostLength = config.maxPostLength || 280;
  config.maxFramingLength = config.maxFramingLength || 140;
  return config;
}

module.exports = { liveEnabled, loadConfig };
