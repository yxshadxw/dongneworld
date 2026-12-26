# 봄과 겨울 위성 사진(코페르니쿠스 센티널-2, 20m)에서 논, 비닐하우스, 늘푸른 숲을 가려 전국 조각의 점을 만든다.
# sky.py를 돌린 폴더에서 이어 돌린다(wc/의 ESA WorldCover 2021이 필요하다). 날짜를 고르는 법은 아래 '고르기'.
#   python3 season.py 고르기                봄(5월 8일~6월 24일) 다섯 날, 겨울(12~2월) 세 날을 구름이 적은 순으로 고른다
#   python3 season.py 뽑기 <저장소>           sea/에 칸마다 여덟 값을 뽑는다
#   python3 season.py 가리기 <땅 높이 폴더>    sdots/에 종류를 적는다
#   cargo run --release --example season -- sdots <저장소>/season <날짜>
import sys, os, glob, json, time, warnings, numpy as np, rasterio, concurrent.futures as F
from collections import defaultdict
from scipy import ndimage as nd
from rasterio.warp import transform
import sky
warnings.filterwarnings('ignore'); DEM=''
def m2(a):
    t,y,m=a
    try: return [q for q in sky.ls(f'sentinel-s2-l2a-cogs/{t[:2]}/{t[2]}/{t[3:]}/{y}/{m}/') if 'L2A' in q]
    except Exception: return []
def pick(v,f,n,gap=6):
    from datetime import date
    v=sorted([x for x in v if f(x['date'])],key=lambda x:x['cc']+x['nd']*.7+x['sh'])
    r=[]
    for x in v:
        d=date.fromisoformat(x['date'])
        if any(abs((d-date.fromisoformat(q['date'])).days)<gap for q in r): continue
        r.append(x)
        if len(r)==n: break
    return r
def choose():
    J=[(t,y,m) for t in sky.W for y,m in ((2026,1),(2026,2),(2025,12),(2026,5),(2026,6),(2025,5),(2025,6),(2026,8),(2025,8))]
    with F.ThreadPoolExecutor(48) as ex:
        p=sorted({q for l in ex.map(m2,J) for q in l}); r=[x for x in ex.map(sky.fact,p) if x]
    json.dump(r,open('season.json','w')); print(len(p),len(r))
    T=defaultdict(list)
    for x in json.load(open('season.json')):
        T[''.join(x['p'].split('/')[1:4])].append(x)
    out={}
    for k,v in T.items():
        fl=pick(v,lambda d:'05-08'<=d[5:]<='06-24',5); wi=pick(v,lambda d:d[5:7] in('12','01','02'),3,1)
        out[k]=dict(flood=[x['p'] for x in fl],winter=[x['p'] for x in wi])
        print(k,[(x['date'],round(x['cc']),round(x['nd'])) for x in fl],[(x['date'],round(x['cc']),round(x['nd'])) for x in wi])
    json.dump(out,open('scenes.json','w'))
# 철마다의 위성 사진(20m)에서 모내기 물, 겨울 푸름, 비닐 밝기를 칸마다 뽑는다 (sea/)
B=sky.B; S={}
def rd(p,b):
    o={} if b in('B11','B12','SCL') else {'overview_level':0}
    for t in range(5):
        try:
            with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_NUM_THREADS='2'):
                with rasterio.open(B+p+b+'.tif',**o) as r: return r.read(1),r.transform,r.crs
        except Exception as e: time.sleep(2+t*2)
    raise e
def scene(p,bs):
    with F.ThreadPoolExecutor(5) as ex: v=list(ex.map(lambda b:rd(p,b),bs+['SCL']))
    s=v[-1][0]; ok=~np.isin(s,(0,1,3,8,9,10,11))&(v[0][0]>0)
    return [np.where(ok,a.astype(np.float32),np.nan) for a,_,_ in v[:-1]],v[-1][1],v[-1][2]
