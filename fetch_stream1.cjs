const https = require('https');

https.get('https://footfy.my/match.php?id=1264&stream=1', (res) => {
  let data = '';
  res.on('data', c => data += c);
  res.on('end', () => {
    const config = /const config = ({.+?});/s.exec(data);
    if (config) console.log(config[1]);
  });
});
