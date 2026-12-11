<?php
define('DEFAULT_UA', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
define('DEFAULT_FOOTFY_KEY', '167ad6b6313ab8ff4869e600f3f2ba170fa5755fea5f0d646c3d336d3af9e478');

function isAllowedResolveHost($host) {
    $lower = strtolower((string)$host);
    if (!$lower) return false;
    $allowed = ['footfytv.my', 'footfytv.pro', 'footfy.my'];
    foreach ($allowed as $domain) {
        if ($lower === $domain || substr($lower, -strlen('.' . $domain)) === '.' . $domain) {
            return true;
        }
    }
    return false;
}

function resolveFootfyConfig($targetUrl) {
    $parts = @parse_url($targetUrl);
    $scheme = strtolower($parts['scheme'] ?? '');
    $host = $parts['host'] ?? '';

    if (!in_array($scheme, ['http', 'https'], true) || !isAllowedResolveHost($host)) {
        return ['url' => $targetUrl, 'drm' => null, 'drmKey' => null];
    }

    $referer = (stripos($host, 'footfytv.my') !== false)
        ? 'https://footfytv.my/'
        : 'https://footfytv.pro/';
    $origin = $scheme . '://' . $host;

    $ch = curl_init($targetUrl);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
    curl_setopt($ch, CURLOPT_MAXREDIRS, 3);
    curl_setopt($ch, CURLOPT_TIMEOUT, 8);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'User-Agent: ' . DEFAULT_UA,
        'Referer: ' . $referer
    ]);
    $html = curl_exec($ch);
    curl_close($ch);

    if ($html && preg_match('/const config\s*=\s*(\{.+?\});/s', $html, $conf_out)) {
        $parsed = json_decode($conf_out[1], true);
        if ($parsed && !empty($parsed['url'])) {
            $resolvedUrl = trim($parsed['url']);
            if (strpos($resolvedUrl, '/') === 0) {
                $resolvedUrl = $origin . $resolvedUrl;
            }
            $drm = null;
            $drmKey = null;
            if (isset($parsed['drm']) && isset($parsed['drm']['type']) && $parsed['drm']['type'] !== 'none') {
                $drm = $parsed['drm']['type'];
                $kid = $parsed['drm']['key_id'] ?? ($parsed['drm']['kid'] ?? ($parsed['drm']['keyId'] ?? ''));
                $key = $parsed['drm']['key'] ?? '';
                $drmKey = json_encode(['keyId' => $kid, 'key' => $key]);
            }
            return [
                'url' => $resolvedUrl,
                'drm' => $drm,
                'drmKey' => $drmKey,
                'channel' => $parsed['channel'] ?? ''
            ];
        }
    }

    return ['url' => $targetUrl, 'drm' => null, 'drmKey' => null];
}

// Handle specific actions before any JSON output
if (isset($_GET['action']) && $_GET['action'] === 'resolve_config') {
    $url = $_GET['url'] ?? '';
    if (isset($_GET['base64']) && $url) {
        $decoded = base64_decode($url, true);
        if ($decoded !== false) $url = $decoded;
    }
    $resolved = $url ? resolveFootfyConfig($url) : ['url' => '', 'drm' => null, 'drmKey' => null];
    header('Access-Control-Allow-Origin: *');
    header('Content-Type: application/json');
    echo json_encode($resolved);
    exit;
}

if (isset($_GET['action']) && $_GET['action'] === 'resolve') {
    $url = $_GET['url'] ?? '';
    if (isset($_GET['base64']) && $url) {
        $decoded = base64_decode($url, true);
        if ($decoded !== false) $url = $decoded;
    }
    $resolved = $url ? resolveFootfyConfig($url) : ['url' => $url];
    $dest = $resolved['url'] ?: $url;
    if (preg_match('/^https?:\/\//i', $dest)) {
        header('Access-Control-Allow-Origin: *');
        header('Location: ' . $dest, true, 302);
        exit;
    }
    header('Access-Control-Allow-Origin: *');
    header('Content-Type: application/json');
    echo json_encode(['error' => 'Invalid URL']);
    exit;
}

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');

$cacheFile = __DIR__ . '/cache.json';
if (!is_writable(__DIR__) && !is_writable($cacheFile)) {
    $cacheFile = sys_get_temp_dir() . '/footfy_cache.json';
}
$cacheTime = 300; // 5 minutes

