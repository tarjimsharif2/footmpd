const fs = require('fs');
let code = fs.readFileSync('cpanel_ready/api.php', 'utf-8');

const targetRegex = /\$streamUrl = \$sHref;[\s\S]*?(?=\$servers\[\] = \[)/;

const newLogic = `
                        $streamUrl = $sHref;
                        $drm = null;
                        $drmKey = null;
                        $actualName = $name;
                        
                        $htmlToParse = ($s_idx === 0) ? $html_page : null;
                        if ($s_idx > 0 && $sHref) {
                            $sc = curl_init($sHref);
                            curl_setopt($sc, CURLOPT_RETURNTRANSFER, true);
                            curl_setopt($sc, CURLOPT_TIMEOUT, 3);
                            curl_setopt($sc, CURLOPT_HTTPHEADER, [
                                'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36',
                                'Referer: ' . $sHref
                            ]);
                            $htmlToParse = curl_exec($sc);
                            curl_close($sc);
                        }
                        
                        if ($htmlToParse) {
                            if (preg_match('/const config = ({.+?});/s', $htmlToParse, $conf_out)) {
                                $parsed = json_decode($conf_out[1], true);
                                if ($parsed && isset($parsed['url'])) {
                                    $streamUrl = $parsed['url'];
                                    if (isset($parsed['channel']) && $parsed['channel']) {
                                        $actualName = $parsed['channel'];
                                    }
                                    if (isset($parsed['drm']) && isset($parsed['drm']['type']) && $parsed['drm']['type'] !== 'none') {
                                        $drm = $parsed['drm']['type'];
                                        $drmKey = json_encode(['keyId' => $parsed['drm']['key_id'] ?? '', 'key' => $parsed['drm']['key'] ?? '']);
                                    }
                                }
                            }
                        }
                        
`;

if(targetRegex.test(code)) {
    code = code.replace(targetRegex, newLogic);
    code = code.replace(/'name' => \$name,/, "'name' => $actualName,");
    fs.writeFileSync('cpanel_ready/api.php', code);
    console.log('patched successfully!');
} else {
    console.log('Regex failed to match');
}
