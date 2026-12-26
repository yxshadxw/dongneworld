# 단지와 사진을 미터 좌표로 바꿔 placer 가 읽을 파일로 만든다
import json,sys,math,numpy as np
from pyproj import Transformer
from shapely.geometry import Polygon,MultiPolygon
from shapely.validation import make_valid
name,js=sys.argv[1],sys.argv[2]
d=np.load(f'/root/est/s2/{name}.npz'); a=d['a'].astype(np.float32); scl=d['scl']; m=json.load(open(f'/root/est/s2/{name}.json')); x0,y1,W,H,z=d['org']; W,H=int(W),int(H)
J=json.load(open(js)); T=Transformer.from_crs(4326,32600+int(z),always_xy=True)
lon=(J['bbox'][0]+J['bbox'][2])/2; lat=(J['bbox'][1]+J['bbox'][3])/2
conv=(lon-(int(z)*6-183))*math.sin(math.radians(lat))
# x 는 동쪽, y 는 남쪽 (m), 원점은 사진 왼쪽 위
f=lambda p:(lambda q:[round(q[0]-x0,2),round(y1-q[1],2)])(T.transform(*p[:2]))
pick=[i for i,q in enumerate(m) if q['bad']<.05]
# 해 높이가 고루 섞이게 고른다
want=[]; 
for lo,hi,n in ((0,30,6),(30,36,4),(36,46,5),(46,56,4),(56,80,4)):
    c=[i for i in pick if lo<=m[i]['el']<hi]; c.sort(key=lambda i:m[i]['bad']); c=sorted(c[:n]); want+=c
sc=[]; out=[]
for i in want:
    v=a[i,0]+a[i,1]+a[i,2]+.6*a[i,3]; out.append(v); sc.append(dict(az=m[i]['az']-conv,el=m[i]['el'],date=m[i]['date'][:10]))
np.stack(out).astype('<f4').tofile(f'/root/est/{name}.f32')
B=[]
for b in J['buildings']:
    if len(b['g'])<4: continue
    r=[f(p) for p in b['g']]; P=Polygon(r)
    if not P.is_valid: P=P.buffer(0)
    if P.is_empty: continue
    g=b.get('gov') or {}
    h=b['h'] or (b['n'] or 0)*2.9 or 0
    B.append(dict(r=r,area=round(P.area,1),h=round(float(h),1),n=b['n'],c=[P.centroid.x,P.centroid.y],dong=(g.get('dong') if isinstance(g,dict) else None),P=P))
S=[]
for s in J['sites']:
    P=Polygon([f(p) for p in s['g'][0]]).buffer(0)
    if P.area<3000: continue
    ins=[i for i,b in enumerate(B) if P.contains(b['P'].centroid)]
    S.append(dict(id=s['id'],name=s['name'],school=s['school'],ring=[[round(x,2),round(y,2)] for x,y in (P if P.geom_type=='Polygon' else max(P.geoms,key=lambda g:g.area)).exterior.coords],area=P.area,inside=ins,reg=s['reg']))
for b in B: del b['P']
json.dump(dict(W=W,H=H,scenes=sc,buildings=B,sites=S,org=[float(x0),float(y1),int(z)]),open(f'/root/est/{name}.in.json','w'))
print(len(want),[ (s['date'],round(s['az']),round(s['el'])) for s in sc]); print(len(S),len(B))
