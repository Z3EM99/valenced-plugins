"""Build a public release catalog from dated ZIP paths in public Git history.

Run with an output path and optional clone cache. No tokens, device inventory,
or installed-plugin information are read. Sources are explicitly listed.
"""
import concurrent.futures
import datetime as dt
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent


def store_latest(alias):
    """What each store itself calls its current version. One request per store."""
    if not alias:
        return {}
    try:
        raw = subprocess.check_output(['curl', '-fsSL', '--max-time', '20', '-A',
                                 'valenced-plugin-catalog/1', alias],
                                      text=True, timeout=25)
        data = json.loads(raw)
        latest = {}
        for plugin, entry in (data.get('plugins') or {}).items():
            version = ((entry or {}).get('channels') or {}).get('latest')
            if isinstance(version, str) and version:
                latest[plugin] = version
        return latest
    except Exception:
        return {}


def scan(record, cache):
    _, url, branch, alias = record
    match = re.fullmatch(r'https://github\.com/([A-Za-z0-9_-]+/[A-Za-z0-9_.-]+)/?', url)
    if not match or not re.fullmatch(r'[A-Za-z0-9_.-]+', branch):
        raise ValueError('Invalid public source')
    key = match[1].lower()
    clone = cache / (key.replace('/', '--') + '--' + branch)
    if not clone.exists():
        subprocess.run(['git', 'clone', '--quiet', '--filter=blob:none', '--no-checkout',
                        '--single-branch', '--branch', branch, url.rstrip('/'), str(clone)],
                       check=True, timeout=95)
    log = subprocess.check_output(['git', '-C', str(clone), 'log', '--first-parent',
                                   '--format=%ct', '--name-status', '--no-renames',
                                   '--diff-filter=AM', '--', '*.zip'], text=True, timeout=45)
    versions, first = {}, {}
    for line in log.splitlines():
        if line.isdigit():
            stamp = dt.datetime.fromtimestamp(int(line), dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        elif item := re.fullmatch(r'([AM])\t(?:[^/]+/)*([\w.-]+)@([0-9]+(?:\.[0-9]+)*(?:-[a-z0-9]+)?)\.zip', line, re.ASCII):
            state, plugin, version = item.groups()
            versions.setdefault(f'{plugin}@{version}', stamp)
            if state == 'A':
                first[plugin] = min(first.get(plugin, stamp), stamp)
    canonical = alias.rstrip('/').removesuffix('/index.json').lower()
    return key, canonical, versions, first, store_latest(alias)


def main(cache):
    rows = json.loads((HERE / 'store-sources.json').read_text())
    rows += [
        ['', 'https://github.com/Valenced/valenced-community-plugins', 'gh-pages', 'https://community.valenced.app/index.json'],
        ['', 'https://github.com/dxckie-cell/valenced-plugins', 'gh-pages', 'https://dxckie-cell.github.io/valenced-plugins/index.json'],
        ['', 'https://github.com/MarkLong0467/EskimoPlugins', 'gh-pages', 'https://raw.githubusercontent.com/MarkLong0467/EskimoPlugins/gh-pages/index.json'],
    ]
    stores = {}
    aliases = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        for key, alias, versions, first, latest in pool.map(lambda row: scan(row, cache), rows):
            if key in stores:
                raise ValueError(f'Duplicate source {key}')
            stores[key] = {'versions': versions, 'first': first}
            if latest:
                stores[key]['latest'] = latest
            aliases[alias] = key
    if sum(len(x['versions']) for x in stores.values()) < 1000:
        raise ValueError('Incomplete release catalog')
    evidence = json.loads((HERE / 'deployment-evidence.json').read_text())
    for key, data in evidence.items():
        for field in ('versions', 'first'):
            stores[key][f'{field}FromDeployments'] = {
                row: value['date'] for row, value in data[field].items()
            }
    out = {'schema': 1, 'aliases': aliases, 'stores': stores}
    Path(sys.argv[1]).write_text(json.dumps(out, sort_keys=True, separators=(',', ':')) + '\n')
    print(f'{len(stores)} public stores, {sum(len(x["versions"]) for x in stores.values())} ZIP versions')


if __name__ == '__main__':
    if len(sys.argv) > 2:
        cache = Path(sys.argv[2]); cache.mkdir(parents=True, exist_ok=True); main(cache)
    else:
        with tempfile.TemporaryDirectory() as folder:
            main(Path(folder))
