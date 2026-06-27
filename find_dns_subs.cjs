const dns = require('dns');
const subdomains = ['tv', 'live', 'app', 'web', 'sports', 'admin', 'panel', 'cms', 'backend', 'api', 'b', 'd', 's', 'm', 'play', 'player', 'footfy'];
subdomains.forEach(sub => {
  dns.lookup(sub + '.footfy.my', (err, address) => {
    if (!err) console.log(sub + '.footfy.my', address);
  });
});
