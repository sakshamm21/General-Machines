import json,sys,math,statistics
d=json.load(open(sys.argv[1])); el=d['elements']
nodes={e['id']:(e['lon'],e['lat']) for e in el if e['type']=='node'}
lat0=13.759; kx=111320*math.cos(math.radians(lat0)); ky=110574
P=lambda lo,la:((lo-100.497)*kx,(la-lat0)*ky)
ways=[e for e in el if e['type']=='way']
bsegs=[]
for w in ways:
    if 'building' in w.get('tags',{}):
        pts=[P(*nodes[i]) for i in w['nodes'] if i in nodes]
        bsegs+= [(pts[i],pts[i+1]) for i in range(len(pts)-1)]
# spatial grid for building segments
G={}; cs=20
for s in bsegs:
    (x1,y1),(x2,y2)=s
    for gx in range(int(min(x1,x2)//cs),int(max(x1,x2)//cs)+1):
        for gy in range(int(min(y1,y2)//cs),int(max(y1,y2)//cs)+1):
            G.setdefault((gx,gy),[]).append(s)
def ray(o,dv,maxd=60):
    best=maxd; ox,oy=o; dx,dy=dv
    steps=int(maxd//cs)+2
    cand=set()
    for t in range(steps):
        cx,cy=ox+dx*t*cs,oy+dy*t*cs
        for a in (-1,0,1):
            for b in (-1,0,1):
                for s in G.get((int(cx//cs)+a,int(cy//cs)+b),[]): cand.add(s)
    for (x1,y1),(x2,y2) in cand:
        ex,ey=x2-x1,y2-y1; den=dx*ey-dy*ex
        if abs(den)<1e-9: continue
        t=((x1-ox)*ey-(y1-oy)*ex)/den; u=((x1-ox)*dy-(y1-oy)*dx)/den
        if 0<t<best and 0<=u<=1: best=t
    return best
targets=['Khao San Road','Chakrabongse Road','Tanao Road','Ram Buttri Road','Soi Ram Buttri','Phra Sumen Road','Ratchadamnoen Klang Avenue','Phra Athit Road','Tani Road','Kraisi Road','Dinso Road']
res={}
for w in ways:
    t=w.get('tags',{}); n=t.get('name:en')
    if n in targets and 'highway' in t:
        pts=[P(*nodes[i]) for i in w['nodes'] if i in nodes]
        for i in range(len(pts)-1):
            (x1,y1),(x2,y2)=pts[i],pts[i+1]; L=math.hypot(x2-x1,y2-y1)
            if L<1: continue
            ux,uy=(x2-x1)/L,(y2-y1)/L; nx,ny=-uy,ux
            k=0
            while k<L:
                o=(x1+ux*k,y1+uy*k); a=ray(o,(nx,ny)); b=ray(o,(-nx,-ny))
                if a<60 and b<60: res.setdefault(n,[]).append(a+b)
                k+=5
for n in targets:
    v=res.get(n,[])
    if v: print(f'{n:28s} samples={len(v):4d}  median gap={statistics.median(v):5.1f} m  p25={statistics.quantiles(v,n=4)[0]:5.1f}  p75={statistics.quantiles(v,n=4)[2]:5.1f}')
    else: print(f'{n:28s} no samples')
