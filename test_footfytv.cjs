const axios = require('axios');
async function test() {
  try {
    const res = await axios.get('https://backend.footfytv.live/api/matches', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'x-footfy-key': '435JH345G345G345G34U5345434J5434535HG' },
      timeout: 10000,
      httpsAgent: new require('https').Agent({ rejectUnauthorized: false })
    });
    console.log('Status:', res.status);
    console.log('Data length:', typeof res.data === 'string' ? res.data.length : JSON.stringify(res.data).length);
  } catch(e) {
    console.error('Error:', e.message);
  }
}
test();
