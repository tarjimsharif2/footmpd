import axios from "axios";
import https from "https";
import crypto from "crypto";
import * as cheerio from "cheerio";
import type { Match, ServerLink } from "../src/types";

let scrapedMatches: Match[] = [];
let lastScrapedTime: string | null = null;
let lastScrapeError: string | null = null;
let activeScrapePromise: Promise<void> | null = null;
let linkStatusCache: Record<string, { status: boolean; timestamp: number }> = {};
let currentFootfyKey = "167ad6b6313ab8ff4869e600f3f2ba170fa5755fea5f0d646c3d336d3af9e478";

const httpsAgent = new https.Agent({ rejectUnauthorized: false });
const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function parseTimestampMs(val: any): number {
  if (!val) return 0;
  if (typeof val === "number") {
    return val < 1e12 ? val * 1000 : val;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      return n < 1e12 ? n * 1000 : n;
    }
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

async function refreshFootfyKey(): Promise<string | null> {
  try {
    const homeRes = await axios.get("https://footfytv.pro/", {
      headers: { "User-Agent": DEFAULT_UA },
      timeout: 15000,
      httpsAgent,
    });
    const html = typeof homeRes.data === "string" ? homeRes.data : "";
    const scriptMatch = html.match(/src="(\/assets\/index-[^"]+\.js)"/);
    if (!scriptMatch?.[1]) return null;

    const jsRes = await axios.get(`https://footfytv.pro${scriptMatch[1]}`, {
      headers: { "User-Agent": DEFAULT_UA },
      timeout: 15000,
      httpsAgent,
    });
    const js = typeof jsRes.data === "string" ? jsRes.data : "";

    const varMatch =
      js.match(/\["x-footfy-key"\]\s*=\s*([a-zA-Z0-9_$]+)/) ||
      js.match(/\{"x-footfy-key"\s*:\s*([a-zA-Z0-9_$]+)\}/);

    if (varMatch?.[1]) {
      const varName = varMatch[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const valRegex = new RegExp(`[,;\\s]${varName}\\s*=\\s*["']([^"']{16,})["']`);
      const valMatch = js.match(valRegex);
      if (valMatch?.[1]) {
        currentFootfyKey = valMatch[1].trim();
        return currentFootfyKey;
      }
    }

    const hexFallback = js.match(/["']([a-f0-9]{64})["']\.trim\(\)/);
    if (hexFallback?.[1]) {
      currentFootfyKey = hexFallback[1];
      return currentFootfyKey;
    }
  } catch (e: any) {
    console.warn("Failed to refresh footfy key:", e?.message || e);
  }
  return null;
}

async function isWorkingLink(
  url: string,
  headers: Record<string, string> = {}
): Promise<boolean> {
  const isIframe = url.includes("iframe") || url.includes(".html");
  if (isIframe) return true; // skip fast

  const now = Date.now();
  const cached = linkStatusCache[url];
  if (cached && now - cached.timestamp < 300000) { // 5 minutes cache
    return cached.status;
  }

  try {
    const reqHeaders = {
      "User-Agent": DEFAULT_UA,
      ...headers,
    };

    const res = await axios.get(url, {
      headers: reqHeaders,
      timeout: 5000,
      httpsAgent,
      maxRedirects: 2,
      responseType: "stream",
    });
    res.data.destroy(); // stop downloading body

    const isWorking = res.status >= 200 && res.status < 400;
    linkStatusCache[url] = { status: isWorking, timestamp: now };
    return isWorking;
  } catch (e: any) {
    let isWorking = false;
    if (e.response && e.response.status >= 200 && e.response.status < 400) {
      isWorking = true;
    }
    linkStatusCache[url] = { status: isWorking, timestamp: now };
    return isWorking;
  }
}

export const needsRefresh = () => {
  if (scrapedMatches.length === 0) return true;
  if (lastScrapedTime) {
    const lastScraped = new Date(lastScrapedTime).getTime();
    const now = Date.now();
    if (now - lastScraped > 4 * 60 * 1000) {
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

function parseServerEntry(srv: any, sIdx: number) {
  let streamUrl = srv.link || srv.url || srv.streamUrl || srv.externalUrl || "";
  if (!streamUrl) return null;

  const srvTitle = srv.title || srv.name || "Server " + (sIdx + 1);
  if (srvTitle.toLowerCase().includes("ivan-flux")) return null;

  let headers: Record<string, string> = {};
  if (srv.headers && typeof srv.headers === "object") {
    for (const [k, v] of Object.entries(srv.headers)) {
      if (v) headers[k.toLowerCase()] = String(v);
    }
  }
  if (srv.referer) headers["referer"] = String(srv.referer);
  if (srv.origin) headers["origin"] = String(srv.origin);
  if (srv.userAgent) headers["user-agent"] = String(srv.userAgent);

  if (streamUrl.includes("|")) {
    const parts = streamUrl.split("|");
    streamUrl = parts[0];
    const headerStr = parts[1];
    if (headerStr) {
      headerStr.split("&").forEach((pair: string) => {
        const eqIdx = pair.indexOf("=");
        if (eqIdx > 0) {
          const k = pair.slice(0, eqIdx).trim().toLowerCase();
          const v = pair.slice(eqIdx + 1).trim();
          if (k && v) headers[k] = v;
        }
      });
    }
  }

  let drm: any = null;
  let drmKey: string | null = null;
  if (srv.drm && typeof srv.drm === "object" && srv.drm.type && srv.drm.type !== "none") {
    const kid = srv.drm.key_id || srv.drm.kid || srv.drm.keyId;
    const key = srv.drm.key;
    if (srv.drm.clearKeys && Object.keys(srv.drm.clearKeys).length > 0) {
      drm = { type: "clearkey", clearKeys: srv.drm.clearKeys };
      const firstKid = Object.keys(srv.drm.clearKeys)[0];
      drmKey = JSON.stringify({ keyId: firstKid, key: srv.drm.clearKeys[firstKid] });
    } else if (kid && key) {
      drm = { type: "clearkey", clearKeys: { [kid]: key } };
      drmKey = JSON.stringify({ keyId: kid, key });
    }
  } else if (srv.api) {
    const parts = String(srv.api).split(":");
    if (parts.length === 2) {
      drm = { type: "clearkey", clearKeys: { [parts[0]]: parts[1] } };
      drmKey = JSON.stringify({ keyId: parts[0], key: parts[1] });
    }
  }

  const titleLower = srvTitle.toLowerCase();
  if (
    streamUrl.toLowerCase().includes("sonyliv") ||
    titleLower.includes("sonyliv") ||
    titleLower.includes("sony liv")
  ) {
    return null;
  }

  return {
    id: crypto
      .createHash("md5")
      .update(streamUrl + srvTitle)
      .digest("hex")
      .substring(0, 8),
    name: srvTitle,
    url: streamUrl,
    headers,
    drm,
    drmKey,
    externalUrl: streamUrl,
    corsOk: true,
  };
}

async function scrapeFootfytvMy(): Promise<any[]> {
  console.log("Fallback scraping from https://footfytv.my/");
  const { data: html } = await axios.get("https://footfytv.my/", {
    headers: { "User-Agent": DEFAULT_UA },
    timeout: 20000,
    httpsAgent,
  });

  const $ = cheerio.load(html);
  const candidates: any[] = [];
  const now = Date.now();

  $(".footfy-event-card").each((i, el) => {
    const card = $(el);
    const href = card.attr("href") || "";
    const idMatch = href.match(/[?&]id=(\d+)/);
    const matchId = idMatch ? idMatch[1] : "";
    if (!matchId) return;

    const startTimestampMs = parseTimestampMs(card.attr("data-start"));
    const statusRaw = (
      card.attr("data-current-status") ||
      card.attr("data-api-status") ||
      "finished"
    ).toLowerCase();
    const isLive = statusRaw === "live";
    const status = isLive ? "LIVE" : statusRaw.toUpperCase();

    if (startTimestampMs > 0) {
      if (startTimestampMs - now > 24 * 3600000) return;
      if (now - startTimestampMs > 12 * 3600000) return;
      if (statusRaw === "finished" && now - startTimestampMs > 3 * 3600000) return;
    } else if (!isLive) {
      return;
    }

    const leagueText = card.find(".footfy-event-league span").last().text().trim();
    const leagueParts = leagueText.split("|").map((s) => s.trim());
    const sport = leagueParts[0] || "Football";
    const competition = leagueParts[1] || leagueParts[0] || "Football";

    const teams = card.find(".footfy-event-team");
    const eventTitleFallback =
      card.find(".footfy-event-title, .footfy-event-name, h3, h4").first().text().trim() ||
      competition ||
      "Match";
    const homeTeam =
      teams.eq(0).find("span").text().trim() || eventTitleFallback;
    const awayTeam =
      teams.length > 1
        ? teams.eq(1).find("span").text().trim() || eventTitleFallback
        : homeTeam;
    const homeLogo = teams.eq(0).find("img").attr("src") || "";
    const awayLogo = teams.length > 1 ? teams.eq(1).find("img").attr("src") || "" : "";
    const title = homeTeam === awayTeam ? homeTeam : `${homeTeam} vs ${awayTeam}`;

    candidates.push({
      id: matchId,
      title,
      sport,
      competition,
      time: startTimestampMs,
      status,
      isLive,
      isPinned: card.attr("data-pinned") === "1",
      homeTeam,
      awayTeam,
      homeLogo,
      awayLogo,
      href: href.startsWith("http") ? href : `https://footfytv.my/match.php?id=${matchId}`,
    });
  });

  const results: any[] = [];
  const batchSize = 6;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (m) => {
        try {
          const { data: matchHtml } = await axios.get(m.href, {
            headers: { "User-Agent": DEFAULT_UA, Referer: "https://footfytv.my/" },
            timeout: 12000,
            httpsAgent,
          });
          const $m = cheerio.load(matchHtml);
          const streamLinks: { url: string; name: string }[] = [];
          $m(".footfy-stream-btn").each((_, btn) => {
            const bHref = $m(btn).attr("href") || "";
            const bText = $m(btn).text().replace(/\s+/g, " ").trim();
            if (bHref) {
              streamLinks.push({
                url: bHref.startsWith("http") ? bHref : `https://footfytv.my/${bHref.replace(/^\//, "")}`,
                name: bText.replace(/^\d+\s*/, "").replace(/\s+(AQ|iOS)$/i, "").trim(),
              });
            }
          });

          const rawServers: any[] = [];
          const extractConfig = (pageHtml: string, fallbackName: string) => {
            const confMatch = pageHtml.match(/const config\s*=\s*(\{.+?\});/s);
            if (!confMatch?.[1]) return;
            try {
              const cfg = JSON.parse(confMatch[1]);
              if (!cfg.url) return;
              let resolvedUrl = cfg.url;
              if (resolvedUrl.startsWith("/")) {
                resolvedUrl = `https://footfytv.my${resolvedUrl}`;
              }
              rawServers.push({
                title: cfg.channel || fallbackName,
                url: resolvedUrl,
                drm: cfg.drm,
              });
            } catch {}
          };

          extractConfig(matchHtml, streamLinks[0]?.name || "Server 1");

          if (streamLinks.length > 1) {
            await Promise.all(
              streamLinks.slice(1).map(async (sl) => {
                try {
                  const { data: sHtml } = await axios.get(sl.url, {
                    headers: { "User-Agent": DEFAULT_UA, Referer: m.href },
                    timeout: 10000,
                    httpsAgent,
                  });
                  extractConfig(sHtml, sl.name);
                } catch {}
              })
            );
          }

          results.push({ ...m, rawServers });
        } catch {}
      })
    );
  }

  return results;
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

    const fetchApiMatches = async (key: string) => {
      const endpoints = [
        "https://backend.footfytv.pro/api/matches",
        "https://footfytv.pro/api/matches",
      ];
      let lastErr: any = null;
      for (const ep of endpoints) {
        try {
          const { data } = await axios.get(ep, {
            headers: {
              "User-Agent": DEFAULT_UA,
              "x-footfy-key": key,
            },
            timeout: 25000,
            httpsAgent,
          });
          return data.data || data;
        } catch (err: any) {
          lastErr = err;
          if (err?.response?.status === 401 || err?.response?.status === 403) {
            throw err;
          }
        }
      }
      throw lastErr;
    };

    try {
      console.log("Scraping from https://backend.footfytv.pro/api/matches");
      try {
        rawData = await fetchApiMatches(currentFootfyKey);
      } catch (err: any) {
        const status = err?.response?.status;
        if (status === 401 || status === 403) {
          console.log("Footfy API key rejected (HTTP " + status + "), refreshing key from footfytv.pro...");
          const newKey = await refreshFootfyKey();
          if (newKey) {
            rawData = await fetchApiMatches(newKey);
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      }
      console.log("Fetched " + (rawData ? rawData.length : 0) + " matches from API.");
    } catch (error: any) {
      errors.push("API fetch failed: " + error.message);
    }

    const parsedMatches: any[] = [];
    const checkPromises: Promise<void>[] = [];

    if (rawData && Array.isArray(rawData)) {
      for (let i = 0; i < rawData.length; i++) {
        const m = rawData[i];

        const startTimestampMs = parseTimestampMs(
          m.start || m.startTime || m.time || (m.event && m.event.start)
        );
        const statusRaw = m.status || "finished";
        const isLive =
          statusRaw === "live" || statusRaw === "LIVE" || statusRaw === "Live" || !!m.isLive;
        const status = isLive ? "LIVE" : statusRaw.toUpperCase();

        // Filter matches > 24 hours in the future
        if (startTimestampMs && startTimestampMs - Date.now() > 24 * 3600000) {
          continue;
        }

        // Filter matches older than 12 hours or finished > 3 hours ago
        if (startTimestampMs && Date.now() - startTimestampMs > 12 * 3600000) {
          continue;
        }
        if (
          status.toLowerCase().includes("finish") &&
          startTimestampMs &&
          Date.now() - startTimestampMs > 3 * 3600000
        ) {
          continue;
        }

        const fallbackName = m.eventName || m.title || m.league || "Match";
        const homeTeam = m.homeTeam || m.teamA || fallbackName;
        const awayTeam = m.awayTeam || m.teamB || fallbackName;
        const title = m.title || (homeTeam === awayTeam ? homeTeam : homeTeam + " vs " + awayTeam);

        const servers: any[] = [];
        const srvsRaw = m.servers || (m.config && m.config.servers) || [];

        for (let sIdx = 0; sIdx < srvsRaw.length; sIdx++) {
          const serverData = parseServerEntry(srvsRaw[sIdx], sIdx);
          if (!serverData) continue;

          checkPromises.push(
            isWorkingLink(serverData.url, serverData.headers).then((isWorking) => {
              if (isWorking) {
                servers.push(serverData);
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
          href: "https://footfytv.my/match.php?id=" + m.id,
          servers: servers,
        });
      }
    } else {
      // Fallback to scraping https://footfytv.my/ directly
      try {
        const myMatches = await scrapeFootfytvMy();
        for (const m of myMatches) {
          const servers: any[] = [];
          for (let sIdx = 0; sIdx < (m.rawServers || []).length; sIdx++) {
            const serverData = parseServerEntry(m.rawServers[sIdx], sIdx);
            if (!serverData) continue;
            checkPromises.push(
              isWorkingLink(serverData.url, serverData.headers).then((isWorking) => {
                if (isWorking) {
                  servers.push(serverData);
                }
              })
            );
          }
          parsedMatches.push({
            _id: m.id,
            id: m.id,
            title: m.title,
            shortTitle: m.title,
            slug: createSlug(m.title),
            sport: m.sport,
            competition: m.competition,
            time: m.time,
            status: m.status,
            isLive: m.isLive,
            isPinned: m.isPinned,
            isFeatured: false,
            priority: 1,
            homeTeam: m.homeTeam,
            awayTeam: m.awayTeam,
            homeLogo: m.homeLogo,
            awayLogo: m.awayLogo,
            href: m.href,
            servers,
          });
        }
      } catch (myErr: any) {
        errors.push("footfytv.my fallback failed: " + myErr.message);
        lastScrapeError = errors.join(", ");
        return;
      }
    }

    await Promise.all(checkPromises);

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

function isAllowedResolveHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "footfytv.my" ||
    lower.endsWith(".footfytv.my") ||
    lower === "footfytv.pro" ||
    lower.endsWith(".footfytv.pro") ||
    lower === "footfy.my" ||
    lower.endsWith(".footfy.my")
  );
}

export const resolveFootfyConfig = async (targetUrl: string) => {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    return { url: targetUrl, drm: null, drmKey: null };
  }

  if (
    (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") ||
    !isAllowedResolveHost(parsedUrl.hostname)
  ) {
    return { url: targetUrl, drm: null, drmKey: null };
  }

  const referer = parsedUrl.hostname.includes("footfytv.my")
    ? "https://footfytv.my/"
    : "https://footfytv.pro/";

  try {
    const { data: html } = await axios.get(parsedUrl.toString(), {
      headers: {
        "User-Agent": DEFAULT_UA,
        Referer: referer,
      },
      timeout: 8000,
      httpsAgent,
    });
    const htmlStr = typeof html === "string" ? html : "";
    const confMatch = htmlStr.match(/const config\s*=\s*(\{.+?\});/s);
    if (confMatch?.[1]) {
      const cfg = JSON.parse(confMatch[1]);
      if (cfg && cfg.url) {
        let resolvedUrl = String(cfg.url);
        if (resolvedUrl.startsWith("/")) {
          resolvedUrl = `${parsedUrl.origin}${resolvedUrl}`;
        }
        let drm: string | null = null;
        let drmKey: string | null = null;
        if (cfg.drm && cfg.drm.type && cfg.drm.type !== "none") {
          drm = cfg.drm.type;
          drmKey = JSON.stringify({
            keyId: cfg.drm.key_id || cfg.drm.kid || cfg.drm.keyId || "",
            key: cfg.drm.key || "",
          });
        }
        return {
          url: resolvedUrl,
          drm,
          drmKey,
          channel: cfg.channel || "",
        };
      }
    }
  } catch (e: any) {
    console.warn("resolveFootfyConfig failed:", e?.message || e);
  }

  return { url: targetUrl, drm: null, drmKey: null };
};

