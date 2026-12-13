import { NextRequest, NextResponse } from "next/server";
import { db, isDatabaseConfigured, sql } from "@workspace/db";
import { portfolioTable } from "@workspace/db/schema";
import { cache } from "@/lib/cache";
import { fetchStockNews } from "@/lib/yahoo-finance";
import { getCurrentUserId } from "@/lib/current-user";
import { ensureDefaultPortfolio } from "@/lib/portfolio-default";
import { fetchNseApi, nseDate } from "@/lib/nse";

const NEWS_SYMBOL_LIMIT = 40;
const NEWS_CONCURRENCY = 4;
const NEWS_CACHE_TTL_MS = 5 * 60 * 1000;

interface NseAnnouncement {
  symbol?: string;
  subject?: string;
  desc?: string;
  attchmntText?: string;
  voiceSummary?: string;
  exchdisstime?: string;
  sort_date?: string;
  an_dt?: string;
  attchmntFile?: string;
  seq_id?: string;
}

interface BseAnnouncement {
  NEWSID?: string;
  SCRIP_CD?: number;
  NEWSSUB?: string;
  DT_TM?: string;
  HEADLINE?: string;
  CATEGORYNAME?: string;
  ATTACHMENTNAME?: string;
  SLONGNAME?: string;
}

interface BseSearchResult {
  code: string;
  companyName: string;
  ticker: string;
}

interface PortfolioNewsHolding {
  symbol: string;
  name: string;
  exchange: string;
}

interface PortfolioNewsFeedItem {
  uuid: string;
  title: string;
  publisher: string;
  link?: string;
  providerPublishTime: number;
  portfolioSymbol: string;
  sourceType: "news" | "filing" | "mcx-news";
  summary?: string;
}

interface GoogleNewsRssItem {
  uuid: string;
  title: string;
  link: string;
  publisher: string;
  publishedAt: number;
  summary?: string;
}

function normalizeHoldingSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
}

