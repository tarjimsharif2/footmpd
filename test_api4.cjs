const https = require('https');
https.get('https://footfy.my/wp-json/wp/v2/types', (res) => {
  let data = '';
  res.on('data', c => data += c);
  res.on('end', () => {
     let j = JSON.parse(data);
     console.log(Object.keys(j));
  });
});
