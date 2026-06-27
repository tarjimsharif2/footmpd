const https = require('https');

https.get('https://footfy.my/wp-json/wp/v2/events', (res) => {
  let data = '';
  res.on('data', c => data += c);
  res.on('end', () => console.log('events', res.statusCode, data.substring(0, 100)));
});
https.get('https://footfy.my/wp-json/wp/v2/posts', (res) => {
  let data = '';
  res.on('data', c => data += c);
  res.on('end', () => console.log('posts', res.statusCode, data.substring(0, 100)));
});
