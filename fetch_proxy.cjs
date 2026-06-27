const https = require('https');

https.get('https://footfy.my/wl/proxy.php?id=1264&stream=0', (res) => {
  let data = '';
  res.on('data', c => data += c);
  res.on('end', () => console.log(res.statusCode, data));
});