function getWritableFilePath($filename) {
    $local = __DIR__ . '/' . $filename;
    if (file_exists($local) && is_writable($local)) return $local;
    if (is_writable(__DIR__)) return $local;
    return sys_get_temp_dir() . '/footfy_' . $filename;
}

function createSlug($text) {
    if (!$text) return 'stream-' . time();
    $text = strtolower((string)$text);
    $text = preg_replace('/[^a-z0-9]+/', '-', $text);
    $text = trim($text, '-');
    return $text ?: 'stream-' . time();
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

function parseTimestampMs($val) {
    if (!$val) return 0;
    if (is_numeric($val)) {
        $num = (float)$val;
        return ($num < 1e12) ? (int)round($num * 1000) : (int)round($num);
    }
    if (is_string($val)) {
        $ts = strtotime(trim($val));
        return ($ts !== false) ? ($ts * 1000) : 0;
    }
    return 0;
}

function getStoredFootfyKey() {
    $keyFile = getWritableFilePath('footfy_key.txt');
    if (file_exists($keyFile)) {
        $k = trim(@file_get_contents($keyFile));
        if (strlen($k) >= 16) return $k;
    }
    return DEFAULT_FOOTFY_KEY;
}

function saveFootfyKey($key) {
    $keyFile = getWritableFilePath('footfy_key.txt');
    @file_put_contents($keyFile, trim($key));
}

function httpGetRaw($url, $headers = [], $timeout = 20, &$httpCode = 0, &$curlError = '') {
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
    curl_setopt($ch, CURLOPT_MAXREDIRS, 3);
    curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 8);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    $hdrs = array_merge(['User-Agent: ' . DEFAULT_UA], $headers);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $hdrs);
    $body = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlError = curl_error($ch);
    curl_close($ch);
    return $body;
}

function refreshFootfyKey() {
    $code = 0;
    $err = '';
    $homeHtml = httpGetRaw('https://footfytv.pro/', [], 15, $code, $err);
    if (!$homeHtml || !preg_match('/src="(\/assets\/index-[^"]+\.js)"/', $homeHtml, $m)) {
        return null;
    }
    $js = httpGetRaw('https://footfytv.pro' . $m[1], [], 15, $code, $err);
    if (!$js) return null;

    if (
        preg_match('/\["x-footfy-key"\]\s*=\s*([a-zA-Z0-9_$]+)/', $js, $vm) ||
        preg_match('/\{"x-footfy-key"\s*:\s*([a-zA-Z0-9_$]+)\}/', $js, $vm)
    ) {
        $varName = preg_quote($vm[1], '/');
        if (preg_match('/[,;\s]' . $varName . '\s*=\s*["\']([^"\']{16,})["\']/', $js, $valM)) {
            $newKey = trim($valM[1]);
            saveFootfyKey($newKey);
            return $newKey;
        }
    }

    if (preg_match('/["\']([a-f0-9]{64})["\']\.trim\(\)/', $js, $hexM)) {
        $newKey = $hexM[1];
        saveFootfyKey($newKey);
        return $newKey;
    }

    return null;
}

