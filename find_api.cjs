const https = require('https');

const checkUrl = (url) => {
  https.get(url, {
    headers: {
      'x-footfy-key': '435JH345G345G345G34U5345434J5434535HG'
    }
  }, (res) => {
    let data = '';
    res.on('data', (c) => data += c);
    res.on('end', () => console.log(url, res.statusCode, data.substring(0, 100)));
  }).on('error', (e) => console.log(url, e.message));
};

checkUrl('https://footfy.my/api/matches');
checkUrl('https://api.footfy.my/api/matches');
checkUrl('https://admin.footfy.my/api/matches');
checkUrl('https://backend.footfytv.live/api/matches');
checkUrl('https://b.footfy.my/api/matches');
