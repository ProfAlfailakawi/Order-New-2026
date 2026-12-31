/**
 * Programs that open links on their own (link previews, search and AI crawlers). On 2026-12-27 one of
 * them opened 40 old payment-return links in 13 minutes. Only names those programs give themselves are
 * listed: a customer inside Instagram, Facebook or WhatsApp has a normal browser name and never matches.
 */
const CRAWLER = new RegExp(
  [
    "meta-(?:externalagent|externalfetcher|externalads|webindexer)", "facebookexternalhit", "facebookcatalog", "facebot",
    "googlebot", "google-(?:inspectiontool|extended|read-aloud)", "googleother", "adsbot-google", "mediapartners-google", "storebot-google",
    "bingbot", "bingpreview", "applebot", "duckduckbot", "yandex(?:bot|images)", "baiduspider", "bytespider", "petalbot", "amazonbot",
    "twitterbot", "telegrambot", "slackbot", "slack-imgproxy", "discordbot", "linkedinbot", "pinterestbot", "snap url preview", "skypeuripreview",
    "gptbot", "oai-searchbot", "chatgpt-user", "claudebot", "claude-(?:user|searchbot|web)", "anthropic-ai", "perplexitybot", "ccbot", "cohere-ai",
    "ahrefsbot", "semrushbot", "mj12bot", "dotbot",
  ].join("|"),
  "i",
);

export function isCrawlerUserAgent(userAgent: unknown): boolean {
  const ua = String(userAgent || "");
  // WhatsApp's own preview fetcher is the whole name ("WhatsApp/2.24"), not a browser that mentions it.
  return CRAWLER.test(ua) || /^whatsapp\//i.test(ua);
}
