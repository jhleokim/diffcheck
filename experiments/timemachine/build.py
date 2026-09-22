#!/usr/bin/env python3
"""Dependency-free offline bundler. CLI: python build.py [output.html]."""
import hashlib
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
INPUTS = ['src/head.html', 'src/app.css', 'src/body.html', 'src/vendor/jszip-3.10.1.min.js', 'src/vendor/LICENSE', 'src/vendor/PAKO-LICENSE', 'src/vendor/provenance.json', 'src/core.js', 'src/workspace.js', 'sets.json', 'src/app.js']
def sha256(value):
    return hashlib.sha256(value).hexdigest()
def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))
def inline_data(text):
    return text.replace('<', '\\u003c').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
def inline_script(text):
    return re.sub(r'</script', lambda _: '<\\/script', text, flags=re.I)
def build(root_dir=HERE):
    root_dir = Path(root_dir)
    sources, hashes = {}, {}
    for name in INPUTS:
        data = (root_dir / name).read_bytes()
        sources[name] = data.decode('utf-8-sig').replace('\r\n', '\n').replace('\r', '\n')
        hashes[name] = sha256(data)
    provenance = json.loads(sources['src/vendor/provenance.json'])
    if provenance['version'] != '3.10.1' or provenance['licenseChoice'] != 'MIT':
        raise ValueError('Unexpected JSZip provenance')
    for name in ['jszip-3.10.1.min.js', 'LICENSE', 'PAKO-LICENSE']:
        if hashes['src/vendor/' + name] != provenance['files'][name]['sha256']:
            raise ValueError('Vendor integrity mismatch: ' + name)
    if 'Permission is hereby granted' not in sources['src/vendor/LICENSE'] or 'JSZip v3.10.1' not in sources['src/vendor/jszip-3.10.1.min.js']:
        raise ValueError('Missing vendor license or version notice')
    json.loads(sources['sets.json'])
    if sources['src/app.js'].count('__DATA__') != 1:
        raise ValueError('app.js must contain exactly one __DATA__ marker')
    report = {'format': 1, 'vendor': 'JSZip 3.10.1 (MIT)', 'sources': hashes}
    def script(id, text, type=''):
        return '<script id="' + id + '"' + (' type="' + type + '"' if type else '') + '>\n' + inline_script(text) + '\n</script>\n'
    licenses = sources['src/vendor/LICENSE'] + '\n\nBundled pako dependency:\n' + sources['src/vendor/PAKO-LICENSE']
    css = re.sub(r'</style', lambda _: '<\\/style', sources['src/app.css'], flags=re.I)
    html = ('<!doctype html>\n<html lang="ko">\n<head>\n' + sources['src/head.html']
            + '<style>\n' + css + '\n</style>\n</head>\n<body>\n' + sources['src/body.html'] + '\n'
            + script('diffcheck-build', inline_data(compact(report)), 'application/json')
            + script('diffcheck-licenses', inline_data(compact(licenses)), 'application/json')
            + script('diffcheck-jszip', sources['src/vendor/jszip-3.10.1.min.js'])
            + script('diffcheck-core', sources['src/core.js'])
            + script('diffcheck-workspace', sources['src/workspace.js'])
            + script('diffcheck-app', sources['src/app.js'].replace('__DATA__', inline_data(sources['sets.json']), 1))
            + '</body>\n</html>\n')
    return html, report
if __name__ == '__main__':
    html, report = build()
    destination = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / 'timemachine.html'
    destination.write_bytes(html.encode('utf-8'))
    print(destination.name, len(html.encode('utf-8')), 'UTF-8 bytes; sha256=' + sha256(html.encode('utf-8')))
    print(compact(report))
