#!/usr/bin/env node
'use strict';
// Dependency-free offline bundler. require() builds in memory; CLI writes HTML.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const INPUTS = ['src/head.html', 'src/app.css', 'src/body.html', 'src/vendor/jszip-3.10.1.min.js', 'src/vendor/LICENSE', 'src/vendor/PAKO-LICENSE', 'src/vendor/provenance.json', 'src/core.js', 'src/workspace.js', 'sets.json', 'src/app.js'];
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const inlineScript = text => text.replace(/<\/script/gi, '<\\/script');
const inlineData = text => text.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
function build(options = {}) {
  const rootDir = options.rootDir || __dirname;
  const sources = {}, hashes = {};
  for (const name of INPUTS) {
    const bytes = fs.readFileSync(path.join(rootDir, name)); // Missing modules must fail.
    sources[name] = new TextDecoder('utf-8', {fatal:true}).decode(bytes).replace(/\r\n?/g, '\n');
    hashes[name] = sha256(bytes);
  }
  const provenance = JSON.parse(sources['src/vendor/provenance.json']);
  if (provenance.version !== '3.10.1' || provenance.licenseChoice !== 'MIT') throw Error('Unexpected JSZip provenance');
  for (const name of ['jszip-3.10.1.min.js', 'LICENSE', 'PAKO-LICENSE']) {
    if (hashes['src/vendor/' + name] !== provenance.files[name].sha256) throw Error('Vendor integrity mismatch: ' + name);
  }
  if (!sources['src/vendor/LICENSE'].includes('Permission is hereby granted') || !sources['src/vendor/jszip-3.10.1.min.js'].includes('JSZip v3.10.1')) throw Error('Missing vendor license or version notice');
  JSON.parse(sources['sets.json']);
  if ((sources['src/app.js'].match(/__DATA__/g) || []).length !== 1) throw Error('app.js must contain exactly one __DATA__ marker');
  const report = {format:1, vendor:'JSZip 3.10.1 (MIT)', sources:hashes};
  const script = (id, text, type = '') => '<script id="' + id + '"' + (type ? ' type="' + type + '"' : '') + '>\n' + inlineScript(text) + '\n</script>\n';
  const licenses = sources['src/vendor/LICENSE'] + '\n\nBundled pako dependency:\n' + sources['src/vendor/PAKO-LICENSE'];
  // JSON escaping preserves license text while keeping all raw '<' out of HTML.
  let html = '<!doctype html>\n<html lang="ko">\n<head>\n' + sources['src/head.html']
    + '<style>\n' + sources['src/app.css'].replace(/<\/style/gi, '<\\/style') + '\n</style>\n</head>\n<body>\n'
    + sources['src/body.html'] + '\n'
    + script('diffcheck-build', inlineData(JSON.stringify(report)), 'application/json')
    + script('diffcheck-licenses', inlineData(JSON.stringify(licenses)), 'application/json')
    + script('diffcheck-jszip', sources['src/vendor/jszip-3.10.1.min.js'])
    + script('diffcheck-core', sources['src/core.js'])
    + script('diffcheck-workspace', sources['src/workspace.js'])
    + script('diffcheck-app', sources['src/app.js'].replace('__DATA__', () => inlineData(sources['sets.json'])))
    + '</body>\n</html>\n';
  return {html, report};
}
if (require.main === module) {
  const {html, report} = build();
  const destination = path.resolve(process.argv[2] || path.join(__dirname, 'timemachine.html'));
  fs.writeFileSync(destination, html, 'utf8');
  console.log(path.basename(destination), Buffer.byteLength(html), 'UTF-8 bytes; sha256=' + sha256(html));
  console.log(JSON.stringify(report));
}
module.exports = {build, inlineData, inlineScript, INPUTS};
