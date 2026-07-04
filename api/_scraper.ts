import axios from "axios";
import https from "https";
import crypto from "crypto";
import type { Match, ServerLink } from "../src/types";

let scrapedMatches: Match[] = [];
let lastScrapedTime: string | null = null;
let lastScrapeError: string | null = null;
let activeScrapePromise: Promise<void> | null = null;
let failedLinksCache: Record<string, number> = {};
let knownWorkingLinks: Set<string> = new Set();

const httpsAgent = new https.Agent({ rejectUnauthorized: false });

async function isWorkingLink(
  url: string,
): Promise<boolean> {
  const isIframe = url.includes("iframe") || url.includes(".html");
  if (isIframe) return true; // skip fast

  try {
    const res = await axios.get(url, {
      headers: { 
        "Origin": "https://footfytv.live",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
      },
      timeout: 5000,
      httpsAgent,
      maxRedirects: 2,
      responseType: "stream",
    });
    res.data.destroy(); // stop downloading body

    // Some servers return 200 but don't strictly send CORS headers on the playlist
    // If it's a 200 OK and it's a media stream, we'll assume it might work.
    return res.status >= 200 && res.status < 400;
  } catch (e: any) {
    if (e.response && e.response.status >= 200 && e.response.status < 400) {
      return true;
    }
    return false;
  }
}

export const needsRefresh = () => {
  if (scrapedMatches.length === 0) return true;
  if (lastScrapedTime) {
    const lastScraped = new Date(lastScrapedTime).getTime();
    const now = Date.now();
    if (now - lastScraped > 4 * 60 * 1000) {
      // Refresh if older than 4 minutes, so it updates roughly every 5 mins
      return true;
    }
  }
  return false;
};

