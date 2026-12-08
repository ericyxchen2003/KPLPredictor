'use strict';
const $ = id => document.getElementById(id);
const sides=['蓝','红'], storageKey='kpl-draft-room-v1', heroStorageKey='kpl-draft-extra-heroes-v1';
let model, outcomeModel, series, ranking=[], laneFilter=-1, editor, extraHeroes=[];
const hero=h=>model.catalog.heroes[h];
const team=t=>model.catalog.teams[series.teams[t]]?.name || ['队伍 A','队伍 B'][t];
const current=()=>Series.roundAt(series,series.game);
const order=()=>KPLRules.orders[series.format];
const action=k=>k==='b'?'禁用':'选用';
const names=ids=>ids.map(hero).join('、');
function el(tag,cls,text) {
  const element=document.createElement(tag);
  if (cls) element.className=cls;
  if (text!==undefined) element.textContent=text;
  return element;
}
function button(text,fn,cls) {
  const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;
}
function portrait(h) {
  const tile=el('span','portrait',hero(h).slice(0,1));
  tile.setAttribute('aria-hidden','true');
  if (h>0) {
    const image=el('img'); image.alt='';image.loading='lazy';image.onerror=()=>image.remove();
    image.src='portraits/'+h+'.jpg';tile.append(image);
  }
  return tile;
}
function heroButton(h,fn) {
  const b=button('',fn,'heroTile');
  b.dataset.hero=h;b.append(portrait(h),el('span','heroName',hero(h)));return b;
}
function status(text) { $('error').textContent=text;$('error').hidden=!text; }
function commit(next, errorBox) {
  try { Series.validate(next,model); }
  catch (err) {
    if (errorBox) errorBox.textContent=err.message;
    else { render();status(err.message); }
    return false;
  }
  series=next;status('');
  try { localStorage.setItem(storageKey,JSON.stringify(series)); }
  catch { status('浏览器未能保存，本次记录仍可继续使用。'); }
  render();return true;
}
function visit(n) {
  const next=structuredClone(series);
  next.rounds[n]=Series.roundAt(next,n);next.game=n;commit(next);
}
function changeTeam(camp,id) {
  const next=structuredClone(series), t=current().blue ^ camp;
  if (id && next.teams[1-t]===id) next.rounds[next.game].blue^=1;
  else next.teams[t]=id;
  commit(next);
}
function seriesWithNextHero(h) {
  const next=structuredClone(series);
  next.rounds[next.game].prefix.push(h);
  return next;
}
function addHero(h) {
  if (!ranking.some(r=>r.h===h)) return;
  if (commit(seriesWithNextHero(h)) && $('pool').open) $('pool').close();
  else if (!$('error').hidden && $('pool').open) $('poolMessage').textContent=$('error').textContent;
}
function resultControl(n) {
  const label=el('label','resultControl','第 '+n+' 局胜方'+(n===series.game?'（赛后填写）':'')),select=el('select');
  select.dataset.winner=n;select.id='winnerGame'+n;
  select.replaceChildren(new Option('未录入（选填）',''),...([0,1].map(t=>new Option(team(t),String(t)))));
  select.value=String(series.rounds[n]?.winner??'');
  select.onchange=()=>{
    const next=structuredClone(series);
    const round=next.rounds[n] ||= Series.roundAt(next,n);
    round.winner=select.value===''?null:Number(select.value);
    commit(next);
  };
  label.append(select);
  if (!outcomeModel.benchmark.usesKills) return label;
  const controls=el('div','resultInput'),extra=el('details','killDetails'),kills=series.rounds[n]?.kills;
  const entry=el('form','killForm'),text=el('label','',team(0)+' 对 '+team(1)+' · 击杀比分');
  const input=el('input');input.id='killGame'+n;input.placeholder='例 12:8';input.value=kills?kills.join(':'):'';
  const save=el('button','','保存');save.type='submit';
  text.append(input);entry.append(text,save);
  input.oninput=()=>input.setCustomValidity('');
  entry.onsubmit=e=>{
    e.preventDefault();
    const value=input.value.trim(),parsed=value.match(/^(\d{1,3})\s*[:：–-]\s*(\d{1,3})$/);
    if (value && !parsed) {input.setCustomValidity('按两队顺序填写击杀数，如 12:8。');input.reportValidity();return;}
    const next=structuredClone(series),round=next.rounds[n] ||= Series.roundAt(next,n);
    round.kills=parsed?[Number(parsed[1]),Number(parsed[2])]:null;commit(next);
  };
  extra.append(el('summary','',kills?'击杀 '+kills.join('–'):'补录击杀比分（选填）'),entry);
  controls.append(label,extra);return controls;
}
function renderSetup() {
  const r=current();
  $('blue').value=series.teams[r.blue];$('red').value=series.teams[1-r.blue];$('bo').value=series.bo;
  const links=[];
  for (let n=1;n<=series.bo;n++) {
    const b=button('第 '+n+' 局',()=>visit(n),n===series.game?'selected':'');
    b.dataset.game=n;b.setAttribute('aria-current',n===series.game?'step':'false');
    if (series.legacy && n<=series.legacy.through) { b.disabled=true;b.title='已保存在旧版前局汇总中'; }
    links.push(b);
  }
  $('roundNav').replaceChildren(el('span','sub','当前小局'),...links);
  $('historyBar').hidden=series.game===1;
  $('historyLinks').replaceChildren();
  if (series.legacy) $('historyLinks').append(button('查看旧版前局汇总',openSettings));
  for (let n=(series.legacy?.through || 0)+1;n<series.game;n++) {
    const data=Series.lineup(series,Series.roundAt(series,n)), count=data.picks.flat().length;
    const text=(count===10?'查看':'补录')+'第 '+n+' 局阵容';
    const b=button(text+' · '+count+'/10',()=>openHistory(n),count===10?'':'historyPrompt');
    const group=el('div','historyRound');b.dataset.history=n;group.append(b,resultControl(n));$('historyLinks').append(group);
  }
  $('historyHint').textContent=series.game===7?'第七局采用盲选，前局记录供回看。':'补录阵容会扣除该队用过的英雄。只记得前局胜方，也可以单独填写来更新本局胜率。';
}
function renderCamp(c,r,turn) {
  const t=r.blue ^ c, data=Series.lineup(series,r);
  const camp=el('article','camp '+(c?'red':'blue'));
  const header=el('div','campHead');
  header.append(el('span','sideBadge',sides[c]+'方'),el('h3','',team(t)));camp.append(header);
  for (const [letter,kind] of [['b','bans'],['p','picks']]) {
    const ids=data[kind][t],slots=el('div','slots '+kind);
    camp.append(el('h4','',letter==='b'?'禁用 · BAN':'选用 · PICK'));
    const capacity=letter==='b'?(series.format-10)/2:5;
    for (let j=0;j<capacity;j++) {
      const h=ids[j], active=turn===String(c+1)+letter && j===ids.length;
      const slot=active ? button('',openPool,'slot active') : el('div','slot'+(h?' filled':''));
      if (h) slot.append(portrait(h),el('span','slotName',hero(h)));
      else slot.append(el('span','slotMark',active?'+':'·'),el('span','slotName',active?'点击录入':(letter==='b'?'禁':'选')+(j+1)));
      if (active) slot.setAttribute('aria-label','录入'+sides[c]+'方实际'+action(letter)+'英雄');
      slots.append(slot);
    }
    camp.append(slots);
  }
  if (series.game>1) {
    const used=Series.historyBefore(series,series.game).picks[t];
    const p=el('p','spent');p.append(el('strong','','前局已选 '+used.length+' 人'),document.createTextNode(used.length?'  '+names(used):'  尚无记录'));camp.append(p);
  }
  return camp;
}
function renderWin(r) {
  const blind=series.game===7;
  $('currentResult').replaceChildren();
  $('winEstimate').hidden=blind;
  if (blind) {
    $('winStage').textContent='巅峰对决';
    $('winNote').textContent='胜率模型覆盖标准征召，第七局盲选暂缺可验证的阵容估计。';
    return;
  }
  const state=Series.outcomeState(series);
  const blue=KPLOutcome.predict(outcomeModel,state);
  const original=KPLOutcome.predict(outcomeModel,{...state,picks:[[],[]],bans:[[],[]]});
  const tenths=Math.round(blue*1000);
  const confirmed=state.picks.flat().length,banned=state.bans.flat().length;
  if (confirmed===10) $('currentResult').append(resultControl(series.game));
  $('winStage').textContent=confirmed===10?'最终阵容预测':confirmed+banned?'BP 进行中':'BP 前预测';
  $('winBlueName').textContent='蓝方 · '+team(r.blue);
  $('winRedName').textContent='红方 · '+team(1-r.blue);
  $('winBlue').textContent=(tenths/10).toFixed(1)+'%';
  $('winRed').textContent=((1000-tenths)/10).toFixed(1)+'%';
  $('winFill').style.width=(tenths/10)+'%';
  const detail=confirmed+banned?'已录入 '+banned+' 禁、'+confirmed+' 选。BP 前蓝方胜率 '+(original*100).toFixed(1)+'%。':'录入实际禁选后，双方胜率会随之更新。';
  $('winNote').textContent=(state.teams.every(Boolean)?'':'未选战队按联赛平均实力估计。')+detail+
    (state.priorResults.length?' 已计入 '+state.priorResults.length+' 局赛果。':'')+
    (outcomeModel.benchmark.usesKills && state.priorKills.length?' 已计入 '+state.priorKills.length+' 局击杀比分。':'');
  return blue;
}
function candidateImpact(h,currentBlue) {
  const state=Series.outcomeState(seriesWithNextHero(h));
  const blue=KPLOutcome.predict(outcomeModel,state);
  const blueTenths=Math.round(blue*1000);
  const change=blue-currentBlue;
  const hundredths=Math.sign(change)*Math.round(Math.abs(change)*10000);
  const impact=el('span','candidateImpact');
  for(const [camp,side] of sides.entries()){
    const row=el('span','impactSide '+(camp===0?'blue':'red'));
    const rate=(camp===0?blueTenths:1000-blueTenths)/10;
    const delta=camp===0?hundredths:-hundredths;
    const signed=(delta>0?'+':delta<0?'−':'')+(Math.abs(delta)/100).toFixed(2);
    row.append(el('span','',side+'方'),el('b','afterRate',rate.toFixed(1)+'%'),el('span','impactDelta','('+signed+')'));
    impact.append(row);
  }
  return impact;
}
function render() {
  const r=current(), i=r.prefix.length, summary=Series.hasSummary(r),blind=series.game===7;
  const turn=blind || summary ? null:order()[i];
  renderSetup();
  const currentBlue=renderWin(r);
  $('stamp').textContent='数据截至 '+model.date+' · '+model.games.toLocaleString()+' 局';
  $('nextTeam').textContent='第 '+series.game+' 局'+(turn?'  /  第 '+(i+1)+' 手':'');
  $('next').textContent=turn?sides[+turn[0]-1]+'方'+action(turn[1])+' · '+team(r.blue^(+turn[0]-1)):
    blind?'巅峰对决 · 双方盲选':summary?'本局阵容已补录':'本局 BP 完成';
  $('openPool').hidden=!turn && !summary;
  $('openPool').textContent=summary?'编辑本局阵容':turn?'＋ 录入实际'+action(turn[1])+'英雄':'';
  $('openPool').onclick=summary?()=>openHistory(series.game):openPool;
  $('undo').disabled=!i;$('undo').title='撤销本局最近一次逐手录入';
  $('advance').hidden=!!turn || series.game>=series.bo;
  $('advance').textContent='进入第 '+(series.game+1)+' 局 →';
  $('camps').replaceChildren(...(blind?[el('p','message','第七局双方同时盲选。')]:sides.map((_,c)=>renderCamp(c,r,turn))));
  $('formatLabel').textContent=blind?'巅峰对决':(series.format-10)+' 个禁用位 · 全局 BP';
  $('progress').textContent=blind?'盲选':summary?'按阵容补录':i+' / '+order().length;
  $('timeline').replaceChildren(...(!blind && !summary?order().map((t,j)=>{
    const mark=el('span','tick '+(j<i?'done':j===i?'active':''),String(j+1));
    mark.title=sides[+t[0]-1]+'方'+action(t[1])+' · '+(hero(r.prefix[j])||'待录入');return mark;
  }):[]));
  ranking=turn?KPL.predict(model,Series.predictionState(series)):[];
  const note=$('impactNote');
  if(note){
    note.hidden=!ranking.length;
    if(ranking.length)note.textContent='若'+sides[+turn[0]-1]+'方'+action(turn[1])+'该英雄，双方预测胜率如下。括号内是相对当前胜率的变化，单位为百分点。';
  }
  const panel=$('ranks');panel.replaceChildren();
  for (const [j,item] of ranking.slice(0,5).entries()) {
    const b=button('',()=>addHero(item.h),'rank');
    b.dataset.hero=item.h;
    b.append(portrait(item.h),el('strong','',hero(item.h)),el('span','num','检索 '+(item.probability*100).toFixed(1)+'%'),
      candidateImpact(item.h,currentBlue),el('small','','#'+(j+1)+' · 录入'));panel.append(b);
  }
  if (!ranking.length) panel.append(el('p','message',blind?'巅峰对决没有逐手禁选。':summary?'已保存的阵容将用于后续小局。':turn?'当前没有可用英雄。':'本局已录入完成。'));
  $('workspace').hidden=false;$('newSeries').disabled=false;
}
function matchQuery(h,q) { return hero(h).toLowerCase().includes(q) || String(h).includes(q); }
function laneButtons(container,selected,change) {
  container.replaceChildren(...['全部',...model.catalog.roles].map((name,i)=>{
    const b=button(name,()=>change(i-1),selected===i-1?'chosen':'');
    b.setAttribute('aria-pressed',String(selected===i-1));return b;
  }));
}
function registerExtra(name) {
  if (!extraHeroes.includes(name)) extraHeroes.push(name);
  const h=-(extraHeroes.indexOf(name)+1);model.catalog.heroes[h]=name;
  if (!model.seen.includes(h)) model.seen.push(h);
  if (name.startsWith('元流之子') && !model.catalog.family.includes(h)) model.catalog.family.push(h);
  model.primaryLane[h]=-1;return h;
}
function offerNew(list,query,enter) {
  if (!/^[\p{L}][\p{L}0-9（）()·]{0,19}$/u.test(query) || Object.values(model.catalog.heroes).some(n=>n.toLowerCase().includes(query.toLowerCase()))) return;
  list.append(button('登记新英雄「'+query+'」',()=>{
    const h=registerExtra(query);
    try {localStorage.setItem(heroStorageKey,JSON.stringify(extraHeroes));} catch { /* usable in this session */ }
    enter(h);
  }));
}
function openPool() {
  const r=current(),turn=order()[r.prefix.length];
  if (!turn || series.game===7 || Series.hasSummary(r)) return;
  $('poolTitle').textContent='第 '+(r.prefix.length+1)+' 手 · '+team(r.blue^(+turn[0]-1))+'实际'+action(turn[1]);
  $('search').value='';$('poolMessage').textContent='';laneFilter=-1;renderPool();$('pool').showModal();$('search').focus();
}
function renderPool() {
  const q=$('search').value.trim(), list=$('heroes');
  list.replaceChildren();
  const allowed=new Set(ranking.map(x=>x.h));
  const visible=model.seen.filter(h=>(laneFilter<0 || laneFilter===model.primaryLane[h]) && matchQuery(h,q.toLowerCase()))
    .sort((a,b)=>Number(allowed.has(b))-Number(allowed.has(a)) || a-b);
  for (const h of visible) {
    const b=heroButton(h,()=>addHero(h));
    if (!allowed.has(h)) {
      b.disabled=true;
      const ps=Series.predictionState(series), turn=order()[ps.prefix.length], c=Number(turn[0])-1;
      const reason=ps.prefix.includes(h)?'本局已禁选':ps.disabled.includes(h)?'赛事禁用':
        ps.history[turn[1]==='p'?c:1-c].includes(h)?'前局已用':'本手不可用';
      b.append(el('small','unavailable',reason));
    }
    list.append(b);
  }
  if (!visible.length) { list.append(el('p','message','没有匹配的英雄。'));offerNew(list,q,h=>{render();addHero(h);}); }
  laneButtons($('laneTabs'),laneFilter,lane=>{laneFilter=lane;renderPool();});
}
function openHistory(n) {
  const round=structuredClone(Series.roundAt(series,n));
  editor={n,round,t:current().blue,kind:'picks',lane:-1};
  $('historyTitle').textContent='第 '+n+' 局阵容';
  $('historyHelp').textContent='按战队点选当局各 5 名英雄，可先保存已知部分。'+(round.prefix.length?'逐手录入的英雄可切回该局撤销。':'');
  $('saveHistory').textContent=n===series.game?'保存阵容':'保存并返回第 '+series.game+' 局';
  $('historySearch').value='';$('historyError').textContent='';renderHistory();$('historyEditor').showModal();
}
function editHistoryHero(h) {
  const {round,t,kind}=editor;
  round[kind][t].push(h);$('historySearch').value='';$('historyError').textContent='';
  const counts=Series.lineup(series,round)[kind], limit=kind==='picks'?5:(series.format-10)/2;
  if (counts[t].length===limit && counts[1-t].length<limit) editor.t=1-t;
  renderHistory();
}
function renderHistory() {
  const {n,round,t,kind}=editor, data=Series.lineup(series,round), fixed=Series.recorded(series,round);
  const limit=kind==='picks'?5:(series.format-10)/2;
  $('pickHistory').className=kind==='picks'?'chosen':'';$('banHistory').className=kind==='bans'?'chosen':'';
  const panels=$('historyTeams');panels.replaceChildren();
  for (const slot of [current().blue,1-current().blue]) {
    const card=el('div','historyCard'+(slot===t?' editing':''));
    const select=button(team(slot)+' · '+data[kind][slot].length+'/'+limit,()=>{editor.t=slot;$('historySearch').value='';renderHistory();},'teamTarget');
    card.append(el('small','sub','第 '+series.game+' 局'+sides[current().blue ^ slot]+'方'));
    select.setAttribute('aria-pressed',String(slot===t));select.dataset.team=slot;card.append(select);
    const chips=el('div','chips');
    for (const h of fixed[kind][slot]) chips.append(el('span','chip locked',hero(h)));
    for (const [j,h] of round[kind][slot].entries()) {
      const chip=button(hero(h)+' ×',()=>{round[kind][slot].splice(j,1);editor.t=slot;renderHistory();},'chip');
      chip.setAttribute('aria-label','移除'+team(slot)+'的'+hero(h));chips.append(chip);
    }
    if (!chips.childElementCount) chips.append(el('span','sub','尚未录入'));
    card.append(chips);panels.append(card);
  }
  $('historySearchLabel').textContent='给'+team(t)+'添加第 '+n+' 局'+(kind==='picks'?'选用':'禁用')+'英雄';
  $('historyCount').textContent='双方阵容 '+data.picks.flat().length+' / 10';
  const spent=Series.historyBefore(series,n).picks[kind==='picks'?t:1-t];
  const family=model.catalog.family, already=new Set([...series.disabled,...data.picks.flat(),...data.bans.flat(),...spent]);
  if (spent.some(h=>family.includes(h)) || (kind==='picks' && data.picks.flat().some(h=>family.includes(h)))) family.forEach(h=>already.add(h));
  const q=$('historySearch').value.trim(), list=$('historyHeroes');
  list.replaceChildren();
  laneButtons($('historyLanes'),editor.lane,lane=>{editor.lane=lane;renderHistory();});
  if (data[kind][t].length>=limit) { list.append(el('p','message','该队名额已满。可切换战队或保存记录。'));return; }
  for (const h of model.seen.filter(h=>!already.has(h) && (editor.lane<0 || model.primaryLane[h]===editor.lane) && matchQuery(h,q.toLowerCase())).sort((a,b)=>a-b))
    list.append(heroButton(h,()=>editHistoryHero(h)));
  if (!list.childElementCount) {
    list.append(el('p','message','没有匹配的可用英雄。'));
    offerNew(list,q,h=>{if (!already.has(h) && !(family.includes(h) && spent.some(id=>family.includes(id)))) editHistoryHero(h);});
  }
}
function parseNames(text) {
  return text.trim().split(/[\s、，,；;]+/).filter(Boolean).map(name=>{
    const h=model.seen.find(id=>hero(id)===name || String(id)===name);
    if (!h) throw Error('找不到英雄「'+name+'」。请使用完整名称或 ID。');return h;
  });
}
function openSettings() {
  $('matchDate').value=series.date;
  $('format').value=series.format;
  $('format').disabled=Object.values(series.rounds).some(r=>r.prefix.length || Series.hasSummary(r)) || !!series.legacy;
  $('disabled').value=names(series.disabled);$('legacyFields').hidden=!series.legacy;$('legacyLists').replaceChildren();
  if (series.legacy) {
    $('legacyTitle').textContent='旧版第 1 至 '+series.legacy.through+' 局汇总';
    for (const k of ['picks','bans']) for (const t of [0,1]) {
      const label=el('label','',team(t)+(k==='picks'?'已选':'禁用')),input=el('textarea');
      input.id='legacy'+k+t;input.value=names(series.legacy[k][t]);label.append(input);$('legacyLists').append(label);
    }
  }
  $('formError').textContent='';$('settings').showModal();
}
$('setup').onsubmit=e=>{
  e.preventDefault();
  try {
    const next=structuredClone(series);next.format=+$('format').value;next.disabled=parseNames($('disabled').value);
    next.date=$('matchDate').value;
    if (next.legacy) for (const k of ['picks','bans']) for (const t of [0,1]) next.legacy[k][t]=parseNames($('legacy'+k+t).value);
    if (commit(next,$('formError'))) $('settings').close();
  } catch(err) { $('formError').textContent=err.message; }
};
$('blue').onchange=e=>changeTeam(0,e.target.value);$('red').onchange=e=>changeTeam(1,e.target.value);
$('swap').onclick=()=>{const next=structuredClone(series);next.rounds[next.game].blue^=1;next.rounds[next.game].sideRecorded=true;commit(next);};
$('bo').onchange=e=>{
  const next=structuredClone(series);next.bo=+e.target.value;
  for (const [n,r] of Object.entries(next.rounds)) if (+n>next.bo && r.winner==null && !r.kills && !r.prefix.length && !Series.hasSummary(r)) delete next.rounds[n];
  next.game=Math.min(next.game,next.bo);next.rounds[next.game]=Series.roundAt(next,next.game);commit(next);
};
$('undo').onclick=()=>{const next=structuredClone(series);next.rounds[next.game].prefix.pop();commit(next);};
$('advance').onclick=()=>visit(series.game+1);
$('search').oninput=renderPool;$('historySearch').oninput=renderHistory;
for (const [id,kind] of [['pickHistory','picks'],['banHistory','bans']]) $(id).onclick=()=>{
  editor.kind=kind;$('historySearch').value='';renderHistory();
};
$('saveHistory').onclick=()=>{
  const next=structuredClone(series);next.rounds[editor.n]=editor.round;
  if(commit(next,$('historyError'))) $('historyEditor').close();
};
$('settingsButton').onclick=openSettings;$('newSeries').onclick=()=>$('resetDialog').showModal();
$('confirmNew').onclick=()=>{commit(Series.fresh());$('resetDialog').close();$('blue').focus();};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());

