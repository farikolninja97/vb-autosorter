/* RallyRank V1.65 — compact matchday UI for variable-size courts. */
(()=>{
'use strict';
const cfg=window.VB_CONFIG||{},core=window.RallyModularCore,db=cfg.supabaseUrl&&cfg.supabaseAnonKey&&window.supabase?.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey);
const $=s=>document.querySelector(s),safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const uid=()=>globalThis.crypto?.randomUUID?.()||`demo-${Math.random().toString(36).slice(2)}-${Date.now()}`;
let settingsQueue=Promise.resolve();
let admin=false,demo=false,busy=false,state=null,authSession=null,view='checkin',draft=null,search='',bulkText='',bulkReview=null,bulkSelected=new Map(), showAll=false,display=new URLSearchParams(location.search).has('display');
const POSITIONS=['Unspecified','Setter','Outside Hitter','Opposite','Middle Blocker','Libero','Flex'];
const GENDERS=['Man','Woman'];
const fmt=(n)=>Number(n||0).toLocaleString();
const cstate=()=>state?.session?.config||core.DEFAULTS;
const active=()=>Boolean(state?.session),playing=()=>state?.session?.status==='playing';
const names=(t)=>`Team ${(t.court-1)*cstate().teams_per_court+t.number}`;
function notice(message,error=false){const el=$('#notice');el.textContent=message;el.hidden=false;el.classList.toggle('is-error',error);}
function clearNotice(){$('#notice').hidden=true;}
function demoSeed(){const profiles=Array.from({length:60},(_,i)=>({id:uid(),name:`Player ${String(i+1).padStart(2,'0')}`,mmr:1050+(i*43)%530,position:POSITIONS[1+(i%5)],secondary_position:POSITIONS[1+((i+2)%5)],gender:i%3?'Man':'Woman',wins:0,losses:0}));return {session:{id:uid(),title:'Practice Volleyball',date:today(),round:1,status:'open',config:{...core.DEFAULTS}},players:profiles,signups:profiles.slice(0,30).map(x=>x.id),teams:[],matches:[],history:[],mmrChanges:{}};}
function storeDemo(){try{localStorage.setItem('rallyrank-modular-demo-v158',JSON.stringify(state));}catch(e){}}
function loadDemo(){let data;try{data=JSON.parse(localStorage.getItem('rallyrank-modular-demo-v158')||'null');}catch(e){}state=data?.players&&data?.session?.date===today()?data:demoSeed();state.history||=[];state.mmrChanges||={};storeDemo();}
async function rpc(name,args={}){if(!db)throw Error('Supabase is not configured.');const {data,error}=await db.rpc(name,args);if(error)throw Error(error.message||`Error in ${name}`);return data;}
async function reload(){if(demo){loadDemo();return;}if(!db){state={session:null,teams:[],matches:[],players:[],signups:[]};return;}const asAdmin=admin&&!display;
 const st=await rpc(asAdmin?'vmm_modular_admin_state':'vmm_modular_public_state');
 if(asAdmin!==(admin&&!display)||demo)return;
 state=st||{session:null,teams:[],matches:[]};}
async function change(action,okMessage='Saved.',keepList=false){if(busy)return;busy=true;try{await action();await reload();draft=null;resetEditor();
 const offset=keepList?$('#player-list')?.scrollTop:undefined;
 render();
 if(offset!==undefined&&$('#player-list'))$('#player-list').scrollTop=offset;
 if(okMessage)notice(okMessage);return true;}catch(e){notice(e.message||String(e),true);}finally{busy=false;}}
function listPlayers(){return (state?.players||[]).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name)));}
function checkedIds(){return new Set((state?.signups||[]).map(String));}
function checkedProfiles(){const ids=checkedIds();return listPlayers().filter(p=>ids.has(String(p.id)));}
function escapeOpt(values,current){return values.map(x=>`<option value="${safe(x)}" ${String(current)===String(x)?'selected':''}>${safe(x)}</option>`).join('');}
function makeHeader(){const s=state?.session;$('#session-header').innerHTML=s?`<div><div class="eyebrow">${safe(s.date)} · ROUND ${s.round}</div><h1>${safe(s.title)}</h1><p class="session-subtitle">${s.status==='playing'?'Matches underway · Scores save immediately':'Check in players, choose the format, then generate teams'}</p></div><div class="header-right"><div class="stat-count">${fmt(admin?state.signups?.length:s.checked_in)} <small style="font-size:13px">checked in</small></div><span class="label-chip">${demo?'● DEMO':s.status==='playing'?'● LIVE':'● SETUP'}</span></div>`:`<div><div class="eyebrow">WELCOME TO MATCHDAY</div><h1>Volleyball, made simple.</h1><p class="session-subtitle">Choose the courts, check in players, and let RallyRank build teams.</p></div><span class="label-chip">NO ACTIVE SESSION</span>`;
 $('#workspace-nav').hidden=!admin||display;
 document.body.classList.toggle('display-mode',display);
 $('#auth-toggle').hidden=display;$('#theme-mode').hidden=display;
 $('#auth-toggle').textContent=admin?'Organizer ✓':'Organizer sign in';
 $('#demo-ribbon').hidden=!demo;
 for(const b of document.querySelectorAll('[data-view]'))b.classList.toggle('active',b.dataset.view===view);
}
function summaryBox(){const f=cstate(),sz=core.previewSize((state?.signups||[]).length,f);return `<div class="metric-row"><div class="metric"><strong>${fmt((state?.signups||[]).length)}</strong><small>Checked in</small></div><div class="metric"><strong>${sz.activeCourts}/${f.courts}</strong><small>Courts in use</small></div><div class="metric"><strong>${fmt(sz.capacity)}</strong><small>Playing spots</small></div></div><p class="small-note" style="margin-top:10px">${sz.subs?`${sz.subs} substitute openings · `:''}${sz.overflow?`${sz.overflow} overflow players · `:''}${f.team_size}v${f.team_size} · ${f.teams_per_court} teams per court</p>`;}
function createScreen(){return `<div class="session-start"><section class="panel"><div class="panel-head"><div><h2>Start today's session</h2><p>One session per day. Players and ratings are carried over; check-ins start fresh.</p></div><span class="panel-step">1</span></div><form id="session-create" class="stack"><label class="field-label">Session name<input class="field" name="title" value="Open Volleyball" required minlength="3" maxlength="70"></label><div class="inline-alert">Start with 6v6, two courts. Change every rule in Settings before generating teams.</div><button class="btn btn-primary" type="submit">Start check-in</button></form></section></div>`;}
function reviewRows(checks){
 const groups={matched:[],review:[],unmatched:[],added:[]};
 const profiles=listPlayers();
 bulkReview.forEach((item,i)=>{
   const added=item.createdId&&checks.has(String(item.createdId));
   groups[added?'added':item.result.status].push(i);
 });
 const groupLabels={unmatched:'Names not found',review:'Possible matches',matched:'Confident matches',added:'Created & checked in'};
 const row=i=>{
   const item=bulkReview[i];
   const {status,candidates,suggestedId}=item.result;
   const selected=bulkSelected.get(i)??item.pick??suggestedId;
   const options=status==='unmatched'?profiles:candidates;
   const checked=bulkSelected.has(i);
   const create=status!=='matched'&&!playing()&&admin&&!display;
   if(item.createdId&&checks.has(String(item.createdId))){
     return `<div class="quick-added">✓ ${safe(item.savedName)}</div>`;
   }
   return `<div class="review-entry bulk-person">
    <input type="checkbox" aria-label="Check in ${safe(item.name)}" data-bulk-check="${i}" ${checked?'checked':''} ${playing()||!selected?'disabled':''}>
    <span>${safe(item.name)}</span>
    <select data-bulk-pick="${i}" aria-label="Match profile for ${safe(item.name)}" ${playing()?'disabled':''}>
    <option value="">Choose profile…</option>${options.map(p=>`<option value="${safe(p.id)}" ${String(selected)===String(p.id)?'selected':''}>${safe(p.name)}</option>`).join('')}</select>
    ${create?`<button type="button" class="btn btn-secondary btn-sm" data-action="quick-create" data-index="${i}" aria-label="Create player for ${safe(item.name)}" ${checked?'disabled':''}>+ Create player</button>`:''}
   </div>`;
 };
 const groupsHtml=Object.entries(groupLabels).map(([key,title])=>groups[key].length?
   `<div class="review-group"><strong>${title} · ${groups[key].length}</strong>${groups[key].map(row).join('')}</div>`:'').join('');
 return `<div class="registration-review">${groupsHtml}</div><div class="panel-actions"><button class="btn btn-primary" type="button" data-action="bulk-save" ${playing()||!bulkSelected.size?'disabled':''}>Check in selected matches</button><button class="btn btn-secondary" type="button" data-action="bulk-clear">Clear review</button></div>`;
}
function updateReviewChoice(el){
 const i=Number(el.dataset.bulkCheck??el.dataset.bulkPick);
 const item=bulkReview?.[i];
 if(!item||playing()||!admin||display)return;
 const row=el.closest('.bulk-person'),check=row.querySelector('input'),pick=row.querySelector('select');
 item.pick=pick.value;
 check.disabled=!pick.value;
 if(!pick.value)check.checked=false;
 if(check.checked)bulkSelected.set(i,pick.value);
 else bulkSelected.delete(i);
 const create=row.querySelector('[data-action=quick-create]');
 if(create)create.disabled=check.checked;
 $('[data-action=bulk-save]').disabled=!bulkSelected.size;
}
function checkinScreen(){if(!active())return createScreen();const tags=rankTags();const names=listPlayers().filter(p=>!search||p.name.toLowerCase().includes(search.toLowerCase())||String(p.position||'').toLowerCase().includes(search.toLowerCase()));const checks=checkedIds(),filtered=showAll?names:names.slice(0,150);let matched='';
 if(bulkReview)matched=reviewRows(checks);
 return `<div class="page-grid"><div class="stack"><section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="panel-step">1</span><h2>Check in players</h2></div><p>Tap names to check in or out. The list stays scrollable.</p></div><span class="label-chip">${checks.size} checked in</span></div><div class="search-tools"><input class="field" id="player-search" type="search" placeholder="Search names or positions…" autocomplete="off" value="${safe(search)}"><button class="btn btn-secondary" type="button" data-action="toggle-all">${showAll?'Show less':'See all'}</button></div><div class="player-list" id="player-list">${filtered.map(p=>`<label class="player-choice ${checks.has(String(p.id))?'checked':''}"><input type="checkbox" data-checkin="${safe(p.id)}" ${checks.has(String(p.id))?'checked':''} ${playing()?'disabled':''}><span><strong>${safe(p.name)}</strong><small>${safe(p.position||'Unspecified')}</small>${tags?.(p)||''}</span></label>`).join('')||'<p class="small-note" style="padding:10px">No players found. Add a profile under Players.</p>'}</div><div class="panel-actions"><span class="small-note">${names.length} matching profiles${!showAll&&names.length>150?' · showing 150':''}</span><button class="btn btn-primary" type="button" data-view="setup" ${playing()?'disabled':''}>Next: Match settings</button></div></section>
 <section class="panel"><div class="panel-head"><div><h3>Bulk check-in</h3><p>Paste a list or import screenshots. Review the names before checking anyone in.</p></div></div><textarea id="bulk-text" class="field registration-input" placeholder="Trenner Noland\nLuis Rodriguez\nJose Alvarez">${safe(bulkText)}</textarea><label class="field-label">Screenshot layout<select class="field" id="ocr-layout"><option value="auto">Auto detect</option><option value="social">Member list with photos</option><option value="single">Plain list</option><option value="two">Two equal columns</option></select></label><div class="panel-actions"><button class="btn btn-secondary" type="button" data-action="bulk-match" ${playing()?'disabled':''}>Match names</button><label class="btn btn-secondary btn-sm bulk-upload-label">📷 Import screenshots<input multiple id="bulk-screenshot" type="file" accept="image/*" ${playing()?'disabled':''} hidden></label></div><p class="small-note" style="margin-top:8px" id="ocr-status">Screenshot recognition runs on your device and may misspell names. Always review matches.</p>${matched}</section></div>
 <aside class="stack"><section class="panel"><div class="panel-head"><h3>Today's attendance</h3><span class="label-chip">${checks.size} players</span></div>${summaryBox()}<p class="small-note" style="margin-top:13px">Attendance stays checked in across all rounds today.</p></section><section class="panel"><h3>New player?</h3><p class="muted" style="margin:10px 0">Create their profile and check them in without leaving the matchday.</p><button class="btn btn-secondary btn-full" data-view="players">+ Add or manage players</button></section></aside></div>`;}
