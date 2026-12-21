(() => {
  'use strict';
  const cfg=window.VB_CONFIG||{};
  const configured=Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey);
  // Demo access requires a live, verified Supabase admin session. A query flag never grants access.
  const requestedDemo=new URLSearchParams(window.location.search).get('demo')==='1';
  let demo=false;
  const db=configured&&window.supabase?.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey) || null;
  const $=s=>document.querySelector(s);
  const safe=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const id=()=>globalThis.crypto?.randomUUID?.()||`demo-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const localDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const isTodayEvent=e=>Boolean(e&&e.date===localDate());
  const niceDate=v=>{if(!v)return '';const [y,m,d]=v.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});};
  const plural=(n,s)=>`${n} ${s}${n===1?'':'s'}`;
  const POSITIONS=['Unspecified','Setter','Outside Hitter','Opposite','Middle Blocker','Libero','Flex'];
  // Flex is a preference, not an assigned on-court role.
  // Map old saved demo choices forward without changing match records.
  const normalizePosition=value=>['Defensive Specialist','Utility'].includes(value)?'Flex':(POSITIONS.includes(value)?value:'Unspecified');
  const normalizeAssignedPosition=value=>value==='Defensive Specialist'?'Libero':value==='Utility'?'Outside Hitter':value;
  const PRESETS={beginner:1000,intermediate:1200,advanced:1500};
  const GENDERS=['Unspecified','Woman','Man','Nonbinary'];
  const genderOptions=(selected='Unspecified')=>GENDERS.map(g=>`<option value="${g}" ${g===selected?'selected':''}>${g==='Unspecified'?'Not specified':g}</option>`).join('');
  const positionOptions=(selected='Unspecified',includeAll=false)=>`${includeAll?'<option value="All">All positions</option>':''}${POSITIONS.map(position=>`<option value="${safe(position)}" ${selected===position?'selected':''}>${safe(position)}</option>`).join('')}`;

  const courtSizeFor=(event,court)=>court===1?Number(event.team_size):Number(event.court2_team_size||event.team_size);
  const courtSizeLabel=(event)=>`Court 1: ${courtSizeFor(event,1)}v${courtSizeFor(event,1)} · Court 2: ${courtSizeFor(event,2)}v${courtSizeFor(event,2)}`;
  const courtCountFor=(event,court)=>Number(court===1?event?.court_1_team_count:event?.court_2_team_count)||3;
  const totalTeamsFor=event=>courtCountFor(event,1)+courtCountFor(event,2);
  const capacityFor=event=>courtCountFor(event,1)*courtSizeFor(event,1)+courtCountFor(event,2)*courtSizeFor(event,2);
  const totalMatchesFor=event=>[1,2].reduce((sum,c)=>sum+(courtCountFor(event,c)===2?2:3),0);
  const minimumPlayersFor=event=>event?.five_rotation_enabled===true?24:totalTeamsFor(event);
  const fiveRotation=()=>pub?.five_rotation?.active===true;
  const rotationWaveMatches=()=>fiveRotation()?(pub.matches||[]).filter(m=>Number(m.order)===Number(pub.five_rotation.wave)):[];
  const isRotationWaveComplete=()=>fiveRotation()&&rotationWaveMatches().length===2&&rotationWaveMatches().every(m=>Boolean(m.winner_team_id));
  const rotationIsConfigured=e=>e?.five_rotation_enabled===true;
  const MAX_DAILY_CHECKINS=96;
  const overflowEnabled=()=>adminGranted&&pub?.event?.overflow_enabled===true;
  const canCheckInMore=()=>Boolean(pub?.event?.status==='open' &&
    (pub.roster||[]).length<(overflowEnabled()?MAX_DAILY_CHECKINS:pub.event.capacity));
  // Shuffle every time a new team preview is generated: no fixed overflow waitlist.
  function drawRoundPlayers(roster,capacity,allowOverflow){
    const people=[...(roster||[])];
    if(!allowOverflow||people.length<=capacity)return {selected:people.slice(0,capacity),overflow:[]};
    for(let i=people.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[people[i],people[j]]=[people[j],people[i]];}
    return {selected:people.slice(0,capacity),overflow:people.slice(capacity)};
  }
  function publishedOverflowNames(){
    if(pub?.event?.status!=='locked'||!pub?.teams?.length)return [];
    // Public state already exposes names-only attendance; never reveal MMR/profile data.
    const names=Array.isArray(pub.checked_in_names)&&pub.checked_in_names.length?pub.checked_in_names:(pub.roster||[]).map(p=>p.name);
    const playing=new Set(pub.teams.flatMap(team=>(team.players||[]).filter(p=>!p.is_placeholder).map(p=>String(p.name).trim().toLocaleLowerCase())));
    return names.filter(name=>!playing.has(String(name).trim().toLocaleLowerCase())).sort((a,b)=>String(a).localeCompare(String(b)));
  }
  function renderPublishedOverflow(){
    const names=publishedOverflowNames();
    return names.length?`<section class="overflow-group overflow-group-published" aria-label="Overflow players not on courts this round"><h3>⏳ Overflow · ${names.length} waiting this round</h3><p>These checked-in players are not assigned to a court this round. A fresh random draw will be made when the next teams are created.</p><div class="overflow-names">${names.map(name=>`<span>${safe(name)}</span>`).join('')}</div></section>`:'';
  }
  // Only completed published matches are eligible for round advancement.
  function isRoundComplete(){
    const e=pub?.event;
    return !!e&&!fiveRotation()&&e.status==='locked'&&Array.isArray(pub.matches)&&pub.matches.length===totalMatchesFor(e)&&pub.matches.every(m=>Boolean(m.winner_team_id));
  }

  const formatCourtCounts=event=>`Court 1: ${courtCountFor(event,1)} teams · Court 2: ${courtCountFor(event,2)} teams`;
  const priorityRoster=()=>[...(pub?.roster||[])].sort((a,b)=>(a.rounds_played||0)-(b.rounds_played||0)||String(a.checked_at).localeCompare(String(b.checked_at)));

  // Brand style is site-wide, chosen by an approved admin. Light/dark remains device-local.
  let siteBrand='rallyrank', brandError=false, demoBrand=null;
  function applyBrand(style){
    const chosen=style==='cos'?'cos':'rallyrank';
    document.documentElement.dataset.brand=chosen;
    const meta=document.querySelector('meta[name=theme-color]');
    if(meta)meta.content=chosen==='cos'?'#072b44':(document.documentElement.dataset.theme==='dark'?'#0b1323':'#071d49');
  }
  async function loadSiteBrand(){
    if(demo){applyBrand(demoBrand||siteBrand);return;}
    if(!db){applyBrand(siteBrand);return;}
    try{
      const {data,error}=await db.rpc('vmm_get_site_theme');
      if(error)throw error;
      siteBrand=data==='cos'?'cos':'rallyrank';brandError=false;applyBrand(siteBrand);
    }catch(e){brandError=true;applyBrand(siteBrand);}
  }
  function applyTheme(theme){
    const dark=theme==='dark';
    if(document.documentElement?.dataset)document.documentElement.dataset.theme=dark?'dark':'light';
    const toggle=$('#theme-toggle');
    if(toggle){toggle.setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode');toggle.setAttribute('aria-pressed',String(dark));toggle.querySelector('.theme-symbol').textContent=dark?'☀':'☾';toggle.querySelector('.theme-label').textContent=dark?'Light':'Dark';}
    const meta=document.querySelector('meta[name=theme-color]');if(meta)meta.content=document.documentElement.dataset.brand==='cos'?'#072b44':(dark?'#0b1323':'#071d49');
  }
  $('#theme-toggle')?.addEventListener('click',()=>{
    const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
    try{localStorage.setItem('rallyrank-theme',next);}catch(e){}
    applyTheme(next);
  });
  if(document.documentElement?.dataset)applyTheme(document.documentElement.dataset.theme);
  let tab='courts',pub=null,admin=null,user=null,adminGranted=false,loading=false,mutating=false;
  let lastError='',searchText='',lastFlashTimer=null,leaderboardPosition='All',leaderboardTier='All';
  // Screen-share protection: session-local only, always starts hidden on each page load.
  let showMmr=false;
  // Session settings are a persistent, admin-only modal (not an expanding page section).
  const expandedRankingTiers=new Set();
  const PLACEMENT_GAMES=12,CHALLENGER_GAMES=18,PLACEMENT_MULTIPLIER=2;
  const matchesPlayed=p=>Number(p?.wins||0)+Number(p?.losses||0);
  const placementLeft=p=>Math.max(0,PLACEMENT_GAMES-matchesPlayed(p));
  function placementStatus(p){const played=matchesPlayed(p),remaining=placementLeft(p);return remaining?`Placement ${played}/${PLACEMENT_GAMES} · ${remaining} ${remaining===1?'match':'matches'} remaining`:`Placement complete · ${played} played`;}
  function challengerStatus(p){const played=matchesPlayed(p),remaining=Math.max(0,CHALLENGER_GAMES-played);return remaining?`${remaining} ${remaining===1?'match':'matches'} until Challenger eligibility`:`Challenger eligible (${played} matches)`;}
  let attendanceSearch='',attendanceDropdownOpen=false,attendanceActive=0;
  // Allows a new profile to be created from Check-in and then returns the admin there.
  let returnToCheckinAfterPlayerAdd=false;
  let returnToBulkAfterPlayerAdd=false;
  // Import review never sends uploaded registration names to Supabase. Only
  // the explicitly selected, existing player IDs are used for check-in.
  let bulkRegistrationText='',bulkRegistrationRows=[],bulkIgnoredDuplicates=0,bulkProcessing=false;
  // Sorting may take several seconds on older tablets. Make the progress
  // message visible before the CPU-heavy matcher starts.
  let generatingTeams=false;
  let publicAttendanceSearch='';
  const APP_VERSION='1.58';
  if(document.body?.dataset)document.body.dataset.rallyrankVersion=APP_VERSION;
  let showAllProfiles=false;
  // Admin-only, unsaved draft. Never transmits profiles or scores until Publish.
  let pendingTeams=null, pendingOverflow=[], pendingTeamsKey=null, draftSelection=null, draftStale=false;
  // Uncommitted manual transfers for the NEXT five-team rotation only.
  let rotationManualPlan=[], rotationManualKey=null;
  // Hidden, admin-only convenience feature. Five taps on the Team Preview title
  // within four seconds toggles the local, pre-publish roster swap editor.
  // This is a UI easter egg, NOT an authorization boundary: RPCs still check admins.
  let manualSwapUnlocked=false, secretTapCount=0, secretTapStart=0;
  function lockManualSwaps(){manualSwapUnlocked=false;secretTapCount=0;secretTapStart=0;draftSelection=null;}
  function handleSecretPreviewTap(){
    if(!adminGranted||!currentDraft())return;
    const now=Date.now();
    if(now-secretTapStart>4000){secretTapStart=now;secretTapCount=0;}
    secretTapCount+=1;
    if(secretTapCount<5)return;
    secretTapCount=0;secretTapStart=0;
    manualSwapUnlocked=!manualSwapUnlocked;
    draftSelection=null;
    updateDraftView();
    flash(manualSwapUnlocked?'Secret roster editor unlocked. Select two players to swap before publishing.':'Roster editor locked.');
  }
  function discardDraft(){pendingTeams=null;pendingOverflow=[];pendingTeamsKey=null;draftSelection=null;}
  function draftFingerprint(){
    if(!pub?.event||!admin?.players)return '';
    const roster=priorityRoster();
    const byId=new Map(admin.players.map(p=>[p.id,p]));
    return JSON.stringify({session:pub.event.id,round:pub.event.round_number,status:pub.event.status,
      size:pub.event.team_size,size2:courtSizeFor(pub.event,2),counts:[courtCountFor(pub.event,1),courtCountFor(pub.event,2)],mode:pub.event.court_mode,gender:admin.gender_balance===true,
      positions:admin.position_balance===true,ignoreMmr:admin.ignore_mmr===true,overflow:pub.event.overflow_enabled===true,fiveRotation:rotationIsConfigured(pub.event),history:admin.previous_teams||[],roleHistory:admin.session_role_history||{},
      selected:roster.map(r=>{const p=byId.get(r.id);return [r.id,r.checked_at,r.rounds_played,p?.name,p?.mmr,p?.position,p?.secondary_position,p?.gender];})});
  }
  function currentDraft(){
    if(!pendingTeams)return null;
    if(!adminGranted||pub?.event?.status!=='open'||pendingTeamsKey!==draftFingerprint()){
      discardDraft();draftStale=true;return null;
    }
    return pendingTeams;
  }
  function reassignDraftRoles(){
    if(!pendingTeams)return;
    pendingTeams=pendingTeams.map(team=>admin?.position_balance===true
      ?window.RallyMath.assignTeamPositions(team,admin?.session_role_history||{})
      :team.map(({assigned_position,...p})=>({...p})));
  }
  function updateDraftView(){
    const panel=document.querySelector('#team-draft-container');
    if(panel)panel.innerHTML=renderTeamDraft();
  }
  function draftMemberLabel(p){return p.is_placeholder?'Sub needed':p.name;}
  // V1.56: ALWAYS put the assigned court role before profile preferences.
  // Private Team Preview shows the assigned role for review; primary/secondary
  // are shown underneath only when the session visibility option is ON.
  function draftMemberInfo(member){
    if(member.is_placeholder)return admin?.position_balance===true&&member.assigned_position
      ?`<span class="draft-role-first">Needed: ${safe(assignedRoleLabel(member.assigned_position))}</span><span class="draft-role-note">Unrated substitute slot</span>`
      :'<span class="draft-role-note">Unrated substitute slot</span>';
    const parts=[];
    if(admin?.position_balance===true&&member.assigned_position)
      parts.push(`<span class="draft-role-first">🏐 Assigned: ${safe(assignedRoleLabel(member.assigned_position))}</span>`);
    if(admin?.position_balance===true&&pub?.event?.show_player_positions===true){
      const primary=member.position||member.primary_position||'Unspecified';
      const secondary=member.secondary_position||'Unspecified';
      parts.push(`<span class="draft-role-preferences">Primary: ${safe(primary)} · Secondary: ${safe(secondary)}</span>`);
    }
    if(showMmr)parts.push(`<span class="draft-role-mmr">${Number(member.mmr)} MMR</span>`);
    return parts.join('');
  }
  // These warnings are admin-only; player profile preferences never leak to the kiosk.
  function positionWarnings(team,published=false){
    if(!adminGranted||admin?.position_balance!==true||!Array.isArray(team)||team.length!==6)return [];
    if(!published)return window.RallyMath.teamRoleWarnings(team);
    const byId=new Map((admin?.players||[]).map(p=>[p.id,p]));
    return window.RallyMath.teamRoleWarnings(team.map(p=>p.is_placeholder?p:{...byId.get(p.id),...p}));
  }
  function positionWarningIcons(team,published=false){
    const warnings=positionWarnings(team,published);
    if(!warnings.length)return '';
    // Icons only: 🎯 = no dedicated primary Setter; 🧱 = no dedicated
    // primary Middle Blocker. Accessible labels and hover titles explain them.
    return `<span class="role-gap-icons" aria-label="Admin-only specialist warnings">${warnings.map(role=>{
      const setter=role==='Setter';
      const label=setter?'No dedicated Setter (primary)':'No dedicated Middle Blocker (primary)';
      return `<span class="role-gap-icon ${setter?'role-gap-setter':'role-gap-middle'}" role="img" title="${label}" aria-label="${label}">${setter?'🎯':'🧱'}</span>`;
    }).join('')}</span>`;
  }
  const sortedTeamMembers=(team)=>window.RallyTeamDisplay.sort(team,pub?.event?.position_balance===true);
  function assignedRoleLabel(position){return window.RallyTeamDisplay.label(position);}
  // This controls every position detail on published Live Courts (and kiosk).
  // Team Preview remains private and always shows assigned roles for review.
  function showPublishedPositions(){return pub?.event?.position_balance===true&&pub?.event?.show_player_positions===true;}
  // Approved admins only: colors show whether the *assigned* role is a
  // primary preference (yellow), secondary preference (blue), or a fill (red).
  // No labels/tags are appended to player names. The original preference
  // calculation remains unchanged, including return-after-filling history.
  function roleHighlight(member,published=false){
    if(!adminGranted||admin?.position_balance!==true||member.is_placeholder||!member.assigned_position)return null;
    const profile=published?(admin?.players||[]).find(p=>p.id===member.id):member;
    if(!profile)return null;
    const match=window.RallyTeamDisplay.preference(member,profile,admin?.session_role_history||{});
    return {kind:match?.kind||'autofilled',returned:match?.returned===true};
  }
  function preferenceClass(member,published=false){
    const info=roleHighlight(member,published);
    return info?` is-preferred-${info.kind}${info.returned?' is-preferred-return':''}`:'';
  }
  function preferenceTitle(member,published=false){
    const info=roleHighlight(member,published);
    if(!info||pub?.event?.show_player_positions!==true)return '';
    const label=info.kind==='primary'?'Primary position':info.kind==='secondary'?'Secondary position':'Autofilled position';
    const returning=info.returned?' · Returning to a preferred position after filling previously':'';
    return ` title="${safe(label+returning)}"`;
  }
  function preferredRoleProgress(groups){
    if(admin?.position_balance!==true)return '';
    const history=admin.session_role_history||{};
    const targets=new Set(['Setter','Outside Hitter','Opposite','Middle Blocker','Libero']);
    // A primary Flex player has the freedom to play any on-court role. Count
    // that as a genuine primary-role opportunity, including across rounds.
    const primary=p=>p.position||p.primary_position;
    const eligible=p=>targets.has(primary(p))||primary(p)==='Flex';
    const filled=(p,role)=>targets.has(role)&&(role===primary(p)||primary(p)==='Flex');
    const real=groups.flat().filter(p=>!p.is_placeholder&&eligible(p));
    const awaiting=real.filter(p=>!(history[p.id]||[]).some(role=>filled(p,role)));
    const remaining=awaiting.filter(p=>!filled(p,p.assigned_position));
    // Of people who still need a primary-role opportunity today, what share
    // would get their PRIMARY role in this proposed round? Never divide by zero.
    const covered=awaiting.length-remaining.length;
    const percent=awaiting.length?Math.round(100*covered/awaiting.length):100;
    const context=awaiting.length
      ?`${covered} of ${awaiting.length} awaiting players would play their primary role this round`
      :'No one in this preview is still waiting for their primary role';
    return `<span class="draft-primary-coverage" title="${safe(context)}">Primary-role opportunity: <strong>${percent}%</strong> <small>· ${safe(context)}</small></span>`;
  }
  function renderTeamDraft(){
    const groups=currentDraft();
    if(!groups)return draftStale?'<div class="draft-stale" role="alert">Attendance or team settings changed. Generate a fresh preview before publishing.</div>':'';
    const averages=groups.map(window.RallyMath.teamAverage);
    const sel=draftSelection&&groups[draftSelection.team]?.[draftSelection.slot];
    return `<section class="team-draft" aria-label="Unpublished team preview">
      <div class="team-draft-head"><div><span class="draft-label">ADMIN ONLY · NOT PUBLISHED</span><h3><button type="button" class="draft-secret-trigger" data-action="draft-secret-tap" aria-label="Team Preview">Team Preview</button></h3>${manualSwapUnlocked?'<p class="draft-unlocked-note">🔓 Manual roster editing unlocked. Tap <strong>Select</strong>, then <strong>Swap here</strong> on another player or substitute slot. Tap the Team Preview title five more times to hide editing.</p>':`<p>Review the ${groups.length} suggested teams and their assignments, then publish or generate another set.${rotationIsConfigured(pub?.event)?' Team 5 starts on the bench; substitute gaps are prioritized there. As teams rotate, resting players permanently move to fill the entering team.':''}</p>`}</div><div class="draft-head-actions"><button type="button" class="btn btn-small btn-secondary draft-mmr-toggle" data-action="toggle-mmr" aria-pressed="${showMmr}" aria-label="${showMmr?'Hide MMR in team preview':'Show MMR in team preview'}">${showMmr?'🙈 Hide MMR':'👁 Show MMR'}</button><span class="draft-changes">Nothing goes live until you publish.</span></div></div>
      ${admin?.position_balance===true?'<div class="draft-role-legend" aria-label="Position assignment color key"><span><i class="role-key-primary"></i>Primary</span><span><i class="role-key-secondary"></i>Secondary</span><span><i class="role-key-autofilled"></i>Autofilled</span></div>':''}
      ${pendingOverflow.length?`<section class="overflow-group overflow-group-preview" aria-label="Overflow players for the proposed round"><h4>⏳ Overflow · ${pendingOverflow.length} waiting this round</h4><p>Drawn randomly for this preview. Tap Generate different teams to make a new draw; everyone stays checked in.</p><div class="overflow-names">${pendingOverflow.map(p=>`<span>${safe(p.name)}</span>`).join('')}</div></section>`:''}
      <div class="draft-summary"><strong>${!showMmr?'🔒 MMR hidden':`${admin?.ignore_mmr===true?'MMR ignored for sorting · ':''}Average MMR spread: ${safe(window.RallyMath.spread(groups))}`}</strong><span>${groups.flat().filter(p=>p.is_placeholder).length} unrated sub slots</span>${admin.gender_balance===true?`<span>Women per team: ${groups.map(g=>g.filter(p=>!p.is_placeholder&&p.gender==='Woman').length).join(' / ')}</span>`:''}${preferredRoleProgress(groups)}</div>
      ${sel?`<div class="draft-selected" role="status">Selected: <strong>${safe(draftMemberLabel(sel))}</strong> · Court ${draftSelection.team<courtCountFor(pub.event,1)?1:2}, ${safe(draftTeamName(draftSelection.team))}. Pick another roster slot to swap. <button type="button" class="btn btn-small btn-secondary" data-action="draft-cancel-selection">Cancel selection</button></div>`:''}
      <div class="draft-courts">${[1,2].map(court=>`<section class="draft-court draft-court-${court}" aria-label="Draft Court ${court}"><h4>${court===1?'🔵':'🔴'} Court ${court} · ${courtSizeFor(pub.event,court)}v${courtSizeFor(pub.event,court)}</h4><div class="draft-teams ${courtCountFor(pub.event,court)===2?'two-team-layout':''}">${groups.slice(court===1?0:courtCountFor(pub.event,1),court===1?courtCountFor(pub.event,1):totalTeamsFor(pub.event)).map((team,index)=>{
        const ti=(court===1?0:courtCountFor(pub.event,1))+index;
        return `<div class="draft-team"><div class="draft-team-heading"><strong>${safe(draftTeamName(ti))}${rotationIsConfigured(pub?.event)&&ti===4?' · ⏳ STARTS ON BENCH':''}</strong>${positionWarningIcons(team)}${!showMmr?'':`<span class="draft-team-average">${Math.round(averages[ti])} avg MMR</span>`}</div>
        <ul class="draft-player-list">${team.map((p,si)=>({p,si})).sort((a,b)=>window.RallyTeamDisplay.rank(a.p.assigned_position)-window.RallyTeamDisplay.rank(b.p.assigned_position)||String(a.p.name).localeCompare(String(b.p.name))).map(({p,si})=>{
          const active=Boolean(draftSelection&&draftSelection.team===ti&&draftSelection.slot===si);
          const details=draftMemberInfo(p);
          return `<li class="draft-player ${active?'draft-player-selected':''}${p.is_placeholder?' draft-sub-needed':''}${preferenceClass(p)}"${preferenceTitle(p)}><div class="draft-player-details"><strong>${safe(draftMemberLabel(p))}</strong>${details?`<small>${details}</small>`:''}</div>${manualSwapUnlocked?`<button type="button" class="btn btn-small ${active?'btn-primary':'btn-secondary'} draft-swap-btn" data-action="draft-swap-slot" data-team="${ti}" data-slot="${si}" aria-pressed="${active}">${active?'Selected':sel?'Swap here':'Select'}</button>`:''}</li>`;
        }).join('')}</ul></div>`;
      }).join('')}</div></section>`).join('')}</div>
      <div class="draft-footer"><div><button type="button" class="btn btn-secondary" data-action="draft-regenerate">↻ Generate different teams</button> <button type="button" class="btn btn-secondary" data-action="draft-discard">Discard preview</button></div><button type="button" class="btn btn-primary" data-action="draft-publish">✓ Publish these teams</button></div>
      <p class="draft-disclaimer">${admin?.position_balance===true?'6v6 house rules: 1 Setter, 2 Outside Hitters, 1 Opposite, 1 Middle (front row only), 1 Libero (back row only). Admin-only warnings: 🎯 missing primary Setter; 🧱 missing primary Middle. If no dedicated Middle is available, an eligible Outside can cover the front-row Middle role. Women are eligible only when Middle is their primary or secondary preference; otherwise that role remains unassigned if nobody eligible is available. Players still waiting for their primary role from completed rounds are prioritized in upcoming rounds.':'Position balancing is OFF: no positions or specialist warning icons are assigned or shown on teams.'} ${admin?.ignore_mmr===true?'MMR not used to create teams.':'MMR balancing is enabled.'}</p>
    </section>`;
  }
  // Keep unsaved scores when a court refreshes, or when an admin checks another page.
  const scoreDrafts=new Map();
  let demoData=null, modeEpoch=0;
  // V1.21 low-usage sync: one lightweight Broadcast per active, visible tab.
  // Broadcasts contain change notifications ONLY. Data is always read from
  // the existing, permission-checked RPC functions after the notification.
  const BACKUP_REFRESH_MS=60000;
  const MIN_BROADCAST_REFRESH_GAP_MS=5000;
  const BRAND_CACHE_MS=10*60000;
  let syncChannel=null, syncConnected=false, syncEverConnected=false;
  let refreshScheduled=null, refreshPending=false, lastRefreshStarted=0, lastRefreshSucceeded=0;
  let brandCheckedAt=0;
  function clearScheduledRefresh(){
    if(refreshScheduled!==null){clearTimeout(refreshScheduled);refreshScheduled=null;}
  }
  function requestChangeRefresh(delay=250){
    if(!db||demo||document.visibilityState!=='visible'||mutating)return;
    if(refreshScheduled!==null)return; // Coalesce bursts of changes into one fetch.
    const since=Date.now()-lastRefreshStarted;
    const wait=Math.max(delay,MIN_BROADCAST_REFRESH_GAP_MS-since,0);
    refreshScheduled=setTimeout(()=>{
      refreshScheduled=null;
      // Never discard partially entered scores, attendance search or profile edits.
      if(document.activeElement?.matches('input,select,textarea,[contenteditable="true"]')){requestChangeRefresh(800);return;}
      refresh(true); // Queue a second pass if another fetch is still in flight.
    },wait);
  }
  function closeSyncChannel(){
    clearScheduledRefresh();
    const old=syncChannel;syncChannel=null;syncConnected=false;
    if(old&&db){try{Promise.resolve(db.removeChannel(old)).catch(()=>{});}catch(e){/* fallback polling remains */}}
  }
  function openSyncChannel(){
    if(!db||demo||document.visibilityState!=='visible'||syncChannel||!navigator.onLine)return;
    try{
      const channel=db.channel('rallyrank:live-updates',{config:{broadcast:{self:false}}});
      syncChannel=channel;
      channel.on('broadcast',{event:'changed'},message=>{
        if(syncChannel!==channel||demo)return;
        if(message?.payload?.kind==='theme')brandCheckedAt=0;
        requestChangeRefresh(350);
      }).subscribe(status=>{
        if(syncChannel!==channel)return;
        if(status==='SUBSCRIBED'){
          const reconnect=syncEverConnected;syncConnected=true;syncEverConnected=true;
          // Missed notifications while offline are covered on reconnect.
          if(reconnect&&Date.now()-lastRefreshSucceeded>MIN_BROADCAST_REFRESH_GAP_MS)requestChangeRefresh(350);
        }else if(['CLOSED','CHANNEL_ERROR','TIMED_OUT'].includes(status)){syncConnected=false;}
      });
    }catch(e){syncChannel=null;syncConnected=false;/* 60-second fallback always works */}
  }
  function announceChange(kind='state'){
    if(demo||!syncConnected||!syncChannel)return;
    // No names, IDs, ratings, attendance or scores are broadcast.
    try{Promise.resolve(syncChannel.send({type:'broadcast',event:'changed',payload:{kind}})).catch(()=>{});}catch(e){}
  }
  const SAMPLE=[['Alex R.',1460],['Sam D.',1190],['Taylor P.',1030],['Jordan C.',1260],['Morgan B.',910],['Casey G.',1080],['Avery K.',1350],['Riley F.',980],['Jamie L.',820],['Drew T.',1240],['Parker M.',1110],['Cameron S.',1020],['Quinn V.',950],['Reese H.',1380],['Hayden W.',1160],['Blake E.',860],['Rowan A.',1300],['Dakota N.',1000],['Skyler J.',1140],['Kendall O.',930],['Finley Z.',1490],['Marley U.',940],['Emerson Q.',1050],['Robin I.',1220],['Nico J.',1100],['Sydney Y.',940],['Alexis N.',1310],['Ari V.',1180],['Mia P.',1010],['Noah B.',975],['Lena V.',1030],['Mateo L.',1005],['Sofia C.',950],['Eli T.',1065],['Nina G.',990],['Leo H.',1125],['Isla M.',1045],['Owen R.',1000],['Zoe A.',970],['Max P.',1230],['Jules K.',1510],['Kai W.',980],['Ivy S.',1030],['Chris U.',940]];
  function seedDemo(){return {event:{id:id(),title:'Open Volleyball',date:localDate(),team_size:6,court2_team_size:6,court_1_team_count:3,court_2_team_count:3,court_mode:'mixed',gender_balance:true,position_balance:false,show_player_positions:false,team_naming_mode:'numbers',ignore_mmr:false,overflow_enabled:false,five_rotation_enabled:false,target_score:25,round_number:1,duration_minutes:180,status:'open'},archives:[],players:SAMPLE.map(([name,mmr],i)=>({id:id(),name,mmr,position:POSITIONS[1+i%6],secondary_position:POSITIONS[1+(i+2)%6],wins:0,losses:0,gender:['Man','Woman','Man','Woman','Man','Nonbinary','Woman','Unspecified'][i%8]})),signups:[],teams:[],matches:[],history:[],redo_scores:[]};}
  function readDemo(){try{const s=localStorage.getItem('rallyrank-demo-v107');if(s){demoData=JSON.parse(s);demoData.archives||=[];demoData.redo_scores||=[];demoData.players.forEach((p,i)=>{p.position=normalizePosition(p.position);p.secondary_position=normalizePosition(p.secondary_position);if(!GENDERS.includes(p.gender))p.gender=['Woman','Man','Man','Woman','Unspecified','Nonbinary'][i%6];});(demoData.teams||[]).forEach(t=>(t.players||[]).forEach(p=>{p.assigned_position=normalizeAssignedPosition(p.assigned_position);}));if(demoData.event){demoData.event.round_number||=1;demoData.event.duration_minutes=180;demoData.event.court_mode||='mixed';demoData.event.gender_balance??=true;demoData.event.position_balance??=false;demoData.event.show_player_positions??=false;demoData.event.target_score??=25;demoData.event.court2_team_size??=demoData.event.team_size;demoData.event.court_1_team_count??=3;demoData.event.court_2_team_count??=3;demoData.event.team_naming_mode=window.RallyTeamNames.mode(demoData.event.team_naming_mode);demoData.event.ignore_mmr??=false;demoData.event.overflow_enabled??=false;demoData.event.five_rotation_enabled??=false;demoData.five_rotation??=null;
        // Demo attendance follows the same Colorado daily session boundary as live.
        // Local practice data can be restarted without touching Supabase.
        if(!isTodayEvent(demoData.event)){
          demoData.event=null;demoData.signups=[];demoData.teams=[];
          demoData.matches=[];demoData.history=[];demoData.redo_scores=[];
          demoData.archives=[];demoData.five_rotation=null;storeDemo();
        }
      }return;}}catch(e){}demoData=seedDemo();demoData.signups=demoData.players.slice(0,36).map((p,i)=>({player_id:p.id,checked_at:new Date(Date.now()+i*1000).toISOString()}));storeDemo();}
  function storeDemo(){try{localStorage.setItem('rallyrank-demo-v107',JSON.stringify(demoData));}catch(e){}}
  function archivePlayedTeamIds(archive){
    if(archive?.ended_early!==true)return null;
    const ids=new Set();
    for(const match of archive.matches||[])if(match.winner_team_id){
      if(match.team_a_id)ids.add(match.team_a_id);
      if(match.team_b_id)ids.add(match.team_b_id);
    }
    return ids;
  }
  function demoState(){const x=demoData;return {event:x.event?{...x.event,player_count:x.signups.length,capacity:capacityFor(x.event),completed_rounds:x.archives.length}:null,
    roster:x.signups.map(s=>{const p=x.players.find(p=>p.id===s.player_id);return {id:p.id,name:p.name,checked_at:s.checked_at,team_id:x.teams.find(t=>t.players.some(y=>y.id===p.id))?.id||null,rounds_played:x.archives.filter(a=>{const played=archivePlayedTeamIds(a);return a.teams.some(t=>(!played||played.has(t.id))&&t.players.some(y=>y.id===p.id));}).length};}),
    // Demo mirrors the safe, names-only attendance field returned by the public RPC.
    checked_in_names:x.signups.map(s=>x.players.find(p=>p.id===s.player_id)?.name).filter(Boolean).sort((a,b)=>a.localeCompare(b)),
    five_rotation:x.five_rotation||null,teams:x.teams.map(team=>({...team,players:team.players.map(member=>{const profile=x.players.find(p=>p.id===member.id);return {...member,...(x.event?.position_balance===true&&x.event?.show_player_positions===true&&!member.is_placeholder&&profile?{primary_position:profile.position||'Unspecified',secondary_position:profile.secondary_position||'Unspecified'}:{})};})})),matches:x.matches.map(({mmr_changes,...match})=>match),redo_scores:(x.redo_scores||[]).map(({previous_player_states,...record})=>record),scoreActionsAvailable:true};}
  // V1.55: Existing 5-team sessions created with older defaults have no
  // assigned positions to display. Rebuild missing roles from each real player
  // profile; never mistake a placeholder for a permanent registered player.
  function restoreDemoFivePositions(){
    for(const team of demoData.teams||[]){
      if(!(team.players||[]).some(p=>!p.assigned_position))continue;
      const profiles=team.players.map(member=>{
        const profile=member.is_placeholder?null:demoData.players.find(p=>p.id===member.id);
        return {...(profile||{}),...member};
      });
      const reassigned=window.RallyMath.assignTeamPositions(profiles);
      team.players=team.players.map((member,index)=>({...member,
        assigned_position:member.assigned_position||reassigned[index].assigned_position||null
      }));
    }
  }
  function demoLeaderboard(){return [...demoData.players].sort((a,b)=>b.mmr-a.mmr||b.wins-a.wins||a.name.localeCompare(b.name)).map(p=>({id:p.id,name:p.name,position:p.position||'Unspecified',wins:p.wins,losses:p.losses,mmr:p.mmr}));}
  function average(team){const registered=team.players.filter(p=>!p.is_placeholder).map(p=>demoData.players.find(x=>x.id===p.id));if(!registered.length)throw Error('Each team needs a registered player.');return registered.reduce((n,p)=>n+p.mmr,0)/registered.length;}
  function demoAction(fn){fn();storeDemo();return Promise.resolve(null);}
  const api={
    async getCourtCounts(data){
      if(!data?.event||demo)return data;
      const {data:counts,error}=await db.rpc('vmm_get_court_team_counts',{p_event_id:data.event.id});
      if(error)throw Error(`RallyRank V1.35 database migration required: ${error.message}`);
      if(!counts||counts.event_id!==data.event.id)throw Error('The court-format settings could not be verified. Refresh.');
      if(!['numbers','funny'].includes(counts.team_naming_mode))throw Error('RallyRank V1.37 database migration required for team names.');
      const event={...data.event,court_1_team_count:counts.court_1_team_count,court_2_team_count:counts.court_2_team_count,team_naming_mode:counts.team_naming_mode,position_balance:counts.position_balance===true,show_player_positions:counts.show_player_positions===true,five_rotation_enabled:counts.five_rotation_enabled===true};
      let rotation=null;
      if(event.five_rotation_enabled){
        const {data:rotationState,error:rotationError}=await db.rpc('vmm_get_five_rotation_state',{p_event_id:event.id});
        if(rotationError)throw Error(`RallyRank V1.52 SQL migration required: ${rotationError.message}`);
        rotation=rotationState?.active?rotationState:null;
      }
      return {...data,event:{...event,capacity:capacityFor(event)},five_rotation:rotation};
    },
    async getPublic(){
      if(demo)return demoState();
      if(!db)return {event:null,roster:[],checked_in_names:[],teams:[],matches:[],redo_scores:[],scoreActionsAvailable:false};
      const {data,error}=await db.rpc('vmm_get_state');if(error)throw error;
      const state=await api.getCourtCounts(data);
      if(state?.event&&!isTodayEvent(state.event))return {...state,event:null,roster:[],checked_in_names:[],teams:[],matches:[],redo_scores:[],scoreActionsAvailable:false};
      if(state?.event?.status!=='locked')return {...state,redo_scores:[],scoreActionsAvailable:false};
      // Public response contains only court/match IDs and previously entered scores.
      // Never request private ratings, player states or admin data on a kiosk.
      const {data:redo,error:redoError}=await db.rpc('vmm_get_public_court_redo_state');
      if(redoError)return {...state,redo_scores:[],scoreActionsAvailable:false};
      return {...state,redo_scores:Array.isArray(redo)?redo:[],scoreActionsAvailable:true};
    },
    async getAdmin(){if(demo)return {...demoState(),players:demoData.players,match_changes:demoData.matches.flatMap(m=>(m.mmr_changes||[]).map(c=>({...c,match_id:m.id}))),previous_teams:demoData.archives.flatMap(a=>{const played=archivePlayedTeamIds(a);return a.teams.filter(t=>!played||played.has(t.id)).map(t=>t.players.map(p=>p.id));}),session_role_history:demoData.archives.reduce((history,round)=>{for(const team of (round.teams||[]).filter(t=>!archivePlayedTeamIds(round)||archivePlayedTeamIds(round).has(t.id)))for(const p of team.players||[]){if(p.is_placeholder||!p.assigned_position)continue;(history[p.id]||=[]).push(p.assigned_position);}return history;},{}),redo_scores:demoData.redo_scores||[],gender_balance:demoData.event?.gender_balance===true,position_balance:demoData.event?.position_balance===true,show_player_positions:demoData.event?.show_player_positions===true,ignore_mmr:demoData.event?.ignore_mmr===true,overflow_enabled:demoData.event?.overflow_enabled===true};
      const {data,error}=await db.rpc('vmm_get_admin_state');if(error)throw error;
      const state=await api.getCourtCounts(data);
      const [{data:changes,error:changesError},{data:redo,error:redoError},{data:preferences,error:preferencesError},{data:roleHistory,error:roleHistoryError}]=await Promise.all([
        db.rpc('vmm_get_admin_match_changes'),
        db.rpc('vmm_get_court_redo_state'),
        db.rpc('vmm_get_sort_preferences',{p_event_id:state?.event?.id||null}),
        db.rpc('vmm_get_session_role_history',{p_event_id:state?.event?.id||null})
      ]);
      if(changesError)throw changesError;
      if(redoError)throw redoError;
      if(preferencesError)throw Error(`V1.40 Supabase migration required: ${preferencesError.message}`);
      if(roleHistoryError)throw Error(`V1.42 Supabase migration required: ${roleHistoryError.message}`);
      const current=isTodayEvent(state?.event);
      return {...state,...(current?{event:{...state.event,overflow_enabled:preferences?.overflow_enabled===true}}:{event:null,roster:[],teams:[],matches:[],previous_teams:[]}),ignore_mmr:preferences?.ignore_mmr===true,session_role_history:current?(roleHistory||{}):{},match_changes:changes||[],redo_scores:redo||[],scoreActionsAvailable:true};},
    async addPlayer(name,tier,position,checkIn,gender='Unspecified',secondaryPosition='Unspecified',customMmr=null){
      // A new profile is always allowed, but an automatic check-in must never
      // silently overflow today's published team capacity.
      if(checkIn&&pub?.event?.status==='open'&&!canCheckInMore())
        throw Error('All team spots are filled. Create the profile without checking them in, or remove an absent player first.');
      if(tier==='custom'&&(!Number.isInteger(customMmr)||customMmr<500||customMmr>2500))throw Error('Custom MMR must be a whole number between 500 and 2500.');
      if(demo)return demoAction(()=>{
      const clean=name.trim().replace(/\s+/g,' ');
      if(clean.length<2||clean.length>45||!/[a-z0-9]/i.test(clean))throw Error('Enter a valid name between 2 and 45 characters.');
      if(!(Object.hasOwn(PRESETS,tier)||tier==='custom')||!POSITIONS.includes(position)||!POSITIONS.includes(secondaryPosition)||!GENDERS.includes(gender))throw Error('Choose valid primary/secondary positions and gender.');
      if(demoData.players.some(p=>p.name.toLocaleLowerCase()===clean.toLocaleLowerCase()))throw Error('Player already exists. Use their profile below.');
      if(checkIn&&demoData.event?.status!=='open')throw Error('Open a session before checking players in.');
      if(checkIn&&demoData.signups.length>=(demoData.event?.overflow_enabled===true?MAX_DAILY_CHECKINS:capacityFor(demoData.event)))throw Error('Daily check-in limit reached.');
      const p={id:id(),name:clean,mmr:tier==='custom'?customMmr:PRESETS[tier],position,secondary_position:secondaryPosition,gender,wins:0,losses:0};demoData.players.push(p);
      if(checkIn)demoData.signups.push({player_id:p.id,checked_at:new Date().toISOString()});
    });
      const rpc=tier==='custom'?'vmm_admin_add_player_custom':'vmm_admin_add_player';
      const args={p_name:name,p_position:position,p_check_in:checkIn,p_gender:gender,p_secondary_position:secondaryPosition};
      if(tier==='custom')args.p_mmr=customMmr;else args.p_tier=tier;
      if(checkIn&&overflowEnabled()){
        const {error}=await db.rpc('vmm_overflow_add_player',{
          p_name:name,p_tier:tier==='custom'?'intermediate':tier,p_position:position,
          p_gender:gender,p_secondary_position:secondaryPosition,p_mmr:tier==='custom'?customMmr:null
        });if(error)throw error;return;
      }
      const {error}=await db.rpc(rpc,args);if(error)throw error;},
    async checkIn(pid){
      if(pub?.event?.status==='open'&&!canCheckInMore())throw Error('Attendance is full. Enable Overflow Players under Match Options or remove an absent player.');
      if(demo)return demoAction(()=>{
      if(demoData.event?.status!=='open')throw Error('Signups are not open.');
      if(!demoData.players.some(p=>p.id===pid))throw Error('Player not found.');
      if(demoData.signups.some(s=>s.player_id===pid))throw Error('Player already checked in.');
      if(demoData.signups.length>=(demoData.event?.overflow_enabled===true?MAX_DAILY_CHECKINS:capacityFor(demoData.event)))throw Error('Daily check-in limit reached.');
      demoData.signups.push({player_id:pid,checked_at:new Date().toISOString()});
    });const {error}=await db.rpc(overflowEnabled()?'vmm_overflow_check_in_player':'vmm_admin_check_in_player',{p_player_id:pid});if(error)throw error;},
    // Names are separate from other profile settings: never rewrite an ID, rating or match.
    async renamePlayer(pid,newName){
      const clean=String(newName??'').trim().replace(/\s+/g,' ');
      if(clean.length<2||clean.length>45||!/[a-z0-9]/i.test(clean))
        throw Error('Player name must be 2–45 characters and contain a letter or number.');
      if(demo)return demoAction(()=>{
        const p=demoData.players.find(p=>p.id===pid);
        if(!p)throw Error('Player not found.');
        if(demoData.players.some(other=>other.id!==pid&&other.name.toLocaleLowerCase()===clean.toLocaleLowerCase()))
          throw Error('That player name is already in use.');
        p.name=clean;
        for(const team of demoData.teams||[])for(const member of team.players||[])if(member.id===pid)member.name=clean;
        for(const archived of demoData.archives||[])for(const team of archived.teams||[])
          for(const member of team.players||[])if(member.id===pid)member.name=clean;
      });
      const {error}=await db.rpc('vmm_admin_rename_player',{p_player_id:pid,p_new_name:clean});
      if(error)throw error;
    },
    async updatePlayer(pid,mmr,position,gender='Unspecified',secondaryPosition='Unspecified'){if(demo)return demoAction(()=>{
      const p=demoData.players.find(p=>p.id===pid);if(!p)throw Error('Player not found.');
      if(!POSITIONS.includes(position)||!POSITIONS.includes(secondaryPosition)||!GENDERS.includes(gender)||!Number.isInteger(mmr)||mmr<500||mmr>2500)throw Error('Invalid rating or preferred position.');
      if(p.mmr!==mmr&&demoData.event?.status==='locked'&&demoData.teams.some(t=>t.players.some(tp=>tp.id===pid)))throw Error('Cannot modify MMR during an active round. Position changes are allowed.');
      p.mmr=mmr;p.position=position;p.secondary_position=secondaryPosition;p.gender=gender;
    });const {error}=await db.rpc('vmm_update_player',{p_player_id:pid,p_mmr:mmr,p_position:position,p_gender:gender,p_secondary_position:secondaryPosition});if(error)throw error;},
    async deletePlayer(pid){if(demo)return demoAction(()=>{
      const p=demoData.players.find(p=>p.id===pid);
      if(!p)throw Error('Player not found.');
      if(matchesPlayed(p)>0)throw Error('This player has match history and cannot be deleted. Historical results must remain accurate.');
      if(demoData.event?.status==='locked'&&demoData.teams.some(t=>t.players.some(tp=>!tp.is_placeholder&&tp.id===pid)))throw Error('This player is assigned to an active round. Finish or reset the round first.');
      demoData.signups=demoData.signups.filter(s=>s.player_id!==pid);
      demoData.players=demoData.players.filter(player=>player.id!==pid);
    });
      const {error}=await db.rpc('vmm_admin_delete_player',{p_player_id:pid});if(error)throw error;
    },
    async createEvent(title,date,size,size2=size,count1=3,count2=3,namingMode='numbers',ignoreMmr=false,fiveEnabled=false){if(date!==localDate())throw Error('Daily sessions must use today’s Colorado date.');if(!['numbers','funny'].includes(namingMode))throw Error('Choose a valid team naming style.');if(![count1,count2].every(n=>[2,3].includes(n)))throw Error('Choose 2 or 3 teams per court.');if(fiveEnabled&&(size!==6||size2!==6||count1!==2||count2!==3))throw Error('Five-team rotation requires Blue 2 teams, Red 3 teams, both 6v6.');if(demo)return demoAction(()=>{if(demoData.event&&isTodayEvent(demoData.event))return;demoData.event={id:id(),title,date,team_size:size,court2_team_size:size2,court_1_team_count:count1,court_2_team_count:count2,team_naming_mode:namingMode,ignore_mmr:ignoreMmr,overflow_enabled:false,five_rotation_enabled:fiveEnabled,court_mode:'mixed',gender_balance:true,position_balance:Boolean(fiveEnabled),show_player_positions:Boolean(fiveEnabled),target_score:25,round_number:1,duration_minutes:180,status:'open'};demoData.signups=[];demoData.teams=[];demoData.matches=[];demoData.history=[];demoData.redo_scores=[];demoData.archives=[];demoData.five_rotation=null;});const args={p_title:title,p_court1_size:size,p_court2_size:size2,p_court1_teams:count1,p_court2_teams:count2,p_team_naming_mode:namingMode,p_ignore_mmr:Boolean(ignoreMmr)};
      const {error}=await db.rpc(fiveEnabled?'vmm_start_daily_event_five':'vmm_start_daily_event',fiveEnabled?{...args,p_five_rotation:true}:args);if(error)throw error;},
    async setFiveRotation(eventId,enabled){
      if(typeof enabled!=='boolean')throw Error('Select On or Off for the five-team rotation.');
      if(demo)return demoAction(()=>{
        const e=demoData.event;
        if(e?.id!==eventId||e.status!=='open')throw Error('Change rotation only before publishing teams.');
        if(enabled&&(courtCountFor(e,1)!==2||courtCountFor(e,2)!==3||courtSizeFor(e,1)!==6||courtSizeFor(e,2)!==6))
          throw Error('Five-team rotation needs Blue 2 teams, Red 3 teams, both 6v6.');
        e.five_rotation_enabled=enabled;
        // Five-team setup is position-aware by default; admins may switch it off before publishing.
        if(enabled){e.position_balance=true;e.show_player_positions=true;}
      });
      const {error}=await db.rpc('vmm_set_five_rotation',{p_event_id:eventId,p_enabled:enabled});
      if(error)throw error;
    },
    async enableFiveRotationPositions(eventId){
      if(demo)return demoAction(()=>{
        const e=demoData.event;
        if(!e||e.id!==eventId||!e.five_rotation_enabled||e.status!=='locked'||!demoData.five_rotation?.active)
          throw Error('An active five-team rotation is required.');
        e.position_balance=true;e.show_player_positions=true;
        restoreDemoFivePositions();
      });
      const {error}=await db.rpc('vmm_v155_enable_rotation_positions',{p_event_id:eventId});
      if(error)throw error;
    },
    async setOverflowMode(eventId,enabled){
      if(typeof enabled!=='boolean')throw Error('Choose On or Off for overflow players.');
      if(demo)return demoAction(()=>{
        const e=demoData.event;
        if(e?.id!==eventId||e.status!=='open')throw Error('Change overflow settings between rounds.');
        if(!enabled&&demoData.signups.length>capacityFor(e))throw Error('Remove extra check-ins before turning overflow off.');
        e.overflow_enabled=enabled;
      });
      const {error}=await db.rpc('vmm_admin_set_overflow_mode',{p_event_id:eventId,p_enabled:enabled});if(error)throw error;
    },
    async setIgnoreMmr(eventId,enabled){
      if(typeof enabled!=='boolean')throw Error('Invalid MMR sorting setting.');
      if(enabled&&pub?.event?.court_mode==='split')throw Error('Choose Balanced Mixed Courts before ignoring MMR.');
      if(demo)return demoAction(()=>{if(demoData.event?.id!==eventId||demoData.event.status!=='open')throw Error('Change MMR sorting before publishing.');demoData.event.ignore_mmr=enabled;});
      const {error}=await db.rpc('vmm_admin_set_ignore_mmr',{p_event_id:eventId,p_ignore_mmr:enabled});if(error)throw error;
    },
    async setTeamNamingMode(eventId,namingMode){
      if(!['numbers','funny'].includes(namingMode))throw Error('Invalid team naming style.');
      if(demo)return demoAction(()=>{
        if(demoData.event?.id!==eventId||!['open','locked'].includes(demoData.event.status))throw Error('No active session.');
        demoData.event.team_naming_mode=namingMode;
      });
      const {error}=await db.rpc('vmm_admin_set_team_naming_mode',{p_event_id:eventId,p_mode:namingMode});
      if(error)throw error;
    },
    async setCourtSizes(eventId,size1,size2){
      if(![size1,size2].every(n=>Number.isInteger(n)&&n>=2&&n<=6))throw Error('Select 2–6 players per team on each court.');
      if(demo)return demoAction(()=>{
        if(demoData.event?.id!==eventId||demoData.event.status!=='open')throw Error('Change court sizes before publishing teams.');
        if(!demoData.event.overflow_enabled&&demoData.signups.length>courtCountFor(demoData.event,1)*size1+courtCountFor(demoData.event,2)*size2)throw Error('Remove absent check-ins before reducing available team spots.');
        demoData.event.team_size=size1;demoData.event.court2_team_size=size2;if(size1!==6||size2!==6)demoData.event.five_rotation_enabled=false;
      });
      const {error}=await db.rpc(overflowEnabled()?'vmm_overflow_set_format':'vmm_set_court_sizes',overflowEnabled()?{p_event_id:eventId,p_size1:size1,p_size2:size2,p_count1:courtCountFor(pub.event,1),p_count2:courtCountFor(pub.event,2)}:{p_event_id:eventId,p_court1_size:size1,p_court2_size:size2});
      if(error)throw error;
    },
    async setCourtTeamCounts(eventId,count1,count2){
      if(![count1,count2].every(n=>[2,3].includes(n)))throw Error('Choose 2 or 3 teams per court.');
      if(demo)return demoAction(()=>{
        const e=demoData.event;
        if(e?.id!==eventId||e.status!=='open')throw Error('Change team counts before publishing.');
        if(demoData.teams.length)throw Error('Reset the current round before changing teams.');
        if(!e.overflow_enabled&&demoData.signups.length>count1*courtSizeFor(e,1)+count2*courtSizeFor(e,2))throw Error('Remove excess check-ins before reducing the number of teams.');
        e.court_1_team_count=count1;e.court_2_team_count=count2;if(count1!==2||count2!==3)e.five_rotation_enabled=false;
      });
      const {error}=await db.rpc(overflowEnabled()?'vmm_overflow_set_format':'vmm_admin_set_court_team_counts',overflowEnabled()?{p_event_id:eventId,p_size1:courtSizeFor(pub.event,1),p_size2:courtSizeFor(pub.event,2),p_count1:count1,p_count2:count2}:{p_event_id:eventId,p_court_1_team_count:count1,p_court_2_team_count:count2});
      if(error)throw error;
    },
    async setCourtMode(eventId,mode){
      if(!['mixed','split'].includes(mode))throw Error('Invalid court setup.');
      if(demo)return demoAction(()=>{
        if(demoData.event?.id!==eventId||demoData.event.status!=='open')throw Error('Court setup can only change before teams are published.');
        demoData.event.court_mode=mode;
      });
      const {error}=await db.rpc('vmm_set_court_mode',{p_event_id:eventId,p_mode:mode});if(error)throw error;
    },
    async setGenderBalance(eventId,enabled){
      if(typeof enabled!=='boolean')throw Error('Invalid balancing setting.');
      if(demo)return demoAction(()=>{
        if(demoData.event?.id!==eventId||demoData.event.status!=='open')throw Error('Gender balancing can only change before teams are published.');
        demoData.event.gender_balance=enabled;
      });
      const {error}=await db.rpc('vmm_set_gender_balance',{p_event_id:eventId,p_enabled:enabled});if(error)throw error;
    },
    async setPositionBalance(eventId,enabled){
      if(typeof enabled!=='boolean')throw Error('Invalid position-balancing setting.');
      if(demo)return demoAction(()=>{
        if(demoData.event?.id!==eventId||demoData.event.status!=='open')throw Error('Position balancing can only change before teams are published.');
        demoData.event.position_balance=enabled;
      });
      const {error}=await db.rpc('vmm_set_position_balance',{p_event_id:eventId,p_enabled:enabled});if(error)throw error;
    },
    async setShowPlayerPositions(eventId,enabled){
      if(typeof enabled!=='boolean')throw Error('Invalid visibility setting.');
      if(demo)return demoAction(()=>{
        if(demoData.event?.id!==eventId)throw Error('No active session.');
        demoData.event.show_player_positions=enabled;
      });
      const {error}=await db.rpc('vmm_set_show_player_positions',{p_event_id:eventId,p_enabled:enabled});if(error)throw error;
    },
    async setTargetScore(eventId,target){
      if(![15,21,25].includes(target))throw Error('Select 15, 21 or 25 points.');
      if(demo)return demoAction(()=>{
        if(demoData.event?.id!==eventId||demoData.event.status!=='open')throw Error('Choose a target score before publishing the round.');
        demoData.event.target_score=target;
      });
      const {error}=await db.rpc('vmm_set_target_score',{p_event_id:eventId,p_target_score:target});if(error)throw error;
    },
    async setMmr(pid,mmr){if(demo)return demoAction(()=>{if(demoData.event?.status==='locked'&&demoData.teams.some(t=>t.players.some(p=>p.id===pid)))throw Error('Cannot modify a player in an active round.');const p=demoData.players.find(x=>x.id===pid);if(!p)throw Error('Player not found.');p.mmr=mmr;});const {error}=await db.rpc('vmm_set_mmr',{p_player_id:pid,p_mmr:mmr});if(error)throw error;},
    async removeSignup(eventId,pid){if(demo)return demoAction(()=>{if(demoData.event?.status!=='open')throw Error('Teams are already published.');demoData.signups=demoData.signups.filter(s=>s.player_id!==pid);});const {error}=await db.rpc('vmm_remove_signup',{p_event_id:eventId,p_player_id:pid});if(error)throw error;},
    async publish(eventId,groups){
      if(pub?.event?.five_rotation_enabled===true&&groups.flat().filter(p=>!p.is_placeholder).length<24)
        throw Error('Five-team rotation needs at least 24 checked-in players to keep four active teams at 6v6.');if(demo)return demoAction(()=>{if(demoData.event?.status!=='open')throw Error('Signups are closed.');if(groups.length!==totalTeamsFor(demoData.event))throw Error('Incorrect number of teams.');demoData.redo_scores=[];demoData.teams=groups.map((people,i)=>({id:id(),court:i<courtCountFor(demoData.event,1)?1:2,number:i<courtCountFor(demoData.event,1)?i+1:i-courtCountFor(demoData.event,1)+1,players:people.map((p,i)=>({id:p.id,name:p.name,is_placeholder:Boolean(p.is_placeholder),...(p.is_placeholder?{slot_index:i+1}:{}),...(p.assigned_position?{assigned_position:p.assigned_position}:{})}))}));demoData.matches=[];
      if(demoData.event.five_rotation_enabled){
        demoData.five_rotation=window.RallyFiveRotation.initial(demoData.teams.map(t=>t.id));
        const transferred=window.RallyFiveRotation.fillFromRestingTeam(demoData.teams,demoData.five_rotation,demoData.players);
        demoData.teams=transferred.teams;
        const r=demoData.five_rotation;
        demoData.matches.push({id:id(),court:1,order:1,team_a_id:r.blue_ids[0],team_b_id:r.blue_ids[1],winner_team_id:null,score_a:null,score_b:null,completed_seq:null},
          {id:id(),court:2,order:1,team_a_id:r.red_ids[0],team_b_id:r.red_ids[1],winner_team_id:null,score_a:null,score_b:null,completed_seq:null});
      }else for(let court=1;court<=2;court++){const [a,b,c]=demoData.teams.filter(t=>t.court===court);const base={court,winner_team_id:null,score_a:null,score_b:null,completed_seq:null};demoData.matches.push({id:id(),...base,order:1,team_a_id:a.id,team_b_id:b.id});if(c){demoData.matches.push({id:id(),...base,order:2,team_a_id:null,team_b_id:c.id},{id:id(),...base,order:3,team_a_id:null,team_b_id:c.id});}else{demoData.matches.push({id:id(),...base,order:2,team_a_id:null,team_b_id:null});}}demoData.event.status='locked';});const positionAware=groups.some(g=>g.some(p=>Boolean(p.assigned_position)));
      const rpc=pub.event.five_rotation_enabled===true?'vmm_publish_five_rotation':totalTeamsFor(pub.event)===6?'vmm_publish_teams_with_positions':'vmm_publish_flexible_teams';
      const args={p_event_id:eventId,p_teams:groups.map(g=>g.map(p=>p.id))};
      if(positionAware||totalTeamsFor(pub.event)<6)args.p_positions=groups.map(g=>g.map(p=>p.assigned_position||null));
      if(totalTeamsFor(pub.event)===6&&!positionAware){delete args.p_positions;}
      if(pub.event.five_rotation_enabled!==true&&pub.event.overflow_enabled===true&&(pub.roster||[]).length>pub.event.capacity){
        args.p_positions=positionAware?groups.map(g=>g.map(p=>p.assigned_position||null)):null;
        const {error}=await db.rpc('vmm_publish_overflow_teams',args);if(error)throw error;return;
      }
      if(totalTeamsFor(pub.event)===6&&!positionAware){const {error}=await db.rpc('vmm_publish_teams',args);if(error)throw error;return;}
      const {error}=await db.rpc(rpc,args);if(error)throw error;},
    async report(mid,winner,scoreA,scoreB){if(demo)return demoAction(()=>{const m=demoData.matches.find(m=>m.id===mid);if(!m||m.winner_team_id||!m.team_a_id||!m.team_b_id)throw Error('Match is not ready.');if(demoData.matches.some(x=>x.court===m.court&&x.order<m.order&&!x.winner_team_id))throw Error('Previous court match is unfinished.');window.RallyMath.validateFinalScore(scoreA,scoreB,demoData.event.target_score||25);if(winner!==(scoreA>scoreB?m.team_a_id:m.team_b_id))throw Error('Winning team does not match the score.');const winning=demoData.teams.find(t=>t.id===winner),losing=demoData.teams.find(t=>t.id===(winner===m.team_a_id?m.team_b_id:m.team_a_id));if(!winning||!losing)throw Error('Invalid winner.');const delta=window.RallyMath.matchSwing(average(winning),average(losing),scoreA,scoreB);const changes=[],ratingChanges=[];for(const [team,win] of [[winning,true],[losing,false]])for(const tp of team.players.filter(p=>!p.is_placeholder)){const p=demoData.players.find(x=>x.id===tp.id);changes.push({id:p.id,mmr:p.mmr,wins:p.wins,losses:p.losses});const adjusted=delta*(placementLeft(p)>0?PLACEMENT_MULTIPLIER:1);p.mmr=Math.max(500,Math.min(2500,p.mmr+(win?adjusted:-adjusted)));if(win)p.wins++;else p.losses++;ratingChanges.push({player_id:p.id,player_name:p.name,team_id:team.id,before_mmr:changes.at(-1).mmr,after_mmr:p.mmr,delta:p.mmr-changes.at(-1).mmr});}m.mmr_changes=ratingChanges;m.winner_team_id=winner;m.score_a=scoreA;m.score_b=scoreB;m.completed_seq=Math.max(0,...demoData.matches.map(x=>Number(x.completed_seq)||0))+1;demoData.redo_scores=(demoData.redo_scores||[]).filter(x=>x.court!==m.court);demoData.history.push({mid,changes});if(m.order===1&&!demoData.five_rotation){const match2=demoData.matches.find(x=>x.court===m.court&&x.order===2),match3=demoData.matches.find(x=>x.court===m.court&&x.order===3);if(match2){match2.team_a_id=winner;if(!match3)match2.team_b_id=losing.id;}if(match3)match3.team_a_id=losing.id;}});const {error}=await db.rpc('vmm_report_result',{p_match_id:mid,p_winner_team_id:winner,p_score_a:scoreA,p_score_b:scoreB});if(error)throw error;},
    async undoCourt(eventId,court,expectedMatchId){
      if(![1,2].includes(Number(court))||!expectedMatchId)throw Error('Select a valid court and match to undo.');
      if(demo)return demoAction(()=>{
        if(demoData.event?.id!==eventId||demoData.event.status!=='locked')throw Error('No active round.');
        const courtMatches=demoData.matches.filter(m=>m.court===court&&m.winner_team_id).sort((a,b)=>Number(b.completed_seq)-Number(a.completed_seq));
        const match=courtMatches[0];
        if(!match||match.id!==expectedMatchId||(demoData.five_rotation&&Number(match.order)!==Number(demoData.five_rotation.wave)))throw Error('That is not the latest result for this court. Refresh first.');
        const index=demoData.history.findIndex(h=>h.mid===match.id);
        if(index<0)throw Error('Match rating history missing.');
        const [previous]=demoData.history.splice(index,1);
        const redo={court,match_id:match.id,order:match.order,team_a_id:match.team_a_id,
          team_b_id:match.team_b_id,winner_team_id:match.winner_team_id,
          score_a:match.score_a,score_b:match.score_b,previous_player_states:previous.changes};
        demoData.redo_scores=[...(demoData.redo_scores||[]).filter(x=>x.court!==court),redo];
        for(const ch of previous.changes){const p=demoData.players.find(x=>x.id===ch.id);if(!p)throw Error('Player record missing.');Object.assign(p,{mmr:ch.mmr,wins:ch.wins,losses:ch.losses});}
        match.winner_team_id=null;match.score_a=null;match.score_b=null;match.completed_seq=null;match.mmr_changes=[];
        if(match.order===1)for(const next of demoData.matches.filter(m=>m.court===court&&[2,3].includes(m.order))){next.team_a_id=null;if(!demoData.matches.some(m=>m.court===court&&m.order===3))next.team_b_id=null;}
      });
      const {error}=await db.rpc('vmm_undo_court_result',{p_event_id:eventId,p_court_number:court,p_expected_match_id:expectedMatchId});
      if(error)throw error;
    },
    async redoCourt(eventId,court,expectedMatchId){
      if(![1,2].includes(Number(court))||!expectedMatchId)throw Error('Select a valid court and undone match to redo.');
      if(demo){
        const redo=(demoData.redo_scores||[]).find(r=>r.court===court&&r.match_id===expectedMatchId);
        const m=demoData.matches.find(m=>m.id===expectedMatchId);
        if(!redo||!m||demoData.event?.id!==eventId||demoData.event.status!=='locked'||m.winner_team_id)
          throw Error('Redo is no longer available. Refresh first.');
        for(const ch of redo.previous_player_states){
          const p=demoData.players.find(p=>p.id===ch.id);
          if(!p||p.mmr!==ch.mmr||p.wins!==ch.wins||p.losses!==ch.losses)
            throw Error('Player ratings changed after undo. Redo blocked to protect MMR.');
        }
        // Same trusted calculation as entering the original match again.
        // The successful score write clears redo for this court only.
        return api.report(redo.match_id,redo.winner_team_id,redo.score_a,redo.score_b);
      }
      const {error}=await db.rpc('vmm_redo_court_result',{p_event_id:eventId,p_court_number:court,p_expected_match_id:expectedMatchId});
      if(error)throw error;
    },
    async advanceFiveRotation(eventId,expectedWave,manualTransfers=[]){
      if(demo)return demoAction(()=>{
        const e=demoData.event,r=demoData.five_rotation;
        if(e?.id!==eventId||e.status!=='locked'||!r||Number(r.wave)!==expectedWave)throw Error('This rotation changed. Refresh.');
        const current=demoData.matches.filter(m=>Number(m.order)===Number(r.wave));
        if(current.length!==2||current.some(m=>!m.winner_team_id))throw Error('Score both courts before rotating.');
        const next=window.RallyFiveRotation.advance(r,current.find(m=>m.court===1),current.find(m=>m.court===2));
        demoData.five_rotation=next;
        demoData.teams=window.RallyFiveRotation.fillFromRestingTeam(demoData.teams,next,demoData.players,manualTransfers).teams;
        demoData.redo_scores=[];
        demoData.matches.push({id:id(),court:1,order:next.wave,team_a_id:next.blue_ids[0],team_b_id:next.blue_ids[1],winner_team_id:null,score_a:null,score_b:null,completed_seq:null},
          {id:id(),court:2,order:next.wave,team_a_id:next.red_ids[0],team_b_id:next.red_ids[1],winner_team_id:null,score_a:null,score_b:null,completed_seq:null});
      });
      const {error}=await db.rpc('vmm_advance_five_rotation_v154',{p_event_id:eventId,p_expected_wave:expectedWave,p_manual_transfers:manualTransfers});if(error)throw error;
    },
    async finishFiveRotation(eventId,expectedWave,expectedCompleted){
      if(demo)return demoAction(()=>{
        const e=demoData.event,r=demoData.five_rotation;
        if(e?.id!==eventId||e.status!=='locked'||!r||Number(r.wave)!==expectedWave)throw Error('Rotation changed. Refresh.');
        const done=demoData.matches.filter(m=>m.winner_team_id).length;
        if(done!==expectedCompleted)throw Error('Scores changed. Refresh.');
        if(done){
          const teams=structuredClone(demoData.teams),played=new Set(demoData.matches.filter(m=>m.winner_team_id).flatMap(m=>[m.team_a_id,m.team_b_id]));
          demoData.archives.push({round:e.round_number,ended_early:true,five_rotation:true,
            teams:teams.filter(t=>played.has(t.id)),all_published_teams:teams,
            matches:structuredClone(demoData.matches),changes:structuredClone(demoData.history)});
        }
        demoData.teams=[];demoData.matches=[];demoData.history=[];demoData.redo_scores=[];demoData.five_rotation=null;
        e.round_number++;e.status='open';
      });
      const {error}=await db.rpc('vmm_finish_five_rotation',{p_event_id:eventId,p_expected_wave:expectedWave,p_expected_completed:expectedCompleted});if(error)throw error;
    },
    async endRoundEarly(eventId,expectedRound,expectedCompleted){
      if(demo)return demoAction(()=>{
        const e=demoData.event;
        if(!e||e.id!==eventId||e.status!=='locked'||Number(e.round_number)!==expectedRound)throw Error('The round changed. Refresh and try again.');
        const completed=demoData.matches.filter(m=>Boolean(m.winner_team_id)).length;
        if(completed!==expectedCompleted||completed===demoData.matches.length)throw Error('Scores or round status changed. Refresh before ending early.');
        if(completed){
          const allTeams=structuredClone(demoData.teams);
          const played=new Set(demoData.matches.filter(m=>m.winner_team_id).flatMap(m=>[m.team_a_id,m.team_b_id]));
          demoData.archives.push({round:e.round_number,ended_early:true,completed_match_count:completed,
            teams:allTeams.filter(t=>played.has(t.id)),all_published_teams:allTeams,
            matches:structuredClone(demoData.matches),changes:structuredClone(demoData.history)});
        }
        demoData.teams=[];demoData.matches=[];demoData.history=[];demoData.redo_scores=[];
        e.round_number++;e.status='open';
      });
      const {error}=await db.rpc('vmm_admin_end_round_early',{
        p_event_id:eventId,p_expected_round:expectedRound,p_expected_completed:expectedCompleted
      });
      if(error)throw error;
    },
    async resetRound(eventId){if(fiveRotation())throw Error('Use End rotation & remake teams instead of Reset Round.');if(demo)return demoAction(()=>{if(demoData.history.length)throw Error('Undo results before reshuffling.');demoData.teams=[];demoData.matches=[];demoData.redo_scores=[];demoData.event.status='open';});const {error}=await db.rpc('vmm_reset_round',{p_event_id:eventId});if(error)throw error;},
    async nextRound(eventId){if(fiveRotation())throw Error('Use Rotate to next games instead.');if(demo)return demoAction(()=>{
      if(!demoData.event||demoData.event.id!==eventId||demoData.event.status!=='locked'||demoData.matches.length!==totalMatchesFor(demoData.event)||demoData.matches.some(m=>!m.winner_team_id))throw Error('Complete all scheduled matches before starting another round.');
      demoData.redo_scores=[];demoData.archives.push({round:demoData.event.round_number,teams:structuredClone(demoData.teams),matches:structuredClone(demoData.matches),changes:structuredClone(demoData.history)});
      demoData.teams=[];demoData.matches=[];demoData.history=[];demoData.event.round_number++;demoData.event.status='open';
    });const {error}=await db.rpc(totalTeamsFor(pub.event)===6?'vmm_advance_round':'vmm_advance_flexible_round',{p_event_id:eventId});if(error)throw error;},
    async closeEvent(eventId){if(demo)return demoAction(()=>{demoData.event=null;demoData.signups=[];demoData.teams=[];demoData.matches=[];demoData.history=[];demoData.redo_scores=[];demoData.archives=[];demoData.five_rotation=null;});const {error}=await db.rpc('vmm_close_event',{p_event_id:eventId});if(error)throw error;}
  };
  function flash(message,error=false){const el=$('#flash');el.hidden=false;el.textContent=message;el.className='flash'+(error?' error':'');if(lastFlashTimer)clearTimeout(lastFlashTimer);lastFlashTimer=setTimeout(()=>el.hidden=true,6500);}
  function errText(e){return e?.message||String(e||'Something went wrong.');}
  function isPrivateTab(name){return name==='signup'||name==='leaderboard';}
  function enforceAdminNavigation(){
    document.querySelectorAll('.nav-tab[data-tab="signup"], .nav-tab[data-tab="leaderboard"]').forEach(el=>{el.hidden=!adminGranted;});
    const toggle=$('#demo-toggle');if(toggle)toggle.hidden=!adminGranted || !configured;
    if(!adminGranted && isPrivateTab(tab))switchTab('courts');
  }
  // Server RPC performs vmm_assert_admin. Neither localStorage nor ?demo=1 grants admin status.
  async function verifyAdmin(){
    if(!db)return false;
    const {data:identity,error:identityError}=await db.auth.getUser();
    if(identityError||!identity?.user)return false;
    user=identity.user;
    const {error}=await db.rpc('vmm_get_admin_state');
    return !error;
  }
  async function refresh(force=false){
    if(!force&&document.visibilityState==='hidden')return;
    // Serialize every refresh, including forced refreshes and mode transitions.
    if(loading){if(force)refreshPending=true;return;}
    clearScheduledRefresh();
    loading=true;lastRefreshStarted=Date.now();
    const epoch=modeEpoch;
    try{
      // Demo remains admin-only; periodic checks detect revoked accounts.
      if(demo && !(await verifyAdmin())){
        if(epoch!==modeEpoch)return;
        demo=false;adminGranted=false;admin=null;modeEpoch++;
        const url=new URL(window.location.href);url.searchParams.delete('demo');
        if(['http:','https:'].includes(url.protocol))window.history.replaceState(null,'',url.pathname+url.search+'#courts');
        flash('Admin access is required for Demo Mode. Please sign in again.',true);
        refreshPending=true;return;
      }
      let nextPublic=null,nextAdmin=null,nextGranted=false;
      if(demo){
        nextPublic=await api.getPublic();
        nextAdmin=await api.getAdmin();nextGranted=true;
      }else if(user){
        // Admin-state RPC ALREADY includes courts, attendance and match results.
        // Do not download vmm_get_state a second time for approved admins.
        try{nextAdmin=await api.getAdmin();nextPublic=nextAdmin;nextGranted=true;}
        catch(e){nextPublic=await api.getPublic();}
      }else{
        nextPublic=await api.getPublic();
      }
      if(epoch!==modeEpoch)return;
      pub=nextPublic;admin=nextAdmin;adminGranted=nextGranted;
      // Website appearance rarely changes. Cache it instead of asking Supabase
      // again every time attendance or a match score changes.
      if(demo){applyBrand(demoBrand||siteBrand);}
      else if(!brandCheckedAt||Date.now()-brandCheckedAt>=BRAND_CACHE_MS){
        brandCheckedAt=Date.now();await loadSiteBrand();
      }
      if(epoch!==modeEpoch)return;
      enforceAdminNavigation();
      if(adminGranted||!user)lastError='';
      render();
      lastRefreshSucceeded=Date.now();
      $('#connection-status').textContent=!configured?'Setup required':demo?'LOCAL SANDBOX':'Synced';
    }catch(e){
      if(epoch!==modeEpoch)return;
      if(lastError!==errText(e)){flash(`Connection error: ${errText(e)}`,true);lastError=errText(e);}
      $('#connection-status').textContent='Connection failed';
    }finally{
      loading=false;
      if(refreshPending){refreshPending=false;clearScheduledRefresh();Promise.resolve().then(()=>refresh(true));}
    }
  }
  async function setDemoMode(enable){
    if(enable){
      if(!configured||!db||!user||!await verifyAdmin()){
        adminGranted=false;admin=null;enforceAdminNavigation();
        flash('Demo Mode is for approved admins. Sign in through the Admin tab first.',true);switchTab('admin');
        return false;
      }
      adminGranted=true;
    }
    if(!enable&&!configured){flash('A Supabase connection is required.',true);return false;}
    if(demo===enable)return true;
    modeEpoch++;discardDraft();lockManualSwaps();draftStale=false;demo=enable;
    if(enable)closeSyncChannel();
    else{brandCheckedAt=0;openSyncChannel();}
    if(enable)demoBrand=siteBrand;else demoBrand=null;
    applyBrand(enable?demoBrand:siteBrand);
    pub=null;admin=null;lastError='';searchText='';attendanceSearch='';attendanceDropdownOpen=false;
    const url=new URL(window.location.href);
    if(enable){url.searchParams.set('demo','1');readDemo();}
    else{url.searchParams.delete('demo');if(db){const {data,error}=await db.auth.getSession();if(error)flash('Could not check sign-in status: '+errText(error),true);user=data?.session?.user||null;}}
    if(url.protocol==='http:'||url.protocol==='https:'){try{window.history.replaceState(null,'',url.pathname+url.search+url.hash);}catch(e){/* no history in local previews */}}
    await refresh(true);
    if(enable?demo:!demo){flash(enable?'Private Demo Mode started. Nothing will be saved to live Supabase.':'Back to live courts. Demo changes were not uploaded.');}
    return true;
  }
  function loadDemoScenario(count){
    if(!demo)throw Error('Practice scenarios only run in Demo Mode.');
    demoData=seedDemo();scoreDrafts.clear();discardDraft();draftStale=false;
    demoData.signups=demoData.players.slice(0,Math.min(count,capacityFor(demoData.event))).map((p,i)=>({player_id:p.id,checked_at:new Date(Date.now()+i*1000).toISOString()}));
    storeDemo();searchText='';attendanceSearch='';attendanceDropdownOpen=false;
  }
  async function demoBuildTeams(){
    if(!demo||!pub?.event)return;
    if(pub.event.status!=='open'){flash('Teams are already published. Finish this practice round to make new teams.');switchTab('courts');return;}
    // Use the exact same path as the real Check-in action, including busy
    // feedback, capacity safeguards, balancing options and preview validation.
    await handleGenerate();
  }
  async function demoScoreNext(){
    if(!demo||!pub?.event)return;
    if(pub.event.status!=='locked'){flash('Build your practice teams first.',true);return;}
    const m=pub.matches.find(m=>(!fiveRotation()||Number(m.order)===Number(pub.five_rotation.wave))&&!m.winner_team_id&&m.team_a_id&&m.team_b_id&&pub.matches.every(prev=>prev.court!==m.court||prev.order>=m.order||prev.winner_team_id));
    if(!m){flash(fiveRotation()?'Both courts scored. Use Rotate to next games.':'All scheduled matches are complete! Use Live Courts to start another round.');return;}
    const scoreA=25,scoreB=m.order===2?23:m.order===3?19:21;
    const worked=await act(()=>api.report(m.id,m.team_a_id,scoreA,scoreB),`Practice score: Court ${m.court}, Match ${m.order} — ${scoreA}–${scoreB}. Sample player ratings updated only on this device.`);
    if(worked)switchTab('courts');
  }
  function switchTab(next,fromHistory=false){
    if(!['signup','courts','who','leaderboard','admin'].includes(next))next='courts';
    if(isPrivateTab(next)&&!adminGranted)next='courts';
    const changed=tab!==next;tab=next;
    // Never carry an exposed preview rating state into other tabs.
    if(changed)showMmr=false;
    document.querySelectorAll('.nav-tab').forEach(b=>{const active=b.dataset.tab===tab;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===`view-${tab}`));
    if(pub)render();
    if(!fromHistory&&window.location.hash!==`#${tab}`)window.location.hash=tab;
    // A tall leaderboard or roster must not leave the next tab halfway down the page.
    if(changed)window.scrollTo({top:0,behavior:'instant'});
  }
  function teamName(t){
    if(!t)return 'TBD';
    if(fiveRotation())return window.RallyFiveRotation.label(pub.five_rotation,t.id,pub?.event?.team_naming_mode);
    return window.RallyTeamNames.label(t,pub?.event?.team_naming_mode);
  }
  function draftTeamName(index){if(rotationIsConfigured(pub?.event))return pub?.event?.team_naming_mode==='funny'?window.RallyTeamNames.FUNNY_NAMES[index]:`Team ${index+1}`;const c1=courtCountFor(pub.event,1),court=index<c1?1:2;return window.RallyTeamNames.slotLabel(court,court===1?index+1:index-c1+1,pub.event.team_naming_mode);}
  function teamById(teamId){return pub?.teams?.find(t=>t.id===teamId)||null;}
  function statusPill(text,cls=''){return `<span class="pill ${cls}">${safe(text)}</span>`;}
  function render(){if(!pub)return;document.body.dataset.activeTab=tab;document.body.dataset.hasTeams=pub.teams?.length?'yes':'no';const e=pub.event;const teamsCount=e?totalTeamsFor(e):6;const utilTeams=$('#utility-team-count'),heroTeams=$('#hero-team-count');if(utilTeams)utilTeams.textContent=String(teamsCount);if(heroTeams)heroTeams.textContent=String(teamsCount).padStart(2,'0');const heroGames=$('#hero-game-count'),heroGameLabel=$('#hero-game-label');if(heroGames)heroGames.textContent=e&&rotationIsConfigured(e)?'∞':'02';if(heroGameLabel)heroGameLabel.textContent=e&&rotationIsConfigured(e)?'ROTATING GAMES':'GAMES / TEAM';$('#event-status').textContent=e?`${e.status==='open'?'CHECK-IN OPEN':'MATCHES IN PROGRESS'} · ${niceDate(e.date).toUpperCase()} · ROUND ${e.round_number||1}`:'VOLLEYBALL MATCHMAKER';$('#hero-title').innerHTML=e?`${safe(e.title)}<br/><em>${e.status==='open'?'Check-in underway.':'Game on.'}</em>`:'Everybody plays.<br/><em>Every point counts.</em>';$('#hero-description').textContent=e?`Two courts. ${formatCourtCounts(e)}. ${courtSizeLabel(e)} with fill-in substitutes when needed. ${rotationIsConfigured(e)?'Five-team continuous rotation; one team sits per set.':'Every team gets two games.'}`:'Follow live volleyball teams, rotations, and match scores on both courts.';$('#mode-indicator').textContent=demo?'DEMO MODE':'LIVE SYNC';$('#demo-banner').hidden=!(demo&&adminGranted);const toggle=$('#demo-toggle');toggle.hidden=!adminGranted||!configured;toggle.textContent=demo?'✓ Demo active':'▶ Try demo';toggle.classList.toggle('demo-is-active',demo);toggle.setAttribute('aria-label',demo?'Demo mode active; return to live site':'Start demo mode');toggle.setAttribute('aria-pressed',String(demo));const exitDemo=document.querySelector('[data-action=exit-demo]');if(exitDemo)exitDemo.hidden=!configured;const demoHint=$('#demo-hint');if(demo&&demoHint)demoHint.textContent=pub?.event?.status==='locked'?`${fiveRotation()?rotationWaveMatches().filter(m=>m.winner_team_id).length:pub.matches.filter(m=>m.winner_team_id).length} of ${fiveRotation()?2:totalMatchesFor(e)} practice matches complete. Simulate another result or use Live Courts to undo. Please note: demo changes never affect the live database.`:`${pub?.roster?.length||0} of ${pub?.event?.capacity||36} sample spots filled. Open Session Settings from Check-in, then build teams.`;
$('#signup-body').innerHTML=adminGranted?renderSignup():'';$('#courts-body').innerHTML=renderCourts();$('#who-body').innerHTML=renderPublicAttendance();$('#leaderboard-body').innerHTML=adminGranted?renderLeaderboard():'';$('#admin-body').innerHTML=renderAdmin();document.querySelectorAll('.live-score-form').forEach(form=>{if(scoreDrafts.has(form.dataset.match))updateScorePreview(form);});syncSessionSettingsDialog();}
  // Public attendance is a deliberately limited display-name list. It never includes IDs,
  // MMR, wins/losses, gender, timestamps, player profiles, or write access.
  function safeCheckedInNames(){
    if(!pub?.event || !Array.isArray(pub.checked_in_names))return [];
    return pub.checked_in_names.filter(n=>typeof n==='string'&&n.trim()).slice().sort((a,b)=>a.localeCompare(b));
  }
  function renderPublicAttendanceItems(){
    const names=safeCheckedInNames();
    const query=publicAttendanceSearch.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase();
    const filtered=names.filter(n=>n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().includes(query));
    const status=$('#who-search-status');if(status)status.textContent=query?`${filtered.length} matching ${filtered.length===1?'name':'names'}`:`${names.length} checked in`;
    const list=filtered.map((name,i)=>`<li class="who-person"><span class="who-person-number">${i+1}</span><strong>${safe(name)}</strong><span class="who-person-confirmation" aria-label="Checked in">✓ Here</span></li>`).join('');
    return list||`<li class="who-no-results">${query?'No checked-in names match your search. Try a different spelling.':'No players have been checked in yet.'}</li>`;
  }
  function renderPublicAttendance(){
    const heading='<div class="section-top"><div><h2 id="who-title" class="section-title">Who’s here today?</h2><p class="section-sub">Look up your name to confirm you’re checked in for the current volleyball session.</p></div><span class="who-public-label">PUBLIC VIEW</span></div>';
    if(!pub?.event)return heading+'<div class="empty"><strong>No active session</strong><p>When an admin opens a volleyball session, checked-in names will appear here.</p></div>';
    // An older database may still conceal attendance from anonymous viewers. Do not
    // misleadingly render "0 people" until upgrade-v1.19.sql is installed.
    if(!Array.isArray(pub.checked_in_names))return heading+'<div class="empty"><strong>Attendance list needs updating</strong><p>The website was updated, but Supabase still needs upgrade-v1.19.sql before names can be shown publicly.</p></div>';
    const names=safeCheckedInNames();
    return heading+`<section class="who-panel" aria-label="Current checked-in players"><div class="who-overview"><div><span class="who-eyebrow">CURRENT SESSION</span><h3>${safe(pub.event.title||'Open Volleyball')}</h3><p>${safe(niceDate(pub.event.date))} · Round ${Number(pub.event.round_number)||1} · ${pub.event.status==='open'?'Check-in open':'Games in progress'}</p></div><div class="who-attendance-count"><strong>${names.length}</strong><span>Checked in</span></div></div><div class="who-search-container"><label for="who-search" class="label-input">Find yourself on the list</label><input class="field" id="who-search" type="search" placeholder="Start typing your name..." autocomplete="off" value="${safe(publicAttendanceSearch)}" aria-controls="who-players" /><span id="who-search-status" class="who-search-status" aria-live="polite">${names.length} checked in</span></div><ul id="who-players" class="who-grid" aria-label="Names checked in for this session">${renderPublicAttendanceItems()}</ul><p class="who-help">Can’t find your name? Ask an admin to check you in. Only admins can add or remove players.</p></section>`;
  }
  // Attendance is an admin-only page, not a public name-based signup form.
  function renderSignup(){
    if(!adminGranted)return '';
    const e=pub.event;
    const heading='<div class="section-top"><div><h2 id="signup-title" class="section-title">Matchday control center</h2><p class="section-sub">Start the day, check in players, create teams, and move smoothly through rounds. Your match options carry over. Admin only.</p></div></div>';
    const draft=Boolean(e&&e.status==='open'&&currentDraft());
    const phase=!e?1:e.status==='locked'?4:draft?3:2;
    const steps=`<nav class="matchday-steps matchday-workflow" aria-label="Matchday progress">${[
      ['1','Start day'],['2','Check in'],['3','Make teams'],['4','Play & score']
    ].map(([number,name])=>`<span class="matchday-step ${Number(number)===phase?'is-current':''} ${Number(number)<phase?'is-done':''}" ${Number(number)===phase?'aria-current="step"':''}><b>${Number(number)<phase?'✓':number}</b>${name}</span>`).join('')}</nav>`;
    if(!e)return heading+steps+`<section class="panel admin-section checkin-session-start" id="checkin-start-session"><div class="panel-head"><h3>🏐 Start session</h3>${statusPill('Admin only','muted')}</div><p class="subtle">Today's session opens check-in as soon as you start it. Keep the 6v6 defaults for a quick setup, or expand the court options.</p>${renderCreateForm()}</section>`;
    const stats=`<div class="stat-row"><div class="stat"><span class="value">${pub.roster.length}</span><span class="label">Here today</span></div><div class="stat highlight"><span class="value">${pub.roster.length>e.capacity?pub.roster.length-e.capacity:Math.max(0,e.capacity-pub.roster.length)}</span><span class="label">${pub.roster.length>e.capacity?'Overflow this round':'Spots to fill'}</span></div><div class="stat"><span class="value">${e.round_number||1}</span><span class="label">Current round</span></div></div>`;
    const count=pub.roster.length;
    const needed=minimumPlayersFor(e);
    const ready=e.status==='open'&&count>=needed&&(count<=e.capacity||e.overflow_enabled===true);
    const done=fiveRotation()?rotationWaveMatches().filter(m=>m.winner_team_id).length:pub.matches.filter(m=>m.winner_team_id).length;
    const target=fiveRotation()?2:totalMatchesFor(e);
    const launch=e.status==='open'?`<section class="panel checkin-launch matchday-action-card" aria-label="Create match teams"><div class="checkin-launch-heading"><div><span class="matchday-phase-label">${draft?'STEP 3 · PRIVATE TEAM PREVIEW':'STEP 2 · CHECK IN PLAYERS'}</span><strong>${draft?'🏐 Your team preview is ready':`✓ ${safe(e.title)} · ${count} checked in`}</strong><small>${safe(courtSizeLabel(e))} · ${safe(formatCourtCounts(e))} · ${count}/${e.capacity} player spots · Round ${Number(e.round_number)||1}</small></div><span class="pill ${ready?'win':'wait'}">${ready?draft?'Ready to publish':'Ready to make teams':`${Math.max(0,needed-count)} more needed`}</span></div>
      <div class="matchday-primary-actions">${draft?`<button class="btn btn-primary" type="button" data-action="checkin-review-teams">✓ Review &amp; publish teams →</button><button class="btn btn-secondary" type="button" data-action="checkin-preview-teams">↻ Reshuffle preview</button>`:`<button class="btn btn-primary" type="button" data-action="checkin-preview-teams" ${ready?'':'disabled'}>⚡ Make teams for Round ${Number(e.round_number)||1}</button>`}<button class="btn btn-secondary" type="button" data-action="open-session-settings">⚙ Match options</button><button class="btn btn-secondary" type="button" data-action="checkin-new-player">＋ New player</button><button class="btn btn-secondary" type="button" data-action="open-bulk-registration">☑ Bulk check-in from registration</button></div>
      <p class="matchday-help">${draft?'Preview is admin-only. Review positions and teammates before publishing; publishing is the final confirmation.':ready?`Uses the options shown below and generates a private preview. ${count<e.capacity?`${e.capacity-count} substitute spots will be filled.`:count>e.capacity?`${count-e.capacity} randomly chosen players will be in overflow for this round.`:''}`:`Check in at least ${needed} players. Positions here update automatically as players arrive.`}</p></section>`
      :fiveRotation()?`<section class="panel checkin-launch matchday-action-card ${isRotationWaveComplete()?'matchday-round-finished':''}"><div class="checkin-launch-heading"><div><span class="matchday-phase-label">FIVE-TEAM ROTATION · SET ${Number(pub.five_rotation.wave)}</span><strong>${isRotationWaveComplete()?'✅ Both courts scored — rotate teams':'🏐 Two matches in progress'}</strong><small>${done} of 2 court scores · ${pub.matches.filter(m=>m.winner_team_id).length} total scored · Check-ins stay</small></div></div><div class="matchday-primary-actions"><button type="button" class="btn btn-secondary btn-early-round" data-action="end-round-early">⏹ End rotation &amp; remake teams</button><button type="button" class="btn btn-secondary" data-action="manual-rotation-transfers" ${isRotationWaveComplete()?'':'disabled'}>👥 Manual transfers${rotationManualKey===rotationSelectionKey()&&rotationManualPlan.length?` (${rotationManualPlan.length})`:''}</button>${isRotationWaveComplete()?`<button class="btn btn-primary" type="button" data-action="rotate-five-teams">↻ Rotate to next games</button>`:`<button class="btn btn-primary" type="button" data-action="checkin-courts">🔵🔴 Enter scores</button>`}</div><p class="matchday-help">When teams rotate, random player transfers fill open spots unless you select manual transfers before rotating. Recorded MMR stays saved.</p></section>`
      :`<section class="panel checkin-launch matchday-action-card ${isRoundComplete()?'matchday-round-finished':''}"><div class="checkin-launch-heading"><div><span class="matchday-phase-label">STEP 4 · ${isRoundComplete()?'ROUND COMPLETE':'GAMES UNDERWAY'}</span><strong>${isRoundComplete()?'✅ All scores recorded — ready for new teams':'🏐 Teams are playing'}</strong><small>${done} of ${target} matches recorded · Round ${Number(e.round_number)||1} · Check-ins carry over</small></div><span class="pill ${isRoundComplete()?'win':'muted'}">${done}/${target} scored</span></div><div class="matchday-score-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${done}" aria-label="Recorded match results"><span style="width:${target?Math.round(100*done/target):0}%"></span></div><div class="matchday-primary-actions">${isRoundComplete()?`<button type="button" class="btn btn-primary" data-action="next-teams-fast">⚡ Next teams · Same options</button><button type="button" class="btn btn-secondary" data-action="next-round-customize">⚙ Change options for next round</button>`:`<button type="button" class="btn btn-primary" data-action="checkin-courts">🔵🔴 View matches &amp; enter scores</button><button type="button" class="btn btn-secondary btn-early-round" data-action="end-round-early">↻ End round early &amp; remake teams</button>`}</div><p class="matchday-help">${isRoundComplete()?'Next Teams archives the completed round, keeps every check-in, and prepares a fresh private preview with the same options. You will review before publishing.':'Normally, finish all matches before making new teams. If play must stop, use End round early; any recorded scores and MMR are preserved.'}</p></section>`;
    return heading+steps+stats+launch+renderAttendance()+`<div class="checkin-settings-shortcut"><div><strong>⚙ Session rules</strong><span>${safe(courtSizeLabel(e))} · ${safe(formatCourtCounts(e))} · Play to ${Number(e.target_score)||25}</span></div><button type="button" class="btn btn-secondary" data-action="open-session-settings">Change settings</button></div>`;
  }
  // Tier names and icons are PRESENTATION ONLY: ratings are still calculated by Supabase.
  // Challenger is awarded to the top 10 players in the OVERALL leaderboard, before position filtering.
  const RANK_TIERS=[
    {id:'challenger',name:'Challenger',minimum:null,range:'Top 10 eligible · 18+ matches',glyph:'crown'},
    {id:'grandmaster',name:'Grandmaster',minimum:1650,range:'1,650+ MMR',glyph:'wings'},
    {id:'master',name:'Master',minimum:1550,range:'1,550–1,649 MMR',glyph:'triple'},
    {id:'diamond',name:'Diamond',minimum:1450,range:'1,450–1,549 MMR',glyph:'diamond'},
    {id:'emerald',name:'Emerald',minimum:1350,range:'1,350–1,449 MMR',glyph:'emerald'},
    {id:'platinum',name:'Platinum',minimum:1250,range:'1,250–1,349 MMR',glyph:'spark'},
    {id:'gold',name:'Gold',minimum:1150,range:'1,150–1,249 MMR',glyph:'star'},
    {id:'silver',name:'Silver',minimum:1050,range:'1,050–1,149 MMR',glyph:'chevrons'},
    {id:'bronze',name:'Bronze',minimum:500,range:'500–1,049 MMR',glyph:'bars'}
  ];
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
  function rankEmblem(tier,small=false){
    return `<span class="rank-emblem rank-tier--${tier.id} ${small?'rank-emblem--small':''}" role="img" aria-label="${tier.name} rank"><svg viewBox="0 0 72 72" aria-hidden="true" focusable="false"><path class="emblem-shadow" d="M36 3 62 17l-3 32L36 68 13 49 10 17Z"/><path class="emblem-shield" d="M36 7 58 20l-3 27-19 17-19-17-3-27Z"/><path class="emblem-core" d="M36 15 50 24l-2 19-12 12-12-12-2-19Z"/><g class="emblem-glyph" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">${RANK_GLYPHS[tier.glyph]}</g></svg></span>`;
  }
  function rankedPlayers(){
    const sorted=[...(admin?.players||[])].sort((a,b)=>Number(b.mmr)-Number(a.mmr)||(b.wins||0)-(a.wins||0)||a.name.localeCompare(b.name));
    const challengers=new Set(sorted.filter(player=>matchesPlayed(player)>=CHALLENGER_GAMES).slice(0,10).map(player=>player.id));
    return sorted.map((player,index)=>({player,overallPlace:index+1,tier:challengers.has(player.id)?RANK_TIERS[0]:RANK_TIERS.slice(1).find(tier=>Number(player.mmr)>=tier.minimum)||RANK_TIERS.at(-1)}));
  }
  function renderLeaderboard(){
    if(!adminGranted||!admin?.players)return '';
    const ranked=rankedPlayers();
    const visible=ranked.filter(item=>leaderboardPosition==='All'||(item.player.position||'Unspecified')===leaderboardPosition);
    const positionCounts=POSITIONS.map(name=>({name,count:ranked.filter(r=>(r.player.position||'Unspecified')===name).length}));
    const sumWins=ranked.reduce((sum,item)=>sum+(item.player.wins||0),0);
    const tierCounts=Object.fromEntries(RANK_TIERS.map(tier=>[tier.id,visible.filter(item=>item.tier.id===tier.id).length]));
    const tierSelect=(leaderboardTier==='All'?RANK_TIERS:RANK_TIERS.filter(tier=>tier.id===leaderboardTier))
      .filter(tier=>leaderboardTier!=='All'||tierCounts[tier.id]>0);
    const rankFilters=`<div class="rank-filter-strip" aria-label="Filter players by rank"><button type="button" class="rank-filter-pill ${leaderboardTier==='All'?'is-active':''}" data-action="rank-filter" data-rank="All" aria-pressed="${leaderboardTier==='All'}"><span>All ranks</span><b>${visible.length}</b></button>${RANK_TIERS.map(tier=>`<button type="button" class="rank-filter-pill rank-tier--${tier.id} ${leaderboardTier===tier.id?'is-active':''}" data-action="rank-filter" data-rank="${tier.id}" aria-pressed="${leaderboardTier===tier.id}">${rankEmblem(tier,true)}<span>${tier.name}</span><b>${tierCounts[tier.id]}</b></button>`).join('')}</div>`;
    const list=tierSelect.map(tier=>{
      const group=visible.filter(item=>item.tier.id===tier.id);
      const expanded=expandedRankingTiers.has(tier.id);
      const displayed=expanded?group:group.slice(0,5);
      const rows=displayed.map(item=>{
        const p=item.player,place=visible.indexOf(item)+1,placement=placementLeft(p),challenge=matchesPlayed(p)<CHALLENGER_GAMES;
        return `<div class="ranking-row ranked-tier-row rank-tier--${tier.id}"><div class="ranking-number ${place<=3?'top-rank':''}">#${place}</div>${rankEmblem(tier,true)}<div class="ranking-person"><strong>${safe(p.name)}</strong><span>${safe(p.position||'Unspecified')}${leaderboardPosition!=='All'?` · Overall #${item.overallPlace}`:''}</span><small class="ranking-placement ${placement?'is-placing':'is-placed'}">${placement?`${placement} placement ${placement===1?'match':'matches'} left`:'Placement complete'}${challenge?` · ${CHALLENGER_GAMES-matchesPlayed(p)} to Challenger eligibility`:''}</small></div>${showMmr?`<div class="ranking-mmr">${Number(p.mmr).toLocaleString()} MMR</div>`:''}<div class="ranking-record">${p.wins||0}W <span>·</span> ${p.losses||0}L</div></div>`;
      }).join('');
      return `<section class="rank-division rank-tier--${tier.id}" aria-label="${tier.name} players"><div class="rank-division-head">${rankEmblem(tier)}<div class="rank-division-title"><h3>${tier.name}</h3><span>${showMmr?tier.range:'Ratings concealed'}</span></div><span class="rank-division-count">${group.length} ${group.length===1?'player':'players'}</span></div><div class="rank-division-list" id="rank-roster-${tier.id}">${rows||'<div class="rank-empty">No players in this rank for this position.</div>'}</div>${group.length>5?`<button type="button" class="rank-show-all" data-action="rank-expand" data-rank="${tier.id}" aria-controls="rank-roster-${tier.id}" aria-expanded="${expanded}">${expanded?'↑ Show first 5':`↓ Show all ${group.length} ${tier.name} players`}</button>`:''}</section>`;
    }).join('');
    return `<div class="section-top"><div><h2 id="leaderboard-title" class="section-title">Private player rankings</h2><p class="section-sub">Admin-only leaderboards · Rankings are admin-only. Ratings are concealed until you use Show MMR.</p></div><button type="button" class="btn btn-small btn-secondary" data-action="toggle-mmr" aria-pressed="${showMmr}">${showMmr?'🙈 Hide MMR':'👁 Show MMR'}</button></div>
      <section class="panel leaderboard-panel">
        <div class="leaderboard-summary"><div><span class="mini-label">Registered players</span><strong>${ranked.length}</strong></div><div><span class="mini-label">Wins recorded</span><strong>${Math.round(sumWins)}</strong></div><div><span class="mini-label">Selected position</span><strong>${leaderboardPosition==='All'?'All':visible.length}</strong></div></div>
        <div class="leaderboard-toolbar"><label class="label-input" for="leaderboard-filter">Preferred position</label><select id="leaderboard-filter" class="field">${positionOptions(leaderboardPosition,true)}</select></div>
        <div class="position-summary">${positionCounts.filter(x=>x.count).map(x=>`<span>${safe(x.name)} <b>${x.count}</b></span>`).join('')}</div>
        <div class="ranking-heading"><div><h3>Rank divisions</h3><p>Challenger: top 10 players with at least 18 completed matches. Other ranks use current MMR. First 12 matches have double rating changes.</p></div></div>
        ${rankFilters}
        <div class="rank-division-stack">${list||'<div class="empty"><strong>No players in this rank or position</strong><p>Choose another rank or position above to see more profiles.</p></div>'}</div>
        <p class="subtle leaderboard-note">Rank icons are leaderboard-only. Placements finish after 12 games; eligible Challenger players need at least 18 completed matches. Tier labels do not affect matchmaking, court placement, or MMR calculations.</p>
      </section>`;
  }
  const signedChange=value=>`${value>0?'+':''}${value}`;
  function matchRatingDetails(m,ta,tb){
    const changes=adminGranted?(admin?.match_changes||[]).filter(c=>c.match_id===m.id):[];
    if(!m.winner_team_id)return '';
    if(!changes.length)return '<div class="rating-summary"><span>Private rating details unavailable. Apply the V1.08 Supabase upgrade if you have not already.</span></div>';
    const byTeam=t=>changes.filter(c=>c.team_id===t?.id);
    const side=t=>{const members=byTeam(t);return `<div class="rating-team"><div class="rating-team-name">${safe(teamName(t))} ${t.id===m.winner_team_id?'<span class="rating-result-win">WIN</span>':'<span class="rating-result-loss">LOSS</span>'}</div>${members.map(c=>{const after=Number(c.after_mmr),hasFinal=c.after_mmr!==null&&c.after_mmr!==undefined&&Number.isFinite(after);return `<div class="rating-person"><span class="rating-player-identity"><strong>${safe(c.player_name||t?.players.find(p=>p.id===c.player_id)?.name||'Player')}</strong><small class="rating-final">${hasFinal?`<b>Final ${after.toLocaleString()} MMR</b>`:'Final unavailable · run V1.08 SQL'}</small></span><strong class="rating-delta ${Number(c.delta)>=0?'mmr-plus':'mmr-minus'}">${signedChange(Number(c.delta))}</strong></div>`;}).join('')||'<div class="rating-no-players">No rated players</div>'}</div>`;};
    const bonus=window.RallyMath.marginBonus(m.score_a,m.score_b);
    return `<div class="rating-summary"><div class="rating-summary-head"><strong>Match rating changes · final MMR per player</strong><span>${bonus?`Score margin bonus: +${bonus} to swing`:'Score margin bonus: +0'}</span></div><div class="rating-columns">${side(ta)}${side(tb)}</div><p class="rating-footnote">Actual player changes shown. Temporary subs never receive MMR.</p></div>`;
  }
  function projectSwing(m,sa,sb){
    const ta=teamById(m.team_a_id),tb=teamById(m.team_b_id);
    if(!adminGranted||!ta||!tb||!admin?.players)return null;
    const avg=t=>{const players=admin.players.filter(p=>t.players.some(tp=>!tp.is_placeholder&&tp.id===p.id));return players.length?players.reduce((sum,p)=>sum+p.mmr,0)/players.length:null;};
    const a=avg(ta),b=avg(tb);if(a===null||b===null)return null;
    return sa>sb?window.RallyMath.matchSwing(a,b,sa,sb):window.RallyMath.matchSwing(b,a,sa,sb);
  }
  // Each court has its own correction sequence. The server verifies that the
  // selected score is the latest result ON THAT COURT and checks its match ID.
  function latestCompletedMatch(court){
    return [...(pub?.matches||[])].filter(m=>m.court===court&&m.winner_team_id&&Number(m.completed_seq)>0&&(!fiveRotation()||Number(m.order)===Number(pub.five_rotation.wave)))
      .sort((a,b)=>Number(b.completed_seq)-Number(a.completed_seq))[0]||null;
  }
  function availableRedo(court){
    if(pub?.event?.status!=='locked'||(!demo&&pub?.scoreActionsAvailable!==true))return null;
    const saved=(pub?.redo_scores||admin?.redo_scores||[]).find(r=>Number(r.court)===court);
    const match=saved&&pub.matches.find(m=>m.id===saved.match_id);
    // A fresh score invalidates redo; don't offer stale actions even if the
    // current browser has not received the latest change notification yet.
    return saved&&match&&!match.winner_team_id&&match.team_a_id&&match.team_b_id&&(!fiveRotation()||Number(match.order)===Number(pub.five_rotation.wave))?saved:null;
  }
  // One correction toolbar per court, no duplicate score buttons on matches or in Session Management.
  // The Redo button is ALWAYS visible; disabled until an actual undone result exists.
  function scoreCorrectionPanel(court){
    if(pub?.event?.status!=='locked'||(!demo&&pub?.scoreActionsAvailable!==true))return '';
    const recent=latestCompletedMatch(court),redo=availableRedo(court),label=`Court ${court}`;
    const lastResult=recent?`Match ${recent.order}: ${safe(teamName(teamById(recent.team_a_id)))} ${recent.score_a}–${recent.score_b} ${safe(teamName(teamById(recent.team_b_id)))}`:'No saved scores on this court yet';
    const undoButton=`<button type="button" class="btn btn-danger court-fix-button" data-action="undo-score" data-court="${court}" ${recent?`data-match="${safe(recent.id)}"`:'disabled aria-disabled="true"'}>↶ Undo Court ${court}</button>`;
    const redoButton=`<button type="button" class="btn btn-secondary court-fix-button" data-action="redo-score" data-court="${court}" ${redo?`data-match="${safe(redo.match_id)}"`:'disabled aria-disabled="true"'}>↷ Redo Court ${court}</button>`;
    const undoDesc=recent?lastResult:'Available after the first score is saved';
    const redoDesc=redo?`Restore Match ${redo.order}: ${safe(teamName(teamById(redo.team_a_id)))} ${redo.score_a}–${redo.score_b} ${safe(teamName(teamById(redo.team_b_id)))}`:'Undo a saved score to enable Redo';
    return `<section class="court-undo-panel court-undo-${court}" id="court-${court}-corrections" aria-label="${label} score corrections"><div class="court-fix-title">↶ ↷ ${label} · Score corrections</div><div class="court-undo-actions"><div class="court-undo-item"><div class="court-fix-state">${safe(undoDesc)}</div>${undoButton}</div><div class="court-undo-item court-redo-item"><div class="court-fix-state">${redoDesc}</div>${redoButton}</div></div><small>Undo reverses this court’s latest saved match. Redo restores its last undone score. Saving a different score clears Redo for this court. The other court is unaffected.</small></section>`;
  }
  function renderMatch(m,adminControls){
    const ta=teamById(m.team_a_id),tb=teamById(m.team_b_id);
    const done=Boolean(m.winner_team_id);
    const previousDone=pub.matches.every(prev=>prev.court!==m.court||prev.order>=m.order||Boolean(prev.winner_team_id));
    const ready=Boolean(ta&&tb&&!done&&previousDone);
    const stateLabel=done?'FINAL':ready?'ENTER FINAL SCORE':ta&&tb?'WAITING PREVIOUS MATCH':'AWAITING OPENING RESULT';
    const leftLabel=ta?teamName(ta):m.order===2?'Winner of match 1':'Loser of match 1';
    const rightLabel=teamName(tb);
    let controls='';
    if(adminControls&&ready){
      const draft=scoreDrafts.get(m.id)||{a:'',b:''};
      controls=`<form class="match-controls live-score-form" data-mid="${safe(m.id)}" data-match="${safe(m.id)}">
        <div class="score-entry-title"><strong>Record final score</strong><span>Play to ${pub?.event?.target_score||25} · Win by 2</span></div>
        <div class="score-fields"><label>${safe(leftLabel)}<input class="field" name="score-a" aria-label="${safe(leftLabel)} points" inputmode="numeric" type="number" min="0" max="99" placeholder="0" value="${safe(draft.a)}" required /></label><label>${safe(rightLabel)}<input class="field" name="score-b" aria-label="${safe(rightLabel)} points" inputmode="numeric" type="number" min="0" max="99" placeholder="0" value="${safe(draft.b)}" required /></label></div>
        <div class="score-projection" aria-live="polite">Enter both final scores. The winner is detected automatically.</div>
        <button class="btn btn-primary btn-full" type="submit">✓ Save final score</button>
      </form>`;
    }
    return `<article class="match ${done?'match-done':ready?'match-ready':'match-waiting'}"><div class="match-head"><span>Match ${m.order}</span>${statusPill(stateLabel,done?'win':ready?'':'muted')}</div>
      <div class="match-line"><span class="match-side ${done&&m.winner_team_id===m.team_a_id?'winner':''}">${safe(leftLabel)}</span><span class="vs">${done&&m.score_a!==null?`${m.score_a} : ${m.score_b}`:'VS'}</span><span class="match-side right ${done&&m.winner_team_id===m.team_b_id?'winner':''}">${safe(rightLabel)}</span></div>
      ${controls}</article>`;
  }
  // Team averages are derived ONLY from vmm_get_admin_state's protected player list.
  // Never attach numeric averages to public roster JSON or public DOM nodes.
  function adminTeamAverage(team){
    if(!showMmr||!adminGranted || !admin?.players || !team?.players?.length)return '';
    const byId=new Map(admin.players.map(p=>[p.id,p]));
    const registered=team.players.filter(p=>!p.is_placeholder).map(p=>byId.get(p.id)).filter(p=>p && Number.isFinite(Number(p.mmr)));
    if(!registered.length)return '<div class="team-average-mmr" aria-label="Average rating unavailable"><span class="team-average-label">🔒 TEAM AVG</span><strong>Unavailable</strong></div>';
    const average=Math.round(registered.reduce((sum,p)=>sum+Number(p.mmr),0)/registered.length);
    const tooltip=`Current average of ${registered.length} registered ${registered.length===1?'player':'players'}. Temporary substitutes are excluded. Changes after match results are included.`;
    return `<div class="team-average-mmr" title="${safe(tooltip)}" aria-label="Admin only: current team average ${average.toLocaleString()} MMR from ${registered.length} rated players"><span class="team-average-label">🔒 TEAM AVERAGE</span><strong>${average.toLocaleString()} <span>MMR</span></strong><small>${registered.length} rated · Subs excluded</small></div>`;
  }
  // Public preferences are included by Supabase only when an admin enables the
  // visibility setting. Off means NO published position labels, including
  // assigned roles (formerly displayed independently and caused confusion).
  // Never substitute admin-only profiles into this view.
  function livePlayerPositions(member){
    if(!showPublishedPositions()||member?.is_placeholder)return '';
    const primary=member.primary_position||'Unspecified';
    const secondary=member.secondary_position||'Unspecified';
    if(primary==='Unspecified'&&secondary==='Unspecified')return '';
    return `<small class="team-preference">Primary: ${safe(primary)} · Secondary: ${safe(secondary)}</small>`;
  }
  // Assigned roles are session-specific, public court information. They are
  // NOT profile preferences or ratings, which remain admin-only.
  function assignedRole(member){
    if(!showPublishedPositions()||!member?.assigned_position)return '';
    return `<small class="team-assigned-position">🏐 Assigned: ${safe(assignedRoleLabel(member.assigned_position))}</small>`;
  }
  function renderCourts(){
    const e=pub.event;
    const canScore=Boolean(e?.status==='locked'&&(demo||pub.scoreActionsAvailable===true));
    const hasTeams=Boolean(pub.teams?.length);
    const shortcuts=[
      ...(hasTeams?[['court-team-rosters','🏐 Team rosters',''],['court-1-matches','🔵 Court 1 scores','nav-court-blue'],['court-2-matches','🔴 Court 2 scores','nav-court-red']]:[]),
      ...(adminGranted&&e?[['live-private-results','🔒 Private ratings','']]:[]),
      ...(adminGranted?[['checkin-settings','⚙ Session setup','']]:[])
    ];
    const quickNav=shortcuts.length?`<nav class="court-quick-nav" aria-label="Live Courts shortcuts">${shortcuts.map(([target,label,cls])=>`<button type="button" class="${cls}" data-action="court-jump" data-target="${target}">${label}</button>`).join('')}</nav>`:'';
    const earlyRemakeBanner=adminGranted&&e?.status==='locked'&&!fiveRotation()&&!isRoundComplete()?`<section class="early-round-banner" aria-label="Early round controls"><div><strong>Need different teams now?</strong><small>End this round without inventing scores. Any saved scores and MMR stay recorded; everyone stays checked in.</small></div><button type="button" class="btn btn-secondary btn-early-round" data-action="end-round-early">↻ End round early &amp; remake teams</button></section>`:'';
    const roundNextBanner=adminGranted&&isRoundComplete()?`<section class="round-next-banner" aria-label="Next round actions"><div><strong>✅ Round ${Number(e.round_number)||1} complete</strong><small>All ${totalMatchesFor(e)} scores saved. Everyone stays checked in for the next teams.</small></div><div><button type="button" class="btn btn-primary" data-action="next-teams-fast">⚡ Next teams · Same options</button><button type="button" class="btn btn-secondary" data-action="next-round-customize">⚙ Change options</button></div></section>`:'';

    const rolesMissing=fiveRotation()&&(pub.teams||[]).some(t=>(t.players||[]).some(p=>!p.assigned_position));
    const showRoleRepair=adminGranted&&fiveRotation()&&(!showPublishedPositions()||rolesMissing);
    const roleRepair=showRoleRepair?`<section class="rotation-role-repair" role="status"><span>⚠ Assigned positions ${!showPublishedPositions()?'are hidden in this session':'are missing from some published rosters'}.</span><button type="button" class="btn btn-primary btn-small" data-action="enable-rotation-roles">🏐 Show &amp; restore assigned positions</button></section>`:'';
    const rotationBanner=fiveRotation()?`<section class="five-rotation-status" aria-label="Five-team rotation status"><div><strong>🔄 Five-team rotation · Set ${Number(pub.five_rotation.wave)}</strong><small>Two games per set · Random or manual permanent transfers fill open spots; the resting team inherits vacancies</small></div><div class="five-rotation-actions">${adminGranted?`<button type="button" class="btn btn-secondary" data-action="end-round-early">⏹ End rotation early · Remake teams</button><button type="button" class="btn btn-secondary" data-action="manual-rotation-transfers" ${isRotationWaveComplete()?'':'disabled'}>👥 Manual transfers${rotationManualKey===rotationSelectionKey()&&rotationManualPlan.length?` (${rotationManualPlan.length})`:''}</button>`:''}${adminGranted&&isRotationWaveComplete()?`<button type="button" class="btn btn-primary" data-action="rotate-five-teams">↻ Rotate to next games</button>`:isRotationWaveComplete()?'<span class="pill win">Both scores saved · Waiting for organizer</span>':'<span class="pill muted">Score both courts to advance</span>'}</div></section>`:'';
    const title=`<div class="section-top"><div><h2 id="courts-title" class="section-title">Live court rotations</h2><p class="section-sub">${hasTeams?'Blue Court 1 · Red Court 2. Teams first, results and corrections below.':'Get ready for matchday: confirm attendance and publish the teams.'}</p></div><div class="live-courts-actions"><a class="btn btn-small btn-primary" href="./classic-kiosk.html" aria-label="Open fullscreen community kiosk">▣ Tablet kiosk</a><button class="btn btn-small btn-secondary" data-action="view-attendance">👥 Who’s here</button><button class="btn btn-small btn-secondary" data-action="refresh">↻ Refresh</button></div></div>${quickNav}`;
    // Ratings belong ONLY to Live Courts, never to the Admin tab. Keep this block after scores.
    const privateTools=adminGranted?`<div class="courts-admin-section" id="court-admin-tools">${renderPrivateMatchRatings()}</div>`:'';
    if(!e)return `${title}<div class="empty"><strong>No active session</strong><p>Once check-in opens, the court schedule will show here.</p></div>${privateTools}`;
    if(!pub.teams.length)return `${title}${adminGranted&&e.status==='open'?`<div id="team-draft-container">${renderTeamDraft()}</div>`:''}<div class="empty"><span class="empty-icon">🏐</span><strong>Waiting for team assignments</strong><p>${adminGranted?'Check in players and use Preview teams from Check-in.':'Teams will appear here after the organizers finish check-in and publish the round.'}</p></div>${privateTools}`;
    const groups=[1,2].map(court=>{
      const courtIds=fiveRotation()?(court===1?pub.five_rotation.blue_ids:pub.five_rotation.red_ids):null;
      const teams=fiveRotation()?courtIds.map(teamById).filter(Boolean):pub.teams.filter(t=>t.court===court).sort((a,b)=>a.number-b.number);
      const matches=pub.matches.filter(m=>m.court===court&&(!fiveRotation()||Number(m.order)===Number(pub.five_rotation.wave))).sort((a,b)=>a.order-b.order);
      const gamesDone=matches.filter(m=>m.winner_team_id).length;
      const courtTitle=e.court_mode==='split'?(court===1?'Court 01 · Competitive':'Court 02 · Beginner-friendly'):`Court 0${court}`;
      const header=`<div class="court-header"><div><span class="court-color-label">${court===1?'🔵 BLUE COURT':'🔴 RED COURT'}</span><h3>${courtTitle}</h3><p>${courtSizeFor(e,court)}v${courtSizeFor(e,court)} · ${gamesDone}/${matches.length} ${fiveRotation()?'current set matches':'matches'} completed</p></div>${statusPill(gamesDone===matches.length?'DONE':gamesDone>0?'PLAYING':'UP NEXT',gamesDone===matches.length?'win':'muted')}</div>`;
      const roster=`<section class="court court-roster court-roster-${court}" aria-label="${courtTitle} teams">${header}<div class="teams-grid ${teams.length===2?'two-team-layout':''}">${teams.map(t=>`<div class="team"><div class="team-title">${safe(teamName(t))}${showPublishedPositions()?positionWarningIcons(t.players,true):''}</div>${adminTeamAverage(t)}<ul class="team-members">${sortedTeamMembers(t.players).map(p=>p.is_placeholder?`<li class="sub-member"><span>✳ Sub needed</span><span class="sub-member-meta"><small>Open roster slot</small>${showPublishedPositions()&&p.assigned_position?`<small class="sub-required-position">Needed: ${safe(assignedRoleLabel(p.assigned_position))}</small>`:''}</span></li>`:`<li class="team-published-member${showPublishedPositions()?preferenceClass(p,true):''}"${showPublishedPositions()?preferenceTitle(p,true):''}><span class="team-member-name">${safe(p.name)}</span>${assignedRole(p)}${livePlayerPositions(p)}</li>`).join('')}</ul></div>`).join('')}</div></section>`;
      const schedule=`<section id="court-${court}-matches" class="court court-schedule court-schedule-${court}" aria-label="${courtTitle} matches"><div class="court-schedule-head"><h3>${court===1?'🔵 BLUE':'🔴 RED'} · ${courtTitle} · Matches</h3><span>${gamesDone} of ${matches.length} complete</span></div><div class="match-list">${matches.map(m=>renderMatch(m,canScore)).join('')}</div>${scoreCorrectionPanel(court)}</section>`;
      return {roster,schedule};
    });
    return `${title}${rotationBanner}${roleRepair}${roundNextBanner}${earlyRemakeBanner}<div class="court-roster-heading" id="court-team-rosters"><h3>Team assignments</h3><p>${fiveRotation()?'Two teams on each court; the fifth team sits out and may transfer players to fill the next lineup.':'All '+pub.teams.length+' teams on both courts, at a glance.'}</p></div><div class="courts-layout courts-roster-layout">${groups.map(g=>g.roster).join('')}</div>${fiveRotation()?`<section class="five-rotation-bench"><h3>⏳ Sitting out this set</h3><strong>${safe(teamName(teamById(pub.five_rotation.bench_team_id)))}</strong><p>Next transfer brings this team onto Blue Court. Players who transfer out leave yellow Sub needed slots here, and the next resting team can fill them.</p><div class="five-bench-members">${(teamById(pub.five_rotation.bench_team_id)?.players||[]).map(member=>member.is_placeholder?`<span class="five-bench-needed">✳ Sub needed${showPublishedPositions()&&member.assigned_position?`<small>Needed: ${safe(assignedRoleLabel(member.assigned_position))}</small>`:''}</span>`:`<span>${safe(member.name)}${showPublishedPositions()&&member.assigned_position?`<small>${safe(assignedRoleLabel(member.assigned_position))}</small>`:''}</span>`).join('')}</div></section>`:''}${renderPublishedOverflow()}
      <div class="court-matches-heading"><h3>Live matches & results</h3><p>Target ${e.target_score||25} · Win by 2. ${canScore?'Enter final scores directly below each match.':'Follow the match order and final scores.'}</p></div>
      ${canScore?'<div class="courts-community-notice">🏐 <strong>Community scoring is on.</strong> Anyone can record final scores or use Undo/Redo. Double-check the court and teams before saving.</div>':e.status==='locked'&&!demo?'<div class="courts-community-notice" role="alert">⚠ Public scoring is not available yet. Ask an admin to install the V1.32 Supabase SQL update.</div>':''}
      <div class="courts-layout courts-matches-layout">${groups.map(g=>g.schedule).join('')}</div>
      <div class="hint" style="margin-top:15px">${fiveRotation()?'After both scores: rotate to the next two games. The sitting team changes and its players fill vacancies on the entering team.':'Every team plays two games.'} Transferred players join their new team and receive normal match ratings; empty slots remain marked as needed.</div>${privateTools}`;
  }
  // Attendance search uses admin-only profile data, never a public player lookup.
  const nameKey=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().trim();
  // Click/focus with an empty search opens all not-yet-checked-in profiles;
  // typing keeps the original ranked, 10-result name search including "Here" matches.
  function attendanceMatches(){
    if(!adminGranted || !admin?.players || pub?.event?.status!=='open')return [];
    const key=nameKey(attendanceSearch);
    const checked=new Set((pub?.roster||[]).map(p=>p.id));
    if(!key)return admin.players.filter(p=>!checked.has(p.id)).sort((a,b)=>a.name.localeCompare(b.name));
    return admin.players.filter(p=>nameKey(p.name).includes(key)).sort((a,b)=>
      Number(checked.has(a.id))-Number(checked.has(b.id))||
      Number(!nameKey(a.name).startsWith(key))-Number(!nameKey(b.name).startsWith(key))||
      a.name.localeCompare(b.name));
  }
  function attendanceSuggestions(){
    if(!attendanceDropdownOpen || !pub?.event || pub.event.status!=='open')return '';
    const browseAll=!attendanceSearch.trim();
    const matches=attendanceMatches(),top=browseAll?matches:matches.slice(0,10);
    if(!top.length)return browseAll?'<div class="attendance-no-match">✓ All saved players are already checked in. Add a new player from Check-in if needed.</div>':'<div class="attendance-no-match">No saved players match. Create their profile in the Admin tab, then return to Check-in.</div>';
    const checked=new Set(pub.roster.map(p=>p.id));
    const full=!canCheckInMore();
    const summary=browseAll?`<div class="attendance-browse-heading" role="status">${matches.length} available player${matches.length===1?'':'s'} · Scroll and tap to check in</div>`:'';
    return `${summary}${top.map((p,i)=>{
      const present=checked.has(p.id),disabled=present||full;
      return `<button id="attendance-option-${i}" class="attendance-option ${i===attendanceActive?'selected':''}" type="button" role="option" aria-selected="${i===attendanceActive}" data-action="attendance-select" data-player="${safe(p.id)}" ${disabled?'disabled':''}>
        <span class="attendance-option-main"><strong>${safe(p.name)}</strong><small>${safe(p.position||'Unspecified')}</small></span>
        <span class="attendance-option-action ${present?'already-here':''}">${present?'✓ Here':full?'Full · check Match Options':'＋ Check in'}</span>
      </button>`;
    }).join('')}${!browseAll&&matches.length>top.length?`<div class="attendance-results-note">Showing 10 of ${matches.length} matches. Keep typing to narrow the list.</div>`:''}`;
  }
  function updateAttendanceSuggestions(){
    const input=$('#attendance-search'),result=$('#attendance-results'),browse=$('#attendance-browse-all');
    if(!input || !result)return;
    const visible=attendanceDropdownOpen&&pub?.event?.status==='open'&&adminGranted;
    result.hidden=!visible;
    result.innerHTML=visible?attendanceSuggestions():'';
    input.setAttribute('aria-expanded',String(visible));
    if(browse){browse.setAttribute('aria-expanded',String(visible&&!attendanceSearch.trim()));browse.setAttribute('aria-pressed',String(visible&&!attendanceSearch.trim()));}
    const option=$(`#attendance-option-${attendanceActive}`);
    if(option && !option.disabled)input.setAttribute('aria-activedescendant',option.id);
    else input.removeAttribute('aria-activedescendant');
  }
  // Private, live attendance totals. Count only a checked-in player's PRIMARY
  // position; secondary/Flex preferences must not double-count a participant.
  function renderCheckedInPositionCounts(){
    const profiles=new Map((admin?.players||[]).map(player=>[player.id,player]));
    const counts=new Map(POSITIONS.map(position=>[position,0]));
    for(const attendee of pub?.roster||[]){
      const position=normalizePosition(profiles.get(attendee.id)?.position);
      counts.set(position,counts.get(position)+1);
    }
    const names={'Unspecified':'Unspecified','Setter':'Setter','Outside Hitter':'Outside','Opposite':'Opposite','Middle Blocker':'Middle','Libero':'Libero','Flex':'Flex'};
    const labels={'Unspecified':'Not specified','Setter':'Setter','Outside Hitter':'Outside Hitter','Opposite':'Opposite','Middle Blocker':'Middle Blocker','Libero':'Libero','Flex':'Flex'};
    return `<section class="attendance-position-summary" aria-label="Checked-in players by primary position" aria-live="polite">
      <div class="attendance-position-summary-head"><strong>Positions here</strong><small>Primary position only · ${pub?.roster?.length||0} total</small></div>
      <div class="attendance-position-chips">${POSITIONS.map(position=>`<span class="attendance-position-chip" title="${safe(labels[position])}: ${counts.get(position)} checked in" aria-label="${safe(labels[position])}: ${counts.get(position)} checked in"><span>${safe(names[position])}</span><b>${counts.get(position)}</b></span>`).join('')}</div>
    </section>`;
  }
  // Bulk registration import: matched IDs are suggestions until an admin checks
  // a box. Possible/ambiguous names are NEVER preselected automatically.
  function bulkMatcher(){return window.RallyRegistrationMatch;}
  function bulkRematch(preserve=false){
    const matcher=bulkMatcher();if(!matcher)return;
    const parsed=matcher.parseNames(bulkRegistrationText);
    const old=new Map(preserve?bulkRegistrationRows.map(row=>[matcher.normalize(row.name),row]):[]);
    const profiles=admin?.players||[];
    bulkIgnoredDuplicates=parsed.duplicates;
    bulkRegistrationRows=parsed.names.slice(0,120).map((name,index)=>{
      const result=matcher.match(name,profiles),prior=old.get(matcher.normalize(name));
      const previousProfile=profiles.find(p=>p.id===prior?.selectedId);
      const manuallyResolved=Boolean(prior?.manual && previousProfile);
      const selectedId=manuallyResolved?prior.selectedId:result.suggestedId;
      const status=manuallyResolved?'manual':result.status;
      return {key:index,name,status,selectedId,selected:manuallyResolved?prior.selected===true:result.status==='matched',manual:manuallyResolved,candidates:result.candidates};
    });
  }
  function bulkOpen(){
    if(!adminGranted||pub?.event?.status!=='open')return;
    const dialog=document.getElementById('registration-bulk-dialog');if(!dialog)return;
    if(!dialog.open)dialog.showModal();
    bulkRematch(true);
    const area=document.getElementById('bulk-registration-text');
    if(area)area.value=bulkRegistrationText;
    renderBulkRegistrationRows();
  }
  function bulkClose(){document.getElementById('registration-bulk-dialog')?.close();}
  function bulkRowGroup(row){
    // A fuzzy guess isn't resolved just because the suggested player is here.
    if(row.status==='review'&&!row.manual)return 'review';
    if(row.selectedId&&(pub?.roster||[]).some(p=>p.id===row.selectedId))return 'already';
    if(row.manual||row.status==='matched')return 'matched';
    return 'unmatched';
  }
  function renderBulkRegistrationRows(){
    const target=document.getElementById('bulk-registration-results');if(!target)return;
    const profiles=(admin?.players||[]).slice().sort((a,b)=>a.name.localeCompare(b.name));
    const byId=new Map(profiles.map(p=>[p.id,p]));
    const checked=new Set((pub?.roster||[]).map(p=>p.id));
    const rows=bulkRegistrationRows;
    const groups={matched:[],review:[],unmatched:[],already:[]};
    rows.forEach(row=>groups[bulkRowGroup(row)].push(row));
    const enabled=rows.filter(row=>row.selected&&row.selectedId&&!checked.has(row.selectedId));
    const ids=enabled.map(row=>row.selectedId);
    const duplicates=new Set(ids.filter((id,index)=>ids.indexOf(id)!==index));
    const available=Math.max(0,(pub?.event?.overflow_enabled===true?MAX_DAILY_CHECKINS:pub?.event?.capacity||0)-checked.size);
    const tooMany=enabled.length>available;
    function chooser(row){
      const current=row.selectedId||'';
      const best=row.candidates||[];
      const ordered=[...best.map(x=>byId.get(x.id)).filter(Boolean),...profiles.filter(p=>!best.some(x=>x.id===p.id))];
      return `<label class="bulk-choice-label">${row.status==='unmatched'&&!row.manual?'Find an existing profile':'Profile to check in'}<select class="field bulk-choice" data-row="${row.key}" aria-label="Match ${safe(row.name)} to an existing player"><option value="">— Choose a player —</option>${ordered.map(p=>`<option value="${safe(p.id)}" ${p.id===current?'selected':''}>${safe(p.name)}${best.some(x=>x.id===p.id)?' · Suggested':''}</option>`).join('')}</select></label>`;
    }
    const cards=(data)=>data.map(row=>{
      const profile=byId.get(row.selectedId),already=Boolean(profile&&checked.has(profile.id)),selected=row.selected&&!already;
      const conflict=selected&&duplicates.has(row.selectedId);
      const type=bulkRowGroup(row);
      const matchLabel=type==='matched'?(row.manual?'Manually matched':'Confident match'):type==='already'?'Already checked in':type==='review'?'Review suggested match':'No matching profile found';
      return `<div class="bulk-person ${conflict?'bulk-person-duplicate':''}" data-bulk-row="${row.key}">
        <div class="bulk-person-head"><div><strong>${safe(row.name)}</strong><small>${safe(matchLabel)}</small></div>
          ${type==='already'||already?'<span class="bulk-already">✓ Here</span>':row.selectedId?`<label class="bulk-tick"><input type="checkbox" class="bulk-select" data-row="${row.key}" ${selected?'checked':''} ${!profile?'disabled':''} /> <span>Check in</span></label>`:''}
        </div>
        ${profile?`<div class="bulk-match-name">→ ${safe(profile.name)} <small>· ${safe(profile.position||'Unspecified')}</small></div>`:''}
        ${['review','unmatched'].includes(type)||row.manual?chooser(row):''}
        ${type==='unmatched'?`<button type="button" class="btn btn-small btn-secondary" data-action="bulk-create-profile" data-row="${row.key}">＋ Create new profile for ${safe(row.name)}</button>`:''}
        ${conflict?'<span class="bulk-warning">This profile is selected twice. Choose a different match.</span>':''}
      </div>`;
    }).join('');
    const section=(title,items,cls,desc)=>items.length?`<section class="bulk-group ${cls}"><div class="bulk-group-title"><strong>${title}</strong><span>${items.length}</span></div><p>${desc}</p><div class="bulk-group-list">${cards(items)}</div></section>`:'';
    const summary=`<div class="bulk-summary" aria-live="polite"><span>${rows.length} registration names</span><span>${groups.matched.length} matched</span><span>${groups.review.length} to review</span><span>${groups.unmatched.length} not found</span>${bulkIgnoredDuplicates?`<span>${bulkIgnoredDuplicates} duplicate line(s) skipped</span>`:''}</div>`;
    const note=duplicates.size?'<p class="bulk-error" role="alert">One saved profile was selected for more than one registration name. Resolve the duplicate before checking in.</p>':tooMany?`<p class="bulk-error" role="alert">${enabled.length} selected, but only ${available} attendance spot(s) remain. Enable Overflow Players in Match Options or reduce the selection.</p>`:!rows.length?'<p class="subtle">Paste registered names, one per line, then select <strong>Match names</strong>. You can also import a screenshot.</p>':'';
    target.innerHTML=summary+note+
      section('Ready to check in',groups.matched,'bulk-group-ready','Confident matches are selected. Verify the saved profile before checking in.')+
      section('Possible matches · please confirm',groups.review,'bulk-group-review','These are only suggestions. Check the box to approve the match, or choose a different profile.')+
      section('Names not found',groups.unmatched,'bulk-group-missing','Check spelling, select an existing profile, or create a new player profile without losing this list.')+
      section('Already checked in',groups.already,'bulk-group-already','These players are already here and will not be checked in twice.');
    const submit=document.getElementById('bulk-checkin-apply');
    if(submit){submit.disabled=bulkProcessing||!enabled.length||tooMany||Boolean(duplicates.size);submit.textContent=bulkProcessing?'Checking in…':`✓ Check in ${enabled.length} selected`;} 
    const count=document.getElementById('bulk-selected-count');if(count)count.textContent=`${enabled.length} selected · ${available} spots available`;
  }
  async function bulkApplyCheckins(){
    if(bulkProcessing||mutating||!adminGranted||pub?.event?.status!=='open')return;
    const here=new Set((pub.roster||[]).map(p=>p.id));
    const ids=bulkRegistrationRows.filter(row=>row.selected&&row.selectedId&&!here.has(row.selectedId)).map(row=>row.selectedId);
    const limit=Math.max(0,(pub.event.overflow_enabled===true?MAX_DAILY_CHECKINS:pub.event.capacity)-here.size);
    if(!ids.length||ids.length>limit||new Set(ids).size!==ids.length){renderBulkRegistrationRows();return;}
    bulkProcessing=true;mutating=true;renderBulkRegistrationRows();
    let added=0;const errors=[];
    try{
      // Reuse the same authenticated, server-validated check-in API used by
      // individual check-ins. Sequential submission avoids capacity races.
      for(const pid of ids){
        try{await api.checkIn(pid);added++;}
        catch(e){errors.push(`${(admin.players||[]).find(p=>p.id===pid)?.name||'Player'}: ${errText(e)}`);}
      }
    }finally{
      mutating=false;bulkProcessing=false;
      await refresh(true);
      bulkRematch(true);
      renderBulkRegistrationRows();
      if(added)flash(`${added} player${added===1?'':'s'} checked in from registration.`);
      if(errors.length){flash(`${errors.length} check-in(s) failed: ${errors.slice(0,2).join(' | ')}`,true);}
    }
  }
  async function bulkImportScreenshot(file){
    if(!file||!adminGranted)return;
    const notice=document.getElementById('bulk-ocr-status');
    if(!/^image\//.test(file.type)){if(notice)notice.textContent='Choose a PNG, JPEG, or other image file.';return;}
    if(file.size>12*1024*1024){if(notice)notice.textContent='Image is too large (12 MB maximum).';return;}
    if(notice)notice.textContent='Reading screenshot locally in your browser…';
    const button=document.getElementById('bulk-screenshot');if(button)button.disabled=true;
    try{
      if(!window.Tesseract){
        await new Promise((resolve,reject)=>{
          const script=document.createElement('script');
          script.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
          script.async=true;script.onload=resolve;script.onerror=()=>reject(Error('Screenshot reader could not load. Paste names instead.'));
          document.head.appendChild(script);
        });
      }
      const url=URL.createObjectURL(file);
      const img=await new Promise((resolve,reject)=>{
        const picture=new Image();picture.onload=()=>resolve(picture);picture.onerror=()=>reject(Error('Could not open screenshot.'));
        picture.src=url;
      }).finally(()=>URL.revokeObjectURL(url));
      // Two-column registration websites are read one column at a time.
      const columns=img.width>=550?2:1;const texts=[];
      for(let column=0;column<columns;column++){
        const canvas=document.createElement('canvas');canvas.width=Math.ceil(img.width/columns);canvas.height=img.height;
        canvas.getContext('2d').drawImage(img,column*canvas.width,0,canvas.width,img.height,0,0,canvas.width,canvas.height);
        const recognized=await window.Tesseract.recognize(canvas,'eng');
        texts.push(String(recognized?.data?.text||''));
      }
      const matcher=bulkMatcher(),names=matcher.parseNames(texts.join('\n')).names;
      if(!names.length)throw Error('No names recognized. Try copying names as text instead.');
      const original=matcher.parseNames(bulkRegistrationText).names;
      bulkRegistrationText=[...original,...names].join('\n');
      const area=document.getElementById('bulk-registration-text');if(area)area.value=bulkRegistrationText;
      bulkRematch();renderBulkRegistrationRows();
      if(notice)notice.textContent=`Found ${names.length} possible name lines. Please review OCR spelling and matches before checking in.`;
    }catch(e){if(notice)notice.textContent=errText(e);}finally{if(button)button.disabled=false;}
  }
  function renderAttendance(){
    const e=pub?.event;
    if(!e)return '';
    const editable=e.status==='open',checked=pub.roster||[],all=admin?.players||[],checkedIds=new Set(checked.map(p=>p.id));
    const here=checked.slice().sort((a,b)=>a.name.localeCompare(b.name));
    const checkedList=here.length?here.map(p=>`<div class="attendance-person"><div class="attendance-person-info"><span class="attendance-person-name">${safe(p.name)}</span><span class="attendance-person-position">${safe(all.find(a=>a.id===p.id)?.position||'Unspecified')}</span></div>${editable?`<button class="attendance-remove" type="button" data-action="attendance-remove" data-player="${safe(p.id)}" aria-label="Remove ${safe(p.name)} from check-in">Remove</button>`:'<span class="attendance-here-mark">✓ Here</span>'}</div>`).join(''):'<div class="attendance-no-checkins">Nobody has checked in yet. Find a registered player above.</div>';
    return `<section class="panel admin-attendance" id="admin-attendance"><div class="panel-head"><h3>✓ Who showed up?</h3>${statusPill(editable?'Taking attendance':'Attendance locked',editable?'win':'muted')}</div>
      <p class="subtle">Check in players from your saved profiles. Check-ins remain for all rounds today. Only checked-in players are eligible for team creation.</p>
      <div class="attendance-stats"><div><strong>${checked.length}</strong><span>Here today</span></div><div><strong>${Math.max(0,all.length-checked.length)}</strong><span>Not checked in</span></div><div><strong>${Math.max(0,e.capacity-checked.length)}</strong><span>Open team spots</span></div></div>
      ${renderCheckedInPositionCounts()}
      ${editable?`<div class="bulk-attendance-shortcut"><div><strong>Registration list ready?</strong><small>Match names from your signup website and check in multiple players in one go.</small></div><button type="button" class="btn btn-secondary" data-action="open-bulk-registration">☑ Bulk check-in from registration</button></div>`:''}
      ${e.overflow_enabled?`<p class="hint overflow-checkin-note">⏳ Overflow mode is ON. ${Math.max(0,checked.length-e.capacity)} of ${checked.length} players will wait this round if teams are made now. Players are randomly redrawn for every new preview; all stay checked in.</p>`:''}
      ${editable?`<div class="attendance-find"><label class="label-input" for="attendance-search">Find a player to check in</label><div class="attendance-search-wrap"><span class="attendance-search-icon" aria-hidden="true">⌕</span><input id="attendance-search" type="search" class="field" placeholder="Search players…" value="${safe(attendanceSearch)}" autocomplete="off" spellcheck="false" aria-autocomplete="list" aria-controls="attendance-results" aria-expanded="${Boolean(attendanceDropdownOpen)}" aria-describedby="attendance-search-hint" role="combobox" aria-label="Find registered player" /><button id="attendance-browse-all" class="attendance-browse-toggle" type="button" data-action="attendance-browse-all" aria-controls="attendance-results" aria-expanded="${Boolean(attendanceDropdownOpen&&!attendanceSearch.trim())}" aria-pressed="${Boolean(attendanceDropdownOpen&&!attendanceSearch.trim())}">☷ All available</button><div class="attendance-results" id="attendance-results" role="listbox" aria-label="Available and matching player profiles" ${attendanceDropdownOpen?'':'hidden'}>${attendanceSuggestions()}</div></div><p class="attendance-search-hint" id="attendance-search-hint">Tap the field or <strong>All available</strong> to browse every unchecked player, or type to search. Tap <strong>＋ Check in</strong> or use ↓ and Enter.</p></div>`:'<div class="hint">Teams are currently playing. Attendance changes reopen after this round ends.</div>'}
      <div class="attendance-list-head"><div><h4>Checked-in players</h4><span class="small-caps">${here.length} of ${all.length} profiles</span></div>${editable?'<span class="attendance-hint">Tap Remove if someone leaves</span>':''}</div>
      <div class="attendance-checked-list">${checkedList}</div>
    </section>`;
  }
  function renderAddPlayerForm(){const active=pub.event?.status==='open',full=active&&!canCheckInMore();return `<section class="panel admin-section admin-add-player"><div class="panel-head"><h3>＋ Add a player</h3>${statusPill('Admin only','muted')}</div><p class="subtle">Set the player's initial skill and preferred position once. Primary position determines the leaderboard category. Enable position balancing under Live Courts to consider primary and secondary positions when generating teams.</p>
      <form id="add-player-form" class="form-stack">
        <div><label class="label-input" for="add-name">Player name</label><input class="field" id="add-name" name="name" placeholder="First name + last initial" minlength="2" maxlength="45" autocomplete="off" required /></div>
        <div class="form-two-columns"><div><label class="label-input" for="add-tier">Initial skill level</label><select class="field" name="tier" id="add-tier"><option value="beginner" selected>Beginner${showMmr?' · 1000 MMR':''}</option><option value="intermediate">Intermediate${showMmr?' · 1200 MMR':''}</option><option value="advanced">Advanced${showMmr?' · 1500 MMR':''}</option>${showMmr?'<option value="custom">Custom MMR · for outliers</option>':''}</select></div>
        <div><label class="label-input" for="add-position">Preferred position</label><select class="field" name="position" id="add-position">${positionOptions('Unspecified')}</select></div></div><div id="new-player-custom-mmr" class="custom-mmr-group" hidden><label class="label-input" for="add-custom-mmr">Custom starting MMR (500–2500)</label><input class="field" type="number" name="custom_mmr" id="add-custom-mmr" min="500" max="2500" step="1" value="1200" disabled /><p class="subtle">For players whose ability falls outside the three starting presets. Only admins can see ratings.</p></div><div><label class="label-input" for="add-secondary-position">Secondary position (optional)</label><select class="field" name="secondary_position" id="add-secondary-position">${positionOptions('Unspecified')}</select></div><p class="subtle">Flex as a secondary position means this player can cover any on-court role. Their primary position stays preferred.</p><div><label class="label-input" for="add-gender">Gender (optional · admin only)</label><select class="field" name="gender" id="add-gender">${genderOptions()}</select></div>
        ${active?(full?'<p class="hint" role="status">Check-in is full. You can create this player’s profile now. Enable Overflow Players in Match Options or remove an absent attendee to check them in.</p>':'<label class="check-inline"><input type="checkbox" name="checkin" checked /> Check into the current session now</label>'):''}
        <button class="btn btn-primary btn-full" type="submit">＋ Create player profile</button>
      </form></section>`;}
  function renderAdmin(){if(!demo&&!user)return `<section class="panel" style="max-width:500px;margin:0 auto"><div class="panel-head"><h3 id="admin-title">Admin sign-in</h3>${statusPill('Private','muted')}</div><p class="subtle">Player profiles, attendance, team assignments, ratings, and event settings require admin access. Anyone can enter or correct match scores from Live Courts.</p><form id="login-form" class="form-stack"><div><label for="admin-email" class="label-input">Email</label><input id="admin-email" class="field" type="email" name="email" placeholder="you@example.com" autocomplete="username" required /></div><div><label for="admin-password" class="label-input">Password</label><input id="admin-password" class="field" type="password" name="password" autocomplete="current-password" required /></div><button type="submit" class="btn btn-primary btn-full">Sign in securely</button></form><p class="subtle">Admins are approved in Supabase, not through a hardcoded website password.</p></section>`;
    if(!adminGranted)return `<section class="panel"><div class="panel-head"><h3 id="admin-title">Admin permission required</h3></div><p>Your Supabase account is signed in but is not authorized in <code>vmm_admins</code>. Ask the database owner to add this account.</p><button data-action="logout" class="btn btn-secondary">Sign out</button></section>`;
    const header=`<div class="section-top"><div><h2 id="admin-title" class="section-title">Player administration</h2><p class="section-sub">${demo?'Private sandbox · approved admin':`Signed in as ${safe(user?.email||'admin')}`}</p></div>${!demo?'<button class="btn btn-small btn-secondary" data-action="logout">Sign out</button>':''}</div>`;
    const activeBrand=demo?(demoBrand||siteBrand):siteBrand;
    const brandPanel=`<section class="panel admin-section site-brand-settings" aria-label="Admin site appearance controls"><div class="panel-head"><h3>🎨 Website theme</h3>${statusPill('Admin only','muted')}</div><p class="subtle">Choose the look everyone sees. The current RallyRank design is preserved. The COS Volleyball theme uses the same event logo and court photo as Colorado Springs Pickup Volleyball, plus navy, teal, and cyan. Visitors can still choose their own light/dark mode.</p><div class="brand-choice-grid"><button type="button" class="brand-choice ${activeBrand==='rallyrank'?'is-selected':''}" data-action="site-brand" data-brand="rallyrank" aria-pressed="${activeBrand==='rallyrank'}"><span class="brand-swatch brand-swatch-original"><i></i><b></b><i></i></span><strong>Original RallyRank</strong><small>Classic navy &amp; red</small><span class="brand-selected">${activeBrand==='rallyrank'?'✓ Currently selected':'Select design →'}</span></button><button type="button" class="brand-choice ${activeBrand==='cos'?'is-selected':''}" data-action="site-brand" data-brand="cos" aria-pressed="${activeBrand==='cos'}"><span class="brand-swatch brand-swatch-cos"><i></i><b></b><i></i></span><strong>COS Volleyball · Event Look</strong><small>Deep navy &amp; teal</small><span class="brand-selected">${activeBrand==='cos'?'✓ Currently selected':'Select design →'}</span></button></div><p class="site-brand-note">${demo?'Practice-only: this theme change stays in Demo Mode and does not update your live website.':brandError?'⚠ Site-wide setting unavailable. Run supabase/upgrade-v1.17.sql before changing the design.':'Changes are saved for all visitors. Only approved admins can change the design.'}</p></section>`;
    const ratings=`<section class="panel admin-section admin-edit-profiles"><div class="panel-head"><h3>Edit player profiles</h3><div class="button-row"><span class="small-caps">${admin?.players?.length||0} registered</span><button type="button" class="btn btn-small btn-secondary" data-action="toggle-mmr" aria-pressed="${showMmr}">${showMmr?'🙈 Hide MMR':'👁 Show MMR'}</button></div></div><p class="subtle">By default only the first <strong>5 players</strong> appear below. Use <strong>Show all</strong> to expand or search to find anyone. Ratings stay private to admins.</p>${renderPlayerRatings(false)}</section>`;
    const finishPanel=pub?.event?`<details class="admin-finish-session" id="admin-finish-session"><summary>🔐 Finish today's session <span>Protected · Admin only</span></summary><div class="panel admin-finish-panel"><h3>End today's matchday</h3><p>Session: <strong>${safe(pub.event.title)}</strong> · ${safe(niceDate(pub.event.date))} · Round ${pub.event.round_number}. Completing the session removes the live court schedule for visitors. Saved scores, player profiles, and MMR remain recorded.</p><p class="warning">Only finish after you're done playing for the day. To prevent accidental taps, you'll need to type FINISH to confirm.</p><button type="button" class="btn btn-danger" data-action="finish-session-confirm">Finish session securely</button></div></details>`:'';
    return `${header}${finishPanel}<div class="admin-grid"><div>${renderAddPlayerForm()}</div><div>${ratings}</div></div><details class="website-settings"><summary>🎨 Website appearance <span>Original / COS theme</span></summary>${brandPanel}</details>`;
  }
  // V1.43: one-tap, accessible session settings. Each choice saves immediately.
  function settingsChoice(setting,value,label,current,disabled=false,extra=''){
    const selected=String(value)===String(current);
    return `<button type="button" class="session-choice${selected?' is-selected':''}" data-action="settings-choice" data-setting="${safe(setting)}" data-value="${safe(value)}" aria-pressed="${selected}" ${disabled?'disabled':''} ${extra}>${safe(label)}${selected?'<span aria-hidden="true" class="session-choice-check">✓</span>':''}</button>`;
  }
  function settingsRow(label,buttons,note=''){
    return `<div class="session-setting-row"><strong>${label}</strong><div class="session-choice-row">${buttons}</div>${note?`<small>${note}</small>`:''}</div>`;
  }
  function renderSessionManagement(){
    if(!adminGranted||!pub?.event)return '<p class="subtle">No active session. Start today from Check-in.</p>';
    const e=pub.event,open=e.status==='open',positions=admin?.position_balance===true,ignoreMmr=admin?.ignore_mmr===true;
    const attending=(pub?.roster||[]).length;
    const court=(c)=>{
      const size=courtSizeFor(e,c),count=courtCountFor(e,c);
      return `<section class="session-court-block session-court-${c}" aria-label="Court ${c} configuration"><div class="session-court-head"><strong>${c===1?'🔵 Blue Court 1':'🔴 Red Court 2'}</strong><span>${size*count} player spots</span></div>${settingsRow('Players per team',[2,3,4,5,6].map(n=>settingsChoice('size'+c,n,`${n}v${n}`,size,!open)).join(''))}${settingsRow('Teams per court',[2,3].map(n=>settingsChoice('count'+c,n,`${n} teams`,count,!open)).join(''))}</section>`;
    };
    const mode=e.court_mode==='split'?'split':'mixed';
    const section=(name,contents,note='')=>`<section class="session-settings-group"><h3>${name}</h3>${contents}${note?`<p class="session-settings-note">${note}</p>`:''}</section>`;
    const yesNo=(key,current,disabled=false)=>settingsChoice(key,'true','On',current,disabled)+settingsChoice(key,'false','Off',current,disabled);
    return `<div class="session-settings-overview"><strong>${safe(e.title)}</strong><span>${safe(niceDate(e.date))} · Round ${Number(e.round_number)||1} · ${attending}/${e.capacity} checked in</span><span class="${open?'session-open':'session-locked'}">${open?'● Changes save automatically':'🔒 Team settings locked while matches are live'}</span></div>
      ${section('Court format',`<div class="session-court-grid">${court(1)}${court(2)}</div><p class="session-capacity-note">${e.capacity} total player spots · ${totalTeamsFor(e)} teams · ${rotationIsConfigured(e)?'five-team rotation (2 games per set)':totalMatchesFor(e)+' matches per round'}</p>`, e.overflow_enabled?'Changing capacity will adjust the random overflow count; checked-in players remain.':'Court sizes and team counts take effect immediately. Enable Overflow Players first to use a smaller format without removing check-ins.')}
      ${section('Match & court rules',settingsRow('Target score',[15,21,25].map(n=>settingsChoice('score',n,`${n} points`,Number(e.target_score)||25,!open)).join(''),'Win by two points.')+settingsRow('Court balancing',settingsChoice('mode','mixed','🏐 Mixed',mode,!open)+settingsChoice('mode','split','🏆 Competitive / beginner',mode,!open||ignoreMmr),'Competitive / beginner courts require MMR.'))}
      ${section('Five-team continuous rotation',settingsRow('Rotate 5 fixed teams across both courts',yesNo('fiveRotation',rotationIsConfigured(e),!open||!(courtCountFor(e,1)===2&&courtCountFor(e,2)===3&&courtSizeFor(e,1)===6&&courtSizeFor(e,2)===6)),'Requires Blue 2 teams + Red 3 teams, both 6v6. Team 5 sits first; after the first two scores, results determine who crosses courts. Later transfers use consecutive court appearances. One-click Rotate to next games after both scores are recorded.'))}
      ${section('Overflow (optional)',settingsRow('Allow check-ins above court capacity',yesNo('overflow',e.overflow_enabled===true,!open),'OFF by default. When ON, everyone stays checked in and the app randomly chooses who plays each round. Extra players appear in an overflow group. Limit: 96 checked in per day.'))}
      ${section('Team balancing',settingsRow('Balance by volleyball position',yesNo('positions',positions,!open),'When off, assigned positions and missing-specialist icons stay hidden.')+settingsRow('Balance women across teams',yesNo('gender',admin?.gender_balance===true,!open))+settingsRow('Ignore MMR for team creation',yesNo('mmr',ignoreMmr,!open),'Scores still update MMR. This only changes team sorting.'))}
      ${section('Display',settingsRow('Team names',settingsChoice('name','numbers','Team 1–6',e.team_naming_mode||'numbers')+settingsChoice('name','funny','Funny names',e.team_naming_mode||'numbers'),'Blue uses Team 1–3; Red uses Team 4–6.')+settingsRow('Show positions on Live Courts & kiosk',yesNo('prefVisibility',e.show_player_positions===true,!positions),'Off: names only on published Live Courts/kiosk; preview still shows assigned roles but hides primary/secondary preferences. On: reveal position details.'))}
      ${!open?`<p class="session-settings-note">${isRoundComplete()?'All matches are complete. Choose Next round · Edit rules to archive the results and unlock these options.':'Complete all match scores to unlock settings for the next round.'} Finish Session remains protected under Admin.</p>`:''}`;
  }
  function updateSessionDialogFooter(){
    const footer=document.querySelector('#checkin-settings .session-dialog-footer');
    if(!footer)return;
    const e=pub?.event,ready=e?.status==='open'&&(pub?.roster?.length||0)>=minimumPlayersFor(e)&&(pub?.roster?.length||0)<=e.capacity;
    const complete=isRoundComplete();
    footer.innerHTML=`<span>${e?.status==='open'?'✓ Changes save instantly. No Save button required.':complete?'✓ All scores recorded. Check-ins and your rules will carry over.':'🔒 Court rules can be changed between rounds.'}</span><div class="session-dialog-actions">${e?.status==='open'?`<button type="button" class="btn btn-primary btn-small" data-action="dialog-make-teams" ${ready?'':'disabled'}>⚡ Make teams</button>`:complete?`<button type="button" class="btn btn-primary btn-small" data-action="next-round-customize">Next round · Edit rules</button>`:''}<button type="button" class="btn btn-secondary btn-small" data-action="close-session-settings">Close</button></div>`;
  }
  function syncSessionSettingsDialog(){
    const dialog=document.getElementById('checkin-settings');
    if(!dialog?.open)return;
    if(!adminGranted||!pub?.event){dialog.close();return;}
    const body=dialog.querySelector('#session-dialog-content');
    if(!body)return;
    const scroll=body.scrollTop;
    const focused=dialog.contains(document.activeElement)?document.activeElement:null;
    const setting=focused?.dataset?.setting,value=focused?.dataset?.value;
    body.innerHTML=renderSessionManagement();
    updateSessionDialogFooter();
    body.scrollTop=scroll;
    if(setting!==undefined){
      const match=[...body.querySelectorAll('[data-action="settings-choice"]')].find(x=>x.dataset.setting===setting&&x.dataset.value===value);
      match?.focus({preventScroll:true});
    }
  }
  function openSessionSettings(){
    if(!adminGranted||!pub?.event)return;
    const dialog=document.getElementById('checkin-settings');
    if(!dialog)return;
    if(!dialog.open){dialog.showModal();}
    syncSessionSettingsDialog();
    dialog.querySelector('.session-dialog-close')?.focus({preventScroll:true});
  }
  async function applySessionChoice(setting,value){
    if(!adminGranted||!pub?.event||mutating)return;
    const e=pub.event,open=e.status==='open';
    const sizes=[courtSizeFor(e,1),courtSizeFor(e,2)],counts=[courtCountFor(e,1),courtCountFor(e,2)];
    if(['size1','size2','count1','count2'].includes(setting)){
      if(!open)return;
      const index=Number(setting.slice(-1))-1,n=Number(value);
      if(setting.startsWith('size')){if(!Number.isInteger(n)||n<2||n>6)return;sizes[index]=n;}
      else{if(![2,3].includes(n))return;counts[index]=n;}
      const capacity=sizes[0]*counts[0]+sizes[1]*counts[1];
      if(capacity<(pub?.roster||[]).length&&e.overflow_enabled!==true){flash(`That choice has ${capacity} spots, but ${(pub?.roster||[]).length} are checked in. Enable Overflow Players first, or remove absent check-ins.`,true);return;}
      const same=setting.startsWith('size')?sizes.every((n,i)=>n===courtSizeFor(e,i+1)):counts.every((n,i)=>n===courtCountFor(e,i+1));
      if(same)return;
      const saved=await act(()=>setting.startsWith('size')?api.setCourtSizes(e.id,...sizes):api.setCourtTeamCounts(e.id,...counts),`Saved: Blue ${sizes[0]}v${sizes[0]} × ${counts[0]} teams; Red ${sizes[1]}v${sizes[1]} × ${counts[1]} teams. ${capacity} spots.`);
      if(saved){discardDraft();draftStale=true;}
      else await refresh(true);
      return;
    }
    if(setting==='fiveRotation'){const enabled=value==='true';if(rotationIsConfigured(e)===enabled)return;const saved=await act(()=>api.setFiveRotation(e.id,enabled),enabled?'Five-team continuous rotation ON. Team 5 sits out first.':'Normal 2+3 court schedule restored.');if(saved){discardDraft();draftStale=true;}return;}
    if(setting==='overflow'){const enabled=value==='true';if(e.overflow_enabled===enabled)return;await act(()=>api.setOverflowMode(e.id,enabled),enabled?'Overflow enabled. Every team preview randomly selects who plays.':'Overflow disabled. Attendance must fit available team spots.');return;}
    if(setting==='name'){
      if(!['numbers','funny'].includes(value)||e.team_naming_mode===value)return;
      await act(()=>api.setTeamNamingMode(e.id,value),value==='funny'?'Funny names now displayed.':'Numbered team names now displayed.');return;
    }
    if(setting==='prefVisibility'){
      if(admin?.position_balance!==true)return;
      const enabled=value==='true';if(e.show_player_positions===enabled)return;
      await act(()=>api.setShowPlayerPositions(e.id,enabled),enabled?'Positions now shown on Live Courts and kiosk.':'Positions hidden on Live Courts and kiosk.');return;
    }
    if(!open)return;
    if(setting==='mode'){
      if(!['mixed','split'].includes(value)||e.court_mode===value)return;
      if(value==='split'&&admin?.ignore_mmr===true){flash('Competitive / beginner court mode needs MMR enabled.',true);return;}
      await act(()=>api.setCourtMode(e.id,value),'Court balancing updated.');return;
    }
    if(setting==='score'){
      const n=Number(value);if(![15,21,25].includes(n)||Number(e.target_score||25)===n)return;
      await act(()=>api.setTargetScore(e.id,n),`Matches now play to ${n}, win by two.`);return;
    }
    const enabled=value==='true';
    if(!['gender','positions','mmr'].includes(setting))return;
    const current=setting==='gender'?admin?.gender_balance===true:setting==='positions'?admin?.position_balance===true:admin?.ignore_mmr===true;
    if(current===enabled)return;
    const jobs={gender:()=>api.setGenderBalance(e.id,enabled),positions:()=>api.setPositionBalance(e.id,enabled),mmr:()=>api.setIgnoreMmr(e.id,enabled)};
    await act(jobs[setting],`${setting==='gender'?'Gender balance':setting==='positions'?'Position balance':'Ignore MMR'} ${enabled?'enabled':'disabled'}.`);
  }
  function renderPrivateMatchRatings(){
    if(!adminGranted || !pub?.event)return '';
    if(!showMmr)return `<section class="panel admin-private-results" id="live-private-results"><h3>🔒 Private ratings hidden</h3><p class="subtle">Ratings are concealed by default.</p><button type="button" class="btn btn-small btn-secondary" data-action="toggle-mmr" aria-pressed="false">👁 Show MMR</button></section>`;
    const finished=pub.matches.filter(m=>m.winner_team_id).sort((a,b)=>(a.completed_seq||0)-(b.completed_seq||0));
    return `<section class="panel admin-private-results" id="live-private-results" aria-label="Admin-only match ratings"><div class="panel-head"><h3>🔒 Private match ratings</h3><button type="button" class="btn btn-small btn-secondary" data-action="toggle-mmr" aria-pressed="true">🙈 Hide MMR</button></div><p class="subtle">Exact MMR changes after each match. These final MMR values are visible only to approved admins on Live Courts. Only approved admins receive these values.</p>${finished.length?`<div class="private-result-grid">${finished.map(m=>`<article class="private-result"><div class="private-result-head"><strong>Court ${m.court} · Match ${m.order}</strong><span>${safe(teamName(teamById(m.winner_team_id)))} won ${m.score_a}–${m.score_b}</span></div>${matchRatingDetails(m,teamById(m.team_a_id),teamById(m.team_b_id))}</article>`).join('')}</div>`:'<p class="subtle">Record a final score above to see each player’s MMR change and final rating for that match.</p>'}</section>`;
  }
  function renderCreateForm(){return `<form id="create-form" class="form-stack checkin-create-form"><div class="session-quick-fields"><div><label class="label-input" for="new-title">Session name</label><input class="field" id="new-title" name="title" value="Open Volleyball" required minlength="3" maxlength="70" /></div><div><label class="label-input" for="new-date">Daily session date · Colorado</label><input class="field" id="new-date" name="date" type="date" value="${localDate()}" readonly required /><small class="subtle">One session per calendar day; yesterday’s check-ins never carry over.</small></div></div><div class="session-start-presets" role="group" aria-label="Quick court format"><strong>Quick formats</strong><button type="button" class="session-start-preset is-selected" data-action="create-format-preset" data-counts="3,3" aria-pressed="true">6v6 · 36 players</button><button type="button" class="session-start-preset" data-action="create-format-preset" data-counts="2,3" aria-pressed="false">6v6 · 30 players</button><button type="button" class="session-start-preset" data-action="create-five-preset" aria-pressed="false">🔄 5-team rotation</button><button type="button" class="session-start-preset" data-action="create-format-preset" data-counts="2,2" aria-pressed="false">6v6 · 24 players</button></div><div id="create-session-summary" class="session-format-summary" role="status" aria-live="polite">🏐 Default: 6v6 · 3 teams on each court · 36 player spots · Numbered teams</div><details class="session-advanced-settings"><summary>⚙ Customize court format <span>Optional · 6v6, teams per court, funny names</span></summary><div class="session-advanced-fields"><div class="mixed-court-settings"><strong>Players per team</strong><div class="mixed-court-fields"><label for="new-size">🔵 Blue Court<select class="field" name="size" id="new-size">${[2,3,4,5,6].map(n=>`<option value="${n}" ${n===6?'selected':''}>${n}v${n}</option>`).join('')}</select></label><label for="new-size-2">🔴 Red Court<select class="field" name="size2" id="new-size-2">${[2,3,4,5,6].map(n=>`<option value="${n}" ${n===6?'selected':''}>${n}v${n}</option>`).join('')}</select></label></div></div><div class="mixed-court-settings"><strong>Teams per court</strong><div class="mixed-court-fields"><label for="new-count-1">🔵 Blue Court<select class="field" name="count1" id="new-count-1">${[2,3].map(n=>`<option value="${n}" ${n===3?'selected':''}>${n} teams</option>`).join('')}</select></label><label for="new-count-2">🔴 Red Court<select class="field" name="count2" id="new-count-2">${[2,3].map(n=>`<option value="${n}" ${n===3?'selected':''}>${n} teams</option>`).join('')}</select></label></div></div><div class="gender-balance-panel"><label class="gender-balance-check"><input type="checkbox" id="new-five-rotation" name="fiveRotation" /><span><strong>🔄 Five-team continuous rotation (optional)</strong><small>Blue 2 teams, Red 3 teams, 6v6. Team 5 sits first. Rotate the same five teams after both scores; no re-sorting between sets.</small></span></label></div><div class="gender-balance-panel"><label class="gender-balance-check"><input type="checkbox" id="new-ignore-mmr" name="ignoreMmr" /><span><strong>Ignore MMR when creating teams</strong><small>OFF by default. Sort using enabled position/gender balancing and prior teammates; scores still update ratings.</small></span></label></div><div class="mixed-court-settings"><label for="new-team-names"><strong>Team names</strong><select class="field" id="new-team-names" name="namingMode"><option value="numbers" selected>Team 1–6 (default)</option><option value="funny">Funny volleyball names</option></select></label><p class="subtle">Blue Court uses Team 1–3; Red Court uses Team 4–6. You can switch names later.</p></div></div></details><button type="submit" class="btn btn-primary btn-full">▶ Start or resume today’s session</button><p class="subtle checkin-create-note">Today’s check-ins stay through every round. Tomorrow starts with a fresh attendance list; saved ratings and results remain.</p></form>`;}
  function updateCreateSessionSummary(){
    const form=$('#create-form'),summary=$('#create-session-summary');
    if(!form||!summary)return;
    const size1=Number(form.elements.namedItem('size')?.value)||6;
    const size2=Number(form.elements.namedItem('size2')?.value)||6;
    const count1=Number(form.elements.namedItem('count1')?.value)||3;
    const count2=Number(form.elements.namedItem('count2')?.value)||3;
    const mode=form.elements.namedItem('namingMode')?.value==='funny'?'Funny names':'Numbered teams';
    const mmr=form.elements.namedItem('ignoreMmr')?.checked?'Ignore MMR':'MMR tie-breaker';
    const rotationField=form.elements.namedItem('fiveRotation');if(rotationField){const possible=size1===6&&size2===6&&count1===2&&count2===3;rotationField.disabled=!possible;if(!possible)rotationField.checked=false;}
    summary.textContent=`🏐 Blue: ${size1}v${size1} × ${count1} teams · Red: ${size2}v${size2} × ${count2} teams · ${size1*count1+size2*count2} player spots · ${rotationField?.checked?'🔄 Five-team rotation · ':''}${mode} · ${mmr}`;
    form.querySelectorAll('[data-action="create-format-preset"]').forEach(button=>{const selected=size1===6&&size2===6&&!rotationField?.checked&&button.dataset.counts===`${count1},${count2}`;button.classList.toggle('is-selected',selected);button.setAttribute('aria-pressed',String(selected));});
    const special=form.querySelector('[data-action="create-five-preset"]');if(special){const selected=rotationField?.checked===true;special.classList.toggle('is-selected',selected);special.setAttribute('aria-pressed',String(selected));}

  }
  function renderPlayerRatings(currentOnly){
    const all=admin?.players||[];const e=pub.event;const activeSet=new Set(pub.roster.map(p=>p.id));
    const arr=[...(currentOnly?all.filter(p=>activeSet.has(p.id)):all)].sort((a,b)=>a.name.localeCompare(b.name));
    if(!arr.length)return '<div class="empty"><strong>No players yet</strong><p>Create your first player profile with the form above.</p></div>';
    const matching=arr.filter(p=>nameKey(p.name).includes(nameKey(searchText)));
    const visible=searchText.trim()?matching:(showAllProfiles?matching:matching.slice(0,5));
    const playerCards=visible.map(p=>{
      const locked=e?.status==='locked'&&pub.teams.some(t=>t.players.some(tp=>tp.id===p.id));
      const checked=activeSet.has(p.id);
      const hasHistory=matchesPlayed(p)>0;
      const cannotDelete=hasHistory||locked;
      const deleteTip=hasHistory?'Cannot delete: recorded matches must be preserved.':locked?'Cannot delete while assigned to an active round.':'Permanently remove profile and its saved MMR.';
      return `<div class="player-edit" data-name="${safe(p.name.toLowerCase())}"><div class="player-edit-info"><div class="player-edit-name">${safe(p.name)} ${checked?statusPill('Checked in','win'):''}</div><div class="player-edit-record">${p.wins}W / ${p.losses}L · ${safe(p.position||'Unspecified')}${p.secondary_position&&p.secondary_position!=='Unspecified'?` · Secondary: ${safe(p.secondary_position)}`:''}</div><div class="placement-progress"><span class="placement-status ${placementLeft(p)?'is-placing':'is-placed'}">${safe(placementStatus(p))}</span><span class="placement-eligibility">${safe(challengerStatus(p))}</span></div></div>
        <div class="profile-controls"><details class="profile-name-editor"><summary>✎ Edit player name</summary><div class="profile-name-editor-body"><label class="profile-name-label">Player name<input class="profile-name-input field" type="text" aria-label="New name for ${safe(p.name)}" autocomplete="off" minlength="2" maxlength="45" value="${safe(p.name)}" /></label><button type="button" class="btn btn-small btn-secondary profile-rename-save" data-action="rename-player" data-player="${safe(p.id)}">Save name</button></div><p class="profile-rename-hint">Name changes keep this player's ratings, match history and check-in. You can rename players during live rounds.</p></details><div class="profile-selects"><label>Preferred position<select class="profile-position field" aria-label="Position for ${safe(p.name)}">${positionOptions(p.position||'Unspecified')}</select></label><label>Secondary position (Flex = any role)<select class="profile-secondary-position field" aria-label="Secondary position for ${safe(p.name)}">${positionOptions(p.secondary_position||'Unspecified')}</select></label><label>Skill preset<select class="tier-preset field" aria-label="Skill preset for ${safe(p.name)}" ${locked?'disabled':''}><option value="">Keep rating</option><option value="1000">Beginner</option><option value="1200">Intermediate</option><option value="1500">Advanced</option></select></label><label>Gender (admin only)<select class="profile-gender field" aria-label="Gender for ${safe(p.name)}">${genderOptions(p.gender||'Unspecified')}</select></label>${showMmr?`<label>Edit MMR<input class="profile-mmr field" aria-label="Edit MMR for ${safe(p.name)}" type="number" min="500" max="2500" step="1" value="${p.mmr}" ${locked?'disabled':''}/></label>`:`<input class="profile-mmr" type="hidden" value="${p.mmr}" /><span class="mmr-concealed-label">🔒 Rating hidden</span>`}</div>
        <div class="button-row profile-action-row"><button type="button" class="btn btn-small btn-primary save-profile" data-action="save-profile" data-player="${safe(p.id)}">Save player profile</button>${e?.status==='open'?(checked?`<button type="button" class="btn btn-small btn-secondary" data-action="remove-signup" data-player="${safe(p.id)}">Remove check-in</button>`:`<button type="button" class="btn btn-small btn-secondary" data-action="checkin-player" data-player="${safe(p.id)}">＋ Check in</button>`):''}<button type="button" class="btn btn-small btn-danger profile-delete" data-action="delete-player" data-player="${safe(p.id)}" aria-label="Permanently delete ${safe(p.name)}" title="${safe(deleteTip)}" ${cannotDelete?'disabled':''}>Delete player</button></div>${hasHistory?'<p class="profile-delete-note">Deletion disabled: this player has recorded matches. MMR can still be edited.</p>':locked?'<p class="profile-delete-note">Deletion disabled while assigned to an active round.</p>':'<p class="profile-delete-note">Deleting a player permanently removes their profile and saved MMR. Check-in removal above keeps their MMR.</p>'}</div></div>`;
    }).join('');
    const count=matching.length;
    const showToggle=!searchText.trim()&&arr.length>5?`<button type="button" class="btn ${showAllProfiles?'btn-secondary':'btn-primary'} btn-small profile-show-all" data-action="toggle-profiles" aria-expanded="${showAllProfiles}" aria-controls="profile-results">${showAllProfiles?'↑ Show first 5':`↓ Show all ${arr.length} players`}</button>`:'';
    return `<div class="form-stack"><label class="label-input" for="player-search">Find player</label><input class="field" id="player-search" type="search" placeholder="Search any name" value="${safe(searchText)}" autocomplete="off"/><div class="profile-list-meta"><strong class="profile-count" id="profile-result-count">${searchText.trim()?`${count} matching ${count===1?'player':'players'}`:`Showing ${visible.length} of ${arr.length} players`}</strong>${showToggle}</div></div><div class="admin-roster" id="profile-results" style="margin-top:15px">${playerCards||'<p class="subtle">No matching player profiles.</p>'}</div>`;
  }
  async function act(job,message){if(mutating)return false;mutating=true;try{await job();flash(message);await refresh();announceChange(message==='Website theme saved for everyone.'?'theme':'state');return true;}catch(e){flash(errText(e),true);return false;}finally{mutating=false;}}
  async function startEarlyRemake(){
    const e=pub?.event;
    if(!adminGranted||mutating||!e||e.status!=='locked'||isRoundComplete()){
      flash('Only admins can end an unfinished live round. Refresh if scores have changed.',true);return;
    }
    const eventId=e.id,previousRound=Number(e.round_number)||1;
    const completed=(pub.matches||[]).filter(m=>Boolean(m.winner_team_id)).length;
    const unfinished=(pub.matches||[]).length-completed;
    const answer=confirm(`END ROUND ${previousRound} EARLY?\n\n${completed} recorded match(es) and MMR changes will be kept.\n${unfinished} unplayed match(es) will NOT be scored.\nAll player check-ins remain for the next round.\n\nNew teams will be generated privately for review; nothing publishes automatically.\n\nContinue?`);
    if(!answer)return;
    document.getElementById('checkin-settings')?.close();
    const success=await act(()=>fiveRotation()?api.finishFiveRotation(eventId,pub.five_rotation.wave,completed):api.endRoundEarly(eventId,previousRound,completed),`Round ${previousRound} ended. ${completed} saved result(s) preserved; check-ins retained.`);
    if(!success||!pub?.event||pub.event.id!==eventId||pub.event.status!=='open'||Number(pub.event.round_number)!==previousRound+1)return;
    discardDraft();lockManualSwaps();draftStale=false;
    if((pub.roster||[]).length<minimumPlayersFor(pub.event)){
      switchTab('signup');flash('Round ended early. Check in enough players before remaking teams.');return;
    }
    switchTab('courts');
    await handleGenerate();
  }
  function rotationSelectionKey(){
    if(!fiveRotation()||!isRotationWaveComplete())return null;
    const scores=rotationWaveMatches().sort((a,b)=>a.court-b.court);
    return `${pub.event.id}|${pub.five_rotation.wave}|${scores.map(m=>m.id+':'+m.winner_team_id).join('|')}`;
  }
  function nextRotationTransfers(){
    if(!isRotationWaveComplete())throw Error('Finish both court scores before choosing who transfers.');
    const current=rotationWaveMatches();
    const next=window.RallyFiveRotation.advance(pub.five_rotation,current.find(m=>m.court===1),current.find(m=>m.court===2));
    return {next,...window.RallyFiveRotation.transferOptions(pub.teams,next)};
  }
  function closeRotationTransferDialog(){document.getElementById('rotation-transfer-dialog')?.close();}
  function openRotationTransferDialog(){
    if(!adminGranted||!isRotationWaveComplete()){
      flash('Save both court scores before selecting transfers.',true);return;
    }
    try{
      const {next,bench,slots,donors}=nextRotationTransfers();
      const dlg=$('#rotation-transfer-dialog'),body=$('#rotation-transfer-body');
      if(!dlg||!body)return;
      const activePlan=rotationManualKey===rotationSelectionKey()?rotationManualPlan:[];
      const existing=new Map(activePlan.map(p=>[`${p.team_id}:${p.slot_index}`,p.player_id]));
      const donorName=teamName(bench),names=donors.map(p=>({p,profile:admin?.players?.find(a=>a.id===p.id)||p})).sort((a,b)=>String(a.p.name).localeCompare(String(b.p.name)));
      body.innerHTML=`<div class="transfer-about"><strong>Set ${Number(next.wave)} · ${safe(donorName)} sits out</strong><p>Choose a player from the team coming OFF the court for any missing position below. Every unselected slot is filled randomly when you tap Rotate. The selected player permanently moves to the receiving team; the resting team shows a Sub needed slot.</p></div>`+
        (slots.length?`<div class="transfer-slots">${slots.map((gap,i)=>{const chosen=existing.get(`${gap.team_id}:${gap.slot_index}`)||'';return `<label class="transfer-slot" for="transfer-slot-${i}"><span><strong>${safe(teamName(teamById(gap.team_id)))}</strong><small>${gap.assigned_position?'Needed: '+safe(assignedRoleLabel(gap.assigned_position)):'Open roster position'}</small></span><select id="transfer-slot-${i}" class="field" data-transfer-slot data-team="${safe(gap.team_id)}" data-slot="${gap.slot_index}"><option value="">🎲 Random eligible player</option>${names.map(({p,profile})=>`<option value="${safe(p.id)}" ${chosen===p.id?'selected':''}>${safe(p.name)} · ${safe(profile.position||profile.primary_position||'Unspecified')}${profile.secondary_position&&profile.secondary_position!=='Unspecified'?' / '+safe(profile.secondary_position):''}</option>`).join('')}</select></label>`;}).join('')}</div>`:'<div class="transfer-empty">✅ No open slots for the next set. All active teams already have six players.</div>')+
        `<p class="transfer-info">${slots.length} missing ${slots.length===1?'position':'positions'} · ${donors.length} available ${donors.length===1?'player':'players'} on ${safe(donorName)}. No ratings change until a match result is saved.</p>`;
      if(!dlg.open)dlg.showModal();
      dlg.querySelector('#rotation-transfer-close')?.focus({preventScroll:true});
    }catch(e){flash(errText(e),true);}
  }
  function saveRotationTransferPlan(){
    if(!adminGranted||!isRotationWaveComplete()){closeRotationTransferDialog();return;}
    try{
      const {slots,donors}=nextRotationTransfers();
      const list=[...document.querySelectorAll('#rotation-transfer-dialog [data-transfer-slot]')];
      if(list.length!==slots.length)throw Error('The rotation changed. Open Manual transfers again.');
      const plan=list.filter(sel=>sel.value).map(sel=>({team_id:sel.dataset.team,slot_index:Number(sel.dataset.slot),player_id:sel.value}));
      if(new Set(plan.map(p=>p.player_id)).size!==plan.length)throw Error('A player can only move to one team. Pick a different person for the duplicate selection.');
      if(plan.some(p=>!donors.some(d=>d.id===p.player_id)||!slots.some(g=>g.team_id===p.team_id&&g.slot_index===p.slot_index)))throw Error('One selected player or position is no longer available. Refresh.');
      rotationManualPlan=plan;
      rotationManualKey=rotationSelectionKey();
      closeRotationTransferDialog();
      render();
      flash(plan.length?`${plan.length} manual ${plan.length===1?'transfer':'transfers'} queued. Tap Rotate to apply. Remaining spots are random.`:'Random transfers selected for every open position.');
    }catch(e){flash(errText(e),true);}
  }
  async function rotateFiveTeams(){
    if(!adminGranted||mutating||!isRotationWaveComplete()){
      flash('Both current court scores are required before rotating teams.',true);return;
    }
    const eventId=pub.event.id,wave=Number(pub.five_rotation.wave);
    if(rotationManualPlan.length&&rotationManualKey!==rotationSelectionKey()){
      rotationManualPlan=[];rotationManualKey=null;flash('Scores changed. Manual transfers cleared; choose them again before rotating.',true);return;
    }
    const selected=rotationManualPlan.map(p=>({...p}));
    const changed=await act(()=>api.advanceFiveRotation(eventId,wave,selected),`Set ${wave+1} ready. ${selected.length?'Selected and random':'Random'} transfers applied; check the new courts.`);
    if(changed){rotationManualPlan=[];rotationManualKey=null;closeRotationTransferDialog();scoreDrafts.clear();switchTab('courts');}
  }
  async function startNextTeams(customize=false){
    if(!adminGranted||mutating||!isRoundComplete()){
      flash('Finish every scheduled match before starting the next round.',true);return;
    }
    const eventId=pub.event.id,previousRound=Number(pub.event.round_number)||1;
    const message=`Archive round ${previousRound} and open round ${previousRound+1}?\n\nAll ${totalMatchesFor(pub.event)} results are complete. Scores, MMR, and player check-ins remain saved.\n\n${customize?'You can choose new match options next.':'A fresh private team preview will be generated using the same match options.'}\n\nNothing will be published until you review and confirm.`;
    if(!confirm(message))return;
    document.getElementById('checkin-settings')?.close();
    const success=await act(()=>api.nextRound(eventId),`Round ${previousRound} archived. Check-ins preserved; round ${previousRound+1} is open.`);
    // Only continue with the matching next-round state. Another device may have moved it.
    if(!success||!pub?.event||pub.event.id!==eventId||pub.event.status!=='open'||Number(pub.event.round_number)!==previousRound+1)return;
    discardDraft();lockManualSwaps();draftStale=false;
    switchTab('signup');
    if(customize){openSessionSettings();flash('Choose any new options; each tap saves automatically. Then tap Make teams.');return;}
    if((pub.roster||[]).length<minimumPlayersFor(pub.event)){
      flash('Round started. Check in enough players before making teams.',true);return;
    }
    switchTab('courts');
    await handleGenerate();
  }
  async function handleGenerate(){
    const e=pub?.event;
    if(generatingTeams||!adminGranted||!admin||!e||e.status!=='open')return;
    if(pub.roster.length>e.capacity&&e.overflow_enabled!==true){flash('Too many check-ins. Enable Overflow Players in Match Options before making teams.',true);return;}
    const draw=drawRoundPlayers(priorityRoster(),e.capacity,e.overflow_enabled===true);
    const players=draw.selected.map(r=>admin.players.find(p=>p.id===r.id));
    if(players.length<minimumPlayersFor(e)||players.some(p=>!p)){flash(`Check in at least ${minimumPlayersFor(e)} registered players and refresh the admin list.`,true);return;}
    generatingTeams=true;
    const buttons=[...document.querySelectorAll('[data-action="checkin-preview-teams"],[data-action="dialog-make-teams"],[data-action="draft-regenerate"],[data-action="demo-generate"],[data-action="generate"]')];
    buttons.forEach(b=>b.disabled=true);
    flash(`⏳ Sorting ${totalTeamsFor(e)} teams for Round ${Number(e.round_number)||1}…`);
    try{
      // Yield one paint so the feedback actually appears BEFORE the 2–6 second
      // synchronous matcher runs on older mobile/tablet devices.
      await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
      pendingTeams=window.RallyMath.makeTeams(players,[courtSizeFor(e,1),courtSizeFor(e,2)],admin.previous_teams||[],e.court_mode==='split'?'split':'mixed',{balanceWomen:admin.gender_balance===true,balancePositions:admin.position_balance===true,ignoreMmr:admin.ignore_mmr===true,courtTeamCounts:[courtCountFor(e,1),courtCountFor(e,2)],roleHistory:admin.session_role_history||{}});
      if(rotationIsConfigured(e)){
        pendingTeams=window.RallyFiveRotation.prioritizeBenchSubs(
          pendingTeams,admin.position_balance===true?window.RallyMath.assignTeamPositions:null);
      }
      pendingOverflow=draw.overflow.map(r=>({id:r.id,name:r.name}));pendingTeamsKey=draftFingerprint();lockManualSwaps();draftStale=false;
      render();
      document.getElementById('team-draft-container')?.scrollIntoView({behavior:'smooth',block:'start'});
      flash('Unpublished preview ready. Review the teams, then choose Publish.');
    }catch(error){flash(errText(error),true);}
    finally{generatingTeams=false;buttons.forEach(b=>{if(b.isConnected)b.disabled=false;});}
  }
  async function handleDraftSwap(team,slot){
    const groups=currentDraft();if(!groups||!adminGranted||!manualSwapUnlocked)return;
    if(!Number.isInteger(team)||team<0||team>=groups.length||!Number.isInteger(slot)||slot<0||slot>=groups[team].length)return;
    if(!draftSelection){draftSelection={team,slot};updateDraftView();return;}
    const prev=draftSelection;draftSelection=null;
    if(prev.team===team&&prev.slot===slot){updateDraftView();return;}
    // Fixed-sized teams: swap two occupied roster slots. Swapping with Sub needed is a move.
    [groups[team][slot],groups[prev.team][prev.slot]]=[groups[prev.team][prev.slot],groups[team][slot]];
    reassignDraftRoles();updateDraftView();
  }
  async function handlePublishDraft(){
    const groups=currentDraft(),e=pub?.event;
    if(!adminGranted||!groups||!e){flash('Preview is out of date. Generate it again.',true);return;}
    const selectedCount=Math.min(pub.roster.length,e.capacity);
    const allChecked=new Set(pub.roster.map(p=>p.id));
    const expected=pub.roster.length>e.capacity&&e.overflow_enabled===true?new Set(allChecked):new Set(priorityRoster().slice(0,e.capacity).map(p=>p.id));
    const real=groups.flat().filter(p=>!p.is_placeholder);
    const present=new Set(real.map(p=>p.id));
    const subs=groups.flat().filter(p=>p.is_placeholder);
    if(groups.length!==totalTeamsFor(e)||groups.some((g,i)=>g.length!==courtSizeFor(e,i<courtCountFor(e,1)?1:2))||real.length!==selectedCount||present.size!==selectedCount||[...present].some(id=>!expected.has(id))||subs.length!==e.capacity-selectedCount||pendingOverflow.length!==pub.roster.length-selectedCount||pendingOverflow.some(p=>present.has(p.id)||!allChecked.has(p.id))||new Set([...present,...pendingOverflow.map(p=>p.id)]).size!==pub.roster.length){
      flash('Roster validation failed. Generate a new team preview.',true);return;
    }
    const avg=groups.map(window.RallyMath.teamAverage);
    const range=window.RallyMath.spread(groups);
    const message=`Publish these reviewed teams for round ${e.round_number||1}?\n${courtSizeLabel(e)}\n\n${real.length} registered players · ${subs.length} unrated sub spots · ${pendingOverflow.length} overflow this round.\n${!showMmr?'Ratings concealed for screen sharing.':admin?.ignore_mmr===true?'MMR was excluded from team creation.':`Court 1 average MMR: ${avg.slice(0,courtCountFor(e,1)).map(Math.round).join(' / ')}\nCourt 2 average MMR: ${avg.slice(courtCountFor(e,1)).map(Math.round).join(' / ')}\nOverall spread: ${range} MMR.`}\n\nThese rosters will become visible to everybody. You cannot swap players after publishing unless the round is reset.`;
    if(!confirm(message))return;
    const committed=await act(()=>api.publish(e.id,groups),'Reviewed teams published. Both courts now show the final rosters.');
    if(committed){showMmr=false;discardDraft();lockManualSwaps();draftStale=false;render();}
  }
  function scoreValues(form){
    const rawA=form.querySelector('[name=score-a]')?.value?.trim()??'';
    const rawB=form.querySelector('[name=score-b]')?.value?.trim()??'';
    if(!/^\d+$/.test(rawA)||!/^\d+$/.test(rawB))throw Error('Enter both final scores before saving.');
    return window.RallyMath.validateFinalScore(Number(rawA),Number(rawB),pub?.event?.target_score||25);
  }
  function updateScorePreview(form){
    const output=form.querySelector('.score-projection');if(!output)return;
    const match=pub?.matches?.find(m=>m.id===form.dataset.match);if(!match)return;
    try{const {a,b}=scoreValues(form),winner=teamById(a>b?match.team_a_id:match.team_b_id);
      output.innerHTML=`<strong>${safe(teamName(winner))} wins</strong> · Tap Save final score to record immediately. Undo is available if needed.`;
    }catch(e){output.textContent=e.message||'Enter both final scores to see the winning team.';}
  }
  async function handleScore(form){
    if(mutating)return; // Ignore a double tap while a score is being submitted.
    if(!demo&&pub?.scoreActionsAvailable!==true){flash('Scoring is unavailable. Ask an admin to install the V1.32 SQL update.',true);return;}
    const match=pub?.matches?.find(m=>m.id===form.dataset.match);
    if(!match||match.winner_team_id)return;
    let scores;try{scores=scoreValues(form);}catch(e){flash(errText(e),true);return;}
    const {a,b}=scores;
    const winner=teamById(a>b?match.team_a_id:match.team_b_id);
    if(!winner){flash('One of the teams is not ready.',true);return;}
    // One-tap scoring: final-score validation and the backend's match locks
    // provide safety. Court-specific Undo/Redo remains available for corrections.
    const saved=await act(()=>api.report(match.id,winner.id,a,b),`Court ${match.court} result saved: ${teamName(winner)} wins ${Math.max(a,b)}–${Math.min(a,b)}.`);
    if(saved)scoreDrafts.delete(match.id);else await refresh(true); // Another device may have saved first.
  }
  document.addEventListener('submit',async ev=>{const form=ev.target;if(form.classList.contains('live-score-form')){ev.preventDefault();await handleScore(form);return;}if(!['login-form','create-form','add-player-form'].includes(form.id))return;ev.preventDefault();const values=new FormData(form);if(form.id==='add-player-form'){const name=String(values.get('name')||'').trim(),tier=String(values.get('tier')||''),position=String(values.get('position')||''),gender=String(values.get('gender')||'Unspecified'),secondaryPosition=String(values.get('secondary_position')||'Unspecified'),checkIn=values.get('checkin')==='on',customRaw=String(values.get('custom_mmr')??'').trim(),customMmr=tier==='custom'&&/^\d+$/.test(customRaw)?Number(customRaw):null;const added=await act(()=>api.addPlayer(name,tier,position,checkIn,gender,secondaryPosition,customMmr),`${name} added${checkIn?' and checked in':''}.`);if(added&&returnToCheckinAfterPlayerAdd){returnToCheckinAfterPlayerAdd=false;switchTab('signup');if(returnToBulkAfterPlayerAdd){returnToBulkAfterPlayerAdd=false;bulkRematch(true);bulkOpen();}else $('#attendance-search')?.focus({preventScroll:true});}}else if(form.id==='create-form'){const title=String(values.get('title')||'').trim(),date=String(values.get('date')||''),size=Number(values.get('size')),size2=Number(values.get('size2')),count1=Number(values.get('count1')),count2=Number(values.get('count2')),namingMode=String(values.get('namingMode')||'numbers'),ignoreMmr=values.get('ignoreMmr')==='on',fiveEnabled=values.get('fiveRotation')==='on';const started=await act(()=>api.createEvent(title,date,size,size2,count1,count2,namingMode,ignoreMmr,fiveEnabled),'Session created. Check-in is open.');if(started){switchTab('signup');attendanceSearch='';$('#attendance-search')?.focus({preventScroll:true});}}else{if(!db){flash('Add your Supabase configuration first.',true);return;}try{const {data,error}=await db.auth.signInWithPassword({email:String(values.get('email')),password:String(values.get('password'))});if(error)throw error;user=data.user;await refresh();if(adminGranted){flash('Admin signed in.');if(!pub?.event)switchTab('signup');}}catch(e){flash(errText(e),true);}}});
  $('#demo-toggle')?.addEventListener('click',async ()=>{if(!adminGranted)return;if(demo)await setDemoMode(false);else await setDemoMode(true);});
  document.addEventListener('click',async ev=>{const nav=ev.target.closest('[data-tab]');if(nav){switchTab(nav.dataset.tab);return;}const btn=ev.target.closest('[data-action]');if(!btn)return;const action=btn.dataset.action;if((action.startsWith('demo-')||action==='exit-demo'||action==='jump-ratings')&&!adminGranted)return;switch(action){
    case 'exit-demo':await setDemoMode(false);break;
    case 'demo-full':if(demo){if(demoData.history.length||demoData.teams.length){if(!confirm('Start a new practice with 36 sample attendees? Existing demo results will be reset; live data stays safe.'))break;}loadDemoScenario(36);await refresh();flash('36 sample players checked in. Review attendance or tap Make teams.');switchTab('signup');}break;
    case 'demo-subs':if(demo){if(demoData.history.length||demoData.teams.length){if(!confirm('Start a new practice with 28 players and 8 fill-in slots? Demo results will be reset.'))break;}loadDemoScenario(28);await refresh();flash('28 sample players checked in. Review attendance or tap Make teams; empty spots become substitutes.');switchTab('signup');}break;
    case 'demo-generate':if(demo)await demoBuildTeams();break;
    case 'demo-score':if(demo)await demoScoreNext();break;
    case 'refresh':await refresh();break;
    case 'open-session-settings':openSessionSettings();break;
    case 'dialog-make-teams':if(adminGranted&&pub?.event?.status==='open'){
      document.getElementById('checkin-settings')?.close();
      switchTab('courts');await handleGenerate();
    }break;
    case 'end-round-early':await startEarlyRemake();break;
    case 'next-teams-fast':await startNextTeams(false);break;
    case 'next-round-customize':await startNextTeams(true);break;
    case 'checkin-review-teams':if(adminGranted&&currentDraft()){
      switchTab('courts');document.getElementById('team-draft-container')?.scrollIntoView({behavior:'smooth',block:'start'});
    }break;

    case 'create-format-preset':{
      const form=btn.closest('#create-form'),counts=btn.dataset.counts?.split(',').map(Number);
      if(!form||counts?.length!==2||counts.some(n=>![2,3].includes(n)))break;
      form.elements.namedItem('size').value='6';form.elements.namedItem('size2').value='6';
      form.elements.namedItem('count1').value=String(counts[0]);form.elements.namedItem('count2').value=String(counts[1]);
      form.elements.namedItem('fiveRotation').checked=false;
      updateCreateSessionSummary();break;
    }
    case 'create-five-preset':{
      const form=btn.closest('#create-form');if(!form)break;
      form.elements.namedItem('size').value='6';form.elements.namedItem('size2').value='6';
      form.elements.namedItem('count1').value='2';form.elements.namedItem('count2').value='3';
      form.elements.namedItem('fiveRotation').checked=true;
      updateCreateSessionSummary();break;
    }
    case 'close-session-settings':document.getElementById('checkin-settings')?.close();break;
    case 'settings-choice':{if(!btn.closest('#checkin-settings')||btn.disabled)break;await applySessionChoice(btn.dataset.setting,btn.dataset.value);break;}
    case 'toggle-mmr':if(adminGranted){showMmr=!showMmr;render();flash(showMmr?'MMR now visible. Hide it again before sharing your screen.':'MMR values hidden from this screen.');}break;
    case 'go-checkin-settings':if(adminGranted)openSessionSettings();break;
    case 'view-attendance':switchTab('who');break;
    case 'checkin-start-session':if(adminGranted&&!pub?.event){switchTab('signup');$('#new-title')?.focus({preventScroll:true});}break;
    case 'checkin-courts':if(adminGranted){if(pub?.event?.status==='locked')switchTab('courts');else openSessionSettings();}break;
    case 'open-bulk-registration':bulkOpen();break;
    case 'close-bulk-registration':bulkClose();break;
    case 'bulk-match-names':{
      const input=document.getElementById('bulk-registration-text');
      bulkRegistrationText=String(input?.value||'');bulkRematch();renderBulkRegistrationRows();break;
    }
    case 'bulk-select-confident':{
      const checked=new Set((pub?.roster||[]).map(p=>p.id));
      bulkRegistrationRows.forEach(row=>{if(row.status==='matched'&&row.selectedId&&!checked.has(row.selectedId))row.selected=true;});
      renderBulkRegistrationRows();break;
    }
    case 'bulk-clear-selection':bulkRegistrationRows.forEach(row=>row.selected=false);renderBulkRegistrationRows();break;
    case 'bulk-checkin-apply':await bulkApplyCheckins();break;
    case 'bulk-create-profile':{
      if(!adminGranted||pub?.event?.status!=='open')break;
      const row=bulkRegistrationRows[Number(btn.dataset.row)];if(!row)break;
      returnToCheckinAfterPlayerAdd=true;returnToBulkAfterPlayerAdd=true;
      bulkClose();switchTab('admin');
      const field=document.getElementById('add-name');if(field){field.value=row.name;field.focus({preventScroll:true});field.scrollIntoView({block:'center'});}
      break;
    }
    case 'checkin-new-player':if(adminGranted){returnToCheckinAfterPlayerAdd=true;switchTab('admin');$('#add-name')?.focus({preventScroll:true});}break;
    case 'checkin-preview-teams':if(adminGranted&&pub?.event?.status==='open'){
      if(pub.roster.length<minimumPlayersFor(pub.event)||(pub.roster.length>pub.event.capacity&&!pub.event.overflow_enabled)){flash('Check-in is not ready for preview yet.',true);break;}
      switchTab('courts');await handleGenerate();
    }break;
    case 'generate':await handleGenerate();break;
    case 'draft-secret-tap':if(adminGranted)handleSecretPreviewTap();break;
    case 'draft-swap-slot':if(adminGranted&&manualSwapUnlocked)await handleDraftSwap(Number(btn.dataset.team),Number(btn.dataset.slot));break;
    case 'draft-cancel-selection':if(adminGranted){draftSelection=null;updateDraftView();}break;
    case 'draft-publish':if(adminGranted)await handlePublishDraft();break;
    case 'draft-discard':if(adminGranted){showMmr=false;discardDraft();lockManualSwaps();draftStale=false;render();}break;
    case 'draft-regenerate':if(adminGranted)await handleGenerate();break;
    case 'jump-ratings':{document.querySelector('#view-courts #live-private-results')?.scrollIntoView({behavior:'smooth',block:'start'});break;}
    case 'court-jump':{
      if(tab!=='courts')switchTab('courts');
      const target=btn.dataset.target;
      if(target==='checkin-settings'){openSessionSettings();break;}
      const allowed=['court-team-rosters','court-1-matches','court-2-matches','court-1-corrections','court-2-corrections','live-private-results','court-admin-session'];
      if(!allowed.includes(target) || (['live-private-results','court-admin-session'].includes(target)&&!adminGranted))break;
      document.getElementById(target)?.scrollIntoView({behavior:'smooth',block:'start'});
      break;
    }
    case 'undo-score':{
      if(pub?.event?.status!=='locked'||(!demo&&pub?.scoreActionsAvailable!==true))break;
      const court=Number(btn.dataset.court),last=[1,2].includes(court)?latestCompletedMatch(court):null;
      if(!last||last.id!==btn.dataset.match){flash('This is no longer the newest result on that court. Refresh and try again.',true);break;}
      const left=teamName(teamById(last.team_a_id)),right=teamName(teamById(last.team_b_id));
      const message=`UNDO COURT ${court} SCORE?\n\n${court===1?'🔵 BLUE COURT 1':'🔴 RED COURT 2'} · Match ${last.order}\n${left} ${last.score_a} – ${last.score_b} ${right}\n\nOnly Court ${court}'s latest score will be reversed. Court ${court===1?2:1} results remain saved.\n\nAffected players' MMR and win/loss records will be restored. An older result on this same court must be undone from newest to oldest.\n\nCancel = keep the score.`;
      if(!confirm(message))break;
      if(!(await act(()=>api.undoCourt(pub.event.id,court,last.id),`Court ${court} · Match ${last.order} undone. The other court's scores remain unchanged. Re-enter the corrected score on Court ${court}.`)))await refresh(true);
      break;
    }
    case 'redo-score':{
      if(pub?.event?.status!=='locked'||(!demo&&pub?.scoreActionsAvailable!==true))break;
      const court=Number(btn.dataset.court),redo=[1,2].includes(court)?availableRedo(court):null;
      if(!redo||redo.match_id!==btn.dataset.match){flash('This redo is no longer available. Refresh and try again.',true);break;}
      const left=teamName(teamById(redo.team_a_id)),right=teamName(teamById(redo.team_b_id));
      const message=`REDO COURT ${court} SCORE?\n\n${court===1?'🔵 BLUE COURT 1':'🔴 RED COURT 2'} · Match ${redo.order}\n${left} ${redo.score_a} – ${redo.score_b} ${right}\n\nThis restores the undone score and recalculates only the players on Court ${court}. Court ${court===1?2:1} remains untouched.\n\nCancel = leave the score undone.`;
      if(!confirm(message))break;
      if(!(await act(()=>api.redoCourt(pub.event.id,court,redo.match_id),`Court ${court} · Match ${redo.order} restored. The other court remains unchanged.`)))await refresh(true);
      break;
    }
    case 'rank-filter':{if(!adminGranted)break;const id=btn.dataset.rank;if(id!=='All'&&!RANK_TIERS.some(t=>t.id===id))break;leaderboardTier=id;$('#leaderboard-body').innerHTML=renderLeaderboard();break;}
    case 'rank-expand':{if(!adminGranted||!RANK_TIERS.some(t=>t.id===btn.dataset.rank))break;const id=btn.dataset.rank;expandedRankingTiers.has(id)?expandedRankingTiers.delete(id):expandedRankingTiers.add(id);$('#leaderboard-body').innerHTML=renderLeaderboard();break;}
    case 'toggle-profiles':{showAllProfiles=!showAllProfiles;const panel=document.querySelector('#admin-body .admin-roster');if(panel){const input=document.querySelector('#player-search');const focusId=document.activeElement?.id;const pos=input?.selectionStart;$('#admin-body').innerHTML=renderAdmin();if(focusId==='player-search'){const restored=$('#player-search');restored?.focus();if(pos!==null&&pos!==undefined)restored?.setSelectionRange(pos,pos);}}break;}
    case 'site-brand':{
      if(!adminGranted)break;
      const brand=btn.dataset.brand;
      if(!['rallyrank','cos'].includes(brand))break;
      if(demo){demoBrand=brand;applyBrand(brand);render();flash('Demo appearance changed. The live site is unaffected.');break;}
      if(brandError){flash('Install supabase/upgrade-v1.17.sql first to enable site-wide theme changes.',true);break;}
      if(brand===siteBrand)break;
      const ok=await act(async ()=>{
        const {data,error}=await db.rpc('vmm_admin_set_site_theme',{p_theme:brand});
        if(error)throw error;
        siteBrand=data==='cos'?'cos':'rallyrank';applyBrand(siteBrand);
      },'Website theme saved for everyone.');
      if(ok)render();
      break;
    }
    case 'court-mode':{if(!adminGranted||pub?.event?.status!=='open')break;const mode=btn.dataset.mode;if(!['mixed','split'].includes(mode))break;if(mode==='split'&&admin?.ignore_mmr===true){flash('Competitive / Beginner courts need MMR. Turn off Ignore MMR first.',true);break;}await act(()=>api.setCourtMode(pub.event.id,mode),mode==='mixed'?'Balanced mixed courts selected.':'Competitive / beginner courts selected.');break;}
    case 'rename-player':{
      if(!adminGranted||!admin?.players)break;
      const pid=btn.dataset.player;
      const card=btn.closest('.player-edit');
      const field=card?.querySelector('.profile-name-input');
      const player=admin.players.find(p=>p.id===pid);
      if(!field||!player)break;
      const clean=field.value.trim().replace(/\s+/g,' ');
      if(clean.length<2||clean.length>45||!/[a-z0-9]/i.test(clean)){
        flash('Name must contain a letter or number and be 2–45 characters long.',true);
        field.focus();break;
      }
      if(clean===player.name){flash('This player already has that name.');break;}
      if(admin.players.some(p=>p.id!==pid&&p.name.toLocaleLowerCase()===clean.toLocaleLowerCase())){
        flash('That player name is already in use.',true);field.focus();break;
      }
      const saved=await act(()=>api.renamePlayer(pid,clean),`Name updated: ${player.name} → ${clean}. MMR and history preserved.`);
      if(saved){searchText=clean;showAllProfiles=false;discardDraft();draftStale=true;$('#admin-body').innerHTML=renderAdmin();}
      break;
    }
    case 'save-profile':{const pid=btn.dataset.player;const card=btn.closest('.player-edit');const mmr=Number(card.querySelector('.profile-mmr').value);const position=card.querySelector('.profile-position').value;const gender=card.querySelector('.profile-gender').value;const secondaryPosition=card.querySelector('.profile-secondary-position').value;if(!POSITIONS.includes(secondaryPosition)||!GENDERS.includes(gender)||!Number.isInteger(mmr)||mmr<500||mmr>2500||!POSITIONS.includes(position)){flash('Choose a valid position and MMR between 500 and 2500.',true);return;}await act(()=>api.updatePlayer(pid,mmr,position,gender,secondaryPosition),'Player profile saved.');break;}
    case 'delete-player':{
      if(!adminGranted||!admin?.players)break;
      const pid=btn.dataset.player,player=admin.players.find(p=>p.id===pid);
      if(!player)break;
      if(matchesPlayed(player)>0){flash('Cannot delete a player with recorded matches. Historical match data must be preserved.',true);break;}
      const isPlaying=pub?.event?.status==='locked'&&pub.teams.some(t=>t.players.some(tp=>tp.id===pid));
      if(isPlaying){flash('Finish or reset the active round before deleting this player.',true);break;}
      const msg=`Are you sure you want to permanently delete ${player.name}?\n\nThis deletes their entire player profile, saved MMR${showMmr?` (${player.mmr})`:''}, preferred position, and any current check-in.\n\nThis CANNOT be undone.\n\nChoose Cancel to keep their MMR.`;
      if(!confirm(msg))break;
      const success=await act(()=>api.deletePlayer(pid),`${player.name} was permanently deleted, including their MMR.`);
      if(success){searchText='';showAllProfiles=false;$('#admin-body').innerHTML=renderAdmin();}
      break;
    }
    case 'attendance-browse-all':{
      if(!adminGranted||pub?.event?.status!=='open')break;
      // Browse button doesn't open the on-screen keyboard on a tablet.
      if(attendanceDropdownOpen&&!attendanceSearch.trim()){attendanceDropdownOpen=false;}
      else{attendanceSearch='';attendanceDropdownOpen=true;attendanceActive=0;const input=$('#attendance-search');if(input)input.value='';}
      updateAttendanceSuggestions();
      break;
    }
    case 'attendance-select':{
      if(btn.disabled||!adminGranted||pub?.event?.status!=='open')break;
      const player=admin.players.find(p=>p.id===btn.dataset.player);if(!player)break;
      if(pub.roster.some(p=>p.id===player.id))break;
      const wasBrowsing=!attendanceSearch.trim();
      const oldScroll=wasBrowsing?($('#attendance-results')?.scrollTop||0):0;
      const success=await act(()=>api.checkIn(player.id),`${player.name} checked in.`);
      if(success){
        attendanceSearch='';attendanceDropdownOpen=true;attendanceActive=0;
        const input=$('#attendance-search');if(input){input.value='';if(document.activeElement===input)input.focus();}
        updateAttendanceSuggestions();
        if(wasBrowsing){const results=$('#attendance-results');if(results)results.scrollTop=oldScroll;}
      }
      break;
    }
    case 'attendance-remove':{
      if(!adminGranted||pub?.event?.status!=='open')break;
      const player=admin.players.find(p=>p.id===btn.dataset.player);
      if(confirm(`Remove ${player?.name||'this player'} from today's attendance? Their profile and rating will stay saved.`)){
        const success=await act(()=>api.removeSignup(pub.event.id,btn.dataset.player),`${player?.name||'Player'} removed from check-in.`);
        if(success&&attendanceSearch.trim()){attendanceDropdownOpen=true;updateAttendanceSuggestions();}
      }
      break;
    }
    case 'checkin-player':{const player=admin.players.find(p=>p.id===btn.dataset.player);await act(()=>api.checkIn(btn.dataset.player),`${player?.name||'Player'} checked in.`);break;}
    case 'remove-signup':{const player=admin.players.find(p=>p.id===btn.dataset.player);if(confirm(`Remove ${player?.name||'this player'} from the current signup? Their MMR will be kept.`))await act(()=>api.removeSignup(pub.event.id,btn.dataset.player),'Player removed from this signup.');break;}
    case 'manual-rotation-transfers':openRotationTransferDialog();break;
    case 'close-rotation-transfers':closeRotationTransferDialog();break;
    case 'save-rotation-transfers':saveRotationTransferPlan();break;
    case 'random-rotation-transfers':{if(adminGranted&&isRotationWaveComplete()){rotationManualPlan=[];rotationManualKey=rotationSelectionKey();closeRotationTransferDialog();render();flash('Random transfers selected for the next games.');}break;}
    case 'rotate-five-teams':await rotateFiveTeams();break;
    case 'enable-rotation-roles':if(adminGranted&&fiveRotation())await act(()=>api.enableFiveRotationPositions(pub.event.id),'Assigned roles are now visible on Live Courts and the kiosk.');break;
    case 'next-round':await startNextTeams(false);break;
    case 'reset':if(confirm('Erase team assignments and reopen check-in? No results can be recorded.'))await act(()=>api.resetRound(pub.event.id),'Teams reset. You can rebalance and publish again.');break;
    case 'finish-session-confirm':{
      if(!adminGranted||tab!=='admin'||!btn.closest('.admin-finish-session')||!pub?.event)break;
      const currentId=pub.event.id;
      const answer=prompt(`Finish ${pub.event.title} for ${niceDate(pub.event.date)}?\n\nThis will clear the public live court view. Match history and profiles are retained.\n\nType FINISH to confirm:`,'');
      if(answer!=='FINISH'){if(answer!==null)flash('Session not finished. Enter FINISH exactly to confirm.',true);break;}
      if(pub?.event?.id!==currentId){flash('Session changed; refresh before finishing.',true);break;}
      await act(()=>api.closeEvent(currentId),'Daily session finished. Scores and player data were preserved.');break;
    }
    case 'logout':if(db)await db.auth.signOut();user=null;admin=null;adminGranted=false;showMmr=false;if(demo)await setDemoMode(false);await refresh(true);flash('Signed out.');break;
  }});
  document.addEventListener('change',async ev=>{
    if(ev.target?.id==='bulk-screenshot'){await bulkImportScreenshot(ev.target.files?.[0]);ev.target.value='';return;}
    if(ev.target?.classList?.contains('bulk-select')){const row=bulkRegistrationRows[Number(ev.target.dataset.row)];if(row){row.selected=ev.target.checked;renderBulkRegistrationRows();}return;}
    if(ev.target?.classList?.contains('bulk-choice')){
      const row=bulkRegistrationRows[Number(ev.target.dataset.row)];if(row){row.selectedId=ev.target.value||null;row.manual=Boolean(row.selectedId);row.status=row.manual?'manual':'unmatched';row.selected=false;renderBulkRegistrationRows();}return;
    }
    if(ev.target?.closest('#create-form'))updateCreateSessionSummary();if(ev.target?.id==='team-naming-mode'){if(!adminGranted||!pub?.event)return;const mode=ev.target.value;ev.target.disabled=true;await act(()=>api.setTeamNamingMode(pub.event.id,mode),mode==='funny'?'Funny volleyball team names enabled for everyone.':'Numbered teams enabled: Blue 1–3, Red 4–6.');return;}if(ev.target?.id==='score-target-select'){if(!adminGranted||pub?.event?.status!=='open')return;const target=Number(ev.target.value);ev.target.disabled=true;await act(()=>api.setTargetScore(pub.event.id,target),`Target set to ${target}, win by 2.`);return;}if(ev.target?.id==='show-player-positions-toggle'){if(!adminGranted||!pub?.event||admin?.position_balance!==true)return;const enabled=ev.target.checked;ev.target.disabled=true;await act(()=>api.setShowPlayerPositions(pub.event.id,enabled),enabled?'Positions now shown on Live Courts and kiosk.':'Positions hidden on Live Courts and kiosk.');return;}if(['ignore-mmr-toggle','checkin-ignore-mmr-toggle'].includes(ev.target?.id)){if(!adminGranted||pub?.event?.status!=='open')return;const enabled=ev.target.checked;ev.target.disabled=true;await act(()=>api.setIgnoreMmr(pub.event.id,enabled),enabled?'MMR ignored for team creation; results still affect ratings.':'MMR tie-breaker restored; roles, gender and teammates still take priority.');return;}if(ev.target?.id==='gender-balance-toggle'){if(!adminGranted||pub?.event?.status!=='open')return;const enabled=ev.target.checked;ev.target.disabled=true;await act(()=>api.setGenderBalance(pub.event.id,enabled),enabled?'Women balancing enabled for the next round.':'Women balancing disabled.');return;}if(ev.target?.id==='position-balance-toggle'){if(!adminGranted||pub?.event?.status!=='open')return;const enabled=ev.target.checked;ev.target.disabled=true;await act(()=>api.setPositionBalance(pub.event.id,enabled),enabled?'Position-aware sorting enabled.':'Position-aware sorting disabled.');return;}if(ev.target?.id==='add-tier'){const custom=ev.target.value==='custom',area=$('#new-player-custom-mmr'),input=$('#add-custom-mmr');if(area&&input){area.hidden=!custom;input.disabled=!custom;input.required=custom;}}if(ev.target?.classList?.contains('tier-preset')&&ev.target.value){ev.target.closest('.profile-controls').querySelector('.profile-mmr').value=ev.target.value;}if(ev.target?.id==='leaderboard-filter'&&adminGranted){leaderboardPosition=ev.target.value;$('#leaderboard-body').innerHTML=renderLeaderboard();}});
  document.addEventListener('input',ev=>{if(ev.target?.id==='bulk-registration-text'){bulkRegistrationText=ev.target.value;return;}if(ev.target?.id==='who-search'){publicAttendanceSearch=ev.target.value;const ul=$('#who-players');if(ul)ul.innerHTML=renderPublicAttendanceItems();}if(ev.target?.id==='attendance-search'){attendanceSearch=ev.target.value;attendanceDropdownOpen=true;attendanceActive=0;updateAttendanceSuggestions();const results=$('#attendance-results');if(results)results.scrollTop=0;}if(ev.target?.closest('.live-score-form')){const form=ev.target.closest('.live-score-form');scoreDrafts.set(form.dataset.match,{a:form.querySelector('[name=score-a]')?.value??'',b:form.querySelector('[name=score-b]')?.value??''});updateScorePreview(form);}if(ev.target?.id==='player-search'){searchText=ev.target.value;const pos=ev.target.selectionStart;$('#admin-body').innerHTML=renderAdmin();const restored=$('#player-search');restored?.focus();if(pos!==null)restored?.setSelectionRange(pos,pos);}});
  document.addEventListener('keydown',ev=>{
    if(ev.target?.id!=='attendance-search')return;
    if(ev.key==='Escape'){attendanceDropdownOpen=false;updateAttendanceSuggestions();return;}
    if(!pub?.event || pub.event.status!=='open')return;
    const choices=attendanceSearch.trim()?attendanceMatches().slice(0,10):attendanceMatches();
    if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){
      ev.preventDefault();attendanceDropdownOpen=true;
      if(choices.length){attendanceActive=(attendanceActive+(ev.key==='ArrowDown'?1:-1)+choices.length)%choices.length;}
      updateAttendanceSuggestions();
      const option=$(`#attendance-option-${attendanceActive}`),list=$('#attendance-results');
      if(option&&list){const top=option.offsetTop-list.offsetTop,bottom=top+option.offsetHeight;
        if(top<list.scrollTop)list.scrollTop=top;
        else if(bottom>list.scrollTop+list.clientHeight)list.scrollTop=bottom-list.clientHeight;}
      return;
    }
    if(ev.key==='Enter'){
      ev.preventDefault();const selected=choices[attendanceActive]||choices[0];
      if(selected && !pub.roster.some(p=>p.id===selected.id)){
        const button=document.querySelector(`.attendance-option[data-player="${CSS.escape(selected.id)}"]`);
        button?.click();
      }
    }
  });
  document.addEventListener('click',ev=>{
    if(!ev.target.closest('.attendance-search-wrap')&&attendanceDropdownOpen){attendanceDropdownOpen=false;updateAttendanceSuggestions();}
  });
  document.addEventListener('focusin',ev=>{
    if(ev.target?.id==='attendance-search'&&adminGranted&&pub?.event?.status==='open'){attendanceDropdownOpen=true;attendanceActive=0;updateAttendanceSuggestions();}
  });
  $('#demo-reset').addEventListener('click',()=>{if(!demo||!adminGranted)return;if(!confirm('Reset the demo, sample players, and all round results?'))return;demoData=seedDemo();demoData.signups=demoData.players.slice(0,36).map((p,i)=>({player_id:p.id,checked_at:new Date(Date.now()+i*1000).toISOString()}));storeDemo();searchText='';refresh();flash('Practice session reset with 36 sample players checked in.');});
  window.addEventListener('hashchange',()=>{const wanted=window.location.hash.slice(1);if(wanted!==tab)switchTab(wanted,true);});
  async function init(){
    if(configured&&!db){flash('Supabase library could not load. Check your internet connection.',true);return;}
    if(db){const {data}=await db.auth.getSession();user=data?.session?.user||null;
      db.auth.onAuthStateChange((_event,session)=>{user=session?.user||null;if(!user){adminGranted=false;admin=null;if(demo){setDemoMode(false).catch(()=>{});}else{enforceAdminNavigation();if(pub)render();}}});}
    await refresh();
    const hash=window.location.hash.substring(1);
    if(['signup','courts','who','leaderboard','admin'].includes(hash))switchTab(hash);
    if(requestedDemo)await setDemoMode(true);
    openSyncChannel();
    // Backup refresh only once per minute. Paused in background tabs and
    // while typing in editable fields to avoid losing unsaved form values.
    setInterval(()=>{
      if(!mutating&&document.visibilityState==='visible'&&!document.activeElement?.matches('input,select,textarea,[contenteditable="true"]'))refresh();
    },BACKUP_REFRESH_MS);
    document.addEventListener('visibilitychange',()=>{
      if(document.visibilityState==='hidden'){closeSyncChannel();return;}
      if(!demo)openSyncChannel();
      if(!mutating)refresh(true);
    });
    window.addEventListener('online',()=>{if(document.visibilityState==='visible'){openSyncChannel();if(!mutating)refresh(true);}});
    window.addEventListener('offline',closeSyncChannel);
    window.addEventListener('pagehide',closeSyncChannel);
  }
  init().catch(e=>flash(errText(e),true));
})();
