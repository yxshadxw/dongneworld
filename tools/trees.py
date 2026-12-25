# 전국 나무 조각(tree/)을 만드는 도구. Python 3와 numpy, rasterio가 있어야 한다.
# 원본: Meta와 WRI의 CHMv2 (https://registry.opendata.aws/dataforgood-fb-forests/), 필요한 z10 tif를 t/에 받아 둔다.
# town.bin은 gov/의 건물 비율을 칸마다 적은 파일이다(i32 x, i32 y, 36x44 바이트, 퍼센트).
# 0.05도 칸마다 나무 자료 조각을 만든다.
# 조각: zlib( "DNTREE1" i32 x, i32 y, 숲 144x176 칸(반 바이트씩, 높이 2m 단위), 시가지 36x44 비트, 나무 수 varint, [칸 번호 차이 varint, 높이 m] )
import struct,math,zlib,os,sys,numpy as np,rasterio
from rasterio.windows import Window
from rasterio.windows import from_bounds
FW,FH,CW,CH,TW,TH=1152,1408,144,176,36,44
d=open('town.bin','rb').read();R=8+TW*TH
TOWN={struct.unpack('<ii',d[i:i+8]):np.frombuffer(d[i+8:i+R],np.uint8).reshape(TH,TW) for i in range(0,len(d),R)}
CELLS=sorted({(x+i,y+j) for x,y in TOWN for i in range(-2,3) for j in range(-2,3)})
K=20037508.342789244; RES=2*K/1024/32768
def my(lat): return math.asinh(math.tan(math.radians(lat)))/math.pi*K
def qk(x,y,z=10): return ''.join(str((x>>i&1)+2*(y>>i&1)) for i in range(z-1,-1,-1))
def px(lon): return (lon/180*K+K)/RES
def py(lat): return (K-my(lat))/RES
def read(x0,y0,x1,y1):
    a=np.zeros((y1-y0,x1-x0),np.uint8);any_=False
    for ty in range(y0//32768,(y1-1)//32768+1):
        for tx in range(x0//32768,(x1-1)//32768+1):
            p='t/%s.tif'%qk(tx,ty)
            if not os.path.exists(p): continue
            X0,Y0,X1,Y1=max(x0,tx*32768),max(y0,ty*32768),min(x1,(tx+1)*32768),min(y1,(ty+1)*32768)
            with rasterio.open(p) as f: a[Y0-y0:Y1-y0,X0-x0:X1-x0]=f.read(1,window=Window(X0-tx*32768,Y0-ty*32768,X1-X0,Y1-Y0));any_=True
    return a if any_ else None
def vi(n):
    o=bytearray()
    while n>127: o.append(n&127|128); n>>=7
    o.append(n); return bytes(o)
def make(c):
    x,y=c; w,s=x*.05,y*.05
    xs=[px(w+.05*i/FW) for i in (0,FW)]; ex=np.round(np.linspace(xs[0],xs[1],FW+1)).astype(np.int64)
    ey=np.round([py(s+.05*(1-j/FH)) for j in range(FH+1)]).astype(np.int64)
    a=read(int(ex[0]),int(ey[0]),int(ex[-1]),int(ey[-1]))
    if a is None or a.max()<3: return None
    ix,iy=(ex[:-1]-ex[0]),(ey[:-1]-ey[0])
    f=np.maximum.reduceat(np.maximum.reduceat(a,iy,axis=0),ix,axis=1)
    # 숲: 32m 칸에서 3m 넘는 자리가 45% 이상일 때 그 높이
    tall=(a>=3).astype(np.uint16); n=np.add.reduceat(np.add.reduceat(tall,iy[::8],axis=0,dtype=np.uint16),ix[::8],axis=1,dtype=np.uint32)
    cnt=np.diff(np.append(iy[::8],a.shape[0]))[:,None]*np.diff(np.append(ix[::8],a.shape[1]))[None]
    b=f.reshape(CH,8,CW,8).astype(np.uint16); hi=(b*(b>=3)).sum(axis=(1,3))/np.maximum(1,(b>=3).sum(axis=(1,3)))
    co=np.where(n>=.45*cnt,np.clip(np.round(hi/2),1,15),0).astype(np.uint8)
    t=TOWN.get(c); m=np.zeros((TH,TW),bool)
    if t is not None:
        q=np.pad(t>=8,1); m=q[1:-1,1:-1]|q[:-2,1:-1]|q[2:,1:-1]|q[1:-1,:-2]|q[1:-1,2:]
    pts=b''; k=0
    if m.any():
        # 봉우리: 둘레 여덟 칸보다 높거나 같은 칸. 같은 높이면 번호가 앞선 쪽.
        g=f.astype(np.int32)*4+((np.arange(FW)[None]*7+np.arange(FH)[:,None]*13)%4); p=np.pad(g,1); top=f>=4
        for dy in (-1,0,1):
            for dx in (-1,0,1):
                if dx or dy: top&=(g>p[1+dy:FH+1+dy,1+dx:FW+1+dx]) if (dy,dx)>(0,0) else (g>=p[1+dy:FH+1+dy,1+dx:FW+1+dx])
        # 나무가 이어진 곳은 꼭대기가 뭉개져 보이므로, 8m 네모마다 가장 높은 자리에도 한 그루를 둔다.
        q=g.reshape(FH//2,2,FW//2,2).transpose(0,2,1,3).reshape(FH//2,FW//2,4); w4=q.argmax(axis=2)
        ok=(q.max(axis=2)>=16)&((q>=12).sum(axis=2)>=3)
        jj,ii=np.nonzero(ok); k4=w4[jj,ii]; top[jj*2+k4//2,ii*2+k4%2]=True
        top&=np.kron(m,np.ones((32,32),bool))
        at=np.flatnonzero(top); k=len(at); h=f.ravel()[at]
        gap=np.diff(np.concatenate([[0],at])); pts=b''.join(map(vi,gap.tolist()))+bytes(h.tolist())
    if not co.any() and not k: return None
    half=(co[:,::2]|co[:,1::2]<<4).tobytes()
    raw=b'DNTREE1'+struct.pack('<ii',x,y)+half+np.packbits(m).tobytes()+vi(k)+pts
    z=zlib.compress(raw,9); return z,k,int(m.sum()),float((co>0).mean()),len(zlib.compress(half,9))
import json,time
from multiprocessing import Pool
def job(c):
    try: r=make(c)
    except Exception as e: return c,repr(e)
    if r: open('out/%d_%d.bin'%c,'wb').write(r[0]); return c,(len(r[0]),)+r[1:]
    return c,None
if __name__=='__main__':
    os.makedirs('out',exist_ok=True);t=time.time();L=[]
    with Pool(4) as p:
        for i,q in enumerate(p.imap_unordered(job,CELLS,chunksize=8)):
            L.append(q)
            if i%500==0: print(i,round(time.time()-t),flush=True)
    bad=[q for q in L if isinstance(q[1],str)];ok=[q for q in L if q[1] and not isinstance(q[1],str)]
    print('칸',len(ok),'없음',len(L)-len(ok)-len(bad),'오류',len(bad),bad[:3]);print('MB',sum(q[1][0] for q in ok)/1e6,'숲만',sum(q[1][4] for q in ok)/1e6,'나무',sum(q[1][1] for q in ok),'최대',max(ok,key=lambda q:q[1][0]))
    json.dump({'date':'2026-12','cells':['%d_%d'%q[0] for q in sorted(ok)]},open('out/index.json','w'),separators=(',',':'))
