
(async () => {
    try {
        const res = await fetch('https://tc-sg.rockstreamer.com/v1/019ed91616121ea540a8171c8e801f/019ed92ac80315fc600b1796d4ad8b/main.m3u8', {
            headers: { 'Referer': 'https://iscreen.com.bd/' }
        });
        console.log('OK');
    } catch (e) {
        console.error(e.message);
    }
})();
