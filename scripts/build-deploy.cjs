'use strict';
// Publish only the self-contained app, never repository sources or test documents.
const fs = require('node:fs');
const path = require('node:path');
const {build} = require('../experiments/timemachine/build.cjs');
const output = path.join(__dirname, '..', 'dist');
const {html} = build();
fs.mkdirSync(output, {recursive:true});
// Refuse to publish a directory polluted by unrelated files.
for (const name of fs.readdirSync(output)) {
  if (name !== 'index.html') throw new Error('Unexpected deployment asset: ' + name);
}
fs.writeFileSync(path.join(output, 'index.html'), html, 'utf8');
console.log('Static app ready: dist/index.html (' + Buffer.byteLength(html) + ' bytes)');
