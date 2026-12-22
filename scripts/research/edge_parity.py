# -*- coding: utf-8 -*-
"""운영 엔진(js/auto-wave.js)과 연구 지표가 같은 날 같은 종목을 고르는지 대조. 연구 전용. 사용: python edge_parity.py <full4> <d1> <auto-wave.js>"""
import json, os, subprocess, sys
import numpy as np
from edge_concepts_lib import Lab
HERE = os.path.dirname(os.path.abspath(__file__)); PJ, JS = HERE + '/parity.json', HERE + '/parity.js'
L = Lab(sys.argv[1], sys.argv[2], tvmin=3e9); g = L.g; w = json.load(open('/home/ubuntu/lab5y/wics.json'))
ind = np.array([(w.get(c) or {}).get('industry') or '기타' for c in L.codes]); u, ii = np.unique(ind, return_inverse=True); key = L.didx.astype(np.int64) * len(u) + ii[L.sid]; k = (ind != '기타')[L.sid] & (np.bincount(key)[key] >= 5); base = L.tv >= 3e9
P = k & (g('sec_r5') <= -.10) & (g('rsi14') <= 36.25); S = P & (g('ovh20') <= .12); F = (g('ma224_ang20') >= 2.5) & (g('ma_tangle') >= .4) & (g('bb_hug_up') >= 3) & (g('bb_pctb') >= .8)
rng = np.random.default_rng(3); ds = sorted({int(x) for m in (P, F) for x in rng.choice(np.unique(L.date[m & base & (L.date >= 20230101)]), 8, replace=False)})
exp = {str(d): {n: sorted(L.codes[L.sid[q]] for q in np.where(m & base & (L.date == d))[0]) for n, m in (('P', P), ('S', S), ('F', F))} for d in ds}
json.dump(dict(exp=exp, ind={c: (w.get(c) or {}).get('industry') for c in L.codes}), open(PJ, 'w'))
open(JS, 'w').write(r'''
const fs=require('fs'),AW=require(process.argv[2]),J=JSON.parse(fs.readFileSync(process.argv[3])),D=Object.keys(J.exp),sec={},st={},dir='/home/ubuntu/lab5y/cache/';for(const d of D){sec[d]={};st[d]=[];}
for(const c of Object.keys(J.ind)){const px=JSON.parse(fs.readFileSync(dir+c+'.json')).px,all=px.map(r=>({date:String(r[0]),open:+r[1],high:+r[2],low:+r[3],close:+r[4],volume:+r[5]}));
 for(const d of D){const i=all.findIndex(b=>b.date===d);if(i<60)continue;const b=all.slice(Math.max(0,i-319),i+1),n=b.length;let a=0;for(let q=n-20;q<n;q++)a+=b[q].close*b[q].volume/20;
  if(J.ind[c] && a>=5e8 && b[n-1].close>=1000 && b[n-1].volume>0){const s=sec[d][J.ind[c]]=sec[d][J.ind[c]]||[0,0];s[0]+=b[n-1].close/b[n-6].close-1;s[1]++;}
  if(a>=3e9)st[d].push([c,b]);}}
const T={P:[0,0,0],S:[0,0,0],F:[0,0,0]},miss=[];for(const d of D){const got={P:[],S:[],F:[]};for(const [c,b] of st[d]){const s=J.ind[c]?sec[d][J.ind[c]]:null,h=AW.sectorReboundOf(b,s?{ret5Pct:s[0]/s[1]*100,count:s[1]}:null).hit;if(h){got.P.push(c);if(h.turn)got.S.push(c);}if(AW.fanLeaderOf(b).hit)got.F.push(c);}
 for(const n of ['P','S','F']){const E=new Set(J.exp[d][n]),G=new Set(got[n]);for(const c of E)if(G.has(c))T[n][0]++;else{T[n][1]++;miss.push(d+n+'-'+c);}for(const c of G)if(!E.has(c)){T[n][2]++;miss.push(d+n+'+'+c);}}}
console.log('날짜',D.length,'일치/연구만/운영만',JSON.stringify(T),miss.slice(0,16).join(' '));''')
r = subprocess.run(['node', JS, os.path.abspath(sys.argv[3]), PJ], capture_output=True, text=True); print(r.stdout, r.stderr[-600:])
