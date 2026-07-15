import React, { useEffect, useRef, useState, useCallback } from "react";
import { RefreshCw, AlertCircle, ArrowLeft } from "lucide-react";
import shakaUiScriptUrl from "shaka-player/dist/shaka-player.ui.js?url";
import shakaControlsCssUrl from "shaka-player/dist/controls.css?url";

declare global {
  interface Window {
    shaka: any;
  }
}

let shakaLoadPromise: Promise<any> | null = null;

function loadShakaLibrary(): Promise<any> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("Shaka Player can only load in the browser"),
    );
  }

  if (window.shaka?.Player && window.shaka?.ui?.Overlay) {
    return Promise.resolve(window.shaka);
  }

  if (shakaLoadPromise) return shakaLoadPromise;

  shakaLoadPromise = new Promise((resolve, reject) => {
    const existingCss = document.querySelector<HTMLLinkElement>(
      'link[data-shaka-controls="true"]',
    );
    if (!existingCss) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = shakaControlsCssUrl;
      link.dataset.shakaControls = "true";
      document.head.appendChild(link);
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-shaka-script="true"]',
    );
    if (existingScript) {
      if (window.shaka?.Player && window.shaka?.ui?.Overlay) {
        resolve(window.shaka);
        return;
      }
      existingScript.addEventListener("load", () => resolve(window.shaka), {
        once: true,
      });
      existingScript.addEventListener(
        "error",
        () => reject(new Error("Failed to load Shaka Player library")),
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = shakaUiScriptUrl;
    script.async = true;
    script.dataset.shakaScript = "true";
    script.onload = () => {
      if (window.shaka?.Player && window.shaka?.ui?.Overlay) {
        resolve(window.shaka);
      } else {
        reject(new Error("Shaka Player UI failed to initialize"));
      }
    };
    script.onerror = () =>
      reject(new Error("Failed to load Shaka Player library"));
    document.head.appendChild(script);
  }).catch((error) => {
    shakaLoadPromise = null;
    throw error;
  });

  return shakaLoadPromise;
}

interface ShakaPlayerProps {
  src: string;
  title?: string;
  headers?: Record<string, string>;
  drm?: any;
  onErrorFallback?: () => void;
}

