<?php
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');

$cacheFile = __DIR__ . '/cache.json';
$cacheTime = 30; // 30 seconds

function createSlug($text) {
    if (!$text) return '';
    $text = strtolower($text);
    $text = preg_replace('/[^a-z0-9]+/', '-', $text);
    $text = trim($text, '-');
    return $text;
}

function getMatchSlug($home, $away) {
    $home = $home ?: 'unknown';
    $away = $away ?: 'unknown';
    return createSlug("$home-vs-$away");
}

function getServerSlugs($servers) {
    $slugs = [];
    $nameCount = [];
    foreach ($servers as $s) {
        $name = isset($s['name']) ? $s['name'] : (isset($s['title']) ? $s['title'] : 'server');
        $baseSlug = createSlug($name);
        if (!$baseSlug) $baseSlug = 'server';
        
        if (!isset($nameCount[$baseSlug])) {
            $nameCount[$baseSlug] = 1;
        } else {
            $nameCount[$baseSlug]++;
        }
        
        $id = isset($s['id']) ? $s['id'] : (isset($s['_id']) ? $s['_id'] : '');
        if ($nameCount[$baseSlug] === 1) {
            $slugs[$id] = $baseSlug;
        } else {
            $slugs[$id] = $baseSlug . '-' . $nameCount[$baseSlug];
        }
    }
    return $slugs;
}

function fetchMatches() {
    $url = 'https://backend.footfytv.live/api/matches';
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 30);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'x-footfy-key: 435JH345G345G345G34U5345434J5434535HG'
    ]);
    
    $json = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    
    if ($httpCode == 200 && $json) {
        $data = json_decode($json, true);
        if (isset($data['data'])) {
            $data = $data['data'];
        }
        
        if (is_array($data)) {
            $parsed_matches = [];
            foreach ($data as $idx => $m) {
                $startTimestampMs = isset($m['start']) ? $m['start'] : (isset($m['event']['start']) ? $m['event']['start'] : 0);
                
                // Ghost match filter (12 hours)
                if ($startTimestampMs > 0 && (time() * 1000 - $startTimestampMs > 12 * 3600000)) {
                    continue;
                }
                
                $statusRaw = isset($m['status']) ? $m['status'] : 'finished';
                $isLive = (strtolower($statusRaw) === 'live' || !empty($m['isLive']));
                $statusStr = $isLive ? 'LIVE' : strtoupper($statusRaw);
                
                $homeTeam = !empty($m['homeTeam']) ? $m['homeTeam'] : (!empty($m['teamA']) ? $m['teamA'] : 'Home');
                $awayTeam = !empty($m['awayTeam']) ? $m['awayTeam'] : (!empty($m['teamB']) ? $m['teamB'] : 'Away');
                
                $title = !empty($m['title']) ? $m['title'] : "$homeTeam vs $awayTeam";
                
                $servers = [];
                $srvsRaw = [];
                if (!empty($m['servers'])) {
                    $srvsRaw = $m['servers'];
                } elseif (!empty($m['config']['servers'])) {
                    $srvsRaw = $m['config']['servers'];
                }
                
                foreach ($srvsRaw as $sIdx => $srv) {
                    $streamUrl = !empty($srv['link']) ? $srv['link'] : (!empty($srv['url']) ? $srv['url'] : '');
                    if (!$streamUrl) continue;
                    
                    $srvTitle = !empty($srv['title']) ? $srv['title'] : "Server " . ($sIdx + 1);
                    if (stripos($srvTitle, 'ivan-flux') !== false) continue;
                    
                    $headers = new stdClass();
                    if (strpos($streamUrl, '|') !== false) {
                        $parts = explode('|', $streamUrl);
                        $streamUrl = $parts[0];
                        if (isset($parts[1])) {
                            $headerPairs = explode('&', $parts[1]);
                            foreach ($headerPairs as $pair) {
                                $kv = explode('=', $pair, 2);
                                if (count($kv) === 2) {
                                    $key = strtolower($kv[0]);
                                    $headers->$key = $kv[1];
                                }
                            }
                        }
                    }
                    
                    $drm = null;
                    $drmKey = null;
                    if (!empty($srv['api'])) {
                        $parts = explode(':', $srv['api']);
                        if (count($parts) === 2) {
                            $drm = ['type' => 'clearkey', 'clearKeys' => [$parts[0] => $parts[1]]];
                            $drmKey = json_encode(['keyId' => $parts[0], 'key' => $parts[1]]);
                        }
                    }
                    
                    $servers[] = [
                        'id' => "stream-" . $sIdx,
                        'name' => $srvTitle,
                        'url' => $streamUrl,
                        'streamUrl' => $streamUrl,
                        'externalUrl' => $streamUrl,
                        'type' => '',
                        'quality' => '',
                        'headers' => $headers,
                        'drm' => $drm,
                        'drmKey' => $drmKey,
                        'isWorking' => true
                    ];
                }
                
                $parsed_matches[] = [
                    'id' => isset($m['id']) ? (string)$m['id'] : (isset($m['apiId']) ? (string)$m['apiId'] : (string)$idx),
                    'title' => $title,
                    'shortTitle' => $title,
                    'slug' => createSlug($title),
                    'sport' => !empty($m['sport']) ? $m['sport'] : (!empty($m['league']) ? $m['league'] : (!empty($m['category']) ? $m['category'] : 'Football')),
                    'competition' => !empty($m['league']) ? $m['league'] : (!empty($m['category']) ? $m['category'] : 'Football'),
                    'time' => $startTimestampMs,
                    'status' => $statusStr,
                    'isLive' => $isLive,
                    'isPinned' => (!empty($m['pinned']) || !empty($m['isPinned'])),
                    'homeTeam' => $homeTeam,
                    'awayTeam' => $awayTeam,
                    'homeLogo' => !empty($m['homeLogo']) ? $m['homeLogo'] : (!empty($m['teamAFlag']) ? $m['teamAFlag'] : ''),
                    'awayLogo' => !empty($m['awayLogo']) ? $m['awayLogo'] : (!empty($m['teamBFlag']) ? $m['teamBFlag'] : ''),
                    'href' => 'https://footfytv.live/match/' . (isset($m['id']) ? $m['id'] : ''),
                    'servers' => $servers
                ];
            }
            return $parsed_matches;
        }
    }
    return null;
}

