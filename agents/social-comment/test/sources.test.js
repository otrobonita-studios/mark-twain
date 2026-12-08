"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { parseFeed, fetchItems } = require("../lib/sources");

test("RSS and Atom items become stories with stable ids", () => {
  const rss = `<?xml version="1.0"?>
<rss version="2.0"><channel>
<item>
  <title><![CDATA[Markets &amp; rumours]]></title>
  <link>https://example.com/markets</link>
  <guid>https://example.com/markets</guid>
  <pubDate>Mon, 08 Dec 2026 12:00:00 GMT</pubDate>
  <description><![CDATA[<p>A confident forecast.</p>]]></description>
</item>
</channel></rss>`;
  const parsed = parseFeed(rss);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, "Markets & rumours");
  assert.equal(parsed[0].summary, "A confident forecast.");
  assert.equal(parsed[0].url, "https://example.com/markets");
  assert.equal(parseFeed(rss)[0].id, parsed[0].id);

  const atom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<entry>
  <title>A school board meets</title>
  <link href="https://example.com/schools" />
  <id>tag:example,2026:schools</id>
  <updated>2026-12-08T11:00:00Z</updated>
  <summary>They voted.</summary>
</entry>
</feed>`;
  const atomItems = parseFeed(atom);
  assert.equal(atomItems[0].title, "A school board meets");
  assert.equal(atomItems[0].url, "https://example.com/schools");
});

test("the file source is a drop-in replacement and an unknown source is refused", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twain-items-"));
  const file = path.join(dir, "items.json");
  fs.writeFileSync(file, JSON.stringify([
    { title: "Newer", url: "https://example.com/new", summary: "Later.", publishedAt: "2026-12-08T12:00:00Z" },
    { title: "Older", url: "https://example.com/old", summary: "Earlier.", publishedAt: "2026-12-01T12:00:00Z" },
  ]));
  const items = await fetchItems(
    { source: "file", itemsFile: file, maxItems: 1 },
    { env: {} },
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Newer");

  await assert.rejects(
    () => fetchItems({ source: "carrier-pigeon", maxItems: 1 }, { env: {} }),
    /Unknown news source/,
  );
});
