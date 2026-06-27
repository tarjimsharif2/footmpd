const https = require('https');

https.get('https://footfy.my/', (res) => {
  let data = '';
  res.on('data', (c) => data += c);
  res.on('end', () => {
    const urls = data.match(/https?:\/\/footfy\.my[^"'\s]+/g);
    console.log(urls ? [...new Set(urls)].join('\n') : "no urls");
  });
}).on('error', (e) => console.log(e.message));
