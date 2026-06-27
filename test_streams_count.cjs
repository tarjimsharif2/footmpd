const axios = require('axios');
const cheerio = require('cheerio');
(async () => {
    try {
        const { data } = await axios.get('https://footfy.my/', { headers: { 'User-Agent': 'Mozilla/5.0' } });
        const $ = cheerio.load(data);
        $('.footfy-event-item').each((i, el) => {
            const team1 = $(el).find('.footfy-event-team').eq(0).text().trim().replace(/\s+/g, ' ');
            const team2 = $(el).find('.footfy-event-team').eq(1).text().trim().replace(/\s+/g, ' ');
            if (team1.includes('Austria') || team1.includes('France') || team1.includes('SO')) {
                const streamCount = $(el).find('.footfy-event-badge:contains("streams") i').parent().text();
                // Find href
                const href = $(el).attr('href');
                console.log(`${team1} vs ${team2} : ${streamCount} : ${href}`);
            }
        });
    } catch(e) {}
})();
