import React, { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Match, ServerLink } from '../types';
import { ShakaPlayer } from './ShakaPlayer';
import { getMatchSlug, getServerSlugs } from '../utils';

export default function ServerStreamPage({ data, loading, injectedMatchSlug, injectedServerSlug }: { data: any, loading: boolean, injectedMatchSlug?: string, injectedServerSlug?: string }) {
  const { matchSlug: paramMatchSlug, serverSlug: paramServerSlug } = useParams<{ matchSlug: string, serverSlug: string }>();
  const matchSlug = injectedMatchSlug || paramMatchSlug;
  const serverSlug = injectedServerSlug || paramServerSlug;
  const [resolvedConfig, setResolvedConfig] = useState<{url: string, drm: any, headers?: Record<string, string>} | null>(null);
  const [resolving, setResolving] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Rutube player postMessage listener to unmute after autoplay
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data && data.type === 'player:changeState' && data.data && data.data.state === 'playing') {
           // When playing starts, unmute the player
           if (iframeRef.current && iframeRef.current.contentWindow) {
              iframeRef.current.contentWindow.postMessage(JSON.stringify({ type: 'player:unMute', data: {} }), '*');
           }
        }
      } catch (e) {
        // Ignore JSON parse errors from other cross-origin messages
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  // Use layout effect for fullscreen logic...
  useEffect(() => {
    const handleFullscreenChange = async () => {
      const isFullscreen = !!(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );

      if (isFullscreen) {
        try {
          if (screen.orientation && (screen.orientation as any).lock) {
            await (screen.orientation as any).lock("landscape");
          }
        } catch (error) {
          console.warn("Orientation lock failed:", error);
        }
      } else {
        try {
          if (screen.orientation && screen.orientation.unlock) {
            screen.orientation.unlock();
          }
        } catch (error) {
          console.warn("Orientation unlock failed:", error);
        }
      }
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("mozfullscreenchange", handleFullscreenChange);
    document.addEventListener("MSFullscreenChange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
      document.removeEventListener("mozfullscreenchange", handleFullscreenChange);
      document.removeEventListener("MSFullscreenChange", handleFullscreenChange);
    };
  }, []);

  
  // Find match
  const match = data.matches.find((m: Match) => getMatchSlug(m.homeTeam, m.awayTeam) === matchSlug || m.slug === matchSlug);
  
  const serverSlugs = match ? getServerSlugs(match.servers) : {};
  const activeServer = match?.servers.find((s: ServerLink) => 
    serverSlugs[s.id] === serverSlug || 
    s.id === serverSlug || 
    s.id === `stream-${serverSlug}` ||
    s.id.replace('stream-', '') === serverSlug.replace('stream-', '')
  );

  let initialUrl = activeServer ? (activeServer.link || activeServer.url || activeServer.externalUrl || activeServer.streamUrl || '') : '';
  
  useEffect(() => {
    setIframeLoaded(false);
    // If the URL requires resolving (it's a footfy match page or explicitly passed as a resolve_config action)
    const needsResolve = initialUrl && (initialUrl.includes('action=resolve_config') || initialUrl.includes('match.php?id='));
    
    if (!needsResolve) {
        setResolvedConfig(null);
        return;
    }
    setResolving(true);

    const apiUrl = import.meta.env.VITE_API_URL || '';
    const isPhpBackend = window.location.pathname.includes('.php') || window.location.hostname.includes('photocard.fun');
    const proxyPath = apiUrl ? `${apiUrl}/api.php?action=proxy&base64=1&url=` : `api.php?action=proxy&base64=1&url=`;
    const nodeProxyPath = apiUrl ? `${apiUrl}/api/proxy?base64=1&url=` : `/api/proxy?base64=1&url=`;
    const proxyBase = isPhpBackend ? proxyPath : nodeProxyPath;

    // Extract the actual target URL we need to scrape config from
    let targetUrlToResolve = initialUrl;
    let isBase64 = false;
    if (initialUrl.includes('action=resolve_config')) {
        const urlParams = new URLSearchParams(initialUrl.split('?')[1]);
        if (urlParams.get('url')) {
            targetUrlToResolve = urlParams.get('url') as string;
        }
        if (urlParams.get('base64') === '1') {
            isBase64 = true;
        }
    }

    let proxyUrl = '';
    if (isBase64) {
        proxyUrl = proxyBase + encodeURIComponent(targetUrlToResolve);
    } else {
        proxyUrl = proxyBase + encodeURIComponent(btoa(unescape(encodeURIComponent(targetUrlToResolve))));
    }

    fetch(proxyUrl)
      .then(res => res.text())
      .then(html => {
         const configRegex = /const config = ({.+?});/s;
         const matchConfig = configRegex.exec(html);
         if (matchConfig && matchConfig[1]) {
             try {
                const parsed = JSON.parse(matchConfig[1]);
                let drmParsed = null;
                if (parsed.drm && parsed.drm.type !== 'none') {
                    drmParsed = {
                       keyId: parsed.drm.key_id || parsed.drm.kid || parsed.drm.keyId,
                       key: parsed.drm.key
                    };
                }
                const parsedHeaders: Record<string, string> = { ...(parsed.headers || {}) };
                if (parsed.referer) parsedHeaders['Referer'] = parsed.referer;
                if (parsed.origin) parsedHeaders['Origin'] = parsed.origin;
                if (parsed.userAgent) parsedHeaders['User-Agent'] = parsed.userAgent;
                if (parsed.cookie) parsedHeaders['Cookie'] = parsed.cookie;
                
                setResolvedConfig({ url: parsed.url, drm: drmParsed, headers: parsedHeaders });
             } catch(e) {
                console.warn("Resolve config JSON parse failed:", e);
                setResolvedConfig({ url: initialUrl, drm: null });
             }
         } else {
             setResolvedConfig({ url: initialUrl, drm: null });
         }
      })
      .catch(e => {
         console.warn("Resolve config failed:", e);
         setResolvedConfig({ url: initialUrl, drm: null });
      })
      .finally(() => setResolving(false));
  }, [initialUrl]);

  if (loading && (!match || !data.matches.length)) {
     return <div className="min-h-[100dvh] w-full bg-black flex items-center justify-center"><div className="w-8 h-8 border-4 border-purple-500 border-t-transparent rounded-full animate-spin"></div></div>;
  }

  if (!match) {
    return <div className="min-h-screen bg-black text-white flex items-center justify-center">Match Not Found</div>;
  }

  if (!activeServer) {
     return <div className="min-h-screen bg-black text-white flex items-center justify-center">Server Not Found</div>;
  }

  if (resolving) {
      return <div className="min-h-[100dvh] w-full bg-black flex items-center justify-center"><div className="w-8 h-8 border-4 border-purple-500 border-t-transparent rounded-full animate-spin"></div></div>;
  }

  let finalUrl = (initialUrl || '').trim();
  
  if (resolvedConfig) {
      finalUrl = (resolvedConfig.url || '').trim();
  }

  // Intercept Rutube URLs to embed them as iframe and prevent proxy bandwidth exhaustion (Vercel limits)
  if (finalUrl.includes('rutube.ru')) {
    const rutubeMatch = finalUrl.match(/(?:livestream|video|play\/embed)\/([a-zA-Z0-9_-]+)/);
    if (rutubeMatch && rutubeMatch[1]) {
       finalUrl = `https://rutube.ru/play/embed/${rutubeMatch[1]}?autoplay=1&muted=1`;
    }
  }

  const isIframe = activeServer.type === 'iframe' || 
                   finalUrl.includes('/embed') || 
                   finalUrl.endsWith('.html') || 
                   (finalUrl.includes('.php') && !finalUrl.includes('api.php')) ||
                   finalUrl.includes('iframe=true');

  // Combine headers from activeServer properties
  const combinedHeaders: Record<string, string> = {};
  
  if (activeServer.headers) {
      for (const [k, v] of Object.entries(activeServer.headers)) {
          combinedHeaders[k.toLowerCase()] = v as string;
      }
  }
  
  if (activeServer.referer && !combinedHeaders['referer']) {
      combinedHeaders['referer'] = activeServer.referer;
  }
  if (activeServer.origin && !combinedHeaders['origin']) {
      combinedHeaders['origin'] = activeServer.origin;
  }
  if (activeServer.userAgent && !combinedHeaders['user-agent']) {
      combinedHeaders['user-agent'] = activeServer.userAgent;
  }
  if (activeServer.cookie && !combinedHeaders['cookie']) {
      combinedHeaders['cookie'] = activeServer.cookie;
  }
  
  if (resolvedConfig && resolvedConfig.headers) {
      for (const [k, v] of Object.entries(resolvedConfig.headers)) {
          combinedHeaders[k.toLowerCase()] = v as string;
      }
  }

  return (
    <div className="min-h-[100dvh] w-full bg-black flex items-center justify-center overflow-hidden m-0 p-0 fixed inset-0 z-[9999]">
      <div className="w-full h-full bg-black flex items-center justify-center relative">
         {isIframe ? (
            <>
               <iframe 
                  ref={iframeRef}
                  src={finalUrl} 
                  className="w-full h-full border-0 absolute inset-0"
                  allow="autoplay; fullscreen; picture-in-picture" 
                  allowFullScreen
                  sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-presentation"
               />
               {/* Watermark Logo for iframe streams */}
               <div className="absolute top-4 right-4 z-[9999] pointer-events-none">
                 <img 
                   src="https://i.ibb.co/Q3rp8ZXs/20260203-180035-0000.png" 
                   alt="Stream Watermark" 
                   className="h-10 sm:h-14 md:h-16 lg:h-20 w-auto object-contain drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] opacity-85"
                 />
               </div>
            </>
         ) : (
            <ShakaPlayer 
               src={finalUrl} 
               title={activeServer.name}
               headers={combinedHeaders}
               drm={resolvedConfig?.drm ? resolvedConfig.drm : (activeServer.drm ? activeServer.drm : activeServer.drmKey)}
            />
         )}
      </div>
    </div>
  );
}
