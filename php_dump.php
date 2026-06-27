<?php
$url = 'https://footfy.my/';
$ch = curl_init($url);
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    'User-Agent: Mozilla/5.0'
]);
$html = curl_exec($ch);
if (preg_match_all('/footfy-event-item([^>]+)href="([^"]+)"([^>]*)>/s', $html, $matches_blocks, PREG_SET_ORDER)) {
    echo count($matches_blocks) . " matches found\n";
    for ($i = 0; $i < 10; $i++) {
        var_dump($matches_blocks[$i][1]);
    }
} else {
    echo "No matches found\n";
}