def do(k):
    cells=[c for c in sky.own[k] if not os.path.exists(f'sea/{c[0]}_{c[1]}.npy')]
    if not cells: return
    t0=time.time(); dm=np.full((5490,5490),-9,np.float32); na=np.zeros_like(dm); nx=np.full_like(dm,-1)
    for p in S[k]['flood'][:4]:
        (r,n,w),T,crs=scene(p,['B04','B08','B11'])
        nd=(n-r)/(n+r+1); d=(n-w)/(n+w+1)-nd; del r,n,w
        m=np.nan_to_num(d,nan=-9)>dm; dm[m]=d[m]; na[m]=nd[m]; nx=np.fmax(nx,nd); del nd,d,m
    W=[]
    for p in S[k]['winter'][:2]:
        v,T,crs=scene(p,['B02','B04','B08','B11']); W.append(np.stack(v))
    W=np.stack(W); w=np.nanmean(W,0,dtype=np.float32); mn=np.nanmin(np.where(np.isnan(W[:,2]),9,(W[:,2]-W[:,1])/(W[:,2]+W[:,1]+1)),0)
    f=np.stack([dm,na,nx,mn,w[0]/10000,w[1]/10000,w[2]/10000,w[3]/10000]).astype(np.float32)
    g=(np.arange(250)+.5)/250*.05
    for x,y in cells:
        lo,la=np.meshgrid(x*.05+g,(y+1)*.05-g); X,Y=transform('EPSG:4326',crs,lo.ravel(),la.ravel())
        c=((np.array(X)-T.c)/T.a).astype(int).clip(0,5489); q=((np.array(Y)-T.f)/T.e).astype(int).clip(0,5489)
        np.save(f'sea/{x}_{y}.npy',f[:,q,c].reshape(8,250,250).astype(np.float16))
    print(k,'끝',len(cells),round(time.time()-t0),flush=True)
from scipy import ndimage as nd
def feat(k):
    a=np.load(f'sea/{k}.npy').astype(np.float32); r=np.load(f'raw/{k}.npy').reshape(250,2,250,2,4).mean((1,3)) if os.path.exists(f'raw/{k}.npy') else np.zeros((250,250,4)); wc=sky.cover(k)[::2,::2]
    return a,r,wc
_D={}
def flat(k):
    x,y=map(int,k.split('_')); la,lo=int(y*.05+1e-6),int(x*.05+1e-6)
    if (la,lo) not in _D: _D.clear(); _D[la,lo]=np.load(f'{DEM}/{la}_{lo}.npy',mmap_mode='r')
    i=la*20+19-y; j=x-lo*20; z=np.array(_D[la,lo][i*180:i*180+180,j*180:j*180+180])
    r=nd.maximum_filter(z,5)-nd.minimum_filter(z,5); q=(np.arange(250)+.5)/250*180
    return r[q.astype(int)][:,q.astype(int)]<2.5
def cls(k):
    a,r,wc=feat(k); F,na,nx,mn,b,rd,n,s=a
    nv=(n-rd)/(n+rd+1e-4)
    water=(wc==80)|((n<.08)&(s<.05))
    paddy=(F>-.08)&(na<.45)&~water&(wc!=50)
    paddy=nd.median_filter(paddy.astype(np.uint8),3)>0
    paddy|=nd.binary_closing(paddy,np.ones((3,3)))&(wc==40)
    # 보리나 감자를 거두고 늦게 모내는 들은 사진 날에 물이 없다. 둘레가 논인 평평한 들은 논으로 본다.
    crop=(wc==40)|paddy; share=nd.uniform_filter(paddy.astype(np.float32),75)/np.maximum(nd.uniform_filter(crop.astype(np.float32),75),.02)
    paddy|=(wc==40)&(share>.22)&flat(k)
    farm=nd.uniform_filter(((wc==40)|(wc==30)|(wc==60)|paddy).astype(np.float32),15)
    town=nd.uniform_filter((wc==50).astype(np.float32),21)
    gh=(b/(rd+1e-4)>.76)&(s<n*1.12)&(n>.19)&(b>.088)&(nv<.42)&(farm>.35)&(town<.45)&~water&(wc!=10)
    gh=nd.median_filter(gh.astype(np.uint8),3)>0
    l,m=nd.label(gh); c=np.bincount(l.ravel()); gh=gh&(c[l]>=6)
    w=nd.uniform_filter(np.nan_to_num(mn),3); ever=wc==10
    o=np.zeros((250,250),np.uint8); o[ever&(w>.36)]=4; o[ever&(w>.50)]=3
    o=np.where(ever,nd.median_filter(o,5),0).astype(np.uint8); o[~np.isin(o,(0,3,4))]=0
    o[paddy]=1; o[gh]=2
    return o,r,a,wc

def one(p):
    k=p[4:-4]; open(f'sdots/{k}.dot','wb').write(cls(k)[0].tobytes())
if __name__=='__main__':
    a=sys.argv[1:]
    if a[0]=='고르기': choose()
    if a[0]=='뽑기':
        os.makedirs('sea',exist_ok=True); S.update(json.load(open('scenes.json'))); sky.plan(a[1])
        with F.ProcessPoolExecutor(2) as ex: list(ex.map(do,sky.own))
    if a[0]=='가리기':
        DEM=a[1]; os.makedirs('sdots',exist_ok=True)
        with F.ProcessPoolExecutor(4) as ex: list(ex.map(one,sorted(glob.glob('sea/*.npy')),chunksize=16))