const settingField=(id,label,values,current,helper='')=>`<label class="field-label">${label}<select class="field" data-setting="${id}">${values.map(x=>`<option value="${x[0]}" ${String(current)===String(x[0])?'selected':''}>${safe(x[1])}</option>`).join('')}</select>${helper?`<small class="small-note">${safe(helper)}</small>`:''}</label>`;
const toggle=(id,title,description,checked,disabled=false)=>`<div class="setting-row"><label for="config-${id}"><strong>${safe(title)}</strong><small>${safe(description)}</small></label><input type="checkbox" class="switch" id="config-${id}" data-setting="${id}" ${checked?'checked':''} ${disabled?'disabled':''} aria-label="${safe(title)}"></div>`;
function setupScreen(){if(!active())return createScreen();const f=cstate(),locked=playing();const blockers=locked?'<div class="inline-alert">Settings are locked during a published round. Save the scores or end the round early to edit them.</div>':'';
 return `<div class="page-grid"><section class="panel"><div class="panel-head"><div class="panel-title"><span class="panel-step">2</span><div><h2>Today's match settings</h2><p>Change options for this session. Each change saves immediately.</p></div></div></div>${blockers}<fieldset ${locked?'disabled':''} style="border:0;padding:0;margin:0"><div class="settings-section"><h3>Format</h3><div class="field-row three">${settingField('team_size','Players per team',[2,3,4,5,6].map(n=>[n,`${n}v${n}`]),f.team_size)}${`<label class="field-label">Available courts<input class="field" type="number" min="1" max="100" step="1" data-setting="courts" value="${f.courts}"></label>`}${settingField('teams_per_court','Teams per court',[[2,'2 teams'],[3,'3 teams']],f.teams_per_court)}</div><div class="field-row" style="margin-top:12px">${settingField('scoring_mode','How to record results',[['score','Final scores'],['winner','Winner only · one tap']],f.scoring_mode)}${f.scoring_mode==='score'?settingField('target_score','Play to',[[15,'15 points'],[21,'21 points'],[25,'25 points']],f.target_score):''}${settingField('separate','Group courts by',[['mixed','Mix everybody'],['gender','Separate by gender'],['rank','Separate by rank']],f.separate,'Best effort when groups are uneven.')}</div></div>
 <div class="settings-section"><h3>Team creation rules</h3><div class="settings-grid">${toggle('balance_gender','Balance women across teams','Spread women across teams where possible',f.balance_gender)}${toggle('balance_mmr','Balance by player rank','Use MMR for more equal teams',f.balance_mmr)}${toggle('assign_positions','6v6 assigned positions','Setter · 2 Outsides · Opposite · Middle · Libero',f.assign_positions,f.team_size!==6)}${toggle('show_positions','Show assigned positions','Display roles on courts and public display',f.show_positions,f.team_size!==6||!f.assign_positions)}${toggle('allow_subs','Allow substitute openings','Show yellow Sub needed slots for shortages',f.allow_subs)}${toggle('allow_overflow','Allow overflow','Randomly sit extra players each round',f.allow_overflow)}</div></div>
 <details class="advanced-details"><summary>More display choices</summary><div>${toggle('show_preferences','Show player preferences','Show primary and secondary after assigned role',f.show_preferences,f.team_size!==6||!f.assign_positions)}</div></details></fieldset><div class="panel-actions"><button class="btn btn-primary" type="button" data-view="teams" ${locked?'disabled':''}>Next: Generate teams</button></div></section><aside class="stack"><section class="panel"><h3>Matchday summary</h3><div class="format-preview" style="margin-top:12px"><strong>${f.team_size}v${f.team_size} · ${f.courts} courts · ${f.teams_per_court} teams per court</strong><p style="margin-top:6px">${(state.signups||[]).length} checked in · ${f.courts*f.teams_per_court*f.team_size} maximum playing spots</p></div><div style="margin-top:15px">${summaryBox()}</div></section><section class="panel"><h3>How sorting works</h3><p class="muted" style="margin-top:9px">Every format supports random teams. Turn on gender and rank balancing independently. Assigned volleyball positions apply only to 6v6, and all options reset naturally for a new matchday.</p></section></aside></div><section class="panel" style="margin-top:16px"><h3>Today's court layout</h3><p class="small-note" style="margin:5px 0 13px">Changes instantly with the court count. Teams and sidelines appear after sorting.</p>${boardHtml([],[],checkedProfiles(),false,f,checkedProfiles().length)}</section>`;}
