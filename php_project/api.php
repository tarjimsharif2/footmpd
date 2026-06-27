<?php
// Handle specific actions before any JSON output
if (isset($_GET['action']) && $_GET['action'] === 'resolve_config') {
    $url = $_GET['url'] ?? '';
    if (isset($_GET['base64'])) $url = base64_decode($url);
    if ($url) {
        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, 8);
        curl_setopt($ch, CURLOPT_HTTPHEADER, [
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Referer: https://footfytv.live/'
        ]);
        $html = curl_exec($ch);
        curl_close($ch);
        
        if ($html && preg_match('/const config = ({.+?});/s', $html, $conf_out)) {
            $parsed = json_decode($conf_out[1], true);
            if ($parsed && !empty($parsed['url'])) {
                header('Access-Control-Allow-Origin: *');
                header('Content-Type: application/json');
                
                $drm = null;
                $drmKey = null;
                if (isset($parsed['drm']) && isset($parsed['drm']['type']) && $parsed['drm']['type'] !== 'none') {
                    $drm = $parsed['drm']['type'];
                    $drmKey = json_encode(['keyId' => $parsed['drm']['key_id'] ?? '', 'key' => $parsed['drm']['key'] ?? '']);
                }
                
                echo json_encode([
                    'url' => $parsed['url'],
                    'drm' => $drm,
                    'drmKey' => $drmKey,
                    'channel' => $parsed['channel'] ?? ''
                ]);
                exit;
            }
        }
    }
    // Fallback
    header('Access-Control-Allow-Origin: *');
    header('Content-Type: application/json');
    echo json_encode(["url" => $url, "drm" => null, "drmKey" => null]);
    exit;
}

if (isset($_GET['action']) && $_GET['action'] === 'resolve') {
    $url = $_GET['url'] ?? '';
    if (isset($_GET['base64'])) $url = base64_decode($url);
    if ($url) {
        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, 8);
        curl_setopt($ch, CURLOPT_HTTPHEADER, [
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Referer: https://footfytv.live/'
        ]);
        $html = curl_exec($ch);
        curl_close($ch);
        
        if ($html && preg_match('/const config = ({.+?});/s', $html, $conf_out)) {
            $parsed = json_decode($conf_out[1], true);
            if ($parsed && !empty($parsed['url'])) {
                header('Access-Control-Allow-Origin: *');
                header('Location: ' . $parsed['url'], true, 302);
                exit;
            }
        }
    }
    // Fallback if failed to extract config url
    header('Access-Control-Allow-Origin: *');
    header('Location: ' . $url, true, 302);
    exit;
}

if (isset($_GET['action']) && $_GET['action'] === 'proxy') {
    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
        header('Access-Control-Allow-Origin: *');
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        header('Access-Control-Allow-Headers: *');
        exit;
    }

    $url = $_GET['url'] ?? '';
    if (isset($_GET['base64'])) $url = base64_decode($url);
    
    if (!$url) {
        http_response_code(400);
        echo 'Missing url parameter';
        exit;
    }

    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    
    $headers = [
        'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    ];
    if (isset($_GET['headers'])) {
        $customHeaders = json_decode($_GET['headers'], true);
        if ($customHeaders && is_array($customHeaders)) {
            foreach ($customHeaders as $k => $v) {
                $headers[] = "$k: $v";
            }
        }
    }
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    
    $response = curl_exec($ch);
    $contentType = curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    
    if ($contentType) header("Content-Type: $contentType");
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: *');
    
    echo $response;
    curl_close($ch);
    exit;
}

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

