const axios = require('axios');
async function test() {
  try {
    const res = await axios.get('https://backend.footfytv.pro/api/matches', {
      headers: { 'User-Agent': 'Mozilla/5.0', 'x-footfy-key': '435JH345G345G345G34U5345434J5434535HG' },
      timeout: 10000,
      httpsAgent: new require('https').Agent({ rejectUnauthorized: false })
    });
    console.log('backend.footfytv.pro Data:', typeof res.data, res.data.length);
    if (res.data.length > 0) console.log(JSON.stringify(res.data[0]));
  } catch(e) {
    console.error('backend.footfytv.pro Error:', e.message);
  }
}
test();
