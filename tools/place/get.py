import json,re,os,sys,urllib.request,numpy as np,rasterio,concurrent.futures as F
from rasterio.windows import Window
from pyproj import Transformer
B='https://sentinel-cogs.s3.us-west-2.amazonaws.com/'
name,tile,(w,s,e,n),months=sys.argv[1],sys.argv[2],map(float,sys.argv[3].split(',')),sys.argv[4].split(',')
z=int(tile[:2]); T=Transformer.from_crs(4326,32600+z,always_xy=True)
xs,ys=zip(*[T.transform(a,b) for a in (w,e) for b in (s,n)])
x0,x1=np.floor(min(xs)/10)*10,np.ceil(max(xs)/10)*10; y0,y1=np.floor(min(ys)/10)*10,np.ceil(max(ys)/10)*10
W,H=int((x1-x0)/10),int((y1-y0)/10)
def ls(ym):
    y,m=ym.split('-'); t=urllib.request.urlopen(B+f'?list-type=2&delimiter=/&prefix=sentinel-s2-l2a-cogs/{z}/{tile[2]}/{tile[3:]}/{y}/{int(m)}/',timeout=30).read().decode()
    return re.findall(r'<Prefix>(sentinel-s2-l2a-cogs/[^<]*_L2A/)</Prefix>',t)
def one(p):
    try:
        q=json.load(urllib.request.urlopen(B+p+p.split('/')[-2]+'.json',timeout=30))['properties']
        if q['eo:cloud_cover']>75: return None
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR'):
            def rd(b,k):
                with rasterio.open(B+p+b+'.tif') as r:
                    c=int(round((x0-r.transform.c)/r.transform.a)); q_=int(round((y1-r.transform.f)/r.transform.e))
                    return r.read(1,window=Window(c,q_,W//k,H//k))
            scl=rd('SCL',2)
            bad=np.isin(scl,(0,1,3,8,9,10,11)).mean()
            if bad>.25 or scl.size==0: return None
            a=np.stack([rd(b,1) for b in('B02','B03','B04','B08')])
        return dict(p=p,date=q['datetime'],az=q['view:sun_azimuth'],el=q['view:sun_elevation'],bad=float(bad),baseline=q.get('s2:processing_baseline'),off=q.get('earthsearch:boa_offset_applied'),orbit=q.get('sat:relative_orbit'),sat=q.get('platform')),a,scl
    except Exception as ex: return None
with F.ThreadPoolExecutor(12) as ex: P=[p for l in ex.map(ls,months) for p in l]
with F.ThreadPoolExecutor(12) as ex: R=[r for r in ex.map(one,P) if r]
R.sort(key=lambda r:r[0]['date'])
np.savez_compressed(f'/root/est/s2/{name}.npz',a=np.stack([r[1] for r in R]),scl=np.stack([r[2] for r in R]),org=np.array([x0,y1,W,H,z]))
json.dump([r[0] for r in R],open(f'/root/est/s2/{name}.json','w'))
print(name,len(P),'->',len(R),(W,H)); [print(r[0]['date'][:16],round(r[0]['az']),round(r[0]['el']),round(r[0]['bad'],2),r[0]['orbit'],r[0]['off'],r[0]['baseline']) for r in R]
