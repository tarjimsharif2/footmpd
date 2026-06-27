import React, { useEffect, useState } from 'react';
import { ScrapeResponse } from './types';
import Home from './components/Home';
import MatchPage from './components/MatchPage';
import ServerStreamPage from './components/ServerStreamPage';

const useCurrentTime = () => {
    const [time, setTime] = useState(Date.now());
    useEffect(() => {
      const i = setInterval(() => setTime(Date.now()), 1000);
      return () => clearInterval(i);
    }, []);
    return time;
};

import { ErrorBoundary } from './components/ErrorBoundary';

export default function App() {
  const [data, setData] = useState<ScrapeResponse>({ lastScraped: null, matches: [] });
  const [loading, setLoading] = useState(true);
  
  // Home states
  const [activeFilter, setActiveFilter] = useState<string>('All');
  const [activeLeague, setActiveLeague] = useState<string | null>(null);
  const [activeBottomNav, setActiveBottomNav] = useState('Home');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const currentTime = useCurrentTime();

  const fetchMatches = async (silent = false) => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || '';
      // Default to the Node API in dev, but use api.php in cPanel environment
      let endpoint = `${apiUrl}/api/matches`;
      if (window.location.pathname.includes('.php') || window.location.href.includes('photocard.fun')) {
         endpoint = 'api.php';
      }
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000); // 45 seconds timeout

      let res = await fetch(endpoint, { signal: controller.signal });
      clearTimeout(timeoutId);
      
      // If we got HTML (which happens in AI Studio when requesting api.php on the Express server), fallback to original
      const isJson = res.headers.get('content-type')?.includes('application/json');
      if (!isJson) {
         try {
            res = await fetch(`${apiUrl}/api/matches`);
         } catch(e) {}
      }

      if (!res.ok && endpoint.includes('/api/matches')) {
         // Fallback to api.php if Node server gives 404
         try {
            const fallbackRes = await fetch('api.php');
            if (fallbackRes.ok && fallbackRes.headers.get('content-type')?.includes('application/json')) {
               res = fallbackRes;
            }
         } catch(e) {}
      }
      
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText || 'Server Error'}`);
      }
      
      const rawText = await res.text();
      let json: ScrapeResponse;
      try {
          json = JSON.parse(rawText);
      } catch (err) {
          throw new Error(`Invalid JSON from ${res.url} | Body start: ${rawText.slice(0, 100)}`);
      }
      setData({
         matches: json.matches || [],
         lastScraped: json.lastScraped || null,
         error: json.error || undefined
      });
    } catch (error: any) {
      setData(prev => ({
        ...prev,
        matches: prev.matches || [],
        error: error.message || 'Network error occurred while fetching matches.'
      }));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchMatches();
    // Auto-refresh every 30 seconds for instant updates
    const interval = setInterval(() => {
        fetchMatches(true);
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const handleManualScrape = async () => {
    setLoading(true);
    try {
      const apiUrl = import.meta.env.VITE_API_URL || '';
      let scrapeEndpoint = `${apiUrl}/api/scrape`;
      
      if (window.location.pathname.includes('.php') || window.location.href.includes('photocard.fun')) {
         scrapeEndpoint = 'api.php?action=scrape';
      }
      
      let res = await fetch(scrapeEndpoint, { method: 'POST' });
      const isJson = res.headers.get('content-type')?.includes('application/json');
      if (!isJson) {
         try {
            await fetch(`${apiUrl}/api/scrape`, { method: 'POST' });
         } catch(e) {}
      }
      await fetchMatches();
    } catch (error) {
      // Ignored
      setLoading(false);
    }
  };

  const path = window.location.pathname;
  const searchParams = new URLSearchParams(window.location.search);

  if (path.includes('player.php')) {
     const matchId = searchParams.get('match') || '';
     const serverId = searchParams.get('server');
     let finalServerSlug = serverId || '';
     if (serverId && !isNaN(Number(serverId))) finalServerSlug = 'stream-' + serverId;
     return <ServerStreamPage data={data} loading={loading} injectedMatchSlug={matchId} injectedServerSlug={finalServerSlug} />;
  }

  if (path.includes('match.php')) {
     const matchId = searchParams.get('id') || '';
     return <MatchPage data={data} loading={loading} currentTime={currentTime} injectedMatchSlug={matchId} />;
  }

  // Also support the original SPA paths just in case they visit without .php
  if (path !== '/' && !path.includes('index.php')) {
     const parts = path.split('/').filter(Boolean);
     if (parts.length === 2 && !path.includes('.php')) {
         return <ServerStreamPage data={data} loading={loading} injectedMatchSlug={parts[0]} injectedServerSlug={parts[1]} />;
     } else if (parts.length === 1 && !path.includes('.php')) {
         return <MatchPage data={data} loading={loading} currentTime={currentTime} injectedMatchSlug={parts[0]} />;
     }
  }

  return (
    <ErrorBoundary>
      <Home 
         data={data}
         loading={loading}
         activeFilter={activeFilter}
         setActiveFilter={setActiveFilter}
         activeLeague={activeLeague}
         setActiveLeague={setActiveLeague}
         activeBottomNav={activeBottomNav}
         setActiveBottomNav={setActiveBottomNav}
         handleManualScrape={handleManualScrape}
         currentTime={currentTime}
         isMenuOpen={isMenuOpen}
         setIsMenuOpen={setIsMenuOpen}
      />
    </ErrorBoundary>
  );
}
