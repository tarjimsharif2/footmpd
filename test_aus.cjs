const axios = require('axios');
(async () => {
    try {
        const { data } = await axios.get('http://localhost:3000/api/matches');
        const matches = data.matches.filter(m => 
            m.homeTeam.includes('Austria') || 
            m.homeTeam.includes('France') || 
            m.homeTeam.includes('SO')
        );
        matches.forEach(m => {
            console.log(m.homeTeam, 'vs', m.awayTeam, ' | Servers:', m.servers.length);
        });
    } catch(e) { console.log(e.message); }
})();
