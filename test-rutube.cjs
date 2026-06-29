const axios = require('axios');
const https = require('https');
const agent = new https.Agent({ rejectUnauthorized: false });
axios.get('https://rutube.ru/api/play/options/7c13a51576b9ff2601f08f5d57dd5169/?format=json', { httpsAgent: agent }).then(r => { 
    console.log(r.data.video_balancer);
}).catch(console.error);