function playerRoleDot(p){const r=p.assigned_position,pri=p.position||p.primary_position,sec=p.secondary_position;if(!r)return '';const x=pri===r||pri==='Flex'?'primary':sec===r||sec==='Flex'?'secondary':'fill';return x;}
function renderMembers(team,preview=false,config=cstate()){const displayPositions=config.show_positions||preview&&config.assign_positions;return `<ul>${(team.players||[]).map(p=>`<li class="${p.is_placeholder?'sub-needed':''}"><span class="member"><span class="dot ${preview?playerRoleDot(p):''}"></span>${safe(p.is_placeholder?'✳ Sub needed':p.name)}</span>${displayPositions&&p.assigned_position?`<small>${p.is_placeholder?'Needed':'Assigned'}: ${safe(p.assigned_position)}</small>`:''}${config.show_preferences&&displayPositions&&!p.is_placeholder&&(p.position||p.primary_position||p.secondary_position)?`<small>Pref: ${safe(p.position||p.primary_position||'—')} / ${safe(p.secondary_position||'—')}</small>`:''}</li>`).join('')}</ul>`;}
function courtCards(teams,preview=false,config=cstate()){const n=Math.max(0,...teams.map(t=>t.court));return Array.from({length:n},(_,i)=>{const ct=i+1;return `<section class="court-block"><div class="court-top"><h3>${ct===1?'🔵':ct===2?'🔴':'🏐'} Court ${ct}</h3><span>${config.team_size}v${config.team_size}</span></div><div class="court-teams">${teams.filter(t=>t.court===ct).map(t=>`<article class="team-tile"><h4>${safe(names(t))}</h4>${renderMembers(t,preview,config)}</article>`).join('')}</div></section>`;}).join('');}
function boardHtml(teams,matches,overflow=[],preview=false,config=cstate(),attendance=null){
 const count=attendance===null?(admin?state?.signups?.length:state?.session?.checked_in):attendance;
 const tag=rankTags(config);
 const ids=state?.slot_ids||{};
 const roster=tag&&!preview&&!demo?teams.map(t=>({...t,players:t.players.map((p,i)=>({...p,id:ids[t.id]?.[i]??p.id}))})):teams;
 const waiting=tag&&!preview&&!demo&&playing()&&state.overflow_ids?overflow.map((p,i)=>({...p,id:state.overflow_ids[i]})):overflow;
 return window.RallyCourtBoard.render({teams:roster,matches,config,overflow:waiting,preview,showAverages:admin&&!display&&preview,rankTag:tag,slots:preview?slotMap():null,canScore:admin&&!display&&playing()&&!preview,checkedCount:count});
}
function draftBoard(){
 if(!draft)return '';
 const teams=draft.teams.map(t=>({...t,id:`draft:${t.court}:${t.number}`}));
 return boardHtml(teams,core.matchesFor(teams,draft.config).map(m=>({...m,team_a_id:m.a.id,team_b_id:m.b.id})),draft.overflow,true,draft.config,checkedProfiles().length);
}
function liveOverflow(){
 if(!admin||!demo)return state?.overflow||[];
 const onTeams=new Set((state?.teams||[]).flatMap(t=>(t.players||[]).filter(p=>!p.is_placeholder).map(p=>String(p.id))));
 return checkedProfiles().filter(p=>!onTeams.has(String(p.id)));
}
function teamsScreen(){if(!active())return createScreen();if(playing()){return `<div class="panel"><h2>Teams already published</h2><p class="muted" style="margin:8px 0 14px">View live courts to enter scores or end the round.</p><button class="btn btn-primary" data-view="courts">Open Live Courts</button></div>`;}
 const tags=rankTags();let body='',s=state.session;const min=(state.signups||[]).length>=cstate().teams_per_court;
 if(draft){body=`<div class="summary-strip"><span class="label-chip">PRIVATE PREVIEW · ROUND ${s.round}</span><span class="pill">${draft.summary.teams} teams</span><span class="pill">${draft.summary.subs} subs</span><span class="pill">${draft.overflow.length} overflow</span></div>${draftBoard()}${draft.overflow.length&&!editing?`<div class="panel"><h3>⏳ Overflow this round</h3><div class="bench-list" style="margin-top:8px">${draft.overflow.map(p=>`<span>${safe(p.name)}${tags?.(p)||''}</span>`).join('')}</div></div>`:''}<div class="actions" style="margin-top:15px"><button class="btn btn-primary" data-action="publish">Publish teams & start matches</button><button class="btn btn-secondary" data-action="generate">🎲 Randomize again</button><button class="btn btn-quiet" data-action="discard">Discard</button></div>`;}
 else body=`<div class="empty-state"><h2>Generate teams from today's check-ins</h2><p>RallyRank will use your current court count and enabled rules. You'll review the teams before anybody sees them.</p><div class="actions"><button class="btn btn-primary" data-action="generate" ${min?'':'disabled'}>🎲 Generate random teams</button><button class="btn btn-secondary" data-view="setup">Edit match settings</button></div>${!min?`<div class="inline-alert">Check in at least ${cstate().teams_per_court} players for one court.</div>`:''}</div>`;
 return `<section class="panel"><div class="panel-head"><div class="panel-title"><span class="panel-step">3</span><div><h2><button id="team-creation" type="button">Team creation</button></h2><p>${fmt((state.signups||[]).length)} checked in · ${cstate().team_size}v${cstate().team_size} · ${cstate().courts} available courts</p></div></div></div>${editorTools()}${body}</section>`;}
function scoreCards(teams,matches,editable){
 const byId=new Map(teams.map(t=>[String(t.id),t]));const config=cstate();
 return `<div class="games-by-court">${Array.from(new Set(matches.map(m=>m.court))).sort((a,b)=>a-b).map(court=>{
  const ms=matches.filter(m=>m.court===court).sort((a,b)=>a.order-b.order);
  const current=ms.find(m=>!m.winner_team_id);
  return `<details class="panel" ${admin||!display?'open':''}><summary class="court-games-heading"><strong>Court ${court} · Results</strong> <span class="small-note">${ms.filter(m=>m.winner_team_id).length}/${ms.length} finished</span></summary><div class="game-list">${ms.map(m=>{
    const a=byId.get(String(m.team_a_id)),b=byId.get(String(m.team_b_id)),done=Boolean(m.winner_team_id),labelA=a?safe(names(a)):'?',labelB=b?safe(names(b)):'?';
    const winner=done?m.winner_team_id===m.team_a_id?labelA:labelB:null;
    return `<div class="game-row ${m.id===current?.id?'match-current':''}"><div class="game-head"><strong>Game ${m.order}: ${labelA} vs ${labelB}</strong>${done?`<span class="winner-label">✓ ${winner}${m.score_a!==null&&m.score_a!==undefined&&m.score_b!==null&&m.score_b!==undefined?` · ${m.score_a}–${m.score_b}`:''}</span>`:`<span class="small-note">${m.id===current?.id?'UP NEXT':'Upcoming'}</span>`}</div>${done?`<div class="panel-actions"><span class="small-note">Result saved · MMR updated</span>${admin&&editable?`<button class="btn btn-quiet btn-sm" data-action="undo" data-match="${m.id}">Undo result</button>`:''}</div>`:m.id!==current?.id?'<p class="small-note" style="margin-top:8px">↳ Waiting for the previous game on this court.</p>':!editable||!admin?'':config.scoring_mode==='winner'?`<div class="winner-form"><span class="small-note">Tap who won:</span><button class="btn btn-secondary btn-sm" type="button" data-action="winner" data-match="${m.id}" data-winner="${safe(m.team_a_id)}">✓ ${labelA}</button><button class="btn btn-secondary btn-sm" type="button" data-action="winner" data-match="${m.id}" data-winner="${safe(m.team_b_id)}">✓ ${labelB}</button></div>`:`<form class="score-form" data-score="${m.id}"><span class="small-note">Final score</span><label>A<input class="field" type="number" name="a" min="0" max="99" inputmode="numeric" required></label><span>–</span><label>B<input class="field" type="number" name="b" min="0" max="99" inputmode="numeric" required></label><button class="btn btn-primary btn-sm" type="submit">Save</button></form>`}</div>`;
  }).join('')}</div></details>`;
 }).join('')}</div>`;
}
let fitFrame;
const desktopBoard=matchMedia('(min-width:971px)');
function fitBoard(){
 const live=$('#workspace .live-board');
 if(!live)return;
 const desktop=desktopBoard.matches;
 const area=live.querySelector('.board-areas');
 const courts=area.querySelector('.visual-courts');
 const cards=Array.from(courts.children);
 const count=cards.length;
 if(!count)return;
 const target=desktop?area:courts;
 area.style.removeProperty('zoom');
 courts.style.removeProperty('zoom');
 live.classList.toggle('solo',desktop&&count===1);
 live.classList.toggle('many',desktop&&count>=3);
 live.classList.toggle('phone',!desktop);
 const columns=desktop?count:Math.min(count,Math.max(2,Math.round(Math.sqrt(count*innerWidth*1.65/innerHeight))));
 const rows=Math.ceil(count/columns);
 live.style.setProperty('--count',columns);
 live.style.setProperty('--rows',rows);
 const more=area.querySelector('.more-sideline');
 if(more&&desktop)more.open=true;
 for(const team of area.querySelectorAll('.sideline-team')){
   const index=cards.findIndex(card=>card.dataset.court===team.dataset.destination);
   team.style.gridColumn=desktop&&count>=3&&index>=0?String(index+1):'';
 }
 const space=Math.max(100,innerHeight-target.getBoundingClientRect().top-scrollY-10);
 live.style.setProperty('--available',space+'px');
 live.classList.toggle('roomy',space>=870&&count<=2);
 live.classList.toggle('compact',count>=3||space<670||(!desktop&&count>1));
 live.classList.toggle('dense',count>=4||space<490||(!desktop&&columns>1));
 // Measure real line wrapping, including long names and extra teams.
 for(let i=0;i<5;i++){
   const rect=target.getBoundingClientRect();
   const ratio=Math.min(space/rect.height,target.clientWidth/Math.max(target.clientWidth,target.scrollWidth));
   if(ratio>=.999)break;
   if(!live.classList.contains('compact')&&ratio<.92){live.classList.add('compact');continue;}
   target.style.zoom=String((Number(target.style.zoom)||1)*ratio*.993);
 }
}
function queueFit(){cancelAnimationFrame(fitFrame);fitFrame=requestAnimationFrame(fitBoard);}
function mountBoard(){
 $('#live-title')?.remove();
 const live=$('.live-board');
 if(!live)return;
 const bar=document.createElement('div');
 bar.id='live-title';
 bar.textContent=state.session.title+' · Round '+state.session.round;
 $('.app-topbar').insertBefore(bar,$('.app-top-actions'));
 for(const player of live.querySelectorAll('.court-person,.sideline-names>span')){
   const details=Array.from(player.querySelectorAll('.preference-text,.private-rank'),el=>el.textContent.trim()).join(' · ');
   if(details)player.title=details;
 }
 fitBoard();
}
window.addEventListener('resize',queueFit);
document.fonts?.addEventListener('loadingdone',queueFit);
new ResizeObserver(queueFit).observe($('.app-topbar'));
new ResizeObserver(queueFit).observe($('#notice'));
new ResizeObserver(queueFit).observe($('#demo-ribbon'));

