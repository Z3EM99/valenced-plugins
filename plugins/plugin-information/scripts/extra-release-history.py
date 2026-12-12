import datetime as dt,json,re,subprocess,sys
from pathlib import Path
base=Path(__file__).resolve().parents[1] / 'js'
root_dir=Path(sys.argv[1])
records=json.load(open(sys.argv[2]))
release={}; first={}; aliases={}
for name,src,branch,url in records:
 if name.startswith('Z3EM99--'): continue
 root=root_dir/name
 log=subprocess.check_output(['git','-C',root,'log','--first-parent','--format=%ct','--name-status','--no-renames','--diff-filter=AM','--','*.zip'],text=True)
 latest={}; oldest={}
 for line in log.splitlines():
  if line.isdigit(): stamp=dt.datetime.fromtimestamp(int(line),dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
  elif m:=re.fullmatch(r'([AM])\t(?:[^/]+/)*([\w.-]+)@([0-9]+(?:\.[0-9]+)*(?:-[a-z0-9]+)?)\.zip',line):
   latest.setdefault(m[2]+'@'+m[3],stamp)
   if m[1]=='A': oldest[m[2]]=stamp
 if latest:
  key=src.rstrip('/').removeprefix('https://github.com/').lower();release[key]=latest;first[key]=oldest
  aliases[url.rstrip('/').removesuffix('/index.json').lower()]=[key,branch]
for n,obj in [('more-release-history',release),('more-first-releases',first),('store-aliases',aliases)]:
 (base/f'{n}.json').write_text(json.dumps(obj,sort_keys=True,separators=(',',':'))+'\n')