function createSlug(title: string) {
  if (!title) return "stream-" + Date.now();
  return title
    .toString()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export const runScraper = async () => {
  if (activeScrapePromise) {
    await activeScrapePromise;
    return;
  }

  activeScrapePromise = (async () => {
    console.log("Running scraper at", new Date().toISOString());
    lastScrapeError = null;

    let errors: string[] = [];
    let rawData: any = null;

    try {
      console.log("Scraping from https://backend.footfytv.live/api/matches");
      const { data } = await axios.get(
        "https://backend.footfytv.live/api/matches",
        {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
            "x-footfy-key": "435JH345G345G345G34U5345434J5434535HG",
          },
          timeout: 30000,
        },
      );
      rawData = data.data || data;
      console.log(
        "Fetched " + (rawData ? rawData.length : 0) + " matches from API.",
      );
    } catch (error: any) {
      errors.push("API fetch failed: " + error.message);
    }

    if (!rawData || !Array.isArray(rawData)) {
      lastScrapeError = errors.join(", ");
      return;
    }

    const parsedMatches: any[] = [];
    const checkPromises: Promise<void>[] = [];

    for (let i = 0; i < rawData.length; i++) {
      const m = rawData[i];

      const startTimestampMs = m.start || (m.event && m.event.start) || 0;
      let statusRaw = m.status || "finished";
      const isLive = m.status === "live" || m.status === "LIVE" || m.isLive;
      const status = isLive ? "LIVE" : statusRaw.toUpperCase();

      // Filter matches > 24 hours in the future
      if (
        startTimestampMs &&
        startTimestampMs - Date.now() > 24 * 3600000
      ) {
        continue;
      }

      // Filter matches finished > 3 hours ago
      if (
        status.toLowerCase() === "finished" &&
        startTimestampMs &&
        Date.now() - startTimestampMs > 3 * 3600000
      ) {
        continue;
      }

      const homeTeam = m.homeTeam || m.teamA || "Team 1";
      const awayTeam = m.awayTeam || m.teamB || "Team 2";
      const title = m.title || homeTeam + " vs " + awayTeam;

      const servers: any[] = [];
      const srvsRaw = m.servers || (m.config && m.config.servers) || [];

      for (let sIdx = 0; sIdx < srvsRaw.length; sIdx++) {
        const srv = srvsRaw[sIdx];
        let streamUrl = srv.link || srv.url;
        if (!streamUrl) continue;

        if (srv.title && srv.title.toLowerCase().includes("ivan-flux"))
          continue;

        let headers: any = {};

        if (srv.headers && typeof srv.headers === "object") {
          for (const [k, v] of Object.entries(srv.headers)) {
            headers[k.toLowerCase()] = v;
          }
        }

        if (srv.referer) headers["referer"] = srv.referer;
        if (srv.origin) headers["origin"] = srv.origin;
        if (srv.userAgent) headers["user-agent"] = srv.userAgent;

        if (streamUrl.includes("|")) {
          const parts = streamUrl.split("|");
          streamUrl = parts[0];
          const headerStr = parts[1];
          const headerPairs = headerStr.split("&");
          headerPairs.forEach((pair: string) => {
            const [k, v] = pair.split("=");
            if (k && v) {
              headers[k.toLowerCase()] = v;
            }
          });
        }

        let drm = null;
        let drmKey = null;
        if (srv.api || srv.tokenApi) {
          if (srv.api) {
            const parts = srv.api.split(":");
            if (parts.length === 2) {
              drm = { type: "clearkey", clearKeys: { [parts[0]]: parts[1] } };
              drmKey = JSON.stringify({ keyId: parts[0], key: parts[1] });
            }
          }
        }

        // Allow servers even if they have headers, we just strip them later as requested
        // if (headers && Object.keys(headers).length > 0) {
        //  continue;
        // }

        // Exclude Sony Liv links
        const titleLower = (srv.title || "").toLowerCase();
        if (streamUrl.toLowerCase().includes('sonyliv') || titleLower.includes('sonyliv') || titleLower.includes('sony liv')) {
          continue;
        }

        const srvTitle = srv.title || "Server " + (sIdx + 1);
        const serverData = {
          id: crypto.createHash('md5').update(streamUrl + srvTitle).digest('hex').substring(0, 8),
          name: srvTitle,
          url: streamUrl,
          headers: {}, // Strip headers
          drm: drm,
          drmKey: drmKey,
          externalUrl: streamUrl,
          corsOk: true, // We assume it's true as we removed cross/proxy logic
        };

        // Add to promise queue to check if link is working
        checkPromises.push(
          isWorkingLink(streamUrl).then((isWorking) => {
            if (isWorking) {
              // If it's working, clear any previous failure
              delete failedLinksCache[streamUrl];
              knownWorkingLinks.add(streamUrl);
              servers.push(serverData);
            } else {
              // It's not working. Check if it was previously working.
              if (knownWorkingLinks.has(streamUrl)) {
                if (!failedLinksCache[streamUrl]) {
                  failedLinksCache[streamUrl] = Date.now();
                }
                // If it hasn't been 5 minutes since the first failure, keep it.
                if (Date.now() - failedLinksCache[streamUrl] < 5 * 60 * 1000) {
                  servers.push(serverData);
                } else {
                  // After 5 minutes, drop it completely
                  knownWorkingLinks.delete(streamUrl);
                  delete failedLinksCache[streamUrl];
                }
              }
            }
          })
        );
      }

      parsedMatches.push({
        _id: (m.id || m.apiId || i.toString()).toString(),
        id: (m.id || m.apiId || i.toString()).toString(),
        title: title,
        shortTitle: title,
        slug: createSlug(title),
        sport: m.sport || m.league || m.category || "Football",
        competition: m.league || m.category || "Football",
        time: startTimestampMs,
        status: status,
        isLive: isLive,
        isPinned: !!m.pinned || !!m.isPinned,
        isFeatured: false,
        priority: 1,
        homeTeam: homeTeam,
        awayTeam: awayTeam,
        homeLogo: m.homeLogo || m.teamAFlag || "",
        awayLogo: m.awayLogo || m.teamBFlag || "",
        href: "https://footfytv.live/match/" + m.id,
        servers: servers, // populated async
      });
    }

    // Wait for all link checks to complete concurrently to avoid Vercel timeout
    await Promise.all(checkPromises);

    // Filter out matches that end up with 0 working servers, optionally
    // Let's keep them if they are upcoming so people know they exist
    // But if live and 0 servers, keep them too just for info?

    scrapedMatches = parsedMatches.filter(
      (m) => m.servers.length > 0 || !m.isLive,
    );
    lastScrapedTime = new Date().toISOString();
  })();

  await activeScrapePromise;
  activeScrapePromise = null;
};

export const getCachedMatches = () => {
  return {
    lastScraped: lastScrapedTime,
    matches: scrapedMatches,
    error: lastScrapeError,
  };
};

export const getMatches = async (): Promise<{
  matches: Match[];
  lastScrapedTime: string | null;
  error: string | null;
}> => {
  if (scrapedMatches.length === 0 && !activeScrapePromise) {
    // First time, block until initial scrape finishes
    try {
      await runScraper();
    } catch (e: any) {
      console.error("Error running scraper:", e);
    }
  } else if (needsRefresh() && !activeScrapePromise) {
    // Await refresh to prevent Vercel suspending the process and causing fetch timeouts
    try {
      await runScraper();
    } catch (e: any) {
      console.error("Error running scraper:", e);
    }
  } else if (scrapedMatches.length === 0 && activeScrapePromise) {
    // Wait for the active initial scrape
    try {
      await activeScrapePromise;
    } catch (e) {}
  }

  return {
    matches: scrapedMatches,
    lastScrapedTime: lastScrapedTime,
    error: lastScrapeError,
  };
};