async function unpack(encoded) {
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
async function boot() {
  [model,outcomeModel]=await Promise.all([unpack(window.KPL_MODEL_GZIP),unpack(window.KPL_OUTCOME_GZIP)]);
  const b=outcomeModel.benchmark,pct=x=>(x*100).toFixed(1)+'%';
  $('winBenchmark').textContent=b.from+' 年 KPL 春季赛、夏季赛及年总共 '+b.games.toLocaleString()+' 局。按每届赛前冻结统计，在完整 BP 和已知前局记录下，胜方命中率 '+pct(b.frozen)+'，同场基线 '+pct(b.baseline)+'，Brier 分数 '+b.brier.toFixed(4)+'。';
  model.primaryLane={};
  for (const h of model.seen) {
    const lanes=KPL.laneDistribution(model,h), max=Math.max(...lanes);
    model.primaryLane[h]=max===Math.min(...lanes)?-1:lanes.indexOf(max);
  }
  const teams=Object.entries(model.catalog.teams).sort((a,b)=>b[1].date.slice(0,4).localeCompare(a[1].date.slice(0,4))||a[1].name.localeCompare(b[1].name,'zh'));
  for (const [c,id] of ['blue','red'].entries()) $(id).replaceChildren(new Option('请选择'+sides[c]+'方战队',''),...teams.map(([key,info])=>new Option(info.name,key)));
  series=Series.fresh();
  try {
    for (const name of JSON.parse(localStorage.getItem(heroStorageKey)||'[]')) if (typeof name==='string') registerExtra(name);
    const previous=localStorage.getItem(storageKey);
    if (previous) {
      const old=JSON.parse(previous,(k,value)=>typeof value==='number' && value<0
        ? (model.seen.find(h=>h>0 && hero(h)===hero(value))||value) : value);
      const restored=Series.migrate(old);Series.validate(restored,model);series=restored;
    }
    model.seen=model.seen.filter(id=>id>0 || !model.seen.some(h=>h>0 && hero(h)===hero(id)));
  } catch {status('上次记录无法恢复，已打开空白征召台。');}
  render();
}
boot().catch(err=>{ $('stamp').textContent='模型加载失败';status('请用近期版本的 Edge 或 Chrome 打开项目中的 index.html。'+err.message); });
