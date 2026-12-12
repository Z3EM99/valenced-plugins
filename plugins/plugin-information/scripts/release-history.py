"""Run with a directory containing full gh-pages clones of the three stores."""
import datetime as dt
import json
import re
import subprocess
import sys
from pathlib import Path

root = Path(sys.argv[1])
results = {}
first = {}
for owner in ['Z3EM99', 'dxckie-cell', 'Valenced', 'MarkLong0467']:
    repo = root / owner
    if subprocess.check_output(['git', '-C', repo, 'rev-parse', '--is-shallow-repository'], text=True).strip() != 'false':
        raise SystemExit(f'Expected full history for {owner}')
    output = subprocess.check_output(['git', '-C', repo, 'log', '--first-parent', '--format=%ct', '--name-status', '--no-renames', '--diff-filter=AM', '--', 'pool/*.zip'], text=True)
    stamps = {}
    first_seen = {}
    for line in output.splitlines():
        if line.isdigit():
            date = dt.datetime.fromtimestamp(int(line), dt.timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')
        elif match := re.fullmatch(r'[AM]\tpool/([\w.-]+@[0-9]+(?:\.[0-9]+)*(?:-[a-z0-9]+)?)\.zip', line):
            stamps.setdefault(match[1], date)
            if line.startswith('A\t'):
                first_seen[match[1].split('@', 1)[0]] = date
    print(f'{owner}: {len(stamps)} exact versions', file=sys.stderr)
    results[owner] = dict(sorted(stamps.items()))
    first[owner] = dict(sorted(first_seen.items()))
print(json.dumps(first if '--first' in sys.argv[2:] else results, indent=2, ensure_ascii=True))
