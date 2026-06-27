const https = require('https');

https.get('https://footfy.my/wp-json/dooplayer/v2/1264/tv', (res) => {
  let data = '';
  res.on('data', c => data += c);
  res.on('end', () => console.log('1264', res.statusCode, data));
});
