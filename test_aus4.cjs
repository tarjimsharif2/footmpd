const axios = require('axios');
const cheerio = require('cheerio');
(async () => {
    try {
        const page = await axios.get('https://footfy.my/match.php?id=1431', { headers: { 'User-Agent': 'Mozilla/5.0' } });
        const $ = cheerio.load(page.data);
        console.log("Streams from page:");
        $('.footfy-stream-btn').each((i, el) => {
            console.log(" - ", $(el).attr('href'), " => ", $(el).text().trim());
        });
        
    } catch(e) { console.log(e.message); }
})();
