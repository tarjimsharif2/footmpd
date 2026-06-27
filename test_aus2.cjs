const axios = require('axios');
const cheerio = require('cheerio');
(async () => {
    try {
        const { data } = await axios.get('http://localhost:3000/api/matches');
        const match = data.matches.find(m => m.homeTeam.includes('France'));
        console.log("Found match href:", match.externalUrl);
        
        const page = await axios.get(match.externalUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        const $ = cheerio.load(page.data);
        console.log("Streams from page:");
        $('.footfy-stream-btn').each((i, el) => {
            console.log(" - ", $(el).attr('href'));
        });
        console.log("Raw HTML chunk:", page.data.substring(0, 500));
    } catch(e) { console.log(e.message); }
})();