// Ensure cache exists
if (!file_exists($cacheFile) || (time() - filemtime($cacheFile)) >= $cacheTime) {
    $data = fetchMatches();
    if ($data) {
        $cacheData = [
            'lastScraped' => date('Y-m-d\TH:i:s\Z'),
            'matches' => $data,
            'error' => null
        ];
        file_put_contents($cacheFile, json_encode($cacheData));
    }
}

$requestUri = $_SERVER['REQUEST_URI'] ?? '';
$isMatchJson = strpos($requestUri, 'match.json') !== false;
$isScrape = (isset($_GET['action']) && $_GET['action'] == 'scrape') || strpos($requestUri, 'scrape') !== false;

if ($isScrape) {
    $data = fetchMatches();
    if ($data) {
        $cacheData = [
            'lastScraped' => date('Y-m-d\TH:i:s\Z'),
            'matches' => $data,
            'error' => null
        ];
        file_put_contents($cacheFile, json_encode($cacheData));
        echo json_encode(['success' => true]);
    } else {
        echo json_encode(['success' => false, 'error' => 'Failed to fetch matches']);
    }
    exit;
}

$cached = file_exists($cacheFile) ? json_decode(file_get_contents($cacheFile), true) : null;

if (!$cached) {
    echo json_encode(['error' => 'No data available']);
    exit;
}

if ($isMatchJson) {
    $formattedMatches = [];
    $host = isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : 'tv.photocard.fun';
    $protocol = (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on') || 
                (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https') ? "https" : "http";
    $baseUrl = "$protocol://$host";
    
    foreach ($cached['matches'] as $match) {
        $reactMatchSlug = getMatchSlug($match['homeTeam'], $match['awayTeam']);
        $reactServerSlugs = getServerSlugs($match['servers']);
        
        $workingServers = array_filter($match['servers'], function($s) {
            return isset($s['isWorking']) && $s['isWorking'] === true;
        });
        
        $workingServers = array_values($workingServers);
        
        foreach ($workingServers as $index => $server) {
            $streamUrl = !empty($server['streamUrl']) ? $server['streamUrl'] : (!empty($server['url']) ? $server['url'] : '');
            
            $serverId = isset($server['id']) && isset($reactServerSlugs[$server['id']]) ? $reactServerSlugs[$server['id']] : "server-" . ($index + 1);
            $matchId = $index === 0 ? "{$reactMatchSlug}.html" : "{$reactMatchSlug}_{$index}.html";
            $suffix = count($match['servers']) > 1 ? " --- S" . ($index + 1) : "";
            
            $timeStr = "TBA";
            if (!empty($match['time'])) {
                $timeParts = strtotime($match['time']);
                if ($timeParts) {
                    $timeStr = date('h:i A', $timeParts);
                }
            }
            
            $formattedMatches[] = [
                'id' => $matchId,
                'name' => $match['homeTeam'] . ' vs ' . $match['awayTeam'] . $suffix,
                'league' => !empty($match['competition']) ? $match['competition'] : "Live Sports",
                'time' => $timeStr,
                'image' => !empty($match['homeLogo']) ? $match['homeLogo'] : "https://pbs.twimg.com/profile_images/1747638026832887808/ZCUr0JDi_400x400.jpg",
                'matchUrl' => "http://www.fawanews.sc/{$reactMatchSlug}.html",
                'playerUrl' => "{$baseUrl}/{$reactMatchSlug}/{$serverId}", // No hash routing here 
                'serverName' => $server['name'],
                'streamUrl' => $streamUrl
            ];
        }
    }
    
    echo json_encode([
        'updatedAt' => $cached['lastScraped'] ?? date('Y-m-d\TH:i:s\Z'),
        'count' => count($formattedMatches),
        'matches' => $formattedMatches
    ], JSON_UNESCAPED_SLASHES);

} else {
    // Regular /api/matches output
    echo json_encode($cached);
}