function courtsScreen(){
 if(!active())return `<div class="empty-state"><h2>No matchday published yet</h2><p>When teams are published, their court assignments and waiting players will appear here.</p></div>`;
 if(!playing())return `<div class="stack"><div class="empty-state"><h2>Courts are ready when you are.</h2><p>${admin?'Finish check-in, choose settings and publish a team preview to begin.':'The organizer is preparing teams.'}</p><div class="actions">${admin?'<button class="btn btn-primary" data-view="teams">Generate teams</button>':''}</div></div>${boardHtml([],[],[],false,cstate(),admin?state.signups?.length:state.session.checked_in)}</div>`;
 const completed=state.matches.filter(m=>m.winner_team_id).length;
 return `<div class="live-fit live-board"><div class="panel"><div class="panel-head"><div><h2>Live courts & sideline</h2><p>Round ${state.session.round} · ${completed}/${state.matches.length} results recorded</p></div><span class="label-chip">● LIVE</span></div><div class="actions">${admin?`<button class="btn btn-primary" data-action="next" ${completed!==state.matches.length?'disabled':''}>End round · Same settings</button>${completed<state.matches.length?'<button class="btn btn-secondary" data-action="early">End round early & remake teams</button>':''}`:''}${display?'':`<a class="btn btn-secondary" style="text-decoration:none" href="./index.html?display=1&amp;separate=1" target="_blank" rel="noopener" title="Open public display in a new tab">Open public display</a>`}</div></div>${boardHtml(state.teams||[],state.matches||[],liveOverflow())}${scoreCards(state.teams||[],state.matches||[],admin&&!display)}</div>`;
}
const tiers=[[1650,'Grandmaster'],[1550,'Master'],[1450,'Diamond'],[1350,'Emerald'],[1250,'Platinum'],[1150,'Gold'],[1050,'Silver'],[-Infinity,'Bronze']];
  const RANK_GLYPHS={
    crown:'<path d="M19 42 16 25l11 8 9-13 9 13 11-8-3 17Z"/><path d="M22 47h28"/>',
    wings:'<path d="M35 22 23 16 12 20l10 10-9 5 16 8m8-21 12-6 11 4-10 10 9 5-16 8"/><path d="m36 27 6 10-6 11-6-11Z"/>',
    triple:'<path d="m21 29 15-11 15 11-15 11Z"/><path d="m22 39 14 10 14-10m-25 9 11 8 11-8"/>',
    diamond:'<path d="M23 24h26l9 12-22 20-22-20Z"/><path d="m23 24 13 32 13-32M14 36h44"/>',
    emerald:'<path d="m36 14 18 12v22L36 59 18 48V26Z"/><path d="m18 26 18 11 18-11M36 37v22"/>',
    spark:'<path d="m36 14 6 16 16 6-16 6-6 16-6-16-16-6 16-6Z"/>',
    star:'<path d="m36 14 7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2Z"/>',
    chevrons:'<path d="m18 25 18 14 18-14M18 39l18 14 18-14"/>',
    bars:'<path d="M22 29v21m14-28v28m14-21v21"/>'
  };
  const glyphForTier={Challenger:'crown',Grandmaster:'wings',Master:'triple',Diamond:'diamond',Emerald:'emerald',Platinum:'spark',Gold:'star',Silver:'chevrons',Bronze:'bars'};
  function rankEmblem(tier){
    return `<svg class="rank-emblem rank-tier--${tier.toLowerCase()}" viewBox="0 0 72 72" aria-hidden="true" focusable="false"><path class="emblem-shadow" d="M36 3 62 17l-3 32L36 68 13 49 10 17Z"/><path class="emblem-shield" d="M36 7 58 20l-3 27-19 17-19-17-3-27Z"/><path class="emblem-core" d="M36 15 50 24l-2 19-12 12-12-12-2-19Z"/><g class="emblem-glyph" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">${RANK_GLYPHS[glyphForTier[tier]]}</g></svg>`;
  }
