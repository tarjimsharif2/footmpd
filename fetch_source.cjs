const https = require('https');

https.get('https://footfy.my/', (res) => {
  let data = '';
  res.on('data', (c) => data += c);
  res.on('end', () => console.log(data));
}).on('error', (e) => console.log(e.message));
