const https = require('https');
https.get('https://rutube.ru/api/play/options/837b71004a4313dff63d76b15d2a912d/?format=json', (res) => {
  let data = '';
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => { 
      try {
          console.log(JSON.parse(data).video_balancer); 
      } catch(e) {
          console.error(e.message);
      }
  });
});
