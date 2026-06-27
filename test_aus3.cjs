const axios = require('axios');
(async () => {
    try {
        const { data } = await axios.get('http://localhost:3000/api/matches');
        const match = data.matches.find(m => m.homeTeam.includes('France'));
        console.log(match);
    } catch(e) {}
})();
