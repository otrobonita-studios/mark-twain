"use strict";

const fs = require("fs");
const crypto = require("crypto");
const { fetchXItems } = require("./x-read");

const USER_AGENT = "TwainMkII-social-comment/1.0 (+https://mark.otrobonita.com)";

function storyId(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 16);
}

function decodeXml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .trim();
}

function stripTags(value) {
  return decodeXml(value).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function tagText(block, tag) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? decodeXml(match[1]) : "";
}

function parseFeed(xml) {
  const items = [];
  const rssParts = String(xml || "").split(/<item[\s>]/i).slice(1);
  for (const part of rssParts) {
    const block = part.split(/<\/item>/i)[0];
    const title = stripTags(tagText(block, "title"));
    const link = stripTags(tagText(block, "link"));
    const guid = stripTags(tagText(block, "guid")) || link || title;
    const summary = stripTags(tagText(block, "description"));
    const publishedAt = stripTags(tagText(block, "pubDate"));
    if (!title) continue;
    items.push({
      id: storyId(guid),
      title,
      url: link,
      summary,
      publishedAt,
    });
  }
  if (items.length) return items;

  const atomParts = String(xml || "").split(/<entry[\s>]/i).slice(1);
  for (const part of atomParts) {
    const block = part.split(/<\/entry>/i)[0];
    const title = stripTags(tagText(block, "title"));
    const href = block.match(/<link[^>]*href=["']([^"']+)["']/i);
    const link = href ? decodeXml(href[1]) : stripTags(tagText(block, "link"));
    const guid = stripTags(tagText(block, "id")) || link || title;
    const summary = stripTags(tagText(block, "summary") || tagText(block, "content"));
    const publishedAt = stripTags(tagText(block, "updated") || tagText(block, "published"));
    if (!title) continue;
    items.push({
      id: storyId(guid),
      title,
      url: link,
      summary,
      publishedAt,
    });
  }
  return items;
}

function sortAndLimit(items, maxItems) {
  const seen = new Set();
  const unique = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    unique.push(item);
  }
  unique.sort((a, b) => {
    const left = Date.parse(a.publishedAt || "") || 0;
    const right = Date.parse(b.publishedAt || "") || 0;
    return right - left;
  });
  return unique.slice(0, maxItems);
}

function normalizeItem(raw, index) {
  const title = String(raw.title || "").trim();
  if (!title) {
    throw new Error(`News item ${index + 1} is missing a title.`);
  }
  const url = String(raw.url || raw.link || "").trim();
  const summary = String(raw.summary || raw.description || raw.text || "").trim();
  const publishedAt = String(raw.publishedAt || raw.pubDate || "").trim();
  const id = String(raw.id || "").trim() || storyId(url || title);
  return { id, title, url, summary, publishedAt };
}

async function fetchRss(config, { fetchImpl }) {
  const feeds = config.feeds || [];
  if (!feeds.length) throw new Error("RSS source has no feeds in config.json.");
  const items = [];
  const errors = [];
  for (const feed of feeds) {
    try {
      const res = await fetchImpl(feed.url, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      const parsed = parseFeed(xml);
      if (!parsed.length) throw new Error("feed contained no items");
      items.push(...parsed.map((item) => ({ ...item, feed: feed.name || feed.url })));
    } catch (err) {
      errors.push(`${feed.name || feed.url}: ${err.message}`);
    }
  }
  if (!items.length) {
    throw new Error(`All news feeds failed. ${errors.join("; ")}`);
  }
  if (errors.length) {
    console.error(`social-comment: some feeds failed: ${errors.join("; ")}`);
  }
  return sortAndLimit(items, config.maxItems);
}

async function fetchNewsApi(config, { fetchImpl, env }) {
  const key = String(env.NEWS_API_KEY || "").trim();
  if (!key) {
    throw new Error("NEWS_API_KEY is not set. Refusing to call NewsAPI. Use the rss source or set the key.");
  }
  const endpoint = config.newsapi?.endpoint || "https://newsapi.org/v2/top-headlines";
  const url = new URL(endpoint);
  url.searchParams.set("country", config.newsapi?.country || "us");
  url.searchParams.set("pageSize", String(config.maxItems));
  const res = await fetchImpl(url, {
    headers: { "X-Api-Key": key, "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`NewsAPI HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const articles = Array.isArray(data.articles) ? data.articles : [];
  return sortAndLimit(articles.map((article, index) => normalizeItem({
    title: article.title,
    url: article.url,
    summary: article.description || article.content || "",
    publishedAt: article.publishedAt,
  }, index)), config.maxItems);
}

function fetchFile(config) {
  const file = config.itemsFile;
  if (!file) {
    throw new Error("File source requires itemsFile in config.json or SOCIAL_COMMENT_ITEMS_FILE.");
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`Could not read news items file ${file}. ${err.message}`);
  }
  const rows = Array.isArray(data) ? data : data.items;
  if (!Array.isArray(rows)) {
    throw new Error(`News items file ${file} must be an array or { "items": [] }.`);
  }
  return sortAndLimit(rows.map(normalizeItem), config.maxItems);
}

async function fetchX(config, deps) {
  return fetchXItems(config, deps);
}

const SOURCES = {
  x: fetchX,
  rss: fetchRss,
  newsapi: fetchNewsApi,
  file: fetchFile,
};

async function fetchItems(config, deps) {
  const source = SOURCES[config.source];
  if (!source) {
    throw new Error(`Unknown news source "${config.source}". Known sources: ${Object.keys(SOURCES).join(", ")}.`);
  }
  const fetchImpl = deps.fetchImpl || globalThis.fetch;
  return source(config, { ...deps, fetchImpl });
}

module.exports = {
  parseFeed,
  fetchItems,
  storyId,
  SOURCES,
};