function standings(){
 if(!admin||display)return [];
 let eligible=0;
 return [...(state?.players||[])].sort((a,b)=>b.mmr-a.mmr||(b.wins||0)-(a.wins||0)||a.name.localeCompare(b.name)||String(a.id).localeCompare(String(b.id))).map((p,i)=>{
   const challenger=(Number(p.wins||0)+Number(p.losses||0)>=18)&&++eligible<=10;
   return {p,place:i+1,tier:challenger?'Challenger':tiers.find(([min])=>Number(p.mmr??1200)>=min)[1]};
 });
}
function rankTags(config=cstate()){
 if(!admin||display||config.separate!=='rank')return null;
 const index=new Map(standings().map(({p,place,tier})=>[String(p.id),`<small class="private-rank"><b class="rank-title">${rankEmblem(tier)}${tier}</b>#${place} · ${fmt(p.mmr)} MMR</small>`]));
 return p=>p&&!p.is_placeholder?index.get(String(p.id))||'':'';
}
function ratingStep(p,direction){
 const i=tiers.findIndex(([floor])=>Number(p.mmr??1200)>=floor);
 if(direction==='up')return tiers[i-1];
 if(direction==='down'&&tiers[i+1])return [tiers[i][0]-1,tiers[i+1][1]];
}
function rankButtons(p){
 const locked=playing()&&checkedIds().has(String(p.id));
 return ['up','down'].map(direction=>{
   const next=ratingStep(p,direction);
   const label=direction==='up'?'↑ Rank up':'↓ Rank down';
   const tip=locked?'End this round first':next?next[1]+' · '+next[0]+' MMR':'At the '+(direction==='up'?'highest':'lowest')+' MMR tier';
   return `<button class="btn btn-secondary btn-sm" data-action="rank-${direction}" data-player="${safe(p.id)}" title="${tip}" aria-label="Rank ${direction} ${safe(p.name)}" ${locked||!next?'disabled':''}>${label}</button>`;
 }).join('');
}
async function adjustRating(id,direction){
 if(!admin||display||busy||view!=='players')return;
 const query=$('#directory-search').value;
 const warning=draft?' Your unpublished team preview will be cleared.':'';
 let apply,message;
 if(id){
   const row=standings().find(({p})=>String(p.id)===id);
   if(!row||playing()&&checkedIds().has(id))return;
   const {p,tier}=row,next=ratingStep(p,direction);
   if(!next)return;
   const [mmr,label]=next;
   if(direction==='down'&&!confirm(`Rank down ${p.name} from ${tiers.find(([floor])=>p.mmr>=floor)[1]} (${p.mmr} MMR) to ${label} (${mmr} MMR)?${tier==='Challenger'?' Challenger is awarded automatically by standings.':''}${warning}`))return;
   apply=async()=>{
     if(demo){p.mmr=mmr;storeDemo();}
     else await rpc('vmm_modular_rank_step',{p_direction:direction,p_player_id:id,p_expected_mmr:p.mmr});
   };
   message=p.name+' moved to the '+label+' tier · '+mmr+' MMR.';
 }else{
   if(playing())return;
   const above=state.players.filter(p=>p.mmr>1200);
   if(!above.length)return;
   if(!confirm(`Reset all ${above.length} ratings above 1,200 to 1,200 MMR? This includes players outside your search. Lower ratings, wins, losses and match history stay unchanged. This cannot be undone.${warning}`))return;
   apply=async()=>{
     if(demo){above.forEach(p=>p.mmr=1200);storeDemo();}
     else await rpc('vmm_modular_reset_ratings',{p_expected:Object.fromEntries(above.map(p=>[p.id,p.mmr]))});
   };
   message=above.length+' ratings reset to 1,200 MMR.';
 }
 if(await change(apply,message)&&view==='players'&&$('#directory-search')){
   $('#directory-search').value=query;filterDirectory(query);
 }
}
function directory(leaders=false){
 if(!admin||display)return '';
 const ranks=standings();
 const rows=leaders?ranks:ranks.sort((a,b)=>a.p.name.localeCompare(b.p.name));
 return `<section class="panel roster-directory"><div class="panel-head"><div><h2>${leaders?'Leaderboard':'Player profiles'}</h2><p>Organizer only · ${rows.length} players</p></div>
 <div class="actions">${leaders?'<button class="btn btn-secondary btn-sm" data-action="refresh-ranks">Refresh</button>':''}
 ${!leaders?`<button class="btn btn-secondary btn-sm" data-action="reset-ratings" ${playing()||!rows.some(({p})=>p.mmr>1200)?'disabled':''}>Reset ratings above 1,200</button>`:''}
 ${!leaders&&active()&&!playing()?'<button class="btn btn-primary btn-sm" data-action="profile-new">+ Add player</button>':''}</div></div>
 ${leaders?`<p class="small-note">Overall rank by MMR, then wins and name. Challenger goes to the top 10 eligible players with 18+ games.</p>`:!active()||playing()?'<p class="small-note">New profiles can be added during open check-in.</p>':''}
 ${!leaders&&playing()?'<p class="small-note">End this round to reset ratings or adjust active players.</p>':''}
 <div class="search-tools"><input class="field" id="directory-search"  type="search" placeholder="Search names, positions or tiers" aria-label="Search profiles" autocomplete="off"></div>
 <div class="rank-list">${rows.map(({p,place,tier})=>`<div class="rank-row" data-filter="${safe([p.name,p.position,p.secondary_position,tier].join(' ').toLowerCase())}">
 <strong class="place">#${place}</strong><div class="rank-identity"><strong>${safe(p.name)}</strong><small>${safe(p.position||'Unspecified')}${leaders?'':' · '+safe(p.secondary_position||'Unspecified')+' · '+safe(p.gender||'Unspecified')}</small></div>
 <div class="rating">${rankEmblem(tier)}<b>${tier}</b><small>${fmt(p.mmr)} MMR</small></div><span class="record">${Number(p.wins||0)}W · ${Number(p.losses||0)}L</span>
 ${leaders?'':`<div class="rating-actions">${rankButtons(p)}<button class="btn btn-secondary btn-sm" data-action="profile-edit" data-player="${safe(p.id)}" aria-label="Edit ${safe(p.name)}">Edit</button></div>`}</div>`).join('')}</div>
 <p id="no-profiles" ${rows.length?'hidden':''}>No matching players.</p></section>`;
}
async function refreshRanks(){
 if(!admin||display||busy||view!=='leaderboard')return;
 const session=state;
 try{
   const latest=demo?state:await rpc('vmm_modular_admin_state');
   if(admin&&!display&&view==='leaderboard'&&state===session&&latest?.players){
     state.players=latest.players;
     const q=$('#directory-search')?.value||'';
     render();$('#directory-search').value=q;filterDirectory(q);
   }
 }catch(e){notice('Could not refresh standings. '+e.message,true);}
}
function filterDirectory(query){
 let count=0;
 for(const row of document.querySelectorAll('.rank-row')){
   row.hidden=!row.dataset.filter.includes(query.toLowerCase().trim());
   if(!row.hidden)count++;
 }
 $('#no-profiles').hidden=!!count;
}
function profileDialog(id,reviewIndex=null){
 const quick=reviewIndex===null?null:bulkReview?.[reviewIndex];
 if(reviewIndex!==null&&(!quick||readingList||bulkSelected.has(reviewIndex)||view!=='checkin'||quick.result.status==='matched'))return;
 const offset=$('.registration-review')?.scrollTop||0;
 const layout=$('#ocr-layout')?.value;
 const listOffset=$('#player-list')?.scrollTop||0;
 if(!admin||display||busy||$('#profile-dialog'))return;
 const p=id?state.players.find(x=>String(x.id)===id):null;
 if(id&&!p||!p&&(!active()||playing()))return;
 const locked=p&&playing()&&checkedIds().has(String(p.id));
 const modal=document.createElement('dialog');
 modal.id='profile-dialog';modal.setAttribute('aria-labelledby','profile-title');
 modal.innerHTML=`<form class="stack"><h2 id="profile-title">${p?'Edit player':quick?'Create player':'New player'}</h2>
 <label class="field-label">Full name<input class="field" name="name" minlength="2" maxlength="45" required value="${safe(p?.name||quick?.name||'')}"></label>
 <label class="field-label">Gender<select class="field" name="gender" required><option value="" disabled ${GENDERS.includes(p?.gender)?'':'selected'}>Select gender</option>${escapeOpt(GENDERS,p?.gender)}</select></label>
 <label class="field-label">Primary position<select class="field" name="position">${escapeOpt(POSITIONS,p?.position||'Unspecified')}</select></label>
 <label class="field-label">Secondary position<select class="field" name="secondary">${escapeOpt(POSITIONS,p?.secondary_position||'Unspecified')}</select></label>
 <label class="field-label">${p?'Current':'Initial'} MMR<input class="field" type="number" name="mmr" required min="500" max="2500" value="${Number(p?.mmr??1200)}" ${locked?'readonly':''}></label>
 ${locked?'<small>MMR is locked for checked-in players during a live round.</small>':''}
 ${draft?'<small>Saving will clear the unpublished preview. Generate teams again to apply changes.</small>':''}
 <div class="inline-alert" role="alert" hidden></div><div class="actions"><button type="button" class="btn btn-secondary">Cancel</button><button type="submit" class="btn btn-primary">${p?'Save changes':'Create & check in'}</button></div></form>`;
 document.body.append(modal);
 const form=modal.querySelector('form'),save=form.querySelector('[type=submit]'),error=form.querySelector('[role=alert]');
 modal.onclose=()=>modal.remove();
 form.querySelector('[type=button]').onclick=()=>{if(!busy)modal.close();};
 modal.oncancel=e=>{if(busy)e.preventDefault();};
 form.onsubmit=async e=>{
   e.preventDefault();
   if(!admin||display||busy||!modal.open)return;
   const v=Object.fromEntries(new FormData(form));
   const name=v.name.trim().replace(/\s+/g,' '),mmr=Number(v.mmr);
   let saved=false,newId;
   try{
     if(!GENDERS.includes(v.gender))throw Error('Select Man or Woman.');
     if(name.length<2||name.length>45||!Number.isInteger(mmr)||mmr<500||mmr>2500)throw Error('Enter a name and a whole MMR from 500 to 2500.');
     if(state.players.some(x=>x.id!==p?.id&&x.name.trim().toLowerCase()===name.toLowerCase()))throw Error('That player name is already in use.');
     busy=true;save.disabled=true;
     const args={p_name:name,p_mmr:mmr,p_position:v.position,p_secondary:v.secondary,p_gender:v.gender};
     if(demo){
       const profile={name,mmr,gender:v.gender,position:v.position,secondary_position:v.secondary};
       if(p){
         Object.assign(p,profile);
         for(const t of state.teams)for(const member of t.players)if(member.id===p.id)Object.assign(member,profile);
       }else{
         const fresh={...profile,id:uid(),wins:0,losses:0};
         state.players.push(fresh);state.signups.push(fresh.id);newId=fresh.id;
       }
       storeDemo();
     }else if(p)await rpc('vmm_modular_edit_player',{...args,p_player_id:p.id,p_expected_mmr:p.mmr});
     else newId=await rpc('vmm_modular_add_player',{...args,p_session_id:state.session.id});
     saved=true;modal.close();draft=null;resetEditor();
     if(quick&&bulkReview?.[reviewIndex]===quick){
       quick.createdId=newId;quick.savedName=name;
       quick.result={status:'matched',suggestedId:newId,candidates:[{id:newId,name}]};
       bulkSelected.delete(reviewIndex);
       bulkText=bulkReview.map(entry=>entry.savedName||entry.name).join('\n');
     }else{bulkReview=null;bulkSelected.clear();}
     await reload();render();
     if(quick&&$('.registration-review')){
       $('.registration-review').scrollTop=offset;
       $('#player-list').scrollTop=listOffset;
       $('#ocr-layout').value=layout;
       $('#ocr-status').textContent=name+' created and checked in. Review the remaining names below.';
     }else notice(p?'Player updated.':'Player created and checked in.');
   }catch(err){
     if(saved)notice('Profile saved. Reload to refresh the player list.',true);
     else{error.textContent=err.message;error.hidden=false;}
   }finally{busy=false;save.disabled=false;}
 };
 modal.showModal();
}
// Compare the old and new views so typing and background refreshes stay still.
function motionSnapshot(){
 const checks=new Map();
 document.querySelectorAll('#player-list [data-checkin]').forEach(input=>checks.set(input.dataset.checkin,input.closest('.player-choice').classList.contains('checked')));
 const courts=new Map();
 document.querySelectorAll('.visual-court-card').forEach(card=>{
   courts.set(card.dataset.court,card.querySelector('.rotation-followup')?.textContent+'|'+card.querySelector('.court-playing-field').textContent);
 });
 const winners=new Set(Array.from(document.querySelectorAll('.winner-label'),el=>el.closest('.game-head').textContent));
 return {checks,courts,winners,count:$('.stat-count')?.textContent,screen:$('#workspace').dataset.screen};
}
function motionAfterRender(old,screen){
 const host=$('#workspace');
 host.dataset.screen=screen;
 const cards=host.querySelectorAll('.visual-court-card');
 for(const card of cards){
   if(card.querySelector('.court-state')?.textContent==='PLAYING')card.classList.add('match-live');
 }
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||document.hidden)return;
 if(old.screen!==screen)host.firstElementChild?.classList.add('view-arrival');
 const count=$('.stat-count');
 if(count&&old.count&&old.count!==count.textContent)count.classList.add('count-update');
 for(const input of host.querySelectorAll('[data-checkin]')){
   const was=old.checks.get(input.dataset.checkin);
   if(was!==undefined&&was!==input.checked)input.closest('.player-choice').classList.add('check-update');
 }
 cards.forEach((card,i)=>{
   const last=old.courts.get(card.dataset.court);
   const current=card.querySelector('.rotation-followup')?.textContent+'|'+card.querySelector('.court-playing-field').textContent;
   if(last!==current){
     card.style.setProperty('--arrival-delay',Math.min(i,3)*45+'ms');
     card.classList.add('court-update');
   }
 });
 if(old.screen===screen)for(const label of host.querySelectorAll('.winner-label')){
   if(!old.winners.has(label.closest('.game-head').textContent))label.classList.add('win-update');
 }
}
function render(){if(!state)return;
 const old=motionSnapshot();
 if(view!=='teams'||!admin||display||playing()||!active())resetEditor();
 else{selection=null;endDrag();}
 makeHeader();const target=display||!admin?'courts':view;const html=target==='leaderboard'?directory(true):target==='players'?directory():admin&&!active()?createScreen():target==='checkin'?checkinScreen():target==='setup'?setupScreen():target==='teams'?teamsScreen():courtsScreen();const entering=!$('.live-board');$('#workspace').innerHTML=html;mountBoard();if(entering&&$('.live-fit'))window.scrollTo(0,0);motionAfterRender(old,target);}
