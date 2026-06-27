const axios = require('axios');
(async () => {
    try {
        const { data } = await axios.get('https://footfy.my/', { headers: { 'User-Agent': 'Mozilla/5.0' }});
        const lines = data.split('\n');
        for (let i = 0; i < lines.length; i++) {
            if(lines[i].includes('IND')) {
                console.log("LINE:", lines[i]);
                for (let j = 1; j <= 20; j++) {
                   console.log(`+${j}: ` + lines[i+j]);
                }
                break;
            }
        }
    } catch(e) { }
})();
