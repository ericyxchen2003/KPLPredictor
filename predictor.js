/* Conditional ranking over legal heroes. All counts are observations from completed games. */
(function (root) {
  'use strict';
  const rules = typeof module === 'object' ? require('./rules.js') : root.KPLRules;
  const retrievalIndexes = new WeakMap();
  const HALF = {all: Infinity, long: 480, meta: 42, slot: 105, phase: 95, fastSlot: 30,
    game: 170, team: 240, target: 240, pair: 600, lane: 650,
    available:105, denied:105, laneDemand:550, teamPhase:320, lineup:450, teamSlot:320, gameSlot:200};
  const featureNames = ['longPopularity','recentMeta','phase','slot','fastSlot','game','team',
    'opponentTarget','opponentPicks','ownPair','enemyPair','banContext','ownLanes','enemyLanes','usedByOther','priorOwnBans','priorEnemyBans'];
  const starts = [1, .85, .55, .50, .15, .3, .45, .22, .15, .45, .25, .12, .9, .25, -.15, .35, .15];
  const draftNames = [...featureNames,'slotScarcity','phaseScarcity','pickHeat','banHeat',
    'teamPhase','bestAllyPair','bestEnemyPair','consecutivePick','usualSlotLane','ownMaskLane',
    'enemyMaskLane','slotOrdinal','seriesDepth'];
  const draftStarts = [...starts, .45,.15,.10,.10,.25,.15,.10,.1,.65,.5,.35,0,0];
  const seriesNames=[...draftNames,'teamSlot','targetSlot','gameSlot','allyLineup','enemyLineup','bestTargetCombo',
    'ownEarlyBanSameSide','ownEarlyBanSwapped','enemyEarlyBanSameSide','enemyEarlyBanSwapped',
    'recentOwnBan','recentEnemyBan','priorPickPriority','priorExactSlot'];
  const seriesStarts=[...draftStarts,.3,.2,.2,.25,.15,.12,0,0,0,0,0,0,0,.2];
  const keysFor = (order, i, game, teams) => {
    const turn = order[i], camp = +turn[0]-1, kind = turn[1], stage = i < 10 ? 'early' : 'late';
    const slot = turn + order.slice(0,i).filter(x => x === turn).length;
    return [
      ['all',kind], ['long',kind], ['meta',kind], ['phase',kind+stage], ['slot',slot],
      ['fastSlot',slot], ['game',kind+Math.min(game,5)], ['team',kind+teams[camp]],
      ['target',kind+teams[1-camp]], ['team','p'+teams[1-camp]],
    ];
  };
  function relation(order, i, j) {
    const a = order[i], b = order[j];
    return a[1]+(a[0] === b[0] ? 'a':'e')+b[1];
  }
  function fresh(catalog) {
    return { catalog, clock:0, date:'', counts:{}, seen:[], lanes:{}, weights:{b:[...starts],p:[...starts]}, games:0 };
  }
  // Lazy decay gives the identical distribution to rescaling every row at every game.
  function row(model, group, key, create) {
    const name = group+'/'+key;
    let r = model.counts[name];
    if (!r && create) r = model.counts[name] = {t:model.clock, n:0, v:{}};
    if (r && r.t !== model.clock) {
      const factor = 2 ** ((r.t-model.clock)/HALF[group]);
      if (factor !== 1) {
        for (const h in r.v) r.v[h] *= factor;
        r.n *= factor;
      }
      r.t = model.clock;
    }
    return r;
  }
  function increment(r,h) { r.v[h] = (r.v[h] || 0)+1; r.n++; }
  function observeDraft(model,game,order) {
    const actualRoles=new Map(game.roles);
    const filled=[0,0];
    const availableHeroes=new Set([...model.seen,...game.seq]);
    const picks=[0,1].map(c=>rules.picks(order,game.seq,c));
    for (const c of [0,1]) for (const h of picks[c]) {
      for (const other of [0,1]) {
        const pairs=row(model,'lineup',(other===c?'a':'e')+h,true);
        for (const partner of picks[other]) if (partner!==h) increment(pairs,partner);
      }
    }
    for (let i=0;i<order.length;i++) {
      const h=game.seq[i], turn=order[i], camp=Number(turn[0])-1, kind=turn[1];
      const keys=keysFor(order,i,game.game,game.teams), phase=keys[3][1], slot=keys[4][1];
      const denied=rules.blocked(order,game.seq.slice(0,i),game.history || [[],[]],model.catalog.family);
      for (const key of [phase,slot]) {
        const allowedRow=row(model,'available',key,true), blockedRow=row(model,'denied',key,true);
        for (const id of availableHeroes) increment(denied.has(id) ? blockedRow : allowedRow,id);
      }
      increment(row(model,'teamPhase',phase+game.teams[camp],true),h);
      increment(row(model,'teamSlot',slot+'/a'+game.teams[camp],true),h);
      increment(row(model,'teamSlot',slot+'/e'+game.teams[1-camp],true),h);
      increment(row(model,'gameSlot',slot+'/'+Math.min(game.game,3),true),h);
      // Only completed games supply labels. Bans have no played lane, so assign
      // their mass using the hero's historical lane distribution.
      const lane=kind==='p' ? actualRoles.get(h) : undefined;
      const distribution=lane===undefined ? laneDistribution(model,h) : null;
      for (const key of [slot,slot+'/a'+filled[camp],slot+'/e'+filled[1-camp]]) {
        const demand=row(model,'laneDemand',key,true);
        if (distribution) {
          for (let k=0;k<5;k++) demand.v[k]=(demand.v[k] || 0)+distribution[k];
          demand.n++;
        } else increment(demand,lane);
      }
      if (kind==='p' && lane!==undefined) filled[camp]|=1<<lane;
    }
  }
  function observe(model, game) {
    const {seq,teams} = game, order = rules.orders[seq.length];
    model.clock += 1;
    if (model.date) model.clock += Math.max(0,(Date.parse(game.date)-Date.parse(model.date))/86400000)*.65;
    model.date = game.date;
    observeDraft(model,game,order);
    for (let i=0;i<seq.length;i++) {
      const h=seq[i], keys=keysFor(order,i,game.game,teams);
      for (const [group,key] of keys.slice(0,9)) increment(row(model,group,key,true),h);
      for (let j=0;j<i;j++) increment(row(model,'pair',relation(order,i,j)+seq[j],true),h);
      if (!model.seen.includes(h)) model.seen.push(h);
    }
    for (const [h,lane] of game.roles) increment(row(model,'lane',h,true),lane);
    model.games++;
  }
  const probability = (r,h,prior,strength) => ((r?.v[h] || 0)+strength*prior)/((r?.n || 0)+strength);
  const logRatio = (a,b) => Math.log(a/b);
  function laneDistribution(model,h) {
    const counts = row(model,'lane',h);
    return [0,1,2,3,4].map(i => probability(counts,i,.2,1));
  }
  // Marginalize all distinct lane assignments. Flexible picks can leave several lanes open.
  function openLanes(picks, laneMap) {
    let states = new Float64Array(32); states[0]=1;
    for (const hero of picks) {
      const next = new Float64Array(32);
      for (let m=0;m<32;m++) if (states[m]) for (let k=0;k<5;k++)
        if (!(m & (1<<k))) next[m | (1<<k)] += states[m]*laneMap[hero][k];
      states = next;
    }
    const sum = states.reduce((a,b) => a+b,0);
    return {open:[0,1,2,3,4].map(k => states.reduce((s,v,m) => s+((m & (1<<k)) ? 0:v),0)/(sum || 1)),
      masks:states.map(v=>v/(sum || 1))};
  }
  function laneFit(open, lane) {
    let v=.015;
    for (let k=0;k<5;k++) v+=open[k]*lane[k];
    return Math.log(v);
  }
  function conditionalLanes(model,slot,side,masks,prior) {
    const lanes=[0,0,0,0,0];
    for (let m=0;m<masks.length;m++) if (masks[m]>0) {
      const r=row(model,'laneDemand',slot+'/'+side+m);
      for (let k=0;k<5;k++) lanes[k]+=masks[m]*probability(r,k,prior[k],18);
    }
    return lanes;
  }
  function seriesEvidence(state,i,turn) {
    const features=new Map(), camp=Number(turn[0])-1;
    for (const past of state.pastDrafts || []) {
      const age=state.game-past.game;
      if (age<=0) continue;
      const decay=.72**(age-1), order=rules.orders[past.format];
      past.prefix.forEach((h,j)=>{
        const previous=order[j];
        const ally=((Number(previous[0])-1)^past.swap)===camp;
        let f=features.get(h);
        if (!f) {f=Array(8).fill(0);features.set(h,f);}
        if (previous[1]==='b') {
          if (j<10) f[(ally?0:2)+past.swap]+=decay;
          f[ally?4:5]+=decay;
        } else {
          f[6]+=decay*(j<10?1:.25);
        }
        if (ally && previous===turn && j===i) f[7]+=decay;
      });
    }
    return features;
  }
  function features(model, state, extended=false) {
    const {format,game,teams,prefix,history} = state;
    const order=rules.orders[format], i=prefix.length, turn=order[i];
    if (!turn || game >= 7) return [];
    const camp=+turn[0]-1, kind=turn[1];
    const family=model.catalog.family;
    const blocked=rules.blocked(order,prefix,history,family);
    for (const h of state.disabled || []) blocked.add(h);
    const otherUsed = history[kind === 'p' ? 1-camp : camp];
    const otherFamily = otherUsed.some(h => family.includes(h));
    const banCounts = (state.pastBans || [[],[]]).map(ids => {
      const counts = {};
      for (const h of ids) counts[h]=(counts[h] || 0)+1;
      return counts;
    });
    const keys=keysFor(order,i,game,teams), rows=keys.map(([grp,key]) => row(model,grp,key));
    const context=[[],[],[]];
    for (let j=0;j<i;j++) {
      const rel=relation(order,i,j);
      context[rel[2] === 'b' ? 2 : rel[1] === 'a' ? 0:1].push(row(model,'pair',rel+prefix[j]));
    }
    const lanes={};
    for (const h of new Set([...model.seen,...prefix])) lanes[h]=laneDistribution(model,h);
    const occupancy=[camp,1-camp].map(c=>openLanes(rules.picks(order,prefix,c),lanes));
    const pickLong=row(model,'long','p'), pUniform=1/Math.max(1,model.seen.length);
    let exposure, pickMeta, banMeta, teamPhase, demand;
    if (extended) {
      const phase=keys[3][1], slot=keys[4][1];
      exposure=[slot,phase].map(key=>[row(model,'available',key),row(model,'denied',key)]);
      pickMeta=row(model,'meta','p'); banMeta=row(model,'meta','b');
      teamPhase=row(model,'teamPhase',phase+teams[camp]);
      const slotLane=row(model,'laneDemand',slot);
      const prior=[0,1,2,3,4].map(k=>probability(slotLane,k,.2,12));
      demand=[prior,conditionalLanes(model,slot,'a',occupancy[0].masks,prior),
        conditionalLanes(model,slot,'e',occupancy[1].masks,prior)];
    }
    let previous,combinations,slotContexts;
    if (extended==='series') {
      previous=seriesEvidence(state,i,turn);
      const target=kind==='p'?camp:1-camp;
      combinations=[target,1-target].map(c=>rules.picks(order,prefix,c).map(h=>row(model,'lineup',(c===target?'a':'e')+h)));
      const slot=keys[4][1];
      slotContexts=[row(model,'teamSlot',slot+'/a'+teams[camp]),row(model,'teamSlot',slot+'/e'+teams[1-camp]),
        row(model,'gameSlot',slot+'/'+Math.min(game,3))];
    }
    const out=[];
    for (const h of model.seen) {
      if (blocked.has(h)) continue;
      const base=probability(rows[1],h,pUniform,4);
      const meta=probability(rows[2],h,base,12);
      const phase=probability(rows[3],h,meta,15);
      const slot=probability(rows[4],h,phase,12);
      const fast=probability(rows[5],h,slot,7);
      const pick=probability(pickLong,h,pUniform,4);
      const strongest=[0,0,0];
      const interactions=context.map((group,index) => {
        let lift=0;
        for (const r of group) {
          const value=logRatio(probability(r,h,base,23),base);
          lift+=value;
          if (value>strongest[index]) strongest[index]=value;
        }
        return lift/Math.sqrt(Math.max(1,group.length));
      });
      const f=[Math.log(base),logRatio(meta,base),logRatio(phase,meta),logRatio(slot,phase),logRatio(fast,slot),
        logRatio(probability(rows[6],h,meta,24),meta), logRatio(probability(rows[7],h,base,25),base),
        logRatio(probability(rows[8],h,base,30),base), logRatio(probability(rows[9],h,pick,28),pick),
        ...interactions,laneFit(occupancy[0].open,lanes[h]),laneFit(occupancy[1].open,lanes[h]),
        +(otherUsed.includes(h) || (otherFamily && family.includes(h))),
        Math.log1p(banCounts[camp][h] || 0), Math.log1p(banCounts[1-camp][h] || 0)];
      if (extended) {
        const scarcity=exposure.map(([a,b])=>Math.log1p((b?.v[h] || 0)/((a?.v[h] || 0)+15)));
        const consecutive=i>0 && turn===order[i-1] && kind==='p' ? context[0].at(-1) : undefined;
        const fits=demand.map(d=>Math.log(.005+lanes[h].reduce((s,v,k)=>s+v*d[k],0)));
        f.push(...scarcity, Math.log(probability(pickMeta,h,pUniform,12)), Math.log(probability(banMeta,h,pUniform,12)),
          logRatio(probability(teamPhase,h,phase,18),phase),strongest[0],strongest[1],
          logRatio(probability(consecutive,h,base,18),base),fits[0],fits[1]-fits[0],fits[2]-fits[0],
          i/(order.length-1),Math.min(game-1,5)/5);
      }
      if (extended==='series') {
        let best=0;
        const combos=combinations.map(group=>{
          let sum=0;
          for (const pair of group) {
            const lift=logRatio(probability(pair,h,pick,30),pick);
            sum+=lift;best=Math.max(best,lift);
          }
          return sum/Math.sqrt(Math.max(1,group.length));
        });
        f.push(...slotContexts.map(r=>logRatio(probability(r,h,slot,12),slot)),...combos,best);
        const evidence=previous.get(h);
        for (let k=0;k<8;k++) f.push(Math.log1p(evidence?.[k] || 0));
      }
      out.push({h,f,frequency:probability(rows[0],h,pUniform,1),recent:slot});
    }
    return out;
  }
  function networkScore(net, f, activations) {
    let score=0;
    const size=net.linear.length;
    for (let k=0;k<size;k++) score+=net.linear[k]*f[k];
    for (let j=0;j<net.hidden.length;j++) {
      const w=net.hidden[j];
      let value=w[size];
      for (let k=0;k<size;k++) value+=w[k]*f[k];
      const active=Math.max(0,Math.min(8,value));
      if (activations) activations[j]=active;
      score+=net.output[j]*active;
    }
    return score;
  }
  function rank(candidates, weights, method='context') {
    const results=candidates.map(item => {
      let score=0;
      if (method === 'frequency') score=Math.log(item.frequency);
      else if (method === 'recent') score=Math.log(item.recent);
      else if (method==='network' || method==='seriesNet') score=networkScore(weights,item.f);
      else for (let k=0;k<weights.length;k++) score+=weights[k]*item.f[k];
      return {h:item.h,score};
    }).sort((a,b)=>b.score-a.score || a.h-b.h);
    let z=0;
    for (const r of results) { r.probability=Math.exp(r.score-results[0].score); z+=r.probability; }
    for (const r of results) r.probability/=z;
    return results;
  }
  function predict(model,state) {
    const order=rules.orders[state.format], turn=order[state.prefix.length];
    const key=turn && weightKey(model.method,turn[1],state.prefix.length);
    const extended=model.method==='seriesNet' ? 'series' : ['draft','network'].includes(model.method);
    if(!turn || state.game>=7)return [];
    const base=rank(features(model,state,extended),model.weights[key],model.method);
    if(!model.retrieval || !state.prefix.length || !base.length)return base;
    let frozen=retrievalIndexes.get(model);
    if(!frozen){
      const retrieval=typeof module==='object'?require('./retrieval.js'):root.KPLRetrieval;
      const candidate=retrieval.calibratedCandidate(model.retrieval.policy);
      for(const game of model.retrieval.games)candidate.observe(game);
      frozen={candidate,index:candidate.freeze(model.date)};
      retrievalIndexes.set(model,frozen);
    }
    const ordered=frozen.candidate.rank(frozen.index,state,base);
    if(ordered===base)return base;
    // Retrieval supplies logits for all legal choices. The calibrated decision
    // rule can promote a different first choice without changing those logits.
    const max=Math.max(...ordered.map(r=>r.score));
    const weights=ordered.map(r=>Math.exp(r.score-max)),sum=weights.reduce((a,b)=>a+b,0);
    return ordered.map((r,i)=>({...r,probability:weights[i]/sum}));
  }
  function weightKey(method,kind,step) {
    const phase=kind+(step<10 ? 'Early':'Late');
    if (['draft','network','seriesNet'].includes(method)) return method+'/'+phase;
    return method==='phased' ? phase : kind;
  }
  const api={fresh,observe,features,rank,predict,featureNames,starts,draftNames,draftStarts,seriesNames,seriesStarts,laneDistribution,weightKey,networkScore};
  if (typeof module === 'object') module.exports=api;
  else root.KPL=api;
})(globalThis);