function checkWorkingLinks($servers) {
    if (empty($servers)) return [];
    
    $failedLinksFile = __DIR__ . '/failed_links.json';
    $failedLinks = file_exists($failedLinksFile) ? json_decode(file_get_contents($failedLinksFile), true) : [];
    if (!is_array($failedLinks)) $failedLinks = [];
    $newFailedLinks = $failedLinks; // Keep track of current state

    $knownWorkingLinksFile = __DIR__ . '/known_working_links.json';
    $knownWorkingLinks = file_exists($knownWorkingLinksFile) ? json_decode(file_get_contents($knownWorkingLinksFile), true) : [];
    if (!is_array($knownWorkingLinks)) $knownWorkingLinks = [];
    $newKnownWorkingLinks = $knownWorkingLinks;

    $serversToCheck = [];
    foreach ($servers as $srv) {
        $serversToCheck[] = $srv;
    }

    $mh = curl_multi_init();
    $curl_handles = [];
    
    foreach ($serversToCheck as $idx => $srv) {
        $ch = curl_init($srv['url']);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_HEADER, true); // We need headers to check CORS
        curl_setopt($ch, CURLOPT_NOBODY, true); // Don't download body
        curl_setopt($ch, CURLOPT_TIMEOUT, 3); // Super fast timeout
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
        curl_setopt($ch, CURLOPT_MAXREDIRS, 2);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
        
        $headers = [];
        $headers[] = "Origin: https://footfytv.live"; // Send origin to test CORS
        curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
        
        curl_multi_add_handle($mh, $ch);
        $curl_handles[$idx] = $ch;
    }
    
    $running = null;
    do {
        curl_multi_exec($mh, $running);
        curl_multi_select($mh);
    } while ($running > 0);
    
    $workingServers = [];
    foreach ($serversToCheck as $idx => $srv) {
        $ch = $curl_handles[$idx];
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $response = curl_multi_getcontent($ch);
        
        $headerSize = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        $headersText = substr($response, 0, $headerSize);
        $hasCORS = (stripos($headersText, 'access-control-allow-origin:') !== false) || (stripos($headersText, 'access-control-expose-headers:') !== false);
        
        $isIframe = (stripos($srv['url'], 'iframe') !== false || stripos($srv['url'], '.html') !== false);
        
        $isWorking = false;
        if ($isIframe) {
            $isWorking = true;
        } else if ($httpCode >= 200 && $httpCode < 400 && $hasCORS) {
            $isWorking = true;
        }

        $url = $srv['url'];
        if ($isWorking) {
            unset($newFailedLinks[$url]);
            if (!in_array($url, $newKnownWorkingLinks)) {
                $newKnownWorkingLinks[] = $url;
            }
            $srv['corsOk'] = true;
            $srv['headers'] = [];
            $workingServers[] = $srv;
        } else {
            if (in_array($url, $newKnownWorkingLinks)) {
                if (!isset($newFailedLinks[$url])) {
                    $newFailedLinks[$url] = time();
                }
                // If it hasn't been 5 minutes (300 seconds) since first failure, keep it
                if (time() - $newFailedLinks[$url] < 300) {
                    $srv['corsOk'] = true; // Assume true since it was working before
                    $srv['headers'] = [];
                    $workingServers[] = $srv;
                } else {
                    // Remove from known working links
                    $newKnownWorkingLinks = array_diff($newKnownWorkingLinks, [$url]);
                    unset($newFailedLinks[$url]);
                }
            }
        }
        
        curl_multi_remove_handle($mh, $ch);
        curl_close($ch);
    }
    curl_multi_close($mh);
    
    file_put_contents($failedLinksFile, json_encode($newFailedLinks));
    file_put_contents($knownWorkingLinksFile, json_encode(array_values($newKnownWorkingLinks)));
    return $workingServers;
}

function fetchMatches(&$errorMsg = null) {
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
    $curlError = curl_error($ch);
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
                
                $statusRaw = isset($m['status']) ? $m['status'] : 'finished';
                $isLive = (strtolower($statusRaw) === 'live' || !empty($m['isLive']));
                $statusStr = $isLive ? 'LIVE' : strtoupper($statusRaw);
                
                // Ghost match filter (12 hours) or Finished > 3 hours
                if ($startTimestampMs > 0) {
                    $ageHours = (time() * 1000 - $startTimestampMs) / 3600000;
                    if ($ageHours > 12) {
                        continue;
                    }
                    if ($ageHours < -24) {
                        continue; // Filter upcoming matches more than 1 day in the future
                    }
                    if (strtolower($statusStr) === 'finished' && $ageHours > 3) {
                        continue;
                    }
                }
                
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
                    
                    $headers = [];
                    if (!empty($srv['headers']) && is_array($srv['headers'])) {
                        foreach ($srv['headers'] as $k => $v) {
                            $headers[strtolower($k)] = $v;
                        }
                    }
                    if (!empty($srv['referer'])) {
                        $headers['referer'] = $srv['referer'];
                    }
                    if (!empty($srv['origin'])) {
                        $headers['origin'] = $srv['origin'];
                    }
                    if (!empty($srv['userAgent'])) {
                        $headers['user-agent'] = $srv['userAgent'];
                    }

                    if (strpos($streamUrl, '|') !== false) {
                        $parts = explode('|', $streamUrl);
                        $streamUrl = $parts[0];
                        if (isset($parts[1])) {
                            $headerPairs = explode('&', $parts[1]);
                            foreach ($headerPairs as $pair) {
                                $kv = explode('=', $pair, 2);
                                if (count($kv) === 2) {
                                    $key = strtolower($kv[0]);
                                    $headers[$key] = $kv[1];
                                }
                            }
                        }
                    }
                    
                    if (empty($headers)) {
                        $headers = new stdClass();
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
                    
                    $titleLower = strtolower($srvTitle);
                    if (strpos(strtolower($streamUrl), 'sonyliv') !== false || strpos($titleLower, 'sonyliv') !== false || strpos($titleLower, 'sony liv') !== false) {
                        continue;
                    }
                    
                    $servers[] = [
                        'id' => substr(md5($streamUrl . $srvTitle), 0, 8),
                        'name' => $srvTitle,
                        'url' => $streamUrl,
                        'headers' => $headers,
                        'drm' => $drm,
                        'drmKey' => $drmKey,
                        'externalUrl' => $streamUrl
                    ];
                }
                
                // Only keep working links
                $workingServers = checkWorkingLinks($servers);
                
                // If it's a live match and has no working links, we might still want to show it, or we filter it?
                // The user said: "শুধু ওয়ার্কিং সার্ভারগুলো ম্যাচ পেজ ও json ডাটায় যুক্ত থাকবে।যে লিংক চলবে না।তা এড হবে না।"
                // "ভুলেও যেন কার্যকর লিংক কোনোভাবেই বাদ না যায়" (Make sure working links are never accidentally removed)
                if (empty($workingServers) && $isLive) {
                    continue; // Skip live match with no working servers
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
                    'isFeatured' => false,
                    'priority' => 1,
                    'homeTeam' => $homeTeam,
                    'awayTeam' => $awayTeam,
                    'homeLogo' => !empty($m['homeLogo']) ? $m['homeLogo'] : (!empty($m['teamAFlag']) ? $m['teamAFlag'] : ''),
                    'awayLogo' => !empty($m['awayLogo']) ? $m['awayLogo'] : (!empty($m['teamBFlag']) ? $m['teamBFlag'] : ''),
                    'href' => 'https://footfytv.live/match/' . (isset($m['id']) ? $m['id'] : ''),
                    'servers' => $workingServers
                ];
            }
            return $parsed_matches;
        } else {
            $errorMsg = 'Invalid JSON structure from API';
        }
    } else {
        $errorMsg = "HTTP $httpCode. Curl err: $curlError";
    }
    return null;
}

