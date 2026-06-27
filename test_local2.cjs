const axios = require('axios');
(async () => {
    try {
        const { data } = await axios.get('http://localhost:3000/api/matches');
        
        const ind = data.matches.find(m => (m.homeTeam && m.homeTeam.includes('IND')) || (m.awayTeam && m.awayTeam.includes('IND')) || (m.homeTeam && m.homeTeam.includes('India')) || (m.homeTeam && m.homeTeam.includes('INDIA')));
        if (ind) {
           console.log("IND MATCH:\n" + JSON.stringify({id: ind.id, home: ind.homeTeam, away: ind.awayTeam, status: ind.status, time: ind.time}, null, 2));
        } else {
           console.log('No IND match found in cache.');
        }
    } catch(e) {
        console.error(e.message);
    }
})();
