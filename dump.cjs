const axios = require('axios');
const cheerio = require('cheerio');
(async () => {
    try {
        const { data } = await axios.get('https://footfy.my/', {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            timeout: 10000
        });
        const $ = cheerio.load(data);
        $('.footfy-event-item').each((i, el) => {
            const start = $(el).attr('data-start');
            const status = $(el).attr('data-current-status');
            const team1 = $(el).find('.footfy-event-team').eq(0).text().trim().replace(/\s+/g, ' ');
            const team2 = $(el).find('.footfy-event-team').eq(1).text().trim().replace(/\s+/g, ' ');
            if (team1.includes('IND') || team2.includes('AFG') || team1.includes('Belgium') || team2.includes('Iran') || i < 10) {
                console.log(team1 + ' vs ' + team2 + ' | Start: ' + start + ' | Status: ' + status);
            }
        });
    } catch(e) {
        console.error(e.message);
    }
})();
