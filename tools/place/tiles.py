# placer 가 찾은 자리를 0.05도 조각(place/)으로 담는다: tiles.py <내놓을 폴더> <이름> …
# 사진을 절반도 설명하지 못한 곳은 아직 안 지어졌거나 헐린 곳일 수 있어 담지 않는다.
import json,sys,glob,os,zlib,math
from pyproj import Transformer
from shapely.geometry import Polygon
from shapely.ops import unary_union
BASE=os.environ.get('EST','/root/est'); out=sys.argv[1]; os.makedirs(out,exist_ok=True); T={}; put=drop=dongs=0; no=[]
for name in sys.argv[2:]:
    J=json.load(open(f'{BASE}/{name}.in.json')); x0,y1,z=J['org']; I={s['id']:s for s in J['sites']}; tr=Transformer.from_crs(32600+int(z),4326,always_xy=True)
    for f in glob.glob(f'{BASE}/out/{name}_*.json'):
        r=json.load(open(f)); s=I[r['id']]; big=[i for i in s['inside'] if J['buildings'][i]['area']>200 and J['buildings'][i]['h']>20]
        reg=s['reg']['dongs']; n=len([d for d in reg if (d[3] if d[3]>2 else d[2]*2.85+1.5)>12 and 60<d[1]<2500])
        if len(big)*2>=max(1,n): continue
        if r['score']/r['bare']>.55 or r['bare']<.6 or len(r['dongs'])<n: drop+=1; no.append(f"{r['name']} {r['score']/r['bare']:.2f}"); continue
        left=list(reg); L=[f"E\t{r['id']}\t{r['name']}"]; box=[999,999,-999,-999]
        for d in r['dongs']:
            m=min(range(len(left)),key=lambda i:(left[i][0]!=d['name'],abs(left[i][1]-d['area']))); q=left.pop(m)
            P=unary_union([Polygon(p).buffer(.05,join_style=2) for p in d['p']]).simplify(.4); P=max(P.geoms,key=lambda g:g.area) if P.geom_type!='Polygon' else P
            pts=[tr.transform(x0+x,y1-y) for x,y in P.exterior.coords[:-1]]; v=[]; c=(0,0)
            for a,b in pts: a,b=round(a*1e6),round(b*1e6); v+=[a-c[0],b-c[1]]; c=(a,b); box=[min(box[0],a/1e6),min(box[1],b/1e6),max(box[2],a/1e6),max(box[3],b/1e6)]
            L.append('\t'.join(['D',q[0],f'{q[1]:g}',str(int(q[2])),f'{q[3]:g}',','.join(map(str,v))]))
        # 동마다 따로 세우는 낮은 부속 건물(경비실, 상가)은 자리를 모르므로 담지 않는다.
        put+=1; dongs+=len(L)-1
        for i in range(math.floor(box[0]/.05),math.floor(box[2]/.05)+1):
            for j in range(math.floor(box[1]/.05),math.floor(box[3]/.05)+1): T.setdefault(f'{i}_{j}',{})[r['id']]=L
for k,v in T.items(): open(f'{out}/{k}.bin','wb').write(zlib.compress(('\n'.join(['DNPLC1','2026-12']+[l for q in sorted(v) for l in v[q]])+'\n').encode(),9))
json.dump(dict(date='2026-12',cells=sorted(T)),open(f'{out}/index.json','w'))
print(f'단지 {put}곳 {dongs}동, 뺀 곳 {drop}: {no}, 조각 {len(T)}, {sum(os.path.getsize(f"{out}/{k}.bin") for k in T)/1e3:.0f}KB')
