"""Extract only the pinned UMD file, notices and a regional public-domain land subset."""
import base64
import hashlib
import struct
import tarfile
import zipfile
from catalogue import fetch, digest, write, ROOT, LAND_URL

VERSION = '3.0.0-alpha.2'
SRI = 'sha512-HMzU50PCxGrBbaJuP/LqO7D5rzg1rwM7RIuo5qAoFNw4U6KP8uvdY8qZkQwt9C8L46XM9oMgRsQjt+v/qkjEBQ=='
URL = f'https://registry.npmjs.org/@antv/l7/-/l7-{VERSION}.tgz'


def l7():
    tgz = fetch(f'l7-{VERSION}.tgz',URL,4000000)
    with tgz.open('rb') as fd:
        checksum = 'sha512-' + base64.b64encode(hashlib.file_digest(fd,'sha512').digest()).decode()
    if checksum != SRI:
        raise ValueError('L7 tarball integrity mismatch')
    out = ROOT / 'docs' / 'vendor'
    out.mkdir(exist_ok=True, parents=True)
    expected = {'package/dist/l7.min.js':'l7.min.js', 'package/LICENSE.md':'LICENSE-L7.md'}
    with tarfile.open(tgz,'r:gz') as arc:
        for item in arc:
            if 'licens' in item.name.lower() or item.name.endswith('.min.js'):
                print(item.name, item.size)
            if item.name not in expected or not item.isfile():
                continue
            path = out / expected[item.name]
            with arc.extractfile(item) as src:
                path.write_bytes(src.read())
            print(digest(path),path.name)
    if not (out / 'l7.min.js').is_file():
        raise RuntimeError('No bundled L7 renderer')


LAND_SHA = 'e547d749445eaa0964aba76738090ec88f5e63c4585122170f98c67a7ea922dc'


def land():
    raw = fetch('ne_10m_land.zip', LAND_URL, 7000000)
    if digest(raw) != LAND_SHA:
        raise RuntimeError('Natural Earth archive changed. Review source before updating.')
    rings = []
    with zipfile.ZipFile(raw) as z:
        version = z.read('ne_10m_land.VERSION.txt').decode().strip()
        with z.open('ne_10m_land.shp') as shp:
            header = shp.read(100)
            if struct.unpack_from('>i', header, 0)[0] != 9994 or struct.unpack_from('<i',header,32)[0] != 5:
                raise ValueError('Expected polygon shapefile')
            while h := shp.read(8):
                _, words = struct.unpack('>2i',h)
                record = shp.read(words*2)
                parts, n = struct.unpack_from('<2i',record,36)
                indices = (*struct.unpack_from(f'<{parts}i',record,44),n)
                base = 44 + 4*parts
                for a,b in zip(indices,indices[1:]):
                    if b-a < 4:
                        continue
                    # Natural Earth has already cut features at +/-180.
                    # Keep whole regional island rings with a generous margin.
                    x,y = struct.unpack_from('<dd',record,base+a*16)
                    if abs(x)<155 or not -41<y<-1:
                        continue
                    ring = []
                    for j in range(a,b):
                        x,y = struct.unpack_from('<dd',record,base+j*16)
                        if abs(x)<150 or not -42<y<1:
                            ring = []
                            break
                        p = [round(x,4),round(y,4)]
                        if not ring or ring[-1] != p:
                            ring.append(p)
                    if len(ring)<4 or ring[0]!=ring[-1]:
                        continue
                    if not any(abs(lon)>=164 and -32<=lat<=-8 for lon,lat in ring):
                        continue
                    area2 = sum(p[0]*q[1]-q[0]*p[1] for p,q in zip(ring,ring[1:]))
                    # Only outer coastlines are used for this small-scale background.
                    if area2 < 0:
                        rings.append(ring[::-1])
    print('Natural Earth',version,'islands',len(rings),'vertices',sum(map(len,rings)))
    if not rings:
        raise RuntimeError('No regional land polygons')
    write('land.json',dict(source='Natural Earth, 1:10m land',version=version,url=LAND_URL,
          sha256=LAND_SHA,rings=rings))


if __name__ == '__main__':
    l7()
    land()
