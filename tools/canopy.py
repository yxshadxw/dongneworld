# PC에만 두는 촘촘한 숲 조각(woodbig/)의 원본을 만든다. Python 3와 numpy, rasterio가 있어야 한다.
# 원본: Meta와 WRI의 CHMv2 (https://registry.opendata.aws/dataforgood-fb-forests/), 필요한 z10 tif를 t/에 받아 둔다.
#   python3 canopy.py <tree/index.json> <raw 폴더>   칸마다 576x704 바이트(약 8m 칸에서 가장 높은 나무, m)
# 그다음 cargo run --release --example canopy 로 누른다.
import sys,json,os,math,time,numpy as np,rasterio
from rasterio.windows import Window
from multiprocessing import Pool
W,H=576,704; K=20037508.342789244; RES=2*K/1024/32768
def my(lat): return math.asinh(math.tan(math.radians(lat)))/math.pi*K
def qk(x,y,z=10): return ''.join(str((x>>i&1)+2*(y>>i&1)) for i in range(z-1,-1,-1))
def read(x0,y0,x1,y1):
    a=np.zeros((y1-y0,x1-x0),np.uint8); any_=False
    for ty in range(y0//32768,(y1-1)//32768+1):
        for tx in range(x0//32768,(x1-1)//32768+1):
            p='t/%s.tif'%qk(tx,ty)
            if not os.path.exists(p): continue
            X0,Y0,X1,Y1=max(x0,tx*32768),max(y0,ty*32768),min(x1,(tx+1)*32768),min(y1,(ty+1)*32768)
            with rasterio.open(p) as f: a[Y0-y0:Y1-y0,X0-x0:X1-x0]=f.read(1,window=Window(X0-tx*32768,Y0-ty*32768,X1-X0,Y1-Y0)); any_=True
    return a if any_ else None
def job(k):
    x,y=map(int,k.split('_')); w,s=x*.05,y*.05
    ex=np.round(np.linspace((w/180*K+K)/RES,((w+.05)/180*K+K)/RES,W+1)).astype(np.int64)
    ey=np.round([(K-my(s+.05*(1-j/H)))/RES for j in range(H+1)]).astype(np.int64)
    a=read(int(ex[0]),int(ey[0]),int(ex[-1]),int(ey[-1]))
    if a is None: return 0
    np.maximum.reduceat(np.maximum.reduceat(a,ey[:-1]-ey[0],axis=0),ex[:-1]-ex[0],axis=1).tofile(f'{sys.argv[2]}/{k}.raw'); return 1
if __name__=='__main__':
    os.makedirs(sys.argv[2],exist_ok=True); L=json.load(open(sys.argv[1]))['cells'] if sys.argv[1].endswith('.json') else sys.argv[1].split(','); t=time.time()
    with Pool(4) as p: n=sum(p.imap_unordered(job,L,chunksize=8))
    print('칸',n,'/',len(L),round(time.time()-t),'초')
