"""Collect what each release of this repo's own plugins changed.

The commit that bumped a plugin's manifest version is the release note: its
message is what the author wrote about that change. Newest first, so the first
commit for a version wins. Output is the public notes catalog the plugin reads.
"""
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else HERE.parents[2]).resolve()
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else None

SUBJECT_VERSION = __import__('re').compile(r'^(?P<head>[^:]{0,80}?):\s+(?P<rest>.+)$')


def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args], text=True, timeout=60)


def body_of(sha):
    return git('show', '--no-patch', '--format=%B', sha).strip()


def manifest_at(sha, path):
    try:
        return json.loads(git('show', f'{sha}:{path}'))
    except Exception:
        return None


def tidy(text, name, version):
    """Drop a leading "Plugin 1.2.3: " when the message repeats the version."""
    lines = [line.rstrip() for line in text.splitlines()]
    while lines and not lines[0].strip():
        lines.pop(0)
    if lines:
        first = lines[0].strip()
        if version in first:
            match = SUBJECT_VERSION.match(first)
            if match:
                lines[0] = match.group('rest').strip()
    return '\n'.join(lines).strip()


def main():
    notes = {}
    for folder in ('plugins', 'themes'):
        for manifest in sorted((ROOT / folder).glob('*/manifest.json')):
            path = f'{folder}/{manifest.parent.name}/manifest.json'
            log = git('log', '--first-parent', '--format=%H', '--', path)
            for sha in [line for line in log.splitlines() if line]:
                data = manifest_at(sha, path)
                if not data or 'id' not in data or 'version' not in data:
                    continue
                key = f"{data['id']}@{data['version']}"
                if key in notes:
                    continue
                text = tidy(body_of(sha), data.get('name') or data['id'], data['version'])
                if text:
                    notes[key] = text[:4000]
    payload = {'schema': 1, 'notes': notes}
    body = json.dumps(payload, sort_keys=True, separators=(',', ':')) + '\n'
    if OUT:
        OUT.write_text(body)
        print(f'{len(notes)} release note(s) written to {OUT}')
    else:
        sys.stdout.write(body)


if __name__ == '__main__':
    main()
