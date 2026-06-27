const fs = require('fs');
const cheerio = require('cheerio');
const html = fs.readFileSync('source.html', 'utf8');
const $ = cheerio.load(html);

const matches = [];
$('.footfy-event-card').each((i, el) => {
    const elem = $(el);
    const href = elem.attr('href') || '';
    const matchId = href.split('id=')[1] || '';
    if (!matchId) return;

    const teams = elem.find('.footfy-event-team');
    let homeTeam = 'Home', awayTeam = 'Away', homeLogo = '', awayLogo = '';

    if (teams.length >= 2) {
        homeTeam = $(teams[0]).find('.footfy-team-name, span').text().trim() || 'Home';
        homeLogo = $(teams[0]).find('img').attr('src') || '';
        awayTeam = $(teams[1]).find('.footfy-team-name, span').text().trim() || 'Away';
        awayLogo = $(teams[1]).find('img').attr('src') || '';
    } else {
        const h2s = elem.find('h2');
        const imgs = elem.find('img');
        if(h2s.length >= 2) {
            homeTeam = $(h2s[0]).text().trim();
            awayTeam = $(h2s[1]).text().trim();
        }
        if(imgs.length >= 2) {
            homeLogo = $(imgs[0]).attr('src') || '';
            awayLogo = $(imgs[1]).attr('src') || '';
        }
    }

    matches.push({ homeTeam, awayTeam, homeLogo, awayLogo });
});

console.log(matches.slice(0, 3));
