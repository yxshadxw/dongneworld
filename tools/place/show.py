import json,sys,glob,numpy as np
from PIL import Image,ImageDraw
name=sys.argv[1]; want=sys.argv[2:]
J=json.load(open(f'/root/est/{name}.in.json')); W,H=J['W'],J['H']; S=len(J['scenes']); a=np.fromfile(f'/root/est/{name}.f32','<f4').reshape(S,H,W)
su=[i for i,s in enumerate(J['scenes']) if s['el']>60]; wi=[i for i,s in enumerate(J['scenes']) if s['el']<32]
R=[json.load(open(f)) for f in glob.glob(f'/root/est/out/{name}_*.json')]; rows=[]
for w in want:
    r=next((r for r in R if w in r['name']),None); s=next(s for s in J['sites'] if w in s['name'] and (r is None or s['id']==r['id']))
    x=[p[0] for p in s['ring']]; y=[p[1] for p in s['ring']]; cx,cy=(min(x)+max(x))/2,(min(y)+max(y))/2; q=max(max(x)-min(x),max(y)-min(y))/2+50
    i0,j0,n=int((cx-q)/10),int((cy-q)/10),int(2*q/10); row=Image.new('RGB',(1500,500))
    for k,ix in enumerate((su,wi,wi)):
        m=np.median(a[ix],0)[max(j0,0):j0+n,max(i0,0):i0+n]; lo,hi=np.percentile(m,2),np.percentile(m,98); im=Image.fromarray((np.clip((m-lo)/(hi-lo),0,1)*255).astype(np.uint8)).resize((500,500),3).convert('RGB')
        f=lambda p:((p[0]-max(i0,0)*10)*50/n,(p[1]-max(j0,0)*10)*50/n); g=ImageDraw.Draw(im)
        g.line([f(p) for p in s['ring']],fill=(255,220,0))
        if k<2 or r is None:
            for i in s['inside']:
                b=J['buildings'][i]
                if b['area']>150: g.line([f(p) for p in b['r']],fill=(255,40,40),width=1)
        if k!=1 and r:
            for d in r['dongs']:
                for p in d['p']: g.polygon([f(v) for v in p],outline=(0,255,255))
        row.paste(im,(k*500,0))
    rows.append(row)
o=Image.new('RGB',(1500,500*len(rows)))
for i,r in enumerate(rows): o.paste(r,(0,500*i))
o.save('/tmp/s.png')