$requestUri = $_SERVER['REQUEST_URI'] ?? '';
$isMatchJson = strpos($requestUri, 'match.json') !== false;
$isScrapeBg = isset($_GET['action']) && $_GET['action'] == 'scrape_bg';
$isScrape = (isset($_GET['action']) && $_GET['action'] == 'scrape') || strpos($requestUri, 'scrape') !== false || $isScrapeBg;

// Ensure cache exists
$inMemoryData = null;
$cacheTime = 300; // 5 minutes

if ($isScrape) {
    // This is the actual scrape logic
    $errorMsg = null;
    $data = fetchMatches($errorMsg);
    if ($data !== null) {
        $cacheData = [
            'lastScraped' => date('Y-m-d\TH:i:s\Z'),
            'matches' => $data,
            'error' => null
        ];
        file_put_contents($cacheFile, json_encode($cacheData));
        if (!$isScrapeBg) echo json_encode(['success' => true]);
    } else {
        if (!$isScrapeBg) echo json_encode(['success' => false, 'error' => "Failed to fetch matches: " . $errorMsg]);
    }
    if ($isScrapeBg || $isScrape) exit;
}

if (!file_exists($cacheFile)) {
    // Block until initial cache is ready
    $errorMsg = null;
    $data = fetchMatches($errorMsg);
    if ($data !== null) {
        $cacheData = [
            'lastScraped' => date('Y-m-d\TH:i:s\Z'),
            'matches' => $data,
            'error' => null
        ];
        if (file_put_contents($cacheFile, json_encode($cacheData)) === false) {
             $inMemoryData = $cacheData;
        }
    } else {
        $cacheData = [
            'lastScraped' => null,
            'matches' => [],
            'error' => "Scrape failed: " . $errorMsg
        ];
        if (file_put_contents($cacheFile, json_encode($cacheData)) === false) {
             $inMemoryData = $cacheData;
        }
    }
} else if ((time() - filemtime($cacheFile)) >= $cacheTime) {
    // Trigger background scrape
    touch($cacheFile); // Prevent multiple triggers
    
    $protocol = (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on') ? "https" : "http";
    $host = isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : 'localhost';
    
    // Fast non-blocking request to itself
    $bgUrl = "$protocol://$host/api.php?action=scrape_bg";
    
    $ch = curl_init($bgUrl);
    curl_setopt($ch, CURLOPT_TIMEOUT, 1);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    curl_exec($ch);
    curl_close($ch);
}

// Fallback if no cache
$cached = $inMemoryData;
if (!$cached && file_exists($cacheFile)) {
    $cached = json_decode(file_get_contents($cacheFile), true);
}
if (!$cached) {
    if ($inMemoryData) {
        $cached = $inMemoryData;
    } else {
        $cached = [
            'lastScraped' => null,
            'matches' => [],
            'error' => "Server error: Unable to create or read cache.json. Please check directory permissions or manually run ?action=scrape."
        ];
    }
}

// Use the $cached variable from earlier. It will have an error fallback if cache.json doesn't exist.
if (!isset($cached['matches'])) {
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
            return !isset($s['isWorking']) || $s['isWorking'] !== false;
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
            
            $playerUrl = "{$baseUrl}/player.php?match={$reactMatchSlug}&server={$serverId}";
            $formattedMatches[] = [
                'id' => $matchId,
                'name' => $match['homeTeam'] . ' vs ' . $match['awayTeam'] . $suffix,
                'league' => !empty($match['competition']) ? $match['competition'] : "Live Sports",
                'time' => $timeStr,
                'image' => !empty($match['homeLogo']) ? $match['homeLogo'] : "https://pbs.twimg.com/profile_images/1747638026832887808/ZCUr0JDi_400x400.jpg",
                'matchUrl' => "http://www.fawanews.sc/{$reactMatchSlug}.html",
                'playerUrl' => $playerUrl,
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