function normalizeCompanyName(value: string): string {
  return value
    .toUpperCase()
    .replace(/&/g, " AND ")
    .replace(/\b(LTD|LIMITED|CORPORATION|CORP|INCORPORATED|INC)\b/g, " ")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function isBseHolding(holding: PortfolioNewsHolding): boolean {
  return (
    holding.exchange.trim().toUpperCase().startsWith("BSE") ||
    /\.BO$/i.test(holding.symbol.trim())
  );
}

function isMcxHolding(holding: PortfolioNewsHolding): boolean {
  return holding.exchange.trim().toUpperCase().startsWith("MCX");
}

function parseAnnouncementTime(item: NseAnnouncement): number {
  const sortDate = item.sort_date?.replace(" ", "T");
  const timestamp = sortDate
    ? Date.parse(`${sortDate}+05:30`)
    : Date.parse(
        (item.exchdisstime ?? item.an_dt ?? "").replace(
          /^(\d{2})-([A-Za-z]{3})-(\d{4})\s+(.+)$/,
          "$1 $2 $3 $4 GMT+0530",
        ),
      );
  return Number.isFinite(timestamp) ? Math.floor(timestamp / 1000) : 0;
}

function parseBseAnnouncementTime(value: string | undefined): number {
  if (!value) return 0;
  const timestamp = Date.parse(`${value.replace(" ", "T")}+05:30`);
  return Number.isFinite(timestamp) ? Math.floor(timestamp / 1000) : 0;
}

function compactText(value: string | undefined, maxLength: number): string | undefined {
  const text = value?.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return text.length > maxLength
    ? `${text.slice(0, maxLength - 1).trimEnd()}…`
    : text;
}

async function fetchBseApi<T>(url: URL): Promise<T> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0",
      Accept: "application/json, text/plain, */*",
      Origin: "https://www.bseindia.com",
      Referer: "https://www.bseindia.com/",
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`BSE API request failed with HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

function parseBseSearchResults(markup: string): BseSearchResult[] {
  const results: BseSearchResult[] = [];
  const optionPattern =
    /ng-click=["']liclick\('(\d+)','([^']+)'\)["'][^>]*>([\s\S]*?)<\/li>/gi;
  for (const match of markup.matchAll(optionPattern)) {
    const [, code, companyName, optionMarkup] = match;
    if (!code || !companyName || !optionMarkup) continue;
    const span = /<span[^>]*>([\s\S]*?)<\/span>/i.exec(optionMarkup)?.[1] ?? "";
    const ticker = span
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")[0];
    if (ticker) results.push({ code, companyName, ticker });
  }
  return results;
}

async function resolveBseScripCode(
  holding: PortfolioNewsHolding,
): Promise<string | null> {
  const ticker = normalizeHoldingSymbol(holding.symbol);
  if (/^\d{5,6}$/.test(ticker)) return ticker;

  const cacheKey = `portfolio:news:bse-scrip:${ticker}:${normalizeCompanyName(holding.name)}`;
  return cache.getOrSet(
    cacheKey,
    async () => {
      const companyName = normalizeCompanyName(holding.name);
      const queries = [
        ...new Set([ticker, holding.name, holding.name.split(/\s+/)[0] ?? ""]),
      ].filter(Boolean);
      for (const query of queries) {
        const url = new URL(
          "https://api.bseindia.com/BseIndiaAPI/api/PeerSmartSearch/w",
        );
        url.searchParams.set("Type", "SS");
        url.searchParams.set("flag", "Equity");
        url.searchParams.set("text", query);
        const response = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0",
            Accept: "application/json, text/plain, */*",
            Origin: "https://www.bseindia.com",
            Referer: "https://www.bseindia.com/",
          },
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) {
          throw new Error(`BSE scrip search failed with HTTP ${response.status}`);
        }
        const body = await response.text();
        const markup = body.trimStart().startsWith('"')
          ? (JSON.parse(body) as unknown)
          : body;
        if (typeof markup !== "string") {
          throw new Error("BSE returned an invalid scrip-search response");
        }

        const match = parseBseSearchResults(markup).find(
          (result) =>
            normalizeHoldingSymbol(result.ticker) === ticker ||
            normalizeCompanyName(result.companyName) === companyName,
        );
        if (match) return match.code;
      }
      return null;
    },
    24 * 60 * 60 * 1000,
  );
}

function bseDate(daysAgo: number): string {
  return nseDate(daysAgo).split("-").reverse().join("");
}

async function fetchBseAnnouncements(
  scripCode: string,
): Promise<BseAnnouncement[]> {
  const fromDate = bseDate(7);
  const toDate = bseDate(0);
  return cache.getOrSet(
    `portfolio:news:bse-filings:${scripCode}:${fromDate}:${toDate}`,
    async () => {
      const url = new URL(
        "https://api.bseindia.com/BseIndiaAPI/api/AnnSubCategoryGetData/w",
      );
      url.searchParams.set("strCat", "-1");
      url.searchParams.set("strPrevDate", fromDate);
      url.searchParams.set("strScrip", scripCode);
      url.searchParams.set("strSearch", "P");
      url.searchParams.set("strToDate", toDate);
      url.searchParams.set("strType", "C");
      const response = await fetchBseApi<{
        Table?: BseAnnouncement[];
      }>(url);
      if (!Array.isArray(response.Table)) {
        throw new Error("BSE returned an invalid announcement response");
      }
      return response.Table;
    },
    NEWS_CACHE_TTL_MS,
  );
}

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) =>
      String.fromCodePoint(parseInt(code, 16)),
    )
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(parseInt(code, 10)),
    )
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function fetchGoogleNewsRss(
  query: string,
): Promise<GoogleNewsRssItem[]> {
  const url = new URL("https://news.google.com/rss/search");
  url.searchParams.set("q", query);
  url.searchParams.set("hl", "en-IN");
  url.searchParams.set("gl", "IN");
  url.searchParams.set("ceid", "IN:en");
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Google News RSS request failed with HTTP ${response.status}`);
  }
  const xml = await response.text();
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)]
    .flatMap(([, item]): GoogleNewsRssItem[] => {
      const readTag = (tag: string) => {
        const content = new RegExp(
          `<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`,
          "i",
        ).exec(item)?.[1];
        return content ? decodeXml(content.trim()) : "";
      };
      const title = readTag("title");
      const link = readTag("link");
      const description = readTag("description").replace(/<[^>]*>/g, " ");
      const published = Date.parse(readTag("pubDate"));
      const source = readTag("source");
      if (!title || !link || !Number.isFinite(published)) return [];
      return [{
        uuid: readTag("guid") || link,
        title,
        link,
        publisher: source,
        publishedAt: Math.floor(published / 1000),
        summary: compactText(description, 500),
      }];
    });
}