function resetWorkspace(){
 importEpoch++;
 resetEditor();
 $('#confirm-result')?.close();$('#profile-dialog')?.close();
 draft=null;search='';bulkText='';bulkReview=null;bulkSelected.clear();showAll=false;
 document.querySelector('#organizer-tools')?.remove();
}
async function startDemo(){
 if(!admin||display||busy)return;
 busy=true;
 try{
   if(demo){
     const live=await rpc('vmm_modular_admin_state');
     if(!live)throw Error('No live data returned.');
     state=live;demo=false;
   }else{loadDemo();demo=true;}
   resetWorkspace();view=playing()?'courts':'checkin';render();
   notice(demo?'Demo mode on. Live records are untouched.':'Demo mode off. Live data loaded.');
 }catch(e){notice(demo?'Could not load live data. Still in demo mode. '+e.message:e.message,true);}
 finally{busy=false;}
}
function setView(next){if(!admin||display)return;if(!['checkin','setup','teams','courts','players','leaderboard'].includes(next))return;
 settingsQueue.catch(()=>{}).then(()=>{if(next==='teams'){openTeams();return;}view=next;render();if(next==='leaderboard')refreshRanks();});
}
function demoCheckin(pid,enabled){if(state.session.status!=='open')throw Error('Check-in is locked while matches are active.');state.signups=state.signups.filter(x=>String(x)!==String(pid));if(enabled)state.signups.push(pid);storeDemo();}
function demoResult(mid,winnerId,a=null,b=null){
 const match=state.matches.find(m=>String(m.id)===String(mid));
 if(!match||match.winner_team_id)throw Error('Match already finished.');
 if(String(winnerId)!==String(match.team_a_id)&&String(winnerId)!==String(match.team_b_id))throw Error('Choose one of the two playing teams.');
 if(a!==null&&b!==null){const v=core.validateScore(a,b,cstate().target_score);if(String(v.winner==='a'?match.team_a_id:match.team_b_id)!==String(winnerId))throw Error('Winner and score disagree.');match.score_a=v.a;match.score_b=v.b;}else{match.score_a=null;match.score_b=null;}
 match.winner_team_id=winnerId;match.completed_seq=state.matches.filter(m=>m.winner_team_id).length;
 const history=[];for(const team of state.teams.filter(t=>[match.team_a_id,match.team_b_id].includes(t.id))){for(const p of team.players.filter(x=>!x.is_placeholder)){
  const profile=state.players.find(x=>x.id===p.id);if(!profile)continue;
  history.push({id:p.id,before:profile.mmr,wins:profile.wins,losses:profile.losses});
  const win=team.id===match.winner_team_id;profile.mmr=Math.max(100,profile.mmr+(win?13:-13));profile.wins+=win?1:0;profile.losses+=win?0:1;
 }}state.mmrChanges[mid]=history;storeDemo();
}
function demoScore(mid,a,b){const match=state.matches.find(m=>String(m.id)===String(mid));const v=core.validateScore(a,b,cstate().target_score);demoResult(mid,v.winner==='a'?match.team_a_id:match.team_b_id,a,b);}
function demoUndo(mid){const match=state.matches.find(m=>m.id===mid);if(!match||!match.winner_team_id||match.completed_seq!==Math.max(...state.matches.map(m=>m.completed_seq||0)))throw Error('Only the latest score may be undone.');for(const h of state.mmrChanges[mid]||[]){const p=state.players.find(x=>x.id===h.id);if(p){p.mmr=h.before;p.wins=h.wins;p.losses=h.losses;}}delete state.mmrChanges[mid];Object.assign(match,{winner_team_id:null,score_a:null,score_b:null,completed_seq:null});storeDemo();}
function setupSetting(key,value){
 // Serialize fast toggle changes; every click must persist, even while the prior RPC runs.
 settingsQueue=settingsQueue.catch(()=>{}).then(async()=>{
   if(!active()||playing())return;
   const o=core.settings({...cstate(),[key]:value});
   await change(async()=>{if(demo){state.session.config=o;storeDemo();}else await rpc('vmm_modular_settings',{p_session_id:state.session.id,p_config:o});},'Matchday settings saved.');
 });return settingsQueue;
}
function openTeams(){
 if(!admin||display)return;
 view='teams';
 if(!draft&&active()&&!playing()&&checkedProfiles().length>=cstate().teams_per_court)generate();
 else render();
 document.querySelector('#workspace-nav')?.scrollIntoView({block:'start'});
}
function generate(){if(!admin||display||!active()||playing())return;try{swaps=[];draft=core.chooseTeams(checkedProfiles(),cstate(),state.history?.map(x=>x.players||[])||[]);view='teams';render();notice(`${draft.summary.teams} new teams generated. Review before publishing.`);}catch(e){render();notice(e.message,true);}}
async function publish(){if(!draft||!admin)return;if(!confirm(`Publish ${draft.teams.length} teams and start Round ${state.session.round}?`))return;const plan=draft;await change(async()=>{if(demo){const base=plan.teams.map(t=>({...t,id:uid(),players:t.players.map(p=>({...p}))}));const matches=core.matchesFor(base,plan.config).map(m=>({id:uid(),court:m.court,order:m.order,team_a_id:m.a.id,team_b_id:m.b.id,score_a:null,score_b:null,winner_team_id:null}));state.teams=base;state.matches=matches;state.session.status='playing';state.session.checked_in=state.signups.length;storeDemo();}else await rpc('vmm_modular_publish',{p_session_id:state.session.id,p_teams:plan.teams.map(t=>({court:t.court,number:t.number,players:t.players.map(p=>({id:p.is_placeholder?null:p.id,role:p.assigned_position||null}))}))});view='courts';},'Teams published. Scores can be entered directly from Live Courts.');}
async function changeRound(early=false){
 if(!admin||display||!playing()||busy)return;
 if(!early&&state.matches.some(m=>!m.winner_team_id))return;
 if(early&&!confirm('End this round early? Already saved scores and MMR will remain. Unplayed games stay unscored.'))return;const ended=await change(async()=>{if(demo){state.history.push(...state.teams.filter(t=>state.matches.some(m=>m.winner_team_id&&[m.team_a_id,m.team_b_id].includes(t.id))).map(t=>({players:t.players.filter(p=>!p.is_placeholder).map(p=>p.id)})));state.session.round++;state.session.status='open';state.teams=[];state.matches=[];storeDemo();}else await rpc('vmm_modular_next',{p_session_id:state.session.id,p_early:early});},'');
 if(ended)openTeams();
}
let readingList=false,importEpoch=0;
function screenshotCanvas(image,layout){
 const canvas=document.createElement('canvas');
 const scale=Math.min(2,Math.max(1,1250/image.width),1800/image.width,6000/image.height);
 const w=canvas.width=Math.max(1,Math.round(image.width*scale)),h=canvas.height=Math.max(1,Math.round(image.height*scale));
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
 const pixels=ctx.getImageData(0,0,w,h),d=pixels.data;
 let dark=0;
 for(let i=0;i<d.length;i+=32)if(d[i+1]<120)dark++;
 const invert=dark>w*h/16;
 const density=new Uint32Array(w);
 for(let i=0;i<d.length;i+=4){
   let v=(d[i]*3+d[i+1]*6+d[i+2])/10;
   if(invert)v=255-v;
   if(v<165)density[(i/4)%w]++;
   d[i]=d[i+1]=d[i+2]=Math.max(0,Math.min(255,(v-160)*1.25+160));
 }
 ctx.putImageData(pixels,0,0);
 // Identify recurring gutters around avatars and menus, independent of screen resolution.
 if(layout==='auto'||layout==='social'){
   const gaps=[];
   for(let x=0;x<w;){
     if(density[x]>h*.009){x++;continue;}
     const from=x++;
     while(x<w&&density[x]<=h*.009)x++;
     if(x-from>w*.012)gaps.push([from,x]);
   }
   const edge=gaps.find(([a,b])=>a>w*.055&&b<w*.31&&
     (layout==='social'||density.slice(0,a).some(n=>n>h*.20))&&density.slice(b,b+Math.ceil(w*.08)).some(n=>n>h*.055));
   if(edge){
     ctx.fillRect(0,0,edge[0]+1,h);
     const menu=gaps.find(([a,b])=>a>w*.52&&b>w*.81&&b<w*.98);
     if(menu)ctx.fillRect(menu[1]-1,0,w,h);
   }
 }
 return canvas;
}
function extractLines(data){
 if(!data.lines?.length)return data.text||'';
 const rows=[];
 for(const line of data.lines){
   if(!line.words?.length){rows.push(line.text);continue;}
   // Separate columns only at a large gap between recognized words.
   let previous=null,row=[];
   for(const word of line.words){
     const box=word.bbox;
     if(previous&&box.x0-previous.x1>Math.max(20,(line.bbox.y1-line.bbox.y0)*1.6)){
       rows.push(row.join(' '));row=[];
     }
     row.push(word.text);previous=box;
   }
   rows.push(row.join(' '));
 }
 return rows.join('\n');
}
async function bulkImportScreenshot(files){
 if(!files.length||!admin||playing()||display||readingList)return;
 const epoch=importEpoch,session=state.session.id,layout=$('#ocr-layout').value;
 const current=()=>admin&&!display&&!playing()&&epoch===importEpoch&&state?.session?.id===session&&view==='checkin';
 const status=message=>{if(current()&&$('#ocr-status'))$('#ocr-status').textContent=message;};
 readingList=true;
 const picker=$('#bulk-screenshot');picker.disabled=true;
 let worker;
 try{
  status('Loading on-device text recognition…');
  if(!window.Tesseract)await new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    script.onload=resolve;script.onerror=()=>reject(Error('Could not load text recognition. Paste names instead.'));document.head.appendChild(script);
  });
  worker=await window.Tesseract.createWorker('eng');
  await worker.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});
  const texts=[],failed=[];
  for(const [index,file] of files.entries()){
   if(!current())return;
   status(`Reading screenshot ${index+1} of ${files.length}…`);
   try{
    if(!file.type.startsWith('image/')||file.size>12*1024*1024)throw Error('Use images under 12 MB each.');
    const url=URL.createObjectURL(file);
    const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Cannot open image.'));img.src=url;}).finally(()=>URL.revokeObjectURL(url));
    const source=screenshotCanvas(image,layout);
    const cols=layout==='two'?2:1;
    for(let col=0;col<cols;col++){
     const width=Math.floor(source.width/cols);
     const result=await worker.recognize(source,cols===1?{}:{rectangle:{left:col*width,top:0,width,height:source.height}});
     texts.push(extractLines(result.data));
    }
    source.width=source.height=1;
   }catch(err){failed.push('Image '+(index+1)+': '+err.message);}
  }
  if(!current())return;
  const matcher=window.RallyRegistrationMatch;
  const parsed=matcher.parseNames(texts.join('\n')).names;
  if(!parsed.length)throw Error(failed[0]||'No names found. Try another layout or paste the list.');
  const original=matcher.parseNames($('#bulk-text').value).names;
  const merged=matcher.parseNames([...original,...parsed].join('\n')).names;
  $('#bulk-text').value=merged.join('\n');
  bulkStart();
  $('#ocr-layout').value=layout;
  status(`${merged.length-original.length} new names · ${merged.length} total. Review before checking in. ${failed.join(' ')}`);
 }catch(e){status(e.message||'Could not read the list. Try pasting names.');}
 finally{
   readingList=false;
   if(current()&&$('#bulk-screenshot')){$('#bulk-screenshot').disabled=false;$('#bulk-screenshot').value='';}
   if(worker)await worker.terminate();
 }
}
function bulkStart(){bulkText=$('#bulk-text')?.value||'';const matcher=window.RallyRegistrationMatch;if(!matcher){notice('Name matching library unavailable.',true);return;}const parsed=matcher.parseNames(bulkText);bulkReview=parsed.names.map(name=>({name,result:matcher.match(name,listPlayers())}));bulkSelected.clear();const allocated=new Set(checkedIds());bulkReview.forEach((item,i)=>{const p=item.result.candidates?.[0];if(item.result.status==='matched'&&p&&!allocated.has(String(p.id))){bulkSelected.set(i,p.id);allocated.add(String(p.id));}});render();notice(`${bulkReview.length} names reviewed. Confirm uncertain matches before checking in.`);}
async function bulkSave(){
 if(!admin||display||playing()||!bulkReview)return;
 if(readingList){notice('Wait for screenshot recognition to finish before checking in.',true);return;}const ids=[...bulkSelected.values()].filter(Boolean);if(ids.length!==new Set(ids.map(String)).size){notice('The same player was selected for two registration names. Fix the duplicate before continuing.',true);return;}const already=checkedIds();const newIds=ids.filter(x=>!already.has(String(x)));if(!newIds.length){notice('No new players selected.',true);return;}
 await change(async()=>{if(demo){newIds.forEach(id=>demoCheckin(id,true));}else await rpc('vmm_modular_bulk_checkin',{p_session_id:state.session.id,p_player_ids:newIds});const remaining=bulkReview.filter((item,i)=>!bulkSelected.has(i)&&!item.createdId&&!(item.result.status==='matched'&&already.has(String(item.pick||item.result.suggestedId))));
 bulkReview=remaining.length?remaining:null;
 bulkSelected.clear();bulkText=remaining.map(item=>item.name).join('\n');},`${newIds.length} players checked in together.`);}
