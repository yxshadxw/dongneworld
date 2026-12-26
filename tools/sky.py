# 위성 사진(코페르니쿠스 센티널-2, 10m)에서 지붕색과 땅 색을 뽑는다. 저장소 폴더 밖의 빈 폴더에서 돌린다.
#   python3 sky.py 목록 <연도>          맑은 날을 고를 수 있게 9~11월 사진 목록을 만든다 (meta.json)
#   python3 sky.py 사진 <저장소 폴더>    칸마다 500x500점을 뽑는다 (raw/)
#   python3 sky.py 색                    색 이름으로 바꾼다 (dots/). wc/에 ESA WorldCover 2021 그림이 있어야 한다
#   cargo run --release --example sky -- dots <저장소>/sky <연-월>
# 필요한 것: numpy, scipy, rasterio, pyproj
import concurrent.futures as F, glob, json, os, re, subprocess, sys, urllib.request
import numpy as np, rasterio
from collections import defaultdict
from pyproj import Transformer
from rasterio.warp import transform
from rasterio.windows import from_bounds
from scipy import ndimage as nd
B = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/'
W = '52SBB 52SBC 52SBD 52SBE 52SBF 52SBG 52SBH 52SCC 52SCD 52SCE 52SCF 52SCG 52SCH 52SDC 52SDD 52SDE 52SDF 52SDG 52SDH 52SED 52SEE 52SEF 52SEG 52SEH 52SFG 52SGG 51SXC 51SYB 51SXT 51SYT 51SXU 51SYU 51SXV 51SYV'.split()

def ls(p): return re.findall('<Prefix>([^<]+/)</Prefix>', urllib.request.urlopen(B + '?list-type=2&delimiter=/&prefix=' + p, timeout=20).read().decode())
def month(a):
    t, y, m = a
    try: return [q for q in ls(f'sentinel-s2-l2a-cogs/{t[:2]}/{t[2]}/{t[3:]}/{y}/{m}/') if 'L2A' in q]
    except Exception: return []
def fact(p):
    try:
        j = json.load(urllib.request.urlopen(B + p + p.split('/')[-2] + '.json', timeout=20)); q = j['properties']
        return dict(p=p, cc=q['eo:cloud_cover'], nd=q['s2:nodata_pixel_percentage'], sun=q['view:sun_elevation'], sh=q['s2:cloud_shadow_percentage'], bbox=j['bbox'], date=q['datetime'][:10])
    except Exception: return None
def listing(year):
    with F.ThreadPoolExecutor(32) as ex:
        p = sorted({q for l in ex.map(month, [(t, year, m) for t in W for m in (9, 10, 11)]) for q in l}); r = [x for x in ex.map(fact, p) if x]
    json.dump(r, open('meta.json', 'w')); print(len(r))

