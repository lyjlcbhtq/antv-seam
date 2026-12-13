"""Build the offline subset of Live Atlas’ CC BY 4.0 USGS ComCat export."""
import csv
import hashlib
import json
import os
from pathlib import Path
import ssl
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'docs' / 'data'
RAW = Path(os.environ['CONTEST_DOWNLOADS'])
URL = 'https://raw.githubusercontent.com/liveatlasearth/earthquake-catalogs/98227e05150991a393137ebbaa7c6dc27fa95190/data/world_m5_plus_2016_2025.csv'
LAND_URL = 'https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_land.zip'
GIT_BLOB = '158b88ca8699fef638dce74cc25b4b6ec83a6a3e'


def fetch(name, url, max_bytes):
    dest = RAW / name
    if dest.exists():
        return dest
    request = urllib.request.Request(url, headers={'User-Agent':'Seam180-offline-snapshot/1.0'})
    temporary = dest.with_suffix(dest.suffix + '.part')
    with urllib.request.urlopen(request, timeout=40, context=ssl.create_default_context()) as response:
        if not response.geturl().startswith('https://'):
            raise ValueError('Insecure redirect')
        with temporary.open('wb') as out:
            total = 0
            while chunk := response.read(65536):
                total += len(chunk)
                if total > max_bytes:
                    raise ValueError('Unexpected download size')
                out.write(chunk)
    os.replace(temporary, dest)
    return dest


def digest(src):
    with src.open('rb') as inp:
        return hashlib.file_digest(inp,'sha256').hexdigest()


def write(name, data):
    DATA.mkdir(parents=True,exist_ok=True)
    out = DATA / name
    text = json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':'))+'\n'
    out.write_text(text,encoding='utf-8',newline='\n')
    print(name, out.stat().st_size, digest(out))


def catalogue():
    raw = fetch('world_m5_plus_2016_2025.csv', URL, 3000000)
    blob = hashlib.sha1(b'blob %d\0' % raw.stat().st_size)
    with raw.open('rb') as fd:
        while block := fd.read(65536):
            blob.update(block)
    if blob.hexdigest() != GIT_BLOB:
        raise ValueError('Unexpected CSV source. Check the pinned upstream commit.')
    items, seen, count = [], set(), 0
    with raw.open('r', encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            count += 1
            lon, lat = float(row['longitude']), float(row['latitude'])
            if not (170 <= lon % 360 <= 190 and -27 <= lat <= -13):
                continue
            key = row['usgs_id']
            if key in seen or not key.isalnum():
                raise ValueError('Unexpected event key ' + key)
            seen.add(key)
            mag, depth = map(float, (row['magnitude'],row['depth_km']))
            if not (5 <= mag <= 10 and -10 <= depth < 900 and '2016' <= row['time'] < '2026'):
                raise ValueError(key)
            items.append([key,row['time'],lon,lat,mag,depth,row['mag_type']])
    items.sort(key=lambda item:(item[1],item[0]))
    if count != 17503 or not items:
        raise RuntimeError('Unexpected catalogue size')
    write('events.json',dict(source='Live Atlas, USGS ComCat',credit='https://www.liveatlas.earth/',
         license='https://creativecommons.org/licenses/by/4.0/',url=URL,sha256=digest(raw),
         changes='2016–2025, M5+, 170°E–170°W, 27°S–13°S. Subset of rows and fields.',
         rawCount=count,fields=['id','utc','lon','lat','mag','depthKm','magType'],events=items))
    print('subset',len(items),'raw',count,'east',sum(t[2]>=0 for t in items))
    print('largest',sorted(items,key=lambda item:-item[4])[:4])


if __name__ == '__main__':
    catalogue()
