const axios = require('axios');
(async () => {
    try {
        const { data } = await axios.get('http://localhost:3000/api/matches');
        
        const ind = data.matches.find(m => (m.homeTeam && m.homeTeam.includes('IND')) || (m.awayTeam && m.awayTeam.includes('IND')) || (m.homeTeam && m.homeTeam.includes('India')));
        if (ind) console.log('IND Match Found:', ind);
        else console.log('No IND match found.');
        
        const bel = data.matches.find(m => (m.homeTeam && m.homeTeam.includes('Belgium')) || (m.awayTeam && m.awayTeam.includes('Iran')));
        if (bel) {
            console.log('Belgium vs Iran match found, servers: ', bel.servers.length);
        }
    } catch(e) {
        console.error(e.message);
    }
})();
