/* RallyRank V1.74 - standalone, pure modular court planner; no fixed two-court assumptions. */
(function(root){
'use strict';
const DEFAULTS=Object.freeze({team_size:6,courts:2,teams_per_court:2,target_score:25,scoring_mode:'score',
  balance_gender:true,balance_mmr:true,assign_positions:true,show_positions:true,
  show_preferences:false,separate:'mixed',allow_subs:true,allow_overflow:true});
const ROLES=['Setter','Outside Hitter','Outside Hitter','Opposite','Middle Blocker','Libero'];
function settings(raw={}){
  const a={...DEFAULTS,...raw};
  for(const [key,low,high] of [['team_size',2,6],['courts',1,100],['teams_per_court',2,3]]){
    a[key]=Number(a[key]);if(!Number.isInteger(a[key])||a[key]<low||a[key]>high)throw Error(`${key.replaceAll('_',' ')} must be ${low}–${high}.`);
  }
  a.target_score=Number(a.target_score);if(![15,21,25].includes(a.target_score))throw Error('Choose 15, 21, or 25 points.');
  if(!['score','winner'].includes(a.scoring_mode))throw Error('Choose Final score or Winner only.');
  if(!['mixed','gender','rank'].includes(a.separate))throw Error('Court grouping must be Mixed, By gender, or By rank.');
  for(const k of ['balance_gender','balance_mmr','assign_positions','show_positions','show_preferences','allow_subs','allow_overflow'])a[k]=a[k]===true;
  if(a.team_size!==6){a.assign_positions=false;a.show_positions=false;a.show_preferences=false;}
  if(!a.assign_positions){a.show_positions=false;a.show_preferences=false;}
  return a;
}
function shuffle(items,rng=Math.random){const a=[...items];for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function previewSize(n,raw){const o=settings(raw);const activeCourts=Math.min(o.courts,Math.floor(n/o.teams_per_court));const teams=activeCourts*o.teams_per_court, capacity=teams*o.team_size;return {activeCourts,teams,capacity,subs:Math.max(0,capacity-n),overflow:Math.max(0,n-capacity)};}
function roleFit(p,role){
 if(p.is_placeholder)return -10;
 const primary=p.position||p.primary_position||'Unspecified',secondary=p.secondary_position||'Unspecified';
 if(role==='Middle Blocker'&&p.gender==='Woman'&&primary!=='Middle Blocker'&&secondary!=='Middle Blocker')return -99999;
 const affinity=v=>v===role?100:v==='Flex'?55:v==='Outside Hitter'&&role==='Opposite'?35:v==='Opposite'&&role==='Outside Hitter'?35:0;
 return Math.max(affinity(primary),affinity(secondary)*.7);
}
function assignRoles(team){
 if(team.length!==6)return team.map(p=>({...p,assigned_position:null}));
 if(root.RallyMath?.assignTeamPositions)return root.RallyMath.assignTeamPositions(team);
 const used=Array(6).fill(false);let best=[],highest=-Infinity;
 const rec=(ix,order,score)=>{if(ix===6){if(score>highest){best=order.slice();highest=score;}return;}for(let j=0;j<6;j++){if(used[j])continue;used[j]=true;order.push(j);rec(ix+1,order,score+roleFit(team[ix],ROLES[j]));order.pop();used[j]=false;}};
 rec(0,[],0);
 return team.map((p,i)=>({...p,assigned_position:ROLES[best[i]]==='Middle Blocker'&&roleFit(p,'Middle Blocker') < -90000?null:ROLES[best[i]]}));
}
function genderCode(p){return p.gender==='Woman'?'Woman':p.gender==='Man'?'Man':'Other';}
function chooseTeams(players,raw={},priorTeams=[],rng=Math.random){
 const o=settings(raw);
 if(new Set(players.map(p=>String(p.id))).size!==players.length)throw Error('Duplicate player ID in check-ins.');
 const size=previewSize(players.length,o);
 if(size.activeCourts<1)throw Error(`Check in at least ${o.teams_per_court} players to form one court.`);
 if(size.subs&&!o.allow_subs)throw Error(`Need ${size.subs} additional players, or enable Sub needed slots.`);
 if(size.overflow&&!o.allow_overflow)throw Error(`${size.overflow} extra players: enable overflow or add more courts.`);
 const shuffled=shuffle(players,rng);
 let selected=shuffled.slice(0,size.capacity),overflow=shuffled.slice(size.capacity);
 if(o.separate==='rank')selected=selected.sort((a,b)=>Number(b.mmr||1200)-Number(a.mmr||1200));
 if(o.separate==='gender')selected=selected.sort((a,b)=>genderCode(a).localeCompare(genderCode(b)));
 const totalTeams=size.teams;
 const groups=Array.from({length:totalTeams},()=>[]);
 const courtBuckets=Array.from({length:size.activeCourts},()=>[]);
 if(o.separate==='mixed'){
  selected.forEach((p,i)=>courtBuckets[i%size.activeCourts].push(p));
 }else{
  const limit=o.teams_per_court*o.team_size;
  // Always reserve one real player per team on EVERY active court,
  // even when gender/rank separation is enabled and attendance is low.
  const remaining=[...selected];
  for(let ci=0;ci<courtBuckets.length;ci++){
    const reservedForLater=(courtBuckets.length-ci-1)*o.teams_per_court;
    const take=Math.min(limit,remaining.length-reservedForLater);
    for(let j=0;j<take;j++)courtBuckets[ci].push(remaining.shift());
  }
 }
 const prior=new Map();for(const team of priorTeams||[]){const ids=team.map(x=>typeof x==='string'?x:x?.id).filter(Boolean);for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){const k=[ids[i],ids[j]].sort().join('|');prior.set(k,(prior.get(k)||0)+1);}}
 let tidx=0;
 for(let court=0;court<courtBuckets.length;court++){
   const subteams=Array.from({length:o.teams_per_court},()=>[]);
   const bucket=shuffle(courtBuckets[court],rng);
   const ranked=o.balance_mmr?bucket.sort((a,b)=>Number(b.mmr||1200)-Number(a.mmr||1200)):bucket;
   for(let i=0;i<ranked.length;i++){
     const p=ranked[i];const eligible=subteams.map((g,j)=>({g,j})).filter(x=>x.g.length<o.team_size);
     // Keep every team represented before filling second/third slots; create no all-placeholder team.
     const min=Math.min(...eligible.map(x=>x.g.length));
     const opts=eligible.filter(x=>x.g.length===min);
     const cost=x=>{
       const team=x.g;
       const mmrPenalty=o.balance_mmr&&team.length?Math.abs(((team.reduce((s,q)=>s+Number(q.mmr||1200),0)+Number(p.mmr||1200))/(team.length+1))-1200)*.04:0;
       const targetWomen=ranked.filter(q=>genderCode(q)==='Woman').length/o.teams_per_court;
       const genderPenalty=o.balance_gender?(genderCode(p)==='Woman'?Math.abs(team.filter(q=>genderCode(q)==='Woman').length+1-targetWomen):team.filter(q=>genderCode(q)==='Woman').length*0.07):0;
       const historyPenalty=team.reduce((s,q)=>s+(prior.get([q.id,p.id].sort().join('|'))||0)*4,0);
       return mmrPenalty+genderPenalty*10+historyPenalty+rng()*3;
     };
     opts.sort((a,b)=>cost(a)-cost(b));opts[0].g.push(p);
   }
   // Refine all random drafts by swapping registered players. Disabled
   // switches are excluded from the objective, so each rule is independent.
   const center=bucket.reduce((sum,p)=>sum+Number(p.mmr||1200),0)/(bucket.length||1);
   const women=bucket.filter(p=>p.gender==='Woman').length/o.teams_per_court;
   function objective(){
     return subteams.reduce((sum,team)=>{
       const rank=team.reduce((a,p)=>a+Number(p.mmr||1200),0)/team.length;
       const womanCount=team.filter(p=>p.gender==='Woman').length;
       const rankCost=o.balance_mmr?(rank-center)**2*.015:0;
       const genderCost=o.balance_gender?(womanCount-women)**2*25:0;
       const positionCost=o.assign_positions?['Setter','Middle Blocker','Libero'].reduce((v,role)=>v+(!team.some(p=>[p.position,p.secondary_position].includes(role))?35:0),0):0;
       const pairCost=team.reduce((v,p,i)=>v+team.slice(i+1).reduce((q,b)=>q+(prior.get([p.id,b.id].sort().join('|'))||0)*20,0),0);
       return sum+rankCost+genderCost+positionCost+pairCost;
     },0);
   }
   let current=objective();
   for(let pass=0;pass<360&&subteams.length>1;pass++){
     const a=Math.floor(rng()*subteams.length),b=Math.floor(rng()*subteams.length);if(a===b)continue;
     const ia=Math.floor(rng()*subteams[a].length),ib=Math.floor(rng()*subteams[b].length);
     [subteams[a][ia],subteams[b][ib]]=[subteams[b][ib],subteams[a][ia]];
     const next=objective();if(next+0.001<current)current=next;else[subteams[a][ia],subteams[b][ib]]=[subteams[b][ib],subteams[a][ia]];
   }
   for(const team of subteams){while(team.length<o.team_size)team.push({id:`sub:${court+1}:${tidx+1}:${team.length+1}`,name:'Sub needed',is_placeholder:true});groups[tidx++]=o.assign_positions?assignRoles(team):team.map(p=>({...p,assigned_position:null}));}
 }
 const teams=groups.map((g,i)=>({court:Math.floor(i/o.teams_per_court)+1,number:i%o.teams_per_court+1,players:g}));
 return {config:o,summary:size,teams,overflow};
}
function matchesFor(teams,o){let result=[];for(let court=1;court<=Math.max(0,...teams.map(t=>t.court));court++){const ts=teams.filter(t=>t.court===court);if(ts.length===2)result.push({court,order:1,a:ts[0],b:ts[1]},{court,order:2,a:ts[0],b:ts[1]});else if(ts.length===3)result.push({court,order:1,a:ts[0],b:ts[1]},{court,order:2,a:ts[0],b:ts[2]},{court,order:3,a:ts[1],b:ts[2]});}return result;}
function validateScore(a,b,target){a=Number(a);b=Number(b);target=Number(target);if(!Number.isInteger(a)||!Number.isInteger(b)||Math.min(a,b)<0||Math.max(a,b)>99||a===b||Math.max(a,b)<target||Math.abs(a-b)<2||(Math.max(a,b)>target&&Math.abs(a-b)!==2))throw Error(`Play to ${target}, win by 2 (e.g. ${target}–${target-2}).`);return {a,b,winner:a>b?'a':'b'};}
// Single, predictable source for preview, live board and sideline counts.
function courtBoardState(teams=[],matches=[],raw={},overflow=[],count=null){
 const config=settings(raw);
 const courts=Array.from({length:config.courts},(_,i)=>{
   const court=i+1,courtTeams=teams.filter(t=>Number(t.court)===court);
   const games=matches.filter(m=>Number(m.court)===court).sort((a,b)=>a.order-b.order);
   const current=games.find(m=>!m.winner_team_id)||null;
   const next=current?games.find(m=>m.order>current.order&&!m.winner_team_id)||null:null;
   const getTeam=id=>courtTeams.find(t=>String(t.id)===String(id))||null;
   const firstPair=current?[getTeam(current.team_a_id),getTeam(current.team_b_id)]:courtTeams.slice(0,2);
   const active=games.length&&!current?[]:firstPair.filter(Boolean);
   const activeIds=new Set(active.map(x=>String(x.id)));
   const futureIds=new Set(games.filter(m=>!m.winner_team_id).flatMap(m=>[String(m.team_a_id),String(m.team_b_id)]));
   const waiting=courtTeams.filter(t=>!activeIds.has(String(t.id))&&(!games.length||futureIds.has(String(t.id))));
   const nextPair=next?[getTeam(next.team_a_id),getTeam(next.team_b_id)].filter(Boolean):[];
   return {court,teams:courtTeams,active,waiting,current,next,nextPair,matches:games,played:games.filter(m=>m.winner_team_id).length,idle:courtTeams.length===0};
 });
 const sidelineTeams=courts.flatMap(c=>c.waiting.map(team=>({court:c.court,team})));
 const benchPlayers=sidelineTeams.flatMap(x=>(x.team.players||[]).filter(p=>!p.is_placeholder));
 const overflowPlayers=Array.isArray(overflow)?overflow:[];
 const playingPlayers=courts.flatMap(c=>c.active.flatMap(t=>(t.players||[]).filter(p=>!p.is_placeholder)));
 const assigned=teams.reduce((n,t)=>n+(t.players||[]).filter(p=>!p.is_placeholder).length,0);
 const total=Number.isFinite(Number(count))&&count!==null?Number(count):assigned+overflowPlayers.length;
 const overflowCount=Math.max(overflowPlayers.length,total-assigned);
 return {config,courts,sidelineTeams,benchPlayers,overflowPlayers,overflowCount,
   playingCount:playingPlayers.length,waitingCount:benchPlayers.length+overflowCount,
   checkedCount:total,usedCourts:courts.filter(c=>c.active.length>0).length};
}
const api={DEFAULTS,settings,shuffle,previewSize,chooseTeams,matchesFor,validateScore,assignRoles,courtBoardState};root.RallyModularCore=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