export const ShakaPlayer = ({
  src,
  title,
  headers = {},
  drm,
  onErrorFallback,
}: ShakaPlayerProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const uiRef = useRef<any>(null);
  const initIdRef = useRef(0);
  const destroyingPromiseRef = useRef<Promise<void> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const onErrorFallbackRef = useRef(onErrorFallback);

  useEffect(() => {
    onErrorFallbackRef.current = onErrorFallback;
  }, [onErrorFallback]);

  const jumpToLiveEdge = useCallback((video: HTMLVideoElement) => {
    if (video.seekable.length > 0) {
      const liveEdge = video.seekable.end(0);
      video.currentTime = Math.max(0, liveEdge - 0.5);
    }
  }, []);

  const headersStr = JSON.stringify(headers || {});
  const drmStr = JSON.stringify(drm || null);

  const initPlayer = useCallback(async () => {
    const currentInitId = ++initIdRef.current;

    setError(null);
    setIsLoading(true);

    let shaka: any;
    try {
      shaka = await loadShakaLibrary();
    } catch (err: any) {
      if (currentInitId !== initIdRef.current) return;
      setError(err?.message || "Shaka Player library not loaded");
      setIsLoading(false);
      return;
    }

    if (currentInitId !== initIdRef.current) return;

    if (destroyingPromiseRef.current) {
      await destroyingPromiseRef.current;
    }

    // Cleanup previous instance
    const cleanupPromises: Promise<void>[] = [];
    if (uiRef.current) {
      const uiToDestroy = uiRef.current;
      uiRef.current = null;
      try {
        const p = uiToDestroy.destroy?.();
        if (p) cleanupPromises.push(p.catch(() => {}));
      } catch (e) {}
    }

    if (playerRef.current) {
      const playerToDestroy = playerRef.current;
      playerRef.current = null;
      try {
        const p = playerToDestroy.destroy();
        if (p) cleanupPromises.push(p.catch(() => {}));
      } catch (e) {}
    }

    if (cleanupPromises.length > 0) {
      const p = Promise.all(cleanupPromises).then(() => {});
      destroyingPromiseRef.current = p;
      await p;
      destroyingPromiseRef.current = null;
    }

    shaka.polyfill.installAll();

    if (!shaka.Player.isBrowserSupported()) {
      if (currentInitId !== initIdRef.current) return;
      setError("Your browser does not support this player");
      setIsLoading(false);
      return;
    }

    const video = videoRef.current;
    const container = containerRef.current;
    if (!video || !container) return;

    try {
      const parsedHeaders = JSON.parse(headersStr);
      const parsedDrm = JSON.parse(drmStr);
      
      const player = new shaka.Player();
      playerRef.current = player;

      const attachPromise = player.attach(video);
      await attachPromise;
      
      if (currentInitId !== initIdRef.current) {
        return;
      }

      let clearKeys: any = null;
      let licenseServerUrl: string | null = null;

      if (parsedDrm && typeof parsedDrm === "object") {
        if (parsedDrm.clearKeys && Object.keys(parsedDrm.clearKeys).length > 0) {
          clearKeys = parsedDrm.clearKeys;
        } else if (parsedDrm.keyId && parsedDrm.key) {
          clearKeys = { [parsedDrm.keyId]: parsedDrm.key };
        } else if (parsedDrm.key_id && parsedDrm.key) {
          clearKeys = { [parsedDrm.key_id]: parsedDrm.key };
        } else if (parsedDrm.kid && parsedDrm.key) {
          clearKeys = { [parsedDrm.kid]: parsedDrm.key };
        }
      } else if (parsedDrm && typeof parsedDrm === "string") {
        if (parsedDrm.startsWith("http://") || parsedDrm.startsWith("https://")) {
          licenseServerUrl = parsedDrm;
        } else {
          const parts = parsedDrm.split(":");
          if (parts.length === 2 && !parsedDrm.includes("//")) {
            clearKeys = { [parts[0]]: parts[1] };
          }
        }
      }

      const headerDrmKey = (parsedHeaders as any).drmKey;
      if (
        headerDrmKey &&
        typeof headerDrmKey === "string" &&
        !clearKeys &&
        !licenseServerUrl
      ) {
        if (
          headerDrmKey.startsWith("http://") ||
          headerDrmKey.startsWith("https://")
        ) {
          licenseServerUrl = headerDrmKey;
        } else {
          const parts = headerDrmKey.split(":");
          if (parts.length === 2 && !headerDrmKey.includes("//")) {
            clearKeys = { [parts[0]]: parts[1] };
          }
        }
      }

      // Force Shaka to use ClearKey when provided by stripping other DRMs from the manifest.
      // This prevents Android Chrome from bypassing ClearKey to prioritize Widevine, causing Error 6012.
      player
        .getNetworkingEngine()
        .registerResponseFilter((type: any, response: any) => {
          if (type === shaka.net.NetworkingEngine.RequestType.MANIFEST && clearKeys) {
             try {
                const text = new TextDecoder().decode(response.data);
                if (text.includes('ContentProtection')) {
                   const filteredText = text
                      .replace(/<ContentProtection[^>]*schemeIdUri="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"[^>]*>([\s\S]*?)<\/ContentProtection>/gi, '')
                      .replace(/<ContentProtection[^>]*schemeIdUri="urn:uuid:9a04f079-9840-4286-ab92-e65be0885f95"[^>]*>([\s\S]*?)<\/ContentProtection>/gi, '')
                      .replace(/<ContentProtection[^>]*schemeIdUri="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"[^>]*\/>/gi, '')
                      .replace(/<ContentProtection[^>]*schemeIdUri="urn:uuid:9a04f079-9840-4286-ab92-e65be0885f95"[^>]*\/>/gi, '');
                   response.data = new TextEncoder().encode(filteredText);
                }
             } catch (e) {
                console.warn("Filter DRM error:", e);
             }
          }
        });

      // Extract query string from src to append to segments
      const srcUrlObj = new URL(src, window.location.href);
      const srcParams = srcUrlObj.search;

      player.getNetworkingEngine().registerRequestFilter((type: any, request: any) => {
         // Only allow cross-site credentials for manifest/license if we are not proxying, 
         // but since we proxy, we don't need it. For segments, it breaks CORS when origin is '*'.
         request.allowCrossSiteCredentials = false;
         
         // Append manifest query parameters to requests if they are missing
         if ((type === shaka.net.NetworkingEngine.RequestType.SEGMENT || type === shaka.net.NetworkingEngine.RequestType.MANIFEST) && srcParams && request.uris[0]) {
             try {
                 const reqUrl = new URL(request.uris[0]);
                 const originalParams = new URLSearchParams(reqUrl.search);
                 const masterParams = new URLSearchParams(srcParams);
                 let modified = false;
                 
                 masterParams.forEach((value, key) => {
                     if (!originalParams.has(key)) {
                         originalParams.set(key, value);
                         modified = true;
                     }
                 });
                 
                 if (modified) {
                     reqUrl.search = originalParams.toString();
                     request.uris[0] = reqUrl.toString();
                 }
             } catch(e) {}
         }

         const safeHeaders: Record<string, string> = {};
         const forbiddenHeaders = ['host', 'connection', 'keep-alive', 'accept-encoding', 'content-length'];
         
         if (parsedHeaders && Object.keys(parsedHeaders).length > 0) {
             for (const [k, v] of Object.entries(parsedHeaders)) {
                 if (!forbiddenHeaders.includes(k.toLowerCase())) {
                     safeHeaders[k] = v as string;
                 }
             }
             request.headers = { ...request.headers, ...safeHeaders };
         }
      });

      // Setup UI
      const ui = new shaka.ui.Overlay(player, container, video);
      uiRef.current = ui;
      ui.configure({
        controlPanelElements: [
          "play_pause",
          "time_and_duration",
          "mute",
          "volume",
          "spacer",
          "language",
          "captions",
          "picture_in_picture",
          "quality",
          "fullscreen",
        ],
        seekBarColors: {
          base: "rgba(255, 255, 255, 0.3)",
          buffered: "rgba(255, 255, 255, 0.5)",
          played: "var(--primary)",
        },
      });

      let playerConfig: any = {
        streaming: {
          lowLatencyMode: true,
          inaccurateManifestTolerance: 0,
          bufferingGoal: 2,
          rebufferingGoal: 0.1,
          bufferBehind: 2,
          safeSeekOffset: 0.5,
          stallEnabled: true,
          stallThreshold: 0.5,
          stallSkip: 0.5,
          retryParameters: {
            timeout: 5000,
            maxAttempts: 5,
            baseDelay: 200,
            backoffFactor: 1.2,
          },
          ignoreTextStreamFailures: true,
        },
        manifest: {
          dash: {
            ignoreMinBufferTime: true,
          },
          retryParameters: {
            timeout: 5000,
            maxAttempts: 3,
          },
        },
      };

      if (clearKeys) {
        playerConfig.drm = {
          clearKeys: clearKeys,
          preferredKeySystems: ["org.w3.clearkey"],
        };
      } else if (licenseServerUrl) {
        playerConfig.drm = {
          servers: {
            "com.widevine.alpha": licenseServerUrl,
            "com.microsoft.playready": licenseServerUrl,
          },
        };
      }

      player.configure(playerConfig);

      player.addEventListener("error", (event: any) => {
        console.warn("Shaka Player Error:", event.detail);

        let errorMsg = "Stream playback error";
        let logData = { code: event.detail?.code, url: "", status: "" };

        if (event.detail && event.detail.code) {
          const code = event.detail.code;

          if (code === 1001) {
            errorMsg =
              "Stream is currently offline or unreachable.";
          } else if (code === 1002) {
            errorMsg =
              "Network connection failed. The stream might be blocked by CORS or adblockers.";
          } else if (code === 1003) {
            errorMsg =
              "Unsupported URL format or scheme.";
          } else if (code === 6012) {
            errorMsg =
              "DRM License request failed. The stream key might be expired.";
          } else if (code === 4000) {
            errorMsg =
              "This channel is currently down or offline at the source.";
          } else {
            errorMsg = `Stream playback error (Code: ${code})`;
          }

          if (event.detail.data && event.detail.data.length > 0) {
             if (typeof event.detail.data[0] === 'string') {
                 logData.url = event.detail.data[0];
             }
             if (event.detail.data.length >= 2 && typeof event.detail.data[1] === 'number') {
                 logData.status = event.detail.data[1].toString();
                 if (code === 6012 || code === 1001 || code === 1002) {
                     errorMsg += `\nHTTP ${logData.status}`;
                 }
             }
          }
          
          console.warn(`Shaka Error details: URL=${logData.url}, Status=${logData.status}, Code=${code}`);

          if (event.detail.data && event.detail.data.length > 0 && !logData.url) {
            let dataStr = "";
            if (event.detail.data[0] instanceof Error) {
              dataStr = event.detail.data[0].message;
            } else if (typeof event.detail.data[0] === "string") {
              dataStr = event.detail.data[0];
            } else {
              dataStr = (event.detail.data[1] || "").toString();
            }
            if (dataStr && !dataStr.startsWith("http")) { // Do not expose URLs in the UI
               errorMsg += "\nDetails: " + dataStr;
            }
          }
        }

        // Log to backend so we can debug
        // @ts-ignore
        const apiUrl = import.meta.env.VITE_API_URL || '';
        fetch(`${apiUrl}/api/log`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ error: errorMsg, details: logData, title, src }),
        }).catch((e) => {});

        setError(errorMsg);
        setIsLoading(false);
        if (onErrorFallbackRef.current) onErrorFallbackRef.current();
      });

      let mimeType: string | undefined = undefined;
      if (src.includes(".m3u8") || src.includes("type=hls")) {
        mimeType = "application/vnd.apple.mpegurl";
      } else if (src.includes(".mpd")) {
        mimeType = "application/dash+xml";
      }

      await player.load(src, undefined, mimeType);
      
      if (currentInitId !== initIdRef.current) return;

      video.muted = true;
      try {
        await video.play();
        video.muted = false;
      } catch {
        video.muted = true;
        try {
          await video.play();
        } catch (playErr) {
          console.warn("Autoplay blocked:", playErr);
        }
      }

      setIsLoading(false);
      console.log(`✅ Shaka loaded: ${title || src}`);
    } catch (err: any) {
      if (currentInitId !== initIdRef.current) return;
      console.warn("Shaka init warning:", err, err?.stack || err?.message);
      let errMsg = err?.message || "Failed to load stream";
      if (errMsg.includes("1001")) errMsg = "Stream is currently offline or unreachable.";
      if (errMsg.includes("1002")) errMsg = "Network connection failed. The stream might be blocked by CORS or adblockers.";
      setError(errMsg);
      setIsLoading(false);
      if (onErrorFallbackRef.current) onErrorFallbackRef.current();
    }
  }, [src, title, headersStr, drmStr]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const checkLiveSync = () => {
      if (playerRef.current && playerRef.current.isLive()) {
        if (video.seekable.length > 0) {
          const liveEdge = video.seekable.end(0);
          const delay = liveEdge - video.currentTime;
          // If delay is more than 8 seconds, jump closer to the live edge
          if (delay > 8) {
            video.currentTime = Math.max(0, liveEdge - 1);
          }
        }
      }
    };

    video.addEventListener("timeupdate", checkLiveSync);

    return () => {
      video.removeEventListener("timeupdate", checkLiveSync);
    };
  }, []);

  useEffect(() => {
    initPlayer();

    return () => {
      initIdRef.current++;
      const promises: Promise<void>[] = [];

      if (uiRef.current) {
        const uiToDestroy = uiRef.current;
        uiRef.current = null;
        try {
          const p = uiToDestroy.destroy?.();
          if (p) promises.push(p.catch(() => {}));
        } catch (e) {}
      }
      if (playerRef.current) {
        const playerToDestroy = playerRef.current;
        playerRef.current = null;
        try {
          const p = playerToDestroy.destroy();
          if (p) promises.push(p.catch(() => {}));
        } catch (e) {}
      }

      const video = videoRef.current;
      if (video && (video as any)._shakaSyncListener) {
        video.removeEventListener("play", (video as any)._shakaSyncListener);
        video.removeEventListener("playing", (video as any)._shakaSyncListener);
        delete (video as any)._shakaSyncListener;
      }

      if (promises.length > 0) {
        destroyingPromiseRef.current = Promise.all(promises).then(() => {
          destroyingPromiseRef.current = null;
        });
      }
    };
  }, [initPlayer]);

  return (
    <div className="relative w-full h-full bg-black">
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center z-50 bg-black pointer-events-none">
          <div className="w-10 h-10 border-4 border-white/20 border-t-white rounded-full animate-spin" />
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex items-center justify-center z-30 bg-black/95">
          <div className="text-center text-white max-w-sm px-4">
            <AlertCircle className="w-12 h-12 mx-auto mb-3 text-red-500" />
            <p className="text-sm mb-4">{error}</p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button
                onClick={initPlayer}
                className="flex items-center justify-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-md text-sm font-medium transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                Retry
              </button>
            </div>
            {error.includes('1002') || error.includes('1001') ? (
               <div className="mt-4 text-xs text-slate-400 bg-slate-900/50 p-2 rounded text-left">
                 <strong>Network Error</strong><br/>
                 The stream is offline, geo-blocked in your region, or requires a dedicated app to bypass browser restrictions.
               </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Main Video & Shaka UI Container */}
      <div
        ref={containerRef}
        className="absolute inset-0 w-full h-full shaka-video-container"
      >
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          preload="metadata"
          className="w-full h-full bg-black object-fill"
          style={{ width: "100%", height: "100%" }}
        />

        {/* Fullscreen-safe Watermark Logo on Top Right (slightly large and prominent as requested) */}
        <div className="absolute top-4 right-4 z-[99999] pointer-events-none custom-overlay">
          <img 
            src="https://i.ibb.co/Q3rp8ZXs/20260203-180035-0000.png" 
            alt="Stream Watermark" 
            className="h-10 sm:h-14 md:h-16 lg:h-20 w-auto object-contain drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] opacity-85 hover:opacity-100 transition-opacity duration-300"
          />
        </div>
      </div>
    </div>
  );
};
