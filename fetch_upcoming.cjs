const https = require('https');

https.get('https://footfy.my/match.php?id=1351', (res) => {
  let data = '';
  res.on('data', c => data += c);
  res.on('end', () => console.log(data.length));
});