function checkWorkingLinksBatch($serversList) {
    if (empty($serversList)) return [];

    $linkCacheFile = getWritableFilePath('link_cache.json');
    $linkCache = [];
    if (file_exists($linkCacheFile)) {
        $decoded = json_decode(@file_get_contents($linkCacheFile), true);
        if (is_array($decoded)) $linkCache = $decoded;
    }

    $now = time();
    $toCheck = [];
    $results = [];

    // Prune expired cache entries (> 1 hour old) so file stays compact
    foreach ($linkCache as $k => $v) {
        if (!isset($v['timestamp']) || ($now - $v['timestamp']) > 3600) {
            unset($linkCache[$k]);
        }
    }

    foreach ($serversList as $idx => $srv) {
        $url = $srv['url'];
        if (stripos($url, 'iframe') !== false || stripos($url, '.html') !== false) {
            $results[$idx] = true;
            continue;
        }
        if (isset($linkCache[$url]) && ($now - $linkCache[$url]['timestamp']) < 300) {
            $results[$idx] = (bool)$linkCache[$url]['status'];
            continue;
        }
        $toCheck[$idx] = $srv;
    }

    if (!empty($toCheck)) {
        $chunks = array_chunk($toCheck, 20, true);
        foreach ($chunks as $chunk) {
            $mh = curl_multi_init();
            $handles = [];

            foreach ($chunk as $idx => $srv) {
                $ch = curl_init($srv['url']);
                $reqHeaders = ['User-Agent: ' . DEFAULT_UA];
                if (!empty($srv['headers']) && is_array($srv['headers'])) {
                    foreach ($srv['headers'] as $hk => $hv) {
                        $reqHeaders[] = $hk . ': ' . $hv;
                    }
                }
                curl_setopt($ch, CURLOPT_HTTPHEADER, $reqHeaders);
                curl_setopt($ch, CURLOPT_RETURNTRANSFER, false);
                curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
                curl_setopt($ch, CURLOPT_MAXREDIRS, 2);
                curl_setopt($ch, CURLOPT_TIMEOUT, 5);
                curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 4);
                curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
                curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
                // Abort body transfer immediately once final headers are parsed
                curl_setopt($ch, CURLOPT_WRITEFUNCTION, function($curlHandle, $data) {
                    $code = (int)curl_getinfo($curlHandle, CURLINFO_HTTP_CODE);
                    if ($code >= 300 && $code < 400) {
                        return strlen($data); // allow redirect body
                    }
                    return 0; // stop body download fast after headers arrive
                });

                curl_multi_add_handle($mh, $ch);
                $handles[$idx] = $ch;
            }

            $running = null;
            do {
                $mrc = curl_multi_exec($mh, $running);
                if ($running) {
                    curl_multi_select($mh, 0.2);
                }
            } while ($running > 0 && $mrc === CURLM_OK);

            foreach ($handles as $idx => $ch) {
                $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
                $isWorking = ($httpCode >= 200 && $httpCode < 400);
                $url = $chunk[$idx]['url'];
                $results[$idx] = $isWorking;
                $linkCache[$url] = ['status' => $isWorking, 'timestamp' => $now];

                curl_multi_remove_handle($mh, $ch);
                curl_close($ch);
            }
            curl_multi_close($mh);
        }

        @file_put_contents($linkCacheFile, json_encode($linkCache));
    }

    $workingServers = [];
    foreach ($serversList as $idx => $srv) {
        if (!empty($results[$idx])) {
            $srv['corsOk'] = true;
            $workingServers[] = $srv;
        }
    }
    return $workingServers;
}

function parseServerEntry($srv, $sIdx) {
    $streamUrl = !empty($srv['link']) ? $srv['link'] : (!empty($srv['url']) ? $srv['url'] : '');
    if (!$streamUrl) return null;

    $srvTitle = !empty($srv['title']) ? $srv['title'] : (!empty($srv['name']) ? $srv['name'] : "Server " . ($sIdx + 1));
    if (stripos($srvTitle, 'ivan-flux') !== false) return null;

    $headers = [];
    if (!empty($srv['headers']) && is_array($srv['headers'])) {
        foreach ($srv['headers'] as $k => $v) {
            if ($v !== '' && $v !== null) {
                $headers[strtolower($k)] = (string)$v;
            }
        }
    }
    if (!empty($srv['referer'])) $headers['referer'] = (string)$srv['referer'];
    if (!empty($srv['origin'])) $headers['origin'] = (string)$srv['origin'];
    if (!empty($srv['userAgent'])) $headers['user-agent'] = (string)$srv['userAgent'];

    if (strpos($streamUrl, '|') !== false) {
        $parts = explode('|', $streamUrl, 2);
        $streamUrl = $parts[0];
        if (!empty($parts[1])) {
            $headerPairs = explode('&', $parts[1]);
            foreach ($headerPairs as $pair) {
                $kv = explode('=', $pair, 2);
                if (count($kv) === 2 && trim($kv[0]) !== '' && trim($kv[1]) !== '') {
                    $headers[strtolower(trim($kv[0]))] = trim($kv[1]);
                }
            }
        }
    }

    $drm = null;
    $drmKey = null;
    if (!empty($srv['drm']) && is_array($srv['drm']) && !empty($srv['drm']['type']) && $srv['drm']['type'] !== 'none') {
        $kid = $srv['drm']['key_id'] ?? ($srv['drm']['kid'] ?? ($srv['drm']['keyId'] ?? ''));
        $key = $srv['drm']['key'] ?? '';
        if (!empty($srv['drm']['clearKeys']) && is_array($srv['drm']['clearKeys'])) {
            $drm = ['type' => 'clearkey', 'clearKeys' => $srv['drm']['clearKeys']];
            $firstKid = array_key_first($srv['drm']['clearKeys']);
            $drmKey = json_encode(['keyId' => $firstKid, 'key' => $srv['drm']['clearKeys'][$firstKid]]);
        } elseif ($kid && $key) {
            $drm = ['type' => 'clearkey', 'clearKeys' => [$kid => $key]];
            $drmKey = json_encode(['keyId' => $kid, 'key' => $key]);
        }
    } elseif (!empty($srv['api'])) {
        $parts = explode(':', (string)$srv['api'], 2);
        if (count($parts) === 2) {
            $drm = ['type' => 'clearkey', 'clearKeys' => [$parts[0] => $parts[1]]];
            $drmKey = json_encode(['keyId' => $parts[0], 'key' => $parts[1]]);
        }
    }

    $titleLower = strtolower($srvTitle);
    if (strpos(strtolower($streamUrl), 'sonyliv') !== false || strpos($titleLower, 'sonyliv') !== false || strpos($titleLower, 'sony liv') !== false) {
        return null;
    }

    return [
        'id' => substr(md5($streamUrl . $srvTitle), 0, 8),
        'name' => $srvTitle,
        'url' => $streamUrl,
        'headers' => $headers,
        'drm' => $drm,
        'drmKey' => $drmKey,
        'externalUrl' => $streamUrl
    ];
}

