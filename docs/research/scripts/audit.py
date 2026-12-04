import json,sys,collections,math
d=json.load(open(sys.argv[1])); el=d['elements']
nodes={e['id']:(e['lat'],e['lon']) for e in el if e['type']=='node'}
ways=[e for e in el if e['type']=='way']
lat0=13.759; k=111320*math.cos(math.radians(lat0))
def area(ids):
    pts=[nodes[i] for i in ids if i in nodes]
    if len(pts)<3: return 0
    xy=[((lo-100.497)*k,(la-lat0)*110574) for la,lo in pts]
    return abs(sum(xy[i][0]*xy[i-1][1]-xy[i-1][0]*xy[i][1] for i in range(len(xy))))/2
B=[w for w in ways if 'building' in w.get('tags',{})]
print('buildings (ways):',len(B))
h=sum('height' in w['tags'] for w in B); lv=sum('building:levels' in w['tags'] for w in B)
print(f' with height: {h} ({h/len(B):.0%})  with building:levels: {lv} ({lv/len(B):.0%})')
print(' building values:',collections.Counter(w['tags']['building'] for w in B).most_common(8))
A=[area(w['nodes']) for w in B]; A.sort()
print(f' footprint m2: median {A[len(A)//2]:.0f}  p90 {A[int(len(A)*.9)]:.0f}  max {A[-1]:.0f}')
print(' levels dist:',collections.Counter(w['tags'].get('building:levels') for w in B if 'building:levels' in w['tags']).most_common(10))
H=[w for w in ways if 'highway' in w.get('tags',{})]
print('\nhighways:',len(H)); print(' types:',collections.Counter(w['tags']['highway'] for w in H).most_common(12))
for t in ['width','lanes','est_width','sidewalk','oneway']:
    print(f' with {t}:',sum(t in w['tags'] for w in H))
print('\nnamed roads (name:en | name | highway | width | lanes):')
seen=set()
for w in H:
    t=w['tags']; n=t.get('name:en') or t.get('name')
    if n and t['highway'] in ('primary','secondary','tertiary','residential','unclassified','living_street','service','pedestrian') and (n,t['highway']) not in seen:
        if any(s in (t.get('name:en','')+t.get('name','')) for s in ['Khao','ข้าวสาร','Chakrabong','จักรพงษ์','Tanao','ตะนาว','Rambuttri','รามบุตรี','Phra Sumen','พระสุเมรุ','Ratchadamnoen','ราชดำเนิน','Tani','ตานี','Phra Athit','พระอาทิตย์','Kraisi','ไกรสีห์','Chana Songkhram','ชนะสงคราม','Dinso','ดินสอ']):
            seen.add((n,t['highway'])); print('  ',t.get('name:en'),'|',t.get('name'),'|',t['highway'],'|',t.get('width'),'|',t.get('lanes'))
W=[w for w in ways if 'waterway' in w.get('tags',{}) or w.get('tags',{}).get('natural')=='water']
print('\nwater:',[(w['tags'].get('name:en') or w['tags'].get('name'),w['tags'].get('waterway') or 'area',w['tags'].get('width')) for w in W][:15])