function confirmResult(mid,winner){
 if(!admin||display||busy||!playing()||document.querySelector('#confirm-result'))return;
 const m=state.matches.find(x=>String(x.id)===String(mid));
 if(!m||m.winner_team_id)return;
 const pair=[m.team_a_id,m.team_b_id].map(id=>state.teams.find(t=>String(t.id)===String(id)));
 if(pair.some(t=>!t))return;
 const chosen=pair.find(t=>String(t.id)===String(winner));
 if(!chosen)return;
 const opponent=pair.find(t=>t!==chosen);
 const scores=cstate().scoring_mode!=='winner';
 const original=Array.from(document.querySelectorAll('form[data-score]')).find(f=>f.dataset.score===String(mid));
 const dialog=document.createElement('dialog');
 dialog.id='confirm-result';
 dialog.setAttribute('aria-labelledby','result-title');
 dialog.innerHTML=`<div class="eyebrow">Court ${safe(m.court)} · Game ${safe(m.order)}</div>
 <h2 id="result-title">Did ${safe(names(chosen))} win?</h2>
 <p>Against ${safe(names(opponent))} · Round ${safe(state.session.round)}</p>
 ${scores?`<div class="result-scores">${pair.map((t,i)=>`<label>${safe(names(t))}${t===chosen?' ✓':''}<input class="field" type="number" inputmode="numeric" min="0" max="99" required name="${i?'b':'a'}"></label>`).join('')}</div>`:''}
 <p class="result-error" role="alert" hidden></p>
 <div class="result-buttons"><button type="button" class="btn btn-secondary" autofocus>Cancel</button><button type="button" class="btn confirm-win">Confirm win</button></div>`;
 document.body.append(dialog);
 const [cancel,confirm]=dialog.querySelectorAll('button');
 const inputs=Array.from(dialog.querySelectorAll('input'));
 for(const input of inputs)input.value=original?.elements[input.name]?.value||'';
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 cancel.onclick=()=>dialog.close();
 confirm.onclick=async()=>{
   if(!admin||display||busy||!dialog.open||!state.matches.includes(m)||m.winner_team_id){dialog.close();return;}
   let score;
   if(scores){
     try{
       if(inputs.some(i=>!i.checkValidity()))throw Error('Enter both final scores.');
       score=core.validateScore(inputs[0].value,inputs[1].value,cstate().target_score);
       if(pair[score.winner==='a'?0:1]!==chosen)throw Error('The scores favor the other team. Check the scores or cancel and select the other winner.');
     }catch(err){const msg=dialog.querySelector('.result-error');msg.textContent=err.message;msg.hidden=false;return;}
   }
   confirm.disabled=true;
   dialog.close();
   await change(async()=>{
     if(scores){
       if(demo)demoScore(m.id,score.a,score.b);
       else await rpc('vmm_modular_score',{p_match_id:m.id,p_score_a:score.a,p_score_b:score.b});
     }else if(demo)demoResult(m.id,chosen.id,null,null);
     else await rpc('vmm_modular_winner',{p_match_id:m.id,p_winner_team_id:chosen.id});
   },names(chosen)+' won. Courts and sideline updated.');
   if($('.live-fit'))window.scrollTo(0,0);
 };
 dialog.showModal();
}
// Manual edits belong only to the current organizer's unpublished draft.
let editing=false,unlockCount=0,selection=null,drag=null,swaps=[];
function endDrag(){
 if(!drag)return;
 cancelAnimationFrame(drag.frame);
 drag.ghost?.remove();
 drag.over?.classList.remove('swap-over');
 drag=null;
}
function resetEditor(){
 endDrag();editing=false;selection=null;swaps=[];unlockCount=0;
}
function canEdit(){return admin&&!display&&!busy&&view==='teams'&&active()&&!playing();}
function editorTools(){
 if(!editing)return '';
 return `<div class="swap-tools"><div><strong>Manual swaps</strong><p id="swap-status" role="status">${draft?'Drag a player or tap two cards to swap. Positions stay in place.':'Generate teams to move players.'}</p></div><div class="actions"><button class="btn btn-secondary btn-sm" data-edit="undo" ${swaps.length?'':'disabled'}>Undo swap</button><button class="btn btn-primary btn-sm" data-edit="done">Done</button></div></div>`;
}
function slotMap(){
 if(!editing||!draft)return null;
 const map=new Map();
 draft.teams.forEach((t,i)=>t.players.forEach((p,j)=>map.set(p,i+'-'+j)));
 draft.overflow.forEach((p,j)=>map.set(p,'o-'+j));
 return map;
}
function slot(key){
 const [team,j]=key.split('-');
 const list=team==='o'?draft.overflow:draft.teams[team].players;
 return {list,j,player:list[j]};
}
function exchange(a,b,undo=false){
 if(!canEdit()||!editing||!draft||a===b)return;
 const x=slot(a),y=slot(b);
 const blocked=(from,to)=>!from.player.is_placeholder&&to.player.is_placeholder&&from.list!==to.list&&from.list.filter(p=>!p.is_placeholder).length===1;
 if(!undo&&(blocked(x,y)||blocked(y,x))){
   $('#swap-status').textContent='Each team needs at least one player.';return;
 }
 if(x.player.is_placeholder&&y.player.is_placeholder)return;
 x.list[x.j]={...y.player,assigned_position:x.player.assigned_position||null};
 y.list[y.j]={...x.player,assigned_position:y.player.assigned_position||null};
 if(!undo)swaps.push([a,b]);
 selection=null;
 const expanded=$('.more-sideline')?.open;
 render();
 if(expanded&&$('.more-sideline'))$('.more-sideline').open=true;
 $('#swap-status').textContent=undo?'Swap undone.':(x.player.name||'Sub')+' ↔ '+(y.player.name||'Sub')+' · Preview only';
}
function pick(key){
 if(selection&&key&&key!==selection){exchange(selection,key);return;}
 selection=key===selection?null:key;
 for(const el of document.querySelectorAll('[data-slot]'))el.setAttribute('aria-pressed',String(el.dataset.slot===selection));
 $('#swap-status').textContent=selection?(slot(selection).player.name||'Sub')+' selected. Tap another card.':'Drag a player or tap two cards to swap.';
}
function wireEditor(){
 const host=$('#workspace');
 // Resolve touch taps on release, even if the browser suppresses a click after a drag.
 let touch=null,lastTouch=null;
 const tappable='[data-edit],[data-slot]';
 host.addEventListener('pointerdown',e=>{
   if(e.pointerType!=='touch'||!editing||!e.isPrimary)return;
   touch={target:e.target.closest(tappable),x:e.clientX,y:e.clientY,id:e.pointerId};
 });
 document.addEventListener('pointercancel',()=>{touch=null;});
 host.addEventListener('pointerup',e=>{
   if(!touch||touch.id!==e.pointerId)return;
   const t=touch;touch=null;
   if(!t.target||drag?.ghost||Math.hypot(e.clientX-t.x,e.clientY-t.y)>8)return;
   if(document.elementFromPoint(e.clientX,e.clientY)?.closest(tappable)!==t.target)return;
   lastTouch={target:t.target,time:Date.now()};
   t.target.click();
 });
 host.addEventListener('click',e=>{
   if(!canEdit())return;
   if(e.isTrusted&&e.detail&&lastTouch&&Date.now()-lastTouch.time<600&&lastTouch.target===e.target.closest(tappable))return;
   if(e.target.closest('#team-creation')){
     if(editing)return;
     unlockCount++;
     if(unlockCount===5){editing=true;unlockCount=0;render();}
     return;
   }
   if(!editing)return;
   const command=e.target.closest('[data-edit]')?.dataset.edit;
   if(command==='done'){resetEditor();render();return;}
   if(command==='undo'&&swaps.length){exchange(...swaps.pop(),true);return;}
   const card=e.target.closest('[data-slot]');
   if(card)pick(card.dataset.slot);
 });
 document.addEventListener('keydown',e=>{
   if(!editing||!canEdit())return;
   if(e.key==='Escape'){endDrag();pick(null);return;}
   if(e.target.matches('[data-slot]')&&['Enter',' '].includes(e.key)){e.preventDefault();e.target.click();}
 });
 // Mouse users can drag anywhere. A touch grip leaves the rest of the card scrollable.
 host.addEventListener('pointerdown',e=>{
   const card=e.target.closest('[data-slot]');
   if(!card||!editing||!canEdit()||!e.isPrimary||e.button!==0)return;
   if(e.pointerType==='touch'&&!e.target.closest('.swap-grip'))return;
   drag={card,id:e.pointerId,x:e.clientX,y:e.clientY};
 });
 function track(){
   if(!drag?.ghost)return;
   const {x,y,ghost}=drag;
   if(y<55||y>innerHeight-55)window.scrollBy(0,y<55?-12:12);
   ghost.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-125%)';
   const over=document.elementFromPoint(x,y)?.closest('[data-slot]');
   if(over!==drag.over){
     drag.over?.classList.remove('swap-over');drag.over=over;
     over?.classList.add('swap-over');
   }
   drag.frame=requestAnimationFrame(track);
 }
 document.addEventListener('pointermove',e=>{
   if(!drag||drag.id!==e.pointerId)return;
   if(!drag.ghost){
     if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
     drag.card.setPointerCapture(e.pointerId);
     const ghost=document.createElement('div');ghost.className='swap-ghost';
     ghost.textContent=slot(drag.card.dataset.slot).player.name||'Sub needed';
     document.body.append(ghost);drag.ghost=ghost;track();
   }
   drag.x=e.clientX;drag.y=e.clientY;
 });
 document.addEventListener('pointerup',e=>{
   if(!drag||drag.id!==e.pointerId)return;
   const {card,ghost}=drag;
   const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-slot]');
   endDrag();
   if(!ghost)return;
   // Ignore the click synthesized after a drag, including a cancelled drop.
   const suppress=ev=>{ev.preventDefault();ev.stopImmediatePropagation();};
   document.addEventListener('click',suppress,{capture:true,once:true});
   setTimeout(()=>document.removeEventListener('click',suppress,true),0);
   if(target){const move=()=>{if(card.isConnected&&target.isConnected)exchange(card.dataset.slot,target.dataset.slot);};if(e.pointerType==="touch")setTimeout(move,0);else move();}
 });
 document.addEventListener('pointercancel',endDrag);
 window.addEventListener('blur',endDrag);
}