function formatServerHeadersForJson($servers) {
    foreach ($servers as &$s) {
        if (empty($s['headers'])) {
            $s['headers'] = new stdClass();
        }
    }
    return $servers;
}

function scrapeFootfytvMy(&$errorMsg = null) {
    $code = 0;
    $err = '';
    $html = httpGetRaw('https://footfytv.my/', [], 20, $code, $err);
    if ($code !== 200 || !$html) {
        $errorMsg = "footfytv.my HTTP $code ($err)";
        return null;
    }

    if (!class_exists('DOMDocument')) {
        $errorMsg = 'DOMDocument extension not available for HTML fallback';
        return null;
    }

    $dom = new DOMDocument();
    @$dom->loadHTML('<?xml encoding="utf-8" ?>' . $html);
    $xpath = new DOMXPath($dom);
    $cards = $xpath->query("//*[contains(concat(' ', normalize-space(@class), ' '), ' footfy-event-card ')]");

    if (!$cards || $cards->length === 0) {
        return [];
    }

    $nowMs = time() * 1000;
    $candidates = [];

    foreach ($cards as $card) {
        $href = $card->getAttribute('href');
        if (!preg_match('/[?&]id=(\d+)/', $href, $idM)) continue;
        $matchId = $idM[1];

        $startTimestampMs = parseTimestampMs($card->getAttribute('data-start'));
        $statusRaw = strtolower($card->getAttribute('data-current-status') ?: ($card->getAttribute('data-api-status') ?: 'finished'));
        $isLive = ($statusRaw === 'live');
        $statusStr = $isLive ? 'LIVE' : strtoupper($statusRaw);

        if ($startTimestampMs > 0) {
            if ($startTimestampMs - $nowMs > 24 * 3600000) continue;
            if ($nowMs - $startTimestampMs > 12 * 3600000) continue;
            if ($statusRaw === 'finished' && ($nowMs - $startTimestampMs > 3 * 3600000)) continue;
        } elseif (!$isLive) {
            continue;
        }

        $leagueNodes = $xpath->query(".//*[contains(concat(' ', normalize-space(@class), ' '), ' footfy-event-league ')]//span", $card);
        $leagueText = ($leagueNodes && $leagueNodes->length > 0) ? trim($leagueNodes->item($leagueNodes->length - 1)->textContent) : '';
        $leagueParts = array_map('trim', explode('|', $leagueText));
        $sport = !empty($leagueParts[0]) ? $leagueParts[0] : 'Football';
        $competition = !empty($leagueParts[1]) ? $leagueParts[1] : $sport;

        $teamNodes = $xpath->query(".//*[contains(concat(' ', normalize-space(@class), ' '), ' footfy-event-team ')]", $card);
        $titleFallbackNodes = $xpath->query(".//*[contains(concat(' ', normalize-space(@class), ' '), ' footfy-event-title ') or contains(concat(' ', normalize-space(@class), ' '), ' footfy-event-name ')]", $card);
        $fallbackName = ($titleFallbackNodes && $titleFallbackNodes->length > 0) ? trim($titleFallbackNodes->item(0)->textContent) : ($competition ?: 'Match');

        $homeTeam = $fallbackName;
        $awayTeam = $fallbackName;
        $homeLogo = '';
        $awayLogo = '';

        if ($teamNodes && $teamNodes->length > 0) {
            $t0 = $teamNodes->item(0);
            $s0 = $xpath->query(".//span", $t0);
            $i0 = $xpath->query(".//img", $t0);
            if ($s0 && $s0->length > 0 && trim($s0->item(0)->textContent) !== '') {
                $homeTeam = trim($s0->item(0)->textContent);
            }
            if ($i0 && $i0->length > 0) {
                $homeLogo = $i0->item(0)->getAttribute('src');
            }
            if ($teamNodes->length > 1) {
                $t1 = $teamNodes->item(1);
                $s1 = $xpath->query(".//span", $t1);
                $i1 = $xpath->query(".//img", $t1);
                if ($s1 && $s1->length > 0 && trim($s1->item(0)->textContent) !== '') {
                    $awayTeam = trim($s1->item(0)->textContent);
                } else {
                    $awayTeam = $homeTeam;
                }
                if ($i1 && $i1->length > 0) {
                    $awayLogo = $i1->item(0)->getAttribute('src');
                }
            }
        }

        $title = ($homeTeam === $awayTeam) ? $homeTeam : "$homeTeam vs $awayTeam";
        $fullHref = (strpos($href, 'http') === 0) ? $href : 'https://footfytv.my/' . ltrim($href, '/');

        $candidates[] = [
            'id' => $matchId,
            'title' => $title,
            'sport' => $sport,
            'competition' => $competition,
            'time' => $startTimestampMs,
            'status' => $statusStr,
            'isLive' => $isLive,
            'isPinned' => ($card->getAttribute('data-pinned') === '1'),
            'homeTeam' => $homeTeam,
            'awayTeam' => $awayTeam,
            'homeLogo' => $homeLogo,
            'awayLogo' => $awayLogo,
            'href' => $fullHref
        ];
    }

    // Fetch match pages in batches of 6 via curl_multi
    $matchHtmlMap = [];
    foreach (array_chunk($candidates, 6, true) as $batch) {
        $mh = curl_multi_init();
        $handles = [];
        foreach ($batch as $idx => $cand) {
            $ch = curl_init($cand['href']);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 12);
            curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
            curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
            curl_setopt($ch, CURLOPT_HTTPHEADER, ['User-Agent: ' . DEFAULT_UA, 'Referer: https://footfytv.my/']);
            curl_multi_add_handle($mh, $ch);
            $handles[$idx] = $ch;
        }
        $running = null;
        do {
            $mrc = curl_multi_exec($mh, $running);
            if ($running) curl_multi_select($mh, 0.2);
        } while ($running > 0 && $mrc === CURLM_OK);
        foreach ($handles as $idx => $ch) {
            $matchHtmlMap[$idx] = curl_multi_getcontent($ch);
            curl_multi_remove_handle($mh, $ch);
            curl_close($ch);
        }
        curl_multi_close($mh);
    }

    $extraStreamJobs = [];
    $rawServersByMatch = [];

    foreach ($candidates as $idx => $cand) {
        $mHtml = $matchHtmlMap[$idx] ?? '';
        $rawServersByMatch[$idx] = [];
        if (!$mHtml) continue;

        $mDom = new DOMDocument();
        @$mDom->loadHTML('<?xml encoding="utf-8" ?>' . $mHtml);
        $mXpath = new DOMXPath($mDom);
        $btns = $mXpath->query("//*[contains(concat(' ', normalize-space(@class), ' '), ' footfy-stream-btn ')]");

        $streamLinks = [];
        if ($btns) {
            foreach ($btns as $btn) {
                $bHref = $btn->getAttribute('href');
                if (!$bHref) continue;
                $bText = trim(preg_replace('/\s+/', ' ', $btn->textContent));
                $bText = trim(preg_replace('/\s+(AQ|iOS)$/i', '', preg_replace('/^\d+\s*/', '', $bText)));
                $streamLinks[] = [
                    'url' => (strpos($bHref, 'http') === 0) ? $bHref : 'https://footfytv.my/' . ltrim($bHref, '/'),
                    'name' => $bText ?: ('Server ' . (count($streamLinks) + 1))
                ];
            }
        }

        if (preg_match('/const config\s*=\s*(\{.+?\});/s', $mHtml, $cm)) {
            $cfg = json_decode($cm[1], true);
            if ($cfg && !empty($cfg['url'])) {
                $rUrl = $cfg['url'];
                if (strpos($rUrl, '/') === 0) $rUrl = 'https://footfytv.my' . $rUrl;
                $rawServersByMatch[$idx][] = [
                    'title' => !empty($cfg['channel']) ? $cfg['channel'] : ($streamLinks[0]['name'] ?? 'Server 1'),
                    'url' => $rUrl,
                    'drm' => $cfg['drm'] ?? null
                ];
            }
        }

        for ($s = 1; $s < count($streamLinks); $s++) {
            $extraStreamJobs[] = [
                'matchIdx' => $idx,
                'url' => $streamLinks[$s]['url'],
                'name' => $streamLinks[$s]['name'],
                'referer' => $cand['href']
            ];
        }
    }

    // Fetch extra stream pages concurrently
    foreach (array_chunk($extraStreamJobs, 12) as $jobBatch) {
        $mh = curl_multi_init();
        $handles = [];
        foreach ($jobBatch as $jIdx => $job) {
            $ch = curl_init($job['url']);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 10);
            curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
            curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
            curl_setopt($ch, CURLOPT_HTTPHEADER, ['User-Agent: ' . DEFAULT_UA, 'Referer: ' . $job['referer']]);
            curl_multi_add_handle($mh, $ch);
            $handles[$jIdx] = $ch;
        }
        $running = null;
        do {
            $mrc = curl_multi_exec($mh, $running);
            if ($running) curl_multi_select($mh, 0.2);
        } while ($running > 0 && $mrc === CURLM_OK);
        foreach ($handles as $jIdx => $ch) {
            $sHtml = curl_multi_getcontent($ch);
            curl_multi_remove_handle($mh, $ch);
            curl_close($ch);

            if ($sHtml && preg_match('/const config\s*=\s*(\{.+?\});/s', $sHtml, $cm)) {
                $cfg = json_decode($cm[1], true);
                if ($cfg && !empty($cfg['url'])) {
                    $rUrl = $cfg['url'];
                    if (strpos($rUrl, '/') === 0) $rUrl = 'https://footfytv.my' . $rUrl;
                    $mIdx = $jobBatch[$jIdx]['matchIdx'];
                    $rawServersByMatch[$mIdx][] = [
                        'title' => !empty($cfg['channel']) ? $cfg['channel'] : $jobBatch[$jIdx]['name'],
                        'url' => $rUrl,
                        'drm' => $cfg['drm'] ?? null
                    ];
                }
            }
        }
        curl_multi_close($mh);
    }

    // Parse & validate working links across all matches
    $allServersFlat = [];
    $parsedCandidates = [];

    foreach ($candidates as $idx => $cand) {
        $candServers = [];
        foreach (($rawServersByMatch[$idx] ?? []) as $sIdx => $rawSrv) {
            $parsed = parseServerEntry($rawSrv, $sIdx);
            if ($parsed) {
                $candServers[] = $parsed;
            }
        }
        $cand['servers'] = $candServers;
        $parsedCandidates[$idx] = $cand;
        foreach ($candServers as $srv) {
            $allServersFlat[$idx . ':' . $srv['id']] = $srv;
        }
    }

    $checkedFlat = [];
    $validServers = checkWorkingLinksBatch(array_values($allServersFlat));
    $validUrlSet = [];
    foreach ($validServers as $vs) {
        $validUrlSet[$vs['id'] . '|' . $vs['url']] = true;
    }

    $parsed_matches = [];
    foreach ($parsedCandidates as $cand) {
        $workingServers = [];
        foreach ($cand['servers'] as $srv) {
            if (isset($validUrlSet[$srv['id'] . '|' . $srv['url']])) {
                $srv['corsOk'] = true;
                $workingServers[] = $srv;
            }
        }
        if (empty($workingServers) && $cand['isLive']) {
            continue;
        }
        $workingServers = formatServerHeadersForJson($workingServers);

        $parsed_matches[] = [
            'id' => $cand['id'],
            'title' => $cand['title'],
            'shortTitle' => $cand['title'],
            'slug' => createSlug($cand['title']),
            'sport' => $cand['sport'],
            'competition' => $cand['competition'],
            'time' => $cand['time'],
            'status' => $cand['status'],
            'isLive' => $cand['isLive'],
            'isPinned' => $cand['isPinned'],
            'isFeatured' => false,
            'priority' => 1,
            'homeTeam' => $cand['homeTeam'],
            'awayTeam' => $cand['awayTeam'],
            'homeLogo' => $cand['homeLogo'],
            'awayLogo' => $cand['awayLogo'],
            'href' => $cand['href'],
            'servers' => $workingServers
        ];
    }

    return $parsed_matches;
}

