"""Download Poly Haven assets (CC0). usage: ph.py models|textures|hdris RES id [id...]
Models: gltf at RES. Textures: diff, nor_gl, arm, disp jpg at RES. HDRIs: hdr at RES."""
import json, os, sys, urllib.request, concurrent.futures as cf
kind, res, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
OUT = os.environ.get('PH_CACHE', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '.cache', 'polyhaven'))
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'}), timeout=120) as r:
        return r.read()
def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0: return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = get(url); open(path, 'wb').write(data)
jobs = []
info = {}
for i in ids:
    files = json.loads(get(f'https://api.polyhaven.com/files/{i}'))
    meta = json.loads(get(f'https://api.polyhaven.com/info/{i}'))
    info[i] = {'name': meta.get('name'), 'authors': list(meta.get('authors', {}).keys()), 'license': 'CC0'}
    d = f'{OUT}/{kind}/{i}'
    if kind == 'models':
        r = res if res in files['gltf'] else sorted(files['gltf'])[0]
        g = files['gltf'][r]['gltf']
        jobs.append((g['url'], f'{d}/{i}.gltf'))
        for name, f in g['include'].items(): jobs.append((f['url'], f'{d}/{name}'))
        # Some plants keep their leaf outline in a picture of its own, which the glTF leaves out.
        if r in files.get('Alpha', {}): jobs.append((files['Alpha'][r]['png']['url'], f'{d}/textures/{i}_alpha_{r}.png'))
    elif kind == 'textures':
        for m in ['Diffuse', 'nor_gl', 'arm', 'Displacement']:
            if m in files and res in files[m]:
                f = files[m][res].get('jpg') or files[m][res].get('png')
                jobs.append((f['url'], f'{d}/{m}.jpg'))
    elif kind == 'hdris':
        f = files['hdri'][res]['hdr']; jobs.append((f['url'], f'{d}/{i}_{res}.hdr'))
with cf.ThreadPoolExecutor(8) as ex:
    for f in cf.as_completed([ex.submit(fetch, u, p) for u, p in jobs]): f.result()
lic = f'{OUT}/credits.json'
allc = json.load(open(lic)) if os.path.exists(lic) else {}
allc.update(info); json.dump(allc, open(lic, 'w'), indent=1)
print('ok', kind, len(jobs), 'files')
