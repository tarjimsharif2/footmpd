const https = require('https');

const checkUrl = (url) => {
  https.get(url, (res) => {
    let data = '';
    res.on('data', (c) => data += c);
    res.on('end', () => console.log(url, res.statusCode, data.substring(0, 100)));
  }).on('error', (e) => console.log(url, e.message));
};

checkUrl('https://footfy.my/wp-json/footfy/v1/events/');
checkUrl('https://footfy.my/wp-json/footfy/v1/matches/');
checkUrl('https://footfy.my/?rest_route=/footfy/v1/events');
checkUrl('https://footfy.my/?rest_route=/footfy/v1/events-revision/');
checkUrl('https://footfy.my/?rest_route=/footfy/v1/matches');