function fetchApiJsonWithKey($key, &$httpCode = 0, &$curlError = '') {
    $endpoints = [
        'https://backend.footfytv.pro/api/matches',
        'https://footfytv.pro/api/matches'
    ];
    foreach ($endpoints as $ep) {
        $json = httpGetRaw($ep, ['x-footfy-key: ' . $key], 25, $httpCode, $curlError);
        if ($httpCode === 200 && $json) {
            return $json;
        }
        if ($httpCode === 401 || $httpCode === 403) {
            return null;
        }
    }
    return null;
}

function fetchMatches(&$errorMsg = null) {
    $httpCode = 0;
    $curlError = '';
    $key = getStoredFootfyKey();
    $json = fetchApiJsonWithKey($key, $httpCode, $curlError);

    if (!$json && ($httpCode === 401 || $httpCode === 403)) {
        $newKey = refreshFootfyKey();
        if ($newKey) {
            $json = fetchApiJsonWithKey($newKey, $httpCode, $curlError);
        }
    }

    if ($httpCode == 200 && $json) {
        $data = json_decode($json, true);
        if (isset($data['data'])) {
            $data = $data['data'];
        }

        if (is_array($data)) {
            $preMatches = [];
            $allServersToCheck = [];

            foreach ($data as $idx => $m) {
                $startTimestampMs = parseTimestampMs(
                    $m['start'] ?? ($m['startTime'] ?? ($m['time'] ?? ($m['event']['start'] ?? 0)))
                );

                $statusRaw = isset($m['status']) ? $m['status'] : 'finished';
                $isLive = (strtolower($statusRaw) === 'live' || !empty($m['isLive']));
                $statusStr = $isLive ? 'LIVE' : strtoupper($statusRaw);

                // Ghost match filter (12 hours), upcoming > 24h, finished > 3h
                if ($startTimestampMs > 0) {
                    $ageHours = (time() * 1000 - $startTimestampMs) / 3600000;
                    if ($ageHours > 12) continue;
                    if ($ageHours < -24) continue;
                    if (stripos($statusStr, 'finish') !== false && $ageHours > 3) continue;
                }

                $fallbackName = !empty($m['eventName']) ? $m['eventName'] : (!empty($m['title']) ? $m['title'] : (!empty($m['league']) ? $m['league'] : 'Match'));
                $homeTeam = !empty($m['homeTeam']) ? $m['homeTeam'] : (!empty($m['teamA']) ? $m['teamA'] : $fallbackName);
                $awayTeam = !empty($m['awayTeam']) ? $m['awayTeam'] : (!empty($m['teamB']) ? $m['teamB'] : $fallbackName);
                $title = !empty($m['title']) ? $m['title'] : ($homeTeam === $awayTeam ? $homeTeam : "$homeTeam vs $awayTeam");

                $srvsRaw = [];
                if (!empty($m['servers'])) {
                    $srvsRaw = $m['servers'];
                } elseif (!empty($m['config']['servers'])) {
                    $srvsRaw = $m['config']['servers'];
                }

                $servers = [];
                foreach ($srvsRaw as $sIdx => $srv) {
                    $parsed = parseServerEntry($srv, $sIdx);
                    if ($parsed) {
                        $servers[] = $parsed;
                        $allServersToCheck[] = $parsed;
                    }
                }

                $matchIdStr = isset($m['id']) ? (string)$m['id'] : (isset($m['apiId']) ? (string)$m['apiId'] : (string)$idx);
                $preMatches[] = [
                    'id' => $matchIdStr,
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
                    'href' => 'https://footfytv.my/match.php?id=' . (isset($m['id']) ? $m['id'] : ''),
                    'servers' => $servers
                ];
            }

            // Check all servers concurrently in one batch pass with 5-min cache
            $validServers = checkWorkingLinksBatch($allServersToCheck);
            $validSet = [];
            foreach ($validServers as $vs) {
                $validSet[$vs['id'] . '|' . $vs['url']] = true;
            }

            $parsed_matches = [];
            foreach ($preMatches as $pm) {
                $workingServers = [];
                foreach ($pm['servers'] as $srv) {
                    if (isset($validSet[$srv['id'] . '|' . $srv['url']])) {
                        $srv['corsOk'] = true;
                        $workingServers[] = $srv;
                    }
                }
                if (empty($workingServers) && $pm['isLive']) {
                    continue;
                }
                $pm['servers'] = formatServerHeadersForJson($workingServers);
                $parsed_matches[] = $pm;
            }
            return $parsed_matches;
        }
    }

    // API failed -> fall back to scraping https://footfytv.my/ directly
    $fallbackErr = null;
    $fallbackMatches = scrapeFootfytvMy($fallbackErr);
    if ($fallbackMatches !== null) {
        return $fallbackMatches;
    }

    $errorMsg = "API HTTP $httpCode ($curlError); Fallback: $fallbackErr";
    return null;
}

