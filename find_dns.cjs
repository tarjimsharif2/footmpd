const dns = require('dns');

const domains = [
  'api.footfy.my', 'admin.footfy.my', 'backend.footfy.my', 'b.footfy.my',
  'api.footfytv.live', 'backend.footfytv.live', 'admin.footfytv.live',
  'dash.footfytv.live', 'stream.footfy.my'
];

domains.forEach(d => {
  dns.lookup(d, (err, address) => {
     console.log(d, err ? err.message : address);
  });
});
