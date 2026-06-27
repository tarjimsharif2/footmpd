const https = require('https');
https.get('https://footfy.my/wp-json/wp/v2/types', (res) => {
  let data = '';
  res.on('data', c => data += c);
  res.on('end', () => console.log('types', data.substring(0, 500)));
});