async function fetchMcxCirculars(): Promise<PortfolioNewsFeedItem[]> {
  const fromDate = nseDate(7).split("-").reverse().join("-");
  const circulars = await fetchGoogleNewsRss(
    `site:mcxindia.com circular after:${fromDate}`,
  );
  return circulars.flatMap((circular): PortfolioNewsFeedItem[] => {
    if (
      !/circular|notice/i.test(circular.title) ||
      !/mcxindia\.com/i.test(circular.publisher)
    ) {
      return [];
    }
    return [{
        uuid: `mcx-circular:${circular.uuid}`,
        title: compactText(circular.title, 300) ?? circular.title,
        publisher: "MCX circular",
        link: circular.link,
        providerPublishTime: circular.publishedAt,
        portfolioSymbol: "MCX",
        sourceType: "filing",
        summary: circular.summary,
      }];
    });
}

async function fetchMcxCommodityNews(
  holding: PortfolioNewsHolding,
): Promise<PortfolioNewsFeedItem[]> {
  const fromDate = nseDate(7).split("-").reverse().join("-");
  const articles = await fetchGoogleNewsRss(
    `${holding.name} MCX commodity after:${fromDate}`,
  );
  return articles.map((article) => ({
    uuid: `mcx-news:google:${article.uuid}:${holding.symbol}`,
    title: compactText(article.title, 300) ?? article.title,
    publisher: article.publisher
      ? `${article.publisher} · MCX-related`
      : "MCX-related commodity news",
    link: article.link,
    providerPublishTime: article.publishedAt,
    portfolioSymbol: holding.symbol,
    sourceType: "mcx-news",
    summary: article.summary,
  }));
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  work: (item: T) => Promise<R[]>,
): Promise<R[]> {
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      const results: R[] = [];
      while (nextIndex < items.length) {
        results.push(...await work(items[nextIndex++]!));
      }
      return results;
    },
  );
  return (await Promise.all(workers)).flat();
}

function safeNseAttachmentUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      (url.hostname === "nseindia.com" || url.hostname.endsWith(".nseindia.com"))
    ) {
      return url.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  const ownerId = await getCurrentUserId();
  if (ownerId == null) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const rawPortfolioId = req.nextUrl.searchParams.get("portfolioId");
  const portfolioId = rawPortfolioId == null
    ? await ensureDefaultPortfolio(ownerId)
    : Number(rawPortfolioId);
  if (rawPortfolioId != null && (!/^[1-9]\d*$/.test(rawPortfolioId) || !Number.isSafeInteger(portfolioId))) {
    return NextResponse.json({ error: "Invalid portfolioId" }, { status: 400 });
  }

  try {
    const holdings = await db
      .select({
        symbol: portfolioTable.symbol,
        name: portfolioTable.name,
        exchange: portfolioTable.exchange,
      })
      .from(portfolioTable)
      .where(sql`${portfolioTable.portfolioId} = ${portfolioId} AND ${portfolioTable.ownerId} = ${ownerId}`);
    const stockHoldings: PortfolioNewsHolding[] = holdings
      .filter(({ exchange }) => exchange !== "MF")
      .map(({ symbol, name, exchange }) => ({ symbol, name, exchange }));
    const symbols = [
      ...new Set(
        stockHoldings.map(({ symbol }) => symbol),
      ),
    ].sort();
    const requestedSymbols = symbols.slice(0, NEWS_SYMBOL_LIMIT);
    const omittedSymbols = symbols.slice(NEWS_SYMBOL_LIMIT);
    let nextIndex = 0;
    const results = new Map<string, Awaited<ReturnType<typeof fetchStockNews>>>();
    const unavailableSymbols: string[] = [];
    const unavailableSources: string[] = [];
    const requestedHoldingSet = new Set(requestedSymbols);
    const bseHoldings = stockHoldings.filter(
      (holding) =>
        requestedHoldingSet.has(holding.symbol) && isBseHolding(holding),
    );
    const mcxHoldings = stockHoldings.filter(
      (holding) =>
        requestedHoldingSet.has(holding.symbol) && isMcxHolding(holding),
    );

    const newsTask = Promise.all(
      Array.from({ length: Math.min(NEWS_CONCURRENCY, requestedSymbols.length) }, async () => {
        while (nextIndex < requestedSymbols.length) {
          const symbol = requestedSymbols[nextIndex++];
          try {
            const news = await cache.getOrSet(
              `stock:news:${symbol}`,
              () => fetchStockNews(symbol, 10),
              NEWS_CACHE_TTL_MS,
            );
            results.set(symbol, news);
          } catch (error) {
            console.error(`Portfolio news fetch failed for ${symbol}`, error);
            unavailableSymbols.push(symbol);
          }
        }
      }),
    );

    const nseFilingsTask = requestedSymbols.length > 0
      ? cache.getOrSet(
          `portfolio:news:nse-filings:${nseDate(7)}:${nseDate()}`,
          async () => {
            const announcements = await fetchNseApi<NseAnnouncement[]>(
              `corporate-announcements?index=equities&from_date=${encodeURIComponent(nseDate(7))}&to_date=${encodeURIComponent(nseDate())}`,
            );
            if (!Array.isArray(announcements)) {
              throw new Error("NSE returned an invalid corporate-announcements response");
            }
            return announcements;
          },
          NEWS_CACHE_TTL_MS,
        ).catch((error: unknown) => {
          console.error("Portfolio NSE filings could not be loaded", error);
          unavailableSources.push("NSE corporate filings");
          return [];
        })
      : Promise.resolve([]);

    const bseFilingsTask = runWithConcurrency(
      bseHoldings,
      NEWS_CONCURRENCY,
      async (holding) => {
        try {
          const scripCode = await resolveBseScripCode(holding);
          if (!scripCode) return [];
          const announcements = await fetchBseAnnouncements(scripCode);
          return announcements.flatMap((announcement): PortfolioNewsFeedItem[] => {
            const providerPublishTime = parseBseAnnouncementTime(
              announcement.DT_TM,
            );
            const title = compactText(
              announcement.HEADLINE || announcement.NEWSSUB,
              300,
            );
            if (!title || providerPublishTime <= 0) return [];
            const attachmentName = announcement.ATTACHMENTNAME?.trim();
            const attachmentUrl =
              attachmentName && !attachmentName.includes("..")
                ? `https://www.bseindia.com/xml-data/corpfiling/AttachLive/${encodeURIComponent(attachmentName)}`
                : undefined;
            return [{
              uuid: `bse:${announcement.NEWSID ?? `${scripCode}:${providerPublishTime}:${title}`}`,
              title,
              publisher: `BSE filing${announcement.CATEGORYNAME ? ` · ${announcement.CATEGORYNAME}` : ""}`,
              ...(attachmentUrl ? { link: attachmentUrl } : {}),
              providerPublishTime,
              portfolioSymbol: holding.symbol,
              sourceType: "filing",
              summary: compactText(
                announcement.NEWSSUB !== announcement.HEADLINE
                  ? announcement.NEWSSUB
                  : undefined,
                500,
              ),
            }];
          });
        } catch (error) {
          console.error(
            `Portfolio BSE filings could not be loaded for ${holding.symbol}`,
            error,
          );
          if (!unavailableSources.includes("BSE announcements")) {
            unavailableSources.push("BSE announcements");
          }
          return [];
        }
      },
    );

    const mcxNewsTask = runWithConcurrency(
      mcxHoldings,
      NEWS_CONCURRENCY,
      async (holding) => {
        try {
          const news = await cache.getOrSet(
            `portfolio:news:mcx:${holding.symbol}`,
            () => fetchMcxCommodityNews(holding),
            NEWS_CACHE_TTL_MS,
          );
          return news;
        } catch (error) {
          console.error(
            `MCX-related news could not be loaded for ${holding.symbol}`,
            error,
          );
          if (!unavailableSources.includes("MCX commodity news")) {
            unavailableSources.push("MCX commodity news");
          }
          return [];
        }
      },
    );

    const mcxCircularsTask = mcxHoldings.length > 0
      ? cache.getOrSet(
          `portfolio:news:mcx-circulars:${nseDate(7)}`,
          fetchMcxCirculars,
          NEWS_CACHE_TTL_MS,
        ).catch((error: unknown) => {
          console.error("MCX circulars could not be loaded", error);
          if (!unavailableSources.includes("MCX circulars")) {
            unavailableSources.push("MCX circulars");
          }
          return [];
        })
      : Promise.resolve([]);

    const [, nseFilings, bseFilings, mcxNews, mcxCirculars] =
      await Promise.all([
        newsTask,
        nseFilingsTask,
        bseFilingsTask,
        mcxNewsTask,
        mcxCircularsTask,
      ]);

    const seen = new Set<string>();
    const newsItems = [...results.entries()]
      .flatMap(([symbol, news]) =>
        news.map((item) => ({
          ...item,
          portfolioSymbol: symbol,
          sourceType: "news" as const,
        })),
      )
      .filter((item) => {
        if (seen.has(item.uuid)) return false;
        seen.add(item.uuid);
        return true;
      });
    const symbolsByNormalized = new Map(
      requestedSymbols.map((symbol) => [normalizeHoldingSymbol(symbol), symbol]),
    );
    const nseFilingItems = nseFilings.flatMap((filing): PortfolioNewsFeedItem[] => {
      const portfolioSymbol = filing.symbol
        ? symbolsByNormalized.get(normalizeHoldingSymbol(filing.symbol))
        : undefined;
      const providerPublishTime = parseAnnouncementTime(filing);
      const fullTitle =
        filing.subject?.trim() ||
        filing.attchmntText?.trim() ||
        filing.voiceSummary?.trim() ||
        filing.desc?.trim() ||
        "";
      const title = compactText(fullTitle, 300);
      if (!portfolioSymbol || !title || providerPublishTime <= 0) return [];
      const attachment = safeNseAttachmentUrl(filing.attchmntFile);
      const uuid = `nse:${filing.seq_id ?? `${filing.symbol}:${providerPublishTime}:${title}`}`;
      if (seen.has(uuid)) return [];
      seen.add(uuid);
      return [{
        uuid,
        title,
        publisher: `NSE filing${filing.desc ? ` · ${filing.desc}` : ""}`,
        ...(attachment ? { link: attachment } : {}),
        providerPublishTime,
        portfolioSymbol,
        sourceType: "filing" as const,
        summary: compactText(
          [filing.voiceSummary, filing.attchmntText].find(
            (value) => value && value.trim() !== fullTitle,
          ),
          500,
        ),
      }];
    });
    const bseFilingItems = bseFilings.filter((item) => {
      if (seen.has(item.uuid)) return false;
      seen.add(item.uuid);
      return true;
    });
    const mcxItems = [...mcxNews, ...mcxCirculars].filter((item) => {
      if (seen.has(item.uuid)) return false;
      seen.add(item.uuid);
      return true;
    });
    const items = [
      ...newsItems,
      ...nseFilingItems,
      ...bseFilingItems,
      ...mcxItems,
    ]
      .sort((a, b) => b.providerPublishTime - a.providerPublishTime)
      .slice(0, 100);

    return NextResponse.json({
      items,
      unavailableSymbols,
      omittedSymbols,
      unavailableSources,
    });
  } catch (error) {
    console.error("Portfolio news failed", error);
    return NextResponse.json({ error: "Failed to fetch portfolio news" }, { status: 500 });
  }
}
