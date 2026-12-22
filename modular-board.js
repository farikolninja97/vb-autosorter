/* RallyRank V1.78 - responsive court map / sideline display, shared by preview and public view. */
(function(root){
'use strict';
const safe=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function render({teams=[],matches=[],config={},overflow=[],checkedCount=null,preview=false,showRosters=true,canScore=false,slots=null,rankTag=null,showAverages=false}){
 const core=root.RallyModularCore;if(!core)throw Error('Court planner is unavailable.');
 const board=core.courtBoardState(teams,matches,config,overflow,checkedCount);
 const average=team=>{
   if(!showAverages||!preview||!team)return '';
   const players=team.players.filter(p=>!p.is_placeholder);
   if(!players.length||players.some(p=>p.mmr==null||!Number.isFinite(Number(p.mmr))))return '';
   const value=Math.round(players.reduce((sum,p)=>sum+Number(p.mmr),0)/players.length);
   return `<b class="team-average">Avg MMR ${value.toLocaleString('en-US')}</b>`;
 };
 const movable=p=>preview&&slots?.has(p);
 const attrs=p=>movable(p)?` data-slot="${safe(slots.get(p))}" tabindex="0" role="button" aria-pressed="false"`:'';
 const grip=p=>movable(p)?'<b class="swap-grip" aria-hidden="true">⠿</b>':'';
 const showRoles=config.team_size===6&&config.assign_positions&&(preview||config.show_positions);
 const roleLabel=r=>r==='Opposite'?'Right Side':r;
 const sidelineRole=p=>showRoles&&p.assigned_position?`<b class="sideline-role">${safe(roleLabel(p.assigned_position))}</b>`:'';
 const perCourt=board.courts.map(c=>{
   const teamTitle=t=>t?`Team ${(t.court-1)*config.teams_per_court+t.number}`:'Awaiting team';
   const roleCode=role=>({'Outside Hitter':'OH','Middle Blocker':'MB','Opposite':'OPP','Setter':'S','Libero':'L','Unspecified':'—'})[role]||role||'—';
   const preference=(label,role)=>`<span title="${safe(label)}: ${safe(role||'—')}" aria-label="${safe(label)}: ${safe(role||'—')}">${safe(roleCode(role))}</span>`;
   // Rotate the bottom side 180 degrees without altering stored slots.
   
   const courtOrder=(team,half)=>{
     const roster=team?.players||[];
     if(!showRoles||!roster.some(p=>p.assigned_position))return roster;
     const positions=half==='left'
       ? ['Setter','Libero','Outside Hitter','Outside Hitter','Opposite','Middle Blocker']
       : ['Middle Blocker','Opposite','Outside Hitter','Outside Hitter','Libero','Setter'];
     const remaining=roster.slice();
     const ordered=positions.map(role=>{
       const i=remaining.findIndex(p=>p.assigned_position===role);
       return i<0?null:remaining.splice(i,1)[0];
     });
     return ordered.map(p=>p||remaining.shift()).filter(Boolean).concat(remaining);
   };
   const players=(t,half)=>courtOrder(t,half).map(p=>{
     const isSub=!!p.is_placeholder;
     const assigned=showRoles&&p.assigned_position;
     const pri=p.position||p.primary_position||null,sec=p.secondary_position||null;
     const fit=assigned&&!isSub?(pri===p.assigned_position||pri==='Flex'?'pref-green':sec===p.assigned_position||sec==='Flex'?'pref-yellow':'pref-red'):'';
     const details=config.show_preferences&&assigned&&!isSub&&(pri||sec)
       ? `<small class="preference-text">Pref. ${preference('Primary',pri)} › ${preference('Secondary',sec)}</small>`:'';
     return `<li class="court-person ${isSub?'court-sub':''}"${attrs(p)}>${grip(p)}
       <span class="court-person-line">${fit?`<span class="player-dot ${fit}" aria-hidden="true"></span>`:''}<span>${safe(isSub?'Sub needed':p.name)}</span></span>
       ${assigned?`<small class="assigned-role">${safe(roleLabel(assigned))}</small>`:''}${details}${rankTag?.(p)||''}
     </li>`;
   }).join('');
   const winButton=team=>canScore&&!preview&&team&&c.current&&c.active.length===2
     ? `<button type="button" class="court-win" data-action="winner" data-match="${safe(c.current.id)}" data-winner="${safe(team.id)}" aria-label="${safe(teamTitle(team))} won on Court ${c.court}">✓ Won</button>`:'';
   const half=(team,letter)=>`<div class="court-half court-half-${letter}"><div class="court-half-head"><strong>${safe(teamTitle(team))}</strong>${average(team)}${winButton(team)}<span>${team?.players?.filter(p=>!p.is_placeholder).length||0}/${config.team_size}</span></div>${team&&showRosters?`<ul class="court-people">${players(team,letter)}</ul>`:'<p class="court-empty-note">No team assigned</p>'}</div>`;
   const [a,b]=c.active;
   const nextA=c.nextPair[0],nextB=c.nextPair[1];
   const entering=c.nextPair.filter(t=>!c.active.some(a=>String(a.id)===String(t.id)));
   const leaving=c.active.filter(t=>!c.nextPair.some(n=>String(n.id)===String(t.id)));
   const returns=leaving.some(t=>c.matches.some(m=>!m.winner_team_id&&m!==c.current&&[m.team_a_id,m.team_b_id].some(id=>String(id)===String(t.id))));
   const rotation=c.next?`<div class="rotation-followup"><strong>Next on this court:</strong> ${safe(teamTitle(nextA))} vs ${safe(teamTitle(nextB))}${entering.length?`<div class="rotation-transfer"><span class="rotation-enter">↗ ${entering.map(t=>safe(teamTitle(t))).join(', ')} enters</span>${leaving.length?`<span class="rotation-leave">↘ ${leaving.map(t=>safe(teamTitle(t))).join(', ')} ${returns?'to sideline':'finishes this round'}</span>`:''}</div>`:'<div class="rotation-transfer">↻ Rematch · same teams</div>'}</div>`:c.idle?'<div class="rotation-followup">No teams assigned · available court</div>':!c.current&&c.matches.length?'<div class="rotation-followup">✓ All court matches complete · Ready for next round</div>':c.current?`<div class="rotation-followup"><strong>Now playing:</strong> ${safe(teamTitle(a))} vs ${safe(teamTitle(b))} · Game ${c.current.order}</div>`:'<div class="rotation-followup">Ready for the first match</div>';
   const status=c.idle?'IDLE':!c.current&&c.matches.length?'COMPLETE':preview?'PREVIEW':'PLAYING';
   return `<section class="visual-court-card" id="court-${c.court}" data-court="${c.court}"><div class="visual-court-header"><div><span class="court-icon ${c.court===1?'court-blue':c.court===2?'court-red':'court-neutral'}"></span><strong>Court ${c.court}</strong></div><span class="court-state">${status}</span></div><div class="court-playing-field ${c.idle?'court-field-idle':''}">${half(a,'left')}<div class="court-net" aria-label="Volleyball net"></div>${half(b,'right')}</div>${rotation}${c.waiting.length?`<div class="court-bench"><strong>${c.next?'Waiting beside Court':'No more games scheduled on Court'} ${c.court}</strong><div class="court-bench-tags">${c.waiting.map(t=>`<span>${safe(teamTitle(t))} · ${(t.players||[]).filter(p=>!p.is_placeholder).length} players</span>`).join('')}</div></div>`:''}</section>`;
 }).join('');
 const waitingTeamCards=board.sidelineTeams.map(({court,team})=>{
   const c=board.courts[court-1];
   const game=c.matches.find(m=>!m.winner_team_id&&[m.team_a_id,m.team_b_id].some(id=>String(id)===String(team.id)));
   const title='Team '+((court-1)*config.teams_per_court+Number(team.number));
   const count=team.players.filter(p=>!p.is_placeholder).length;
   const when=game?(game===c.next?'Up next · ':'')+'Game '+game.order:c.matches.length?'Done for this round':'Waiting for schedule';
   const heading=game?`<a class="sideline-route" href="#court-${court}" aria-label="${title}, view Court ${court}"><span>${title}</span><span aria-hidden="true">→</span><span class="route-destination">${'Court '+court}</span></a>`:`<strong>${title} · Court ${court}</strong>`;
   return `<div class="sideline-team" data-destination="${court}">${heading}${average(team)}<small>${safe(when)} · ${count}/${config.team_size} players</small><div class="sideline-names">${team.players.map(p=>`<span class="${p.is_placeholder?'sideline-open':''}"${attrs(p)}>${grip(p)}${safe(p.is_placeholder?'✳ Sub needed':p.name)}${sidelineRole(p)}${rankTag?.(p)||''}</span>`).join('')}</div></div>`;
 }).join('');
 const planning=!teams.length&&!matches.length;
 const overflowNames=board.overflowPlayers.slice(0,50).map(p=>`<span${attrs(p)}>${grip(p)}${safe(p.name||p)}${rankTag?.(p)||''}</span>`).join('');
 const remaining=board.overflowPlayers.length>50?`<details class="more-sideline"><summary>Show ${board.overflowPlayers.length-50} more names</summary><div class="sideline-names">${board.overflowPlayers.slice(50).map(p=>`<span${attrs(p)}>${grip(p)}${safe(p.name||p)}${rankTag?.(p)||''}</span>`).join('')}</div></details>`:'';
 return `<div class="court-map" data-used-courts="${board.usedCourts}" data-waiting="${board.waitingCount}"><div class="board-metrics"><span><strong>${board.usedCourts}</strong> / ${config.courts} active courts</span><span><strong>${board.playingCount}</strong> playing now</span><span><strong>${board.waitingCount}</strong> waiting on sideline</span></div><div class="board-areas"><div class="visual-courts">${perCourt}</div><aside class="sideline-panel"><div class="sideline-header"><div><div class="sideline-eyebrow">SIDELINE</div><h3>Team assignments</h3></div><span class="sideline-total">${board.waitingCount}</span></div>${waitingTeamCards}${board.overflowCount?`<div class="sideline-overflow"><strong>${planning?'Checked in · awaiting teams':'Overflow · checked in, not playing'}</strong><small>${board.overflowCount} waiting ${planning?'for team creation':'for the next team draw'}</small><div class="sideline-names">${overflowNames||'<span>See organizer for names</span>'}</div>${remaining}</div>`:''}${!board.waitingCount?'<p class="sideline-none">No players waiting.</p>':''}</aside></div></div>`;
}
const api={render};root.RallyCourtBoard=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