function wire(){
 if(display){
   document.body.classList.add('display-mode');
   const exit=$('#exit-display');
   exit.hidden=false;
   exit.addEventListener('click',e=>{
     if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
     e.preventDefault();
     if(new URLSearchParams(location.search).get('separate')==='1'){
       // A tab opened by the display link can close back to the organizer.
       // Some browsers keep it open, so also provide same-tab navigation.
       setTimeout(()=>location.replace(exit.href),250);
       window.close();
     }else location.replace(exit.href);
   });
   return;
 }
 wireEditor();
 const a=$('#auth-toggle');a.addEventListener('click',()=>{if(admin){const choices=document.querySelector('#organizer-tools');if(choices)choices.remove();else{const d=document.createElement('div');d.id='organizer-tools';d.className='notice';d.innerHTML='<button class="btn btn-secondary btn-sm" data-action="demo">'+(demo?'Exit Demo':'▶ Demo Mode')+'</button> <button class="btn btn-secondary btn-sm" data-action="logout">Sign out</button>';document.querySelector('.page-main').prepend(d);}return;}$('#login-panel').hidden=!$('#login-panel').hidden;});
 $('#theme-mode').addEventListener('click',()=>{const dark=document.documentElement.dataset.theme==='dark';document.documentElement.dataset.theme=dark?'light':'dark';localStorage.setItem('rallyrank-modular-theme',dark?'light':'dark');});
 document.addEventListener('click',async e=>{const viewBtn=e.target.closest('[data-view]');if(viewBtn){setView(viewBtn.dataset.view);return;}const btn=e.target.closest('[data-action]');if(!btn||busy)return;const action=btn.dataset.action;switch(action){
 case 'exit-demo':if(!demo)return;
 case 'demo':await startDemo();document.querySelector('#organizer-tools')?.remove();break;
 case 'logout':if(db){
 busy=true;
 try{
  const {error}=await db.auth.signOut();if(error)throw error;
  admin=false;authSession=null;demo=false;resetWorkspace();clearNotice();
  state={session:null,teams:[],matches:[]};view='courts';render();await reload();render();
 }catch(e){notice(e.message,true);}finally{busy=false;}
 }break;
 case 'rank-up':case 'rank-down':await adjustRating(btn.dataset.player,action.slice(5));break;
 case 'reset-ratings':await adjustRating(null);break;
 case 'profile-new':profileDialog();break;
 case 'profile-edit':profileDialog(btn.dataset.player);break;
 case 'refresh-ranks':await refreshRanks();break;
 case 'toggle-all':showAll=!showAll;render();break;
 case 'quick-create':profileDialog(null,Number(btn.dataset.index));break;
 case 'bulk-match':bulkStart();break;
 case 'bulk-save':await bulkSave();break;
 case 'bulk-clear':importEpoch++;bulkReview=null;bulkSelected.clear();bulkText='';render();break;
 case 'generate':generate();break;
 case 'discard':resetEditor();draft=null;render();break;
 case 'publish':await publish();break;
 case 'next':await changeRound(false);break;
 case 'early':await changeRound(true);break;
 case 'winner':confirmResult(btn.dataset.match,btn.dataset.winner);break;
 case 'undo':if(admin){const mid=btn.dataset.match;await change(async()=>{if(demo)demoUndo(mid);else await rpc('vmm_modular_undo',{p_match_id:mid});},'Last score undone.');}break;
 }});
 document.addEventListener('input',e=>{if(e.target.id==='directory-search'){filterDirectory(e.target.value);return;}if(e.target.id==='player-search'){const el=e.target;search=el.value;const from=el.selectionStart;const list=$('#player-list');const scroll=list?.scrollTop||0;render();const next=$('#player-search');next?.focus();next?.setSelectionRange(from,from);const newlist=$('#player-list');if(newlist)newlist.scrollTop=scroll;}else if(e.target.id==='bulk-text'){bulkText=e.target.value;if(bulkReview){bulkReview=null;bulkSelected.clear();$('#workspace .registration-review')?.remove();$('#workspace [data-action=bulk-save]')?.closest('.panel-actions')?.remove();}}});
 document.addEventListener('change',async e=>{const el=e.target;if(el.id==='bulk-screenshot'){await bulkImportScreenshot(Array.from(el.files||[]));return;}if(el.dataset.setting){const value=el.type==='checkbox'?el.checked:(['team_size','courts','teams_per_court','target_score'].includes(el.dataset.setting)?Number(el.value):el.value);await setupSetting(el.dataset.setting,value);}else if(el.dataset.checkin){const pid=el.dataset.checkin,checked=el.checked;

 settingsQueue=settingsQueue.catch(()=>{}).then(()=>change(async()=>{
  if(demo)demoCheckin(pid,checked);else await rpc('vmm_modular_checkin',{p_session_id:state.session.id,p_player_id:pid,p_checked:checked});
 },'Check-in updated.',true));await settingsQueue;
 }else if(el.dataset.bulkCheck!==undefined||el.dataset.bulkPick!==undefined)updateReviewChoice(el);});
 document.addEventListener('submit',async e=>{const form=e.target;if(!['login-form','session-create'].includes(form.id)&&!form.dataset.score)return;e.preventDefault();const values=new FormData(form);if(form.id==='login-form'){try{if(!db)throw Error('Supabase is not configured.');const {error}=await db.auth.signInWithPassword({email:String(values.get('email')),password:String(values.get('password'))});if(error)throw error;await boot();if(admin){$('#login-panel').hidden=true;notice('Organizer signed in.');}}catch(err){notice(err.message,true);}return;}
 if(form.id==='session-create'){await change(async()=>{if(demo){state=demoSeed();state.session.title=String(values.get('title')).trim();storeDemo();}else await rpc('vmm_modular_start',{p_title:String(values.get('title')).trim()});view='checkin';},'Today’s session started. Check in your players.');return;}
 if(form.dataset.score){
   const m=state.matches.find(x=>String(x.id)===form.dataset.score);
   if(!m||!admin||display)return;
   try{const v=core.validateScore(values.get('a'),values.get('b'),cstate().target_score);
     confirmResult(m.id,v.winner==='a'?m.team_a_id:m.team_b_id);
   }catch(err){notice(err.message,true);}
 }
 });
}
async function boot(){try{const theme=localStorage.getItem('rallyrank-modular-theme');if(['light','dark'].includes(theme))document.documentElement.dataset.theme=theme;}catch(e){}
 if(db){try{
 if(!display){const {data}=await db.auth.getSession();authSession=data.session;admin=Boolean(authSession);}
 await reload();}catch(e){
 if(admin)notice('Could not load organizer controls. Check your connection and reload to retry.',true);
 admin=false;try{await reload();}catch(_){state={session:null,teams:[],matches:[]};notice('Unable to load matchday. Check Supabase migration and connection.',true);}}}else{admin=false;state={session:null,teams:[],matches:[],players:[],signups:[]};}
 if(display){view='courts';}else if(admin){view=active()?(playing()?'courts':'checkin'):'checkin';}
 render();}
wire();
if(db&&!display)db.auth.onAuthStateChange?.(event=>{
 if(event==='SIGNED_OUT'&&admin){
   admin=false;demo=false;authSession=null;resetWorkspace();clearNotice();
   state={session:null,teams:[],matches:[]};view='courts';render();
 }
});
boot();
// Public display updates across devices; do not erase admin edits or score inputs.
let polling=false;
setInterval(async()=>{
 if(admin||busy||polling)return;
 polling=true;
 try{
   const before=JSON.stringify(state);
   await reload();
   if(!admin&&!busy&&before!==JSON.stringify(state)){
     const expanded=Array.from(document.querySelectorAll('.games-by-court details'),d=>d.open);
     render();
     document.querySelectorAll('.games-by-court details').forEach((d,i)=>{if(i<expanded.length)d.open=expanded[i];});
   }
 }catch(_){}
 finally{polling=false;}
},10000);
window.RallyModularDiagnostics={getState:()=>state,getDemo:()=>demo,getView:()=>view,build:()=>generate(),setDemo:()=>startDemo()};
})();
