const axios = require('axios');
async function test() {
  try {
    const url = 'https://sonydaimenew.akamaized.net/hls/live/2018457/cricodi2606/TAM/std_lrh-800300010.m3u8?hdnea=exp=1782521632~acl=/*~id=93278072723414535993512284920274~hmac=9d6f534500521cbeca0106a4b7e41ae7b549d44ac85635660ba560181fcc9bc9';
    console.log('Fetching:', url);
    const res = await axios.get(url, { headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Origin': 'https://sports.sonyliv.com',
      'Referer': 'https://sports.sonyliv.com/'
    }});
    console.log('Direct status:', res.status);
    console.log('Data:', res.data.substring(0, 100));
  } catch(e) {
    console.error('Direct failed:', e.response ? e.response.status : e.message);
    if (e.response && e.response.data) console.error('Body:', e.response.data);
  }
}
test();
