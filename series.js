/* A round stores its side assignment. Team slots stay the same for the whole series. */
(function (root) {
  'use strict';
  const rules = typeof module === 'object' ? require('./rules.js') : root.KPLRules;
  const pair = () => [[], []];
  function today() {
    const d=new Date();
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  }
  const newRound = (blue = 0) => ({blue, prefix: [], picks: pair(), bans: pair()});
  const fresh = () => ({version: 2, teams: ['', ''], bo: 5, game: 1, format: 20,
    date:today(),disabled: [], rounds: {1: newRound()}, legacy: null});

  function roundAt(s, number) {
    if (s.rounds[number]) return s.rounds[number];
    const last = Object.keys(s.rounds).map(Number).filter(n => n < number).sort((a,b) => b-a)[0];
    return newRound(last ? s.rounds[last].blue : 0);
  }
  function recorded(s, round) {
    const result = {picks: pair(), bans: pair()};
    round.prefix.forEach((id, i) => {
      const turn = rules.orders[s.format][i];
      const team = (+turn[0]-1) ^ round.blue;
      result[turn[1] === 'p' ? 'picks' : 'bans'][team].push(id);
    });
    return result;
  }
  function lineup(s, round) {
    const result = recorded(s,round);
    for (const kind of ['picks','bans']) for (const t of [0,1]) result[kind][t].push(...round[kind][t]);
    return result;
  }
  function hasSummary(round) {
    return [...round.picks,...round.bans].some(list => list.length);
  }
  function historyBefore(s, number) {
    const total = s.legacy && number > s.legacy.through ? structuredClone(s.legacy) : {picks: pair(), bans: pair()};
    for (let n=1; n<number; n++) {
      if (!s.rounds[n]) continue;
      const data = lineup(s,s.rounds[n]);
      for (const kind of ['picks','bans']) for (const t of [0,1]) total[kind][t].push(...data[kind][t]);
    }
    return total;
  }
  function predictionState(s, n=s.game) {
    const round=roundAt(s,n), past=historyBefore(s,n);
    const sides=[round.blue,1-round.blue];
    const pastDrafts=[],priorResults=[],priorSides=[],priorKills=[];
    for (let game=1;game<n;game++) {
      const r=s.rounds[game];
      if (r?.prefix.length) pastDrafts.push({game,format:s.format,swap:r.blue^round.blue,prefix:r.prefix});
      if (r?.prefix.length || r?.sideRecorded) priorSides.push({game,blue:1+(r.blue^round.blue)});
      if (r?.winner===0 || r?.winner===1) priorResults.push({game,winner:1+(r.winner^round.blue)});
      if (r?.kills) priorKills.push({game,diff:r.kills[round.blue]-r.kills[1-round.blue]});
    }
    return {format:s.format, game:n,bo:s.bo,date:s.date,priorResults,priorSides,priorKills,teams:sides.map(t=>s.teams[t]), prefix:round.prefix,pastDrafts,
      history:sides.map(t=>past.picks[t]), pastBans:sides.map(t=>past.bans[t]), disabled:s.disabled};
  }
  function migrate(old) {
    if (old.version===2) return {...old,date:old.date||today()};
    const s=fresh();
    Object.assign(s,{teams:old.teams, bo:old.bo, game:old.game, format:old.format, disabled:old.disabled});
    s.rounds = {[s.game]: {...newRound(), prefix:old.prefix}};
    if ([...old.history,...old.pastBans].some(ids=>ids.length)) {
      const all=[...old.history.flat(),...old.pastBans.flat()];
      if (s.game===2 && new Set(all).size===all.length) {
        s.rounds[1]={...newRound(),picks:old.history,bans:old.pastBans};
      } else {
        s.legacy={through:s.game-1,picks:old.history,bans:old.pastBans};
      }
    }
    return s;
  }
  function outcomeState(s,n=s.game){
    function visible(number){
      const round=roundAt(s,number),data=lineup(s,round);
      const sides=[round.blue,1-round.blue];
      return {...predictionState(s,number),picks:sides.map(t=>data.picks[t]),bans:sides.map(t=>data.bans[t])};
    }
    const state=visible(n),current=roundAt(s,n);
    state.previousDrafts=[];
    for(const result of state.priorResults){
      const prev=roundAt(s,result.game);
      if(!prev.prefix.length&&!hasSummary(prev)&&!prev.sideRecorded)continue;
      state.previousDrafts.push({state:visible(result.game),winner:1+(prev.winner^prev.blue),swapped:prev.blue!==current.blue});
    }
    return state;
  }
  function validate(s,model) {
    const {family,heroes,teams}=model.catalog;
    const known=ids=>ids.every(id=>model.seen.includes(id));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || !Number.isFinite(Date.parse(s.date))) throw Error('请填写比赛日期。');
    if (!rules.orders[s.format] || ![5,7].includes(s.bo) || !Number.isInteger(s.game) || s.game<1 || s.game>s.bo)
      throw Error('请核对局号和赛制。');
    if (s.teams.length!==2 || s.teams.some(id=>id && !teams[id]) || (s.teams[0] && s.teams[0]===s.teams[1]))
      throw Error('请选择两支不同的战队。');
    if (!known(s.disabled)) throw Error('赛事禁用记录包含未知英雄。');
    const banLimit=(s.format-10)/2;
    if (s.legacy) {
      const {through,picks,bans}=s.legacy;
      if (!(through>=1 && through<s.game) || !known([...picks.flat(),...bans.flat()]) ||
          picks.some(ids=>ids.length>5*through || new Set(ids).size!==ids.length || ids.filter(h=>family.includes(h)).length>1) ||
          bans.some(ids=>ids.length>banLimit*through)) throw Error('请核对旧版前局汇总。');
    }
    for (const key of Object.keys(s.rounds)) {
      const n=Number(key), r=s.rounds[n], order=rules.orders[s.format];
      if (r.winner!=null && r.winner!==0 && r.winner!==1) throw Error('请核对第 '+n+' 局胜方。');
      if (r.kills!=null && (!Array.isArray(r.kills) || r.kills.length!==2 ||
          !r.kills.every(k=>Number.isInteger(k) && k>=0 && k<=999))) throw Error('请核对第 '+n+' 局击杀比分。');
      if (!Number.isInteger(n) || n<1 || n>s.bo || (s.legacy && n<=s.legacy.through) || ![0,1].includes(r.blue) ||
          r.prefix.length>order.length || (n===7 && (r.prefix.length || hasSummary(r)))) throw Error('第 '+n+' 局记录与赛制冲突。');
      const ps=predictionState(s,n);
      for (let i=0;i<r.prefix.length;i++) if (rules.blocked(order,r.prefix.slice(0,i),ps.history,family).has(r.prefix[i]))
        throw Error('第 '+n+' 局第 '+(i+1)+' 手「'+heroes[r.prefix[i]]+'」与前面的禁选冲突。');
      const all=lineup(s,r), ids=[...all.picks.flat(),...all.bans.flat()];
      if (!known(ids) || new Set(ids).size!==ids.length || ids.some(id=>s.disabled.includes(id)) ||
          all.picks.some(v=>v.length>5) || all.bans.some(v=>v.length>banLimit) ||
          all.picks.flat().filter(h=>family.includes(h)).length>1) throw Error('第 '+n+' 局有重复、不可用英雄或名额已满。');
      const past=historyBefore(s,n).picks;
      for (const t of [0,1]) for (const kind of ['picks','bans']) {
        const spent=past[kind==='picks' ? t:1-t];
        const conflict=all[kind][t].find(id=>spent.includes(id) || (family.includes(id) && spent.some(h=>family.includes(h))));
        if (conflict!==undefined) throw Error('第 '+n+' 局的「'+heroes[conflict]+'」与前局用过的英雄冲突。');
      }
    }
  }
  const api={fresh,newRound,roundAt,recorded,lineup,hasSummary,historyBefore,predictionState,outcomeState,migrate,validate};
  if (typeof module==='object') module.exports=api; else root.Series=api;
})(globalThis);
