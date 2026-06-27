const axios = require('axios');
(async () => {
    try {
        const page = await axios.get('https://footfy.my/match.php?id=1454&stream=0', { headers: { 'User-Agent': 'Mozilla/5.0' } });
        const configRegex = /const config = ({.+?});/s;
        const configMatch = page.data.match(configRegex);
        if (configMatch) {
            console.log(configMatch[1]);
        } else {
             console.log("No config match");
        }
    } catch(e) { console.log(e.message); }
})();
