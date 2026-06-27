const axios = require('axios');
(async () => {
    try {
        const page = await axios.get('https://footfy.my/wl/proxy.php?id=1454&stream=0', { headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://footfy.my/match.php' } });
        console.log(page.data);
    } catch(e) { console.log(e.response ? e.response.status : e.message); }
})();