$requestUri = $_SERVER['REQUEST_URI'] ?? '';
$isMatchJson = strpos($requestUri, 'match.json') !== false;
$isScrapeBg = isset($_GET['action']) && $_GET['action'] == 'scrape_bg';
$isScrape = (isset($_GET['action']) && $_GET['action'] == 'scrape') || strpos($requestUri, 'scrape') !== false || $isScrapeBg;

// Ensure cache exists
$inMemoryData = null;

if ($isScrape) {
    $errorMsg = null;
    $data = fetchMatches($errorMsg);
    if ($data !== null) {
        $cacheData = [
            'lastScraped' => date('Y-m-d\TH:i:s\Z'),
            'matches' => $data,
            'error' => null
        ];
        @file_put_contents($cacheFile, json_encode($cacheData));
        if (!$isScrapeBg) echo json_encode(['success' => true, 'count' => count($data)]);
    } else {
        if (!$isScrapeBg) echo json_encode(['success' => false, 'error' => "Failed to fetch matches: " . $errorMsg]);
    }
    exit;
}

if (!file_exists($cacheFile)) {
    $errorMsg = null;
    $data = fetchMatches($errorMsg);
    if ($data !== null) {
        $cacheData = [
            'lastScraped' => date('Y-m-d\TH:i:s\Z'),
            'matches' => $data,
            'error' => null
        ];
        if (@file_put_contents($cacheFile, json_encode($cacheData)) === false) {
            $inMemoryData = $cacheData;
        }
    } else {
        $cacheData = [
            'lastScraped' => null,
            'matches' => [],
            'error' => "Scrape failed: " . $errorMsg
        ];
        if (@file_put_contents($cacheFile, json_encode($cacheData)) === false) {
            $inMemoryData = $cacheData;
        }
    }
} else if ((time() - filemtime($cacheFile)) >= $cacheTime) {
    // Refresh in background (or inline if cache is stale and empty)
    @touch($cacheFile);

    $protocol = (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on') ||
                (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https') ? "https" : "http";
    $host = isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : 'localhost';
    $bgUrl = "$protocol://$host/api.php?action=scrape_bg";

    $ch = curl_init($bgUrl);
    curl_setopt($ch, CURLOPT_TIMEOUT, 1);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    curl_exec($ch);
    curl_close($ch);
}

$cached = $inMemoryData;
if (!$cached && file_exists($cacheFile)) {
    $cached = json_decode(@file_get_contents($cacheFile), true);
}
if (!$cached) {
    $cached = [
        'lastScraped' => null,
        'matches' => [],
        'error' => "Server error: Unable to create or read cache.json. Please check directory permissions or manually run ?action=scrape."
    ];
}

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

            $matchId = $index === 0 ? "{$reactMatchSlug}.html" : "{$reactMatchSlug}_{$index}.html";
            $suffix = count($match['servers']) > 1 ? " --- S" . ($index + 1) : "";

            $timeStr = "TBA";
            if (!empty($match['time'])) {
                if (is_numeric($match['time'])) {
                    $tsSec = ((float)$match['time'] > 1e12) ? (int)round((float)$match['time'] / 1000) : (int)$match['time'];
                    if ($tsSec > 0) $timeStr = date('h:i A', $tsSec);
                } else {
                    $timeParts = strtotime($match['time']);
                    if ($timeParts) {
                        $timeStr = date('h:i A', $timeParts);
                    }
                }
            }

            $playerUrl = "{$baseUrl}/player.php?match={$reactMatchSlug}&server={$server['id']}";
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
    echo json_encode($cached);
}