own, best = defaultdict(list), {}
def plan(repo):
    t = defaultdict(list)
    for x in json.load(open('meta.json')): t[''.join(x['p'].split('/')[1:4])].append(x)
    # 구름과 빈 곳이 적고 해가 높은 날
    best.update({k: min(v, key=lambda x: x['cc'] * 3 + x['nd'] + x['sh'] * 2 + max(0, 46 - x['sun']) * .12) for k, v in t.items() if k in W})
    for f in os.listdir(repo + '/gov'):
        if not f.endswith('.bin'): continue
        c = tuple(map(int, f.split('.')[0].split('_'))); lo, la = (c[0] + .5) * .05, (c[1] + .5) * .05; q = None
        for k, v in best.items():
            b = v['bbox']
            if not (b[0] < lo < b[2] and b[1] < la < b[3]): continue
            T = Transformer.from_crs(4326, 32600 + int(k[:2]), always_xy=True); X, Y = T.transform(lo, la); cx, cy = T.transform((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); d = max(abs(X - cx), abs(Y - cy))
            if q is None or d < q[0]: q = (d, k)
        if q: own[q[1]].append(c)
def do(k):
    p=B+best[k]['p'];fs=[]
    for n in('TCI','B08','SCL'):
        f=f'{k}_{n}.tif';fs.append(f)
        subprocess.run(['curl','-sS','--retry','4','-o',f,p+n+'.tif'],check=True)
    r=[rasterio.open(f) for f in fs];a=[r[0].read(),r[1].read(1),r[2].read(1)]
    g=(np.arange(500)+.5)/500*.05
    for x,y in own[k]:
        lo,la=np.meshgrid(x*.05+g,(y+1)*.05-g)
        X,Y=transform('EPSG:4326',r[0].crs,lo.ravel(),la.ravel());X=np.array(X);Y=np.array(Y)
        o=np.zeros((500*500,4),np.uint8)
        T=r[0].transform;c=((X-T.c)/T.a).astype(int);w=((Y-T.f)/T.e).astype(int);ok=(c>=0)&(w>=0)&(c<a[0].shape[2])&(w<a[0].shape[1])
        o[ok,:3]=a[0][:,w[ok],c[ok]].T
        o[ok,3]=np.clip(a[1][w[ok],c[ok]]/7116*255,0,255)
        s=np.zeros(250000,np.uint8);s[ok]=a[2][w[ok]//2,c[ok]//2];o[np.isin(s,(0,1,3,8,9,10,11))&(s!=0)&np.isin(s,(3,8,9,10))]=0
        np.save(f'raw/{x}_{y}.npy',o.reshape(500,500,4))
    for f in fs: os.remove(f)
    print(k,'끝',len(own[k]),flush=True)
# 0 풀·숲·물·모름, 1 검정, 2 회색, 3 흰색, 4 파랑, 5 청록(초록 방수칠), 6 연두·초록, 7 주황·빨강, 8 갈색·자주, 9 노랑·아이보리, 10 흙(밝음), 11 흙(어두움)
def classify(a):
    a=a.astype(np.float32);r,g,b,n=a[...,0],a[...,1],a[...,2],a[...,3]*2
    none=(r+g+b)==0
    mx=np.maximum(np.maximum(r,g),b);mn=np.minimum(np.minimum(r,g),b);s=(mx-mn)/np.maximum(mx,1);v=(r+g+b)/3
    nd=(n-r)/np.maximum(n+r,1)
    c=np.full(r.shape,2,np.uint8)
    c[v<62]=1; c[(v>205)&(s<.22)]=3
    hue=s>.2
    blue=hue&(b>=g)&(b>r*1.18); c[blue]=4
    c[blue&(g>b*.93)&(g>r*1.2)]=5
    gr=hue&(g>b)&(g>r*1.12); c[gr]=5; c[gr&(b<g*.8)]=6
    red=hue&(r>g*1.3)&(r>b*1.3); c[red]=7; c[red&(v<95)]=8
    c[hue&~red&(r>g*1.08)&(b>=g*.93)&(r>b)&(s>.25)]=8
    warm=hue&~red&(r>=g*.98)&(g>b*1.08); c[warm]=10; c[warm&(v<115)]=11; c[warm&(v>190)]=9
    c[red&(g>b*1.35)&(r<g*1.6)]=10
    leaf=(b<g*1.02)&(b<r*1.25); c[leaf&(nd>.33)&(v<140)]=0; c[leaf&(nd>.45)]=0
    c[(n<r*.75)&(v<75)&(b>r)]=0   # 물
    c[(v<30)]=0
    c[none]=0
    return c
def cover(k):
    x,y=map(int,k.split('_'));lo,la=x*.05,y*.05
    t=f'wc/N{int(la+1e-6)//3*3:02d}E{int(lo+1e-6)//3*3:03d}.tif'
    try:
        with rasterio.open(t) as r: return r.read(1,window=from_bounds(lo,la,lo+.05,la+.05,r.transform),out_shape=(500,500),boundless=True,fill_value=0)
    except rasterio.errors.RasterioIOError: return np.zeros((500,500),np.uint8)
def grid(a,k):
    c=classify(a);w=cover(k)
    c[c==1]=2; c[c==11]=10          # 어두운 회색은 회색, 흙은 하나로
    town=nd.binary_dilation(w==50,iterations=2)
    hard=(c>0)&(c!=10); soil=(c==10)
    # 시가지 밖: 덩어리가 작으면 버린다. 논밭의 흙은 늘 버린다.
    l,n=nd.label(c>0,np.ones((3,3)));big=np.bincount(l.ravel(),weights=hard.ravel(),minlength=n+1)>=8;big[0]=False
    l2,n2=nd.label(soil);b2=np.bincount(l2.ravel(),minlength=n2+1)>=40;b2[0]=False;bare=b2[l2]
    c[hard&~town&~big[l]]=0
    c[soil&~bare]=2; c[soil&~bare&~town]=0
    c[soil&bare&(nd.uniform_filter((w==40).astype(np.float32),9)>.5)]=0
    return c

def one(p):
    k = p[4:-4]; open(f'dots/{k}.dot', 'wb').write(grid(np.load(p), k).astype(np.uint8).tobytes())
if __name__ == '__main__':
    a = sys.argv[1:]
    if a[0] == '목록': listing(int(a[1]))
    if a[0] == '사진':
        os.makedirs('raw', exist_ok=True); plan(a[1])
        with F.ProcessPoolExecutor(3) as ex: list(ex.map(do, own))
    if a[0] == '색':
        os.makedirs('dots', exist_ok=True)
        with F.ProcessPoolExecutor(4) as ex: list(ex.map(one, sorted(glob.glob('raw/*.npy')), chunksize=8))
