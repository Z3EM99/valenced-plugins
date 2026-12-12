"""Record added/replaced own-store ZIPs at the timestamp of their pool commit."""
import datetime as dt
import json
from pathlib import Path
import re
import subprocess
import sys

pool = Path(sys.argv[1])
stamp = dt.datetime.fromisoformat(sys.argv[2].replace('Z', '+00:00')).astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
path = pool / 'plugin-dates.json'
if not path.exists():
    sys.exit(0)
records = subprocess.check_output(['git', '-C', str(pool), 'diff', '--cached', '--name-only', '--diff-filter=AM', '--no-renames', '-z', '--', 'pool/']).decode().split('\0')
catalog = json.loads(path.read_text())
store = catalog['stores']['z3em99/valenced-plugins']
for record in records:
    item = re.fullmatch(r'pool/([\w.-]+)@([\w.-]+)\.zip', record, re.ASCII)
    if item:
        plugin, version = item.groups()
        store['versions'][f'{plugin}@{version}'] = stamp
        store['first'].setdefault(plugin, stamp)
path.write_text(json.dumps(catalog, sort_keys=True, separators=(',', ':')) + '\n')
