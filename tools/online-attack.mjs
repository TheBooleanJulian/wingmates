// Tries to cheat, impersonate, flood and guess against a running server. Our own servers only.
//   node tools/online-attack.mjs wss://wingmates.thebooleanjulian.dev/api/play
const U=process.argv[2]??'ws://127.0.0.1:8787/api/play', sleep=ms=>new Promise(r=>setTimeout(r,ms));
const o={hat:'none',wings:'sky'};
function open(room){ const ws=new WebSocket(U+(room?`?room=${room}`:'')), got=[]; let closed=null;
  ws.onmessage=e=>got.push(e.data==='pong'?'pong':JSON.parse(e.data)); ws.onclose=e=>closed=[e.code,e.reason]; ws.onerror=()=>{};
  const c={ws,got,get closed(){return closed}, send:m=>ws.send(typeof m==='string'?m:JSON.stringify(m)), last:t=>got.filter(m=>m.t===t).at(-1), ready:new Promise(r=>{ws.addEventListener('open',r);ws.addEventListener('close',r)})}; return c; }
let bad=0; const ok=(n,v,x='')=>{ if(!v) bad++; console.log(v?'ok  ':'FAIL',n,x); };
const a=open(); await a.ready; a.send({t:'join',name:'<img src=x onerror=alert(1)>',seat:0,outfit:o}); await sleep(700);
const code=a.last('joined').code; const b=open(code); await b.ready; b.send({t:'join',name:'B',seat:2,outfit:o}); await sleep(500);
b.send({t:'start'}); b.send({t:'list',on:true}); b.send({t:'table',bots:2,level:'hard'}); await sleep(400);
ok('guest cannot start or change the table', a.last('room').room.phase==='lobby'&&a.last('room').room.bots===0&&!a.last('room').room.listed);
a.send({t:'start'}); await sleep(500); const g=a.last('game'); ok('game starts for both', !!g&&!!b.last('game'));
const [mover,other]=g.state.turn===0?[a,b]:[b,a];
other.send({t:'roll',seq:0}); await sleep(400); ok("can't roll on someone else's turn", !a.last('step'));
mover.send({t:'roll',seq:0,value:6}); mover.send({t:'roll',seq:0}); await sleep(500); ok('one roll counted, once', a.got.filter(m=>m.t==='step').length===1, JSON.stringify(a.last('step').act));
const ta=a.last('joined').token; ok("other player's token never sent", !JSON.stringify(b.got).includes(ta)&&!JSON.stringify(a.got).includes(b.last('joined').token));
const m=open(code); await m.ready; m.send({t:'join',name:'M',seat:0,outfit:o,token:'f'.repeat(32)}); await sleep(500); ok('forged token refused mid-game', m.last('error')?.code==='started'&&!m.last('game'));
const s=open(code); await s.ready; s.send({t:'sync'}); await sleep(500); ok('no state without joining', s.closed?.[0]===1008&&s.got.length===0);
const n=open('ZZZZZ9'); await n.ready; await sleep(400); ok('unknown room', n.last('error')?.code==='not-found');
other.send('{"t":"move","seq":1,"plane":99}'); await sleep(400); ok('malformed message drops only the sender', other.closed?.[0]===1008&&mover.closed===null);
for(let i=0;i<40;i++) mover.send({t:'sync'}); await sleep(700); ok('flooding is cut off', mover.closed?.[0]===1008);
await sleep(300); const r=open(code); await r.ready; r.send({t:'join',name:'x',seat:3,outfit:o,token:ta}); await sleep(600); ok('own token gets own seat back', r.last('room')?.you===0&&!!r.last('game')); r.send({t:'leave'});
const H=U.replace(/^ws/,'http').replace('/api/play',''), key=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');
const api=async(path,body,k=key,method=body===undefined?'GET':'POST')=>{const r=await fetch(H+path,{method,headers:k?{Authorization:'Bearer '+k}:{},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})}); const t=await r.text(); try{return{status:r.status,body:JSON.parse(t)}}catch{return{status:r.status,body:t}}};
ok('wallets need a proper key', (await Promise.all([null,'x','../../etc',key.slice(1),key.toUpperCase()+'Z'].map(k=>api('/api/wallet',undefined,k)))).every(x=>x.status===401));
ok('a new wallet is empty', (await api('/api/wallet')).body.buttons===0);
ok('nothing is free that has a price', (await api('/api/buy',{item:'hat:crown'})).body.result==='poor'&&(await api('/api/buy',{item:'hat:__proto__'})).body.result==='unknown');
ok('odd requests refused', (await Promise.all([api('/api/buy','not json'),api('/api/buy',{item:7}),api('/api/solo/finish',{place:0}),api('/api/solo/finish',{place:'1'}),api('/api/buy','x'.repeat(5000))])).every(x=>x.status===400)&&(await api('/api/buy',undefined)).status===405);
await api('/api/solo/start',{}); ok('a made-up quick win pays nothing', (await api('/api/solo/finish',{place:1})).body.result==='too-short'&&(await api('/api/solo/finish',{place:1})).body.result==='too-short');
ok('guessing bonus codes gets limited', (await Promise.all(Array.from({length:14},(_,i)=>api('/api/redeem',{code:'GUESS'+i+'0'})))).filter(x=>x.status===429).length>=5);
const w=open(); await w.ready; w.send({t:'join',name:'W',seat:0,outfit:{hat:'crown',scarf:'candy',wings:'honey',plane:'rocket',die:'gold'},table:'sakura',wallet:key}); await sleep(900);
ok('unpaid clothes come off', JSON.stringify(w.last('room').room.players[0].outfit)==='{"hat":"none","scarf":"none","wings":"cream","plane":"classic","die":"ivory"}');
ok('nor can an unpaid table be laid', w.last('room').room.table==='birch');
ok('wallet keys and ids are never sent out', !/wallet|owned/.test(JSON.stringify(w.got))&&!JSON.stringify(w.got).includes(key)); w.send({t:'leave'});
const rooms=await Promise.all(Array.from({length:40},()=>api('/api/rooms',undefined,null))); ok('the room list says only what it should, and asking gets limited', rooms.some(x=>x.status===429)&&rooms.filter(x=>x.status===200).every(x=>x.body.every(r=>Object.keys(r).sort().join()==='bots,code,host,level,players')));
const calls=await Promise.all(Array.from({length:70},()=>api('/api/wallet'))); ok('wallet calls get limited', calls.some(x=>x.status===429), `${calls.filter(x=>x.status===429).length} of 70 refused`);
let refused=0; const many=Array.from({length:45},()=>open('ZZZZZ8')); await Promise.all(many.map(x=>x.ready)); await sleep(500); refused=many.filter(x=>!x.got.length).length; ok('bulk code guessing gets limited', refused>0, `${refused} of 45 refused`);
process.exit(bad?1:0);
