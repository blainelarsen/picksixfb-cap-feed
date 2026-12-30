import {readFileSync,writeFileSync} from 'node:fs';
const year=2027;
async function get(url,options){
  const r=await fetch(url,{signal:AbortSignal.timeout(45000),...options});
  if(!r.ok) throw Error('Feed unavailable '+r.status);
  return r;
}
const html=await (await get('https://overthecap.com/wp-admin/admin-ajax.php',{
  method:'POST',body:new URLSearchParams({action:'get_free_agents',season:String(year)})
})).text();
const key=(team,name)=>team+':'+name.toLowerCase().replace(/[^a-z]/g,'').replace(/(jr|sr|iii|ii|iv)$/,'');
const people=new Map();
for(const p of Object.values(await (await get('https://api.sleeper.app/v1/players/nfl')).json())){
 if(!p.team||!p.full_name||!p.position||!/^\d+$/.test(p.player_id))continue;
 const k=key(p.team,p.full_name);
 people.set(k,people.has(k)?null:p);
}
const photos={},positions={};
function match(team,id,name){
 const p=people.get(key(team,name));
 if(!p)return;
 photos[id]=p.player_id;
 positions[id]=p.position;
}
const agents=[];
for(const row of html.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/g)){
 const attr=name=>row[1].match(new RegExp('data-'+name+'="([^"]*)"'))?.[1];
 if(attr('new-team')!=='')continue;
 const team=attr('old-team'),pos=attr('position'),type=attr('fatype');
 const id=row[2].match(/href="\/player\/[^/]+\/(\d+)/)?.[1];
 const cells=[...row[2].matchAll(/<td\b[^>]*>(.*?)<\/td>/gs)].map(m=>m[1].replace(/<[^>]+>/g,'').replace(/&#0?39;|&#8217;|&rsquo;/g,"'").trim());
 const name=cells[0],age=Number(cells[6])||null,apy=Number(cells[7]?.replace(/[$,]/g,''))||null;
 if(!id||!name||!team||!type||!pos||cells.length<9)throw Error('Unexpected row '+name);
 match(team,id,name);
 agents.push({id,name,team,pos,type,age,apy});
}
const cap=JSON.parse(readFileSync('cap.json','utf8'));
for(const t of cap.seasons.find(s=>s.year===year).teams)for(const p of t.players)match(t.code,p.id,p.name);
if(agents.length<100||new Set(agents.map(p=>p.id)).size!==agents.length||Object.keys(photos).length<300)throw Error('Incomplete feed');
console.log(agents.length,'projected agents',Object.keys(photos).length,'matches');
writeFileSync('market.json',JSON.stringify({year,checked:new Date().toISOString(),agents,photos,positions}));
