/* Estimates P(blue wins) from the information visible in the current draft. */
(function(root) {
  'use strict';
  const rules=typeof module==='object' ? require('./rules.js') : root.KPLRules;
  const form=typeof module==='object' ? require('./team-form.js') : root.KPLForm;
  const calibration=typeof module==='object' ? require('./win-calibration.js') : root.KPLCalibration;
  const names=['blueSide','laterGame','slowStrength','fastStrength','recentBlueEdge',
    'pickBalance','banBalance','heroForm','teamHeroForm','allyPairs','matchups',
    'pickComfort','deniedComfort','pickPriority','banForm','spentComfort',
    'firstPhasePriority','strongestContestedPick','pairFamiliarity','usualClubStrength','weakestComfort','deniedPriority',
    'longPickRating','longBanRating','shortPickRating','shortBanRating',...form.names];
  const priorSize=5;
  const sigmoid=x=>1/(1+Math.exp(-x));
  const fresh=()=>({day:0,ratings:{},tables:{},heroRatings:{},form:form.fresh(),games:0,date:''});
  const dayNumber=date=>Math.floor(Date.parse(date)/86400000);
  // Inactive teams regress toward league average. Stored ratings use log-odds units.
  function ratings(model,id) {
    const r=model.ratings[id];
    if (!r) return [0,0];
    const age=model.day-r.day;
    return [r.slow*.5**(age/280),r.fast*.5**(age/95)];
  }
  const halfLife={side:150,hero:150,clubHero:180,pair:240,versus:240,ban:150,club:180,league:150,
    early:75,userStrength:180};
  function value(model,table,key) {
    const row=model.tables[table]?.[key];
    if (!row) return [0,0];
    const decay=.5**((model.day-row[2])/halfLife[table]);
    return [row[0]*decay,row[1]*decay];
  }
  function update(model,table,key,result) {
    const [n,sum]=value(model,table,key);
    (model.tables[table] ||= {})[key]=[n+1,sum+result,model.day];
  }
  const pairKey=(a,b)=>a<b ? a+'/'+b : b+'/'+a;
  function effect(model,table,key,shrink) {
    const [n,sum]=value(model,table,key);
    return 4*sum/(n+shrink);
  }
  function draft(format,prefix) {
    const lineup={picks:[[],[]],bans:[[],[]]}, order=rules.orders[format];
    prefix.forEach((h,i)=>{
      const turn=order[i];
      lineup[turn[1]==='p'?'picks':'bans'][Number(turn[0])-1].push(h);
    });
    return lineup;
  }
  // Fit all ten picks and both ban lists jointly against the team-strength offset.
  // At inference a hidden slot contributes its prior mean of zero.
  function draftRatings(model,picks,bans,training) {
    const scores=[];
    for (const [window,days] of [['long',480],['short',80]]) {
      const entries=[];
      for (const [kind,lists] of [['pick',picks],['ban',bans]]) {
        let total=0;
        for (const [camp,heroes] of lists.entries()) for (const hero of heroes) {
          const sign=camp===0?1:-1,key=window+'/'+kind+'/'+hero;
          const row=model.heroRatings[key];
          const rating=row?row[0]*.5**((model.day-row[1])/days):0;
          total+=sign*rating;
          if (training) entries.push({key,rating,sign,rate:kind==='pick'?.05:.025});
        }
        scores.push(total);
      }
      if (training) {
        const residual=training.win-sigmoid(training.offset+scores.at(-1)+scores.at(-2));
        for (const {key,rating,sign,rate} of entries)
          model.heroRatings[key]=[rating+rate*(sign*residual-.08*rating),model.day];
      }
    }
    return scores;
  }
  function observe(model,g) {
    if (g.winnerCamp!==1 && g.winnerCamp!==2) return;
    model.day=dayNumber(g.date);
    model.date=g.date;model.games++;
    const rs=g.teams.map(t=>ratings(model,t));
    const edge=effect(model,'side','blue',60);
    const win=Number(g.winnerCamp===1);
    const residual=win-sigmoid(edge+rs[0][0]-rs[1][0]);
    form.observe(model.form,g,win-residual,sigmoid(rs[0][0]-rs[1][0]));
    const fastResidual=win-sigmoid(edge+rs[0][1]-rs[1][1]);
    update(model,'side','blue',win-sigmoid(rs[0][0]-rs[1][0]));
    const {picks,bans}=draft(g.seq.length,g.seq);
    const jointBefore=draftRatings(model,picks,bans);
    form.composition(model.form.composition,model.day,g.teams,picks,bans,
      {win,offset:edge+rs[0][0]-rs[1][0]+jointBefore[0]+jointBefore[1]});
    draftRatings(model,picks,bans,{win,offset:edge+rs[0][0]-rs[1][0]});
    update(model,'early','games',0);
    for (const h of g.seq.slice(0,10)) update(model,'early',h,0);
    update(model,'league','all',0);
    for (let c=0;c<2;c++) {
      const t=g.teams[c],sign=c===0?1:-1;
      model.ratings[t]={slow:rs[c][0]+.077*sign*residual,fast:rs[c][1]+.20*sign*fastResidual,day:model.day};
      update(model,'club',t,0);
      for (const [j,h] of picks[c].entries()) {
        update(model,'hero',h,sign*residual);
        update(model,'clubHero',t+'/'+h,sign*residual);
        update(model,'userStrength',h,rs[c][0]);
        for (const partner of picks[c].slice(0,j)) update(model,'pair',pairKey(h,partner),sign*residual);
        if (c===0) for (const opponent of picks[1])
          update(model,'versus',pairKey(h,opponent),h<opponent?residual:-residual);
      }
      for (const h of bans[c]) update(model,'ban',h,sign*residual);
    }
  }
  function features(model,state,set='all') {
    const {teams,game,picks,bans,history=[[],[]]}=state;
    const rs=teams.map(t=>ratings(model,t));
    const f=[1,Number(game>1),rs[0][0]-rs[1][0],rs[0][1]-rs[1][1],effect(model,'side','blue',60),
      picks[0].length-picks[1].length,bans[0].length-bans[1].length,...Array(names.length-7).fill(0)];
    const joint=draftRatings(model,picks,bans);
    joint.forEach((v,i)=>f[22+i]=v);
    if (set==='joint') return f;
    if (model.form || model.formSummary) {
      const snapshot=model.formSummary || form.summarize(model.form,model.day);
      const spent=draftRatings(model,history,[[],[]])[0]/Math.sqrt(Math.max(1,game-1));
      form.features(snapshot,state,model.day,f[2],spent).forEach((v,i)=>f[26+i]=v);
      const table=model.form?.composition || model.composition;
      if (table) form.composition(table,model.day,teams,picks,bans).forEach((v,i)=>f[47+i]=v);
      form.matchup(snapshot,state,model.day).forEach((v,i)=>f[52+i]=v);
      form.posterior(snapshot,state,model.day).forEach((v,i)=>f[58+i]=v);
      form.pastKills(snapshot,state).forEach((v,i)=>f[62+i]=v);
    }
    if (set.startsWith('form')) return f;
    const leagueGames=value(model,'league','all')[0],clubGames=teams.map(t=>value(model,'club',t)[0]);
    const heat=h=>(value(model,'hero',h)[0]+1)/(2*leagueGames+25);
    const earlyGames=value(model,'early','games')[0];
    const priorityOf=h=>Math.log((value(model,'early',h)[0]+1)*10/(earlyGames+10));
    function comfort(c,h) {
      const prior=heat(h);
      return Math.log((value(model,'clubHero',teams[c]+'/'+h)[0]+30*prior)/((clubGames[c]+30)*prior));
    }
    for (let c=0;c<2;c++) {
      const sign=c===0?1:-1;
      let strongest=0,leastComfort=0;
      for (const [j,h] of picks[c].entries()) {
        f[7]+=sign*effect(model,'hero',h,38);
        f[8]+=sign*effect(model,'clubHero',teams[c]+'/'+h,16);
        for (const partner of picks[c].slice(0,j)) {
          const key=pairKey(h,partner);
          f[9]+=sign*effect(model,'pair',key,30);
          const expected=2*leagueGames*heat(h)*heat(partner);
          f[18]+=sign*Math.log((value(model,'pair',key)[0]+5)/(expected+5));
        }
        if (c===0) for (const other of picks[1])
          f[10]+=(h<other?1:-1)*effect(model,'versus',pairKey(h,other),40);
        const experience=comfort(c,h);
        f[11]+=sign*experience;
        f[13]+=sign*Math.log(heat(h)*25);
        const priority=priorityOf(h);
        f[16]+=sign*priority;
        strongest=Math.max(strongest,priority);
        leastComfort=Math.min(leastComfort,experience);
        const [played,total]=value(model,'userStrength',h);
        f[19]+=sign*total/(20+played);
      }
      f[17]+=sign*strongest;
      f[20]+=sign*leastComfort;
      for (const h of bans[c]) {
        f[12]+=sign*comfort(1-c,h);
        f[14]+=sign*effect(model,'ban',h,45);
        f[21]+=sign*priorityOf(h);
      }
      for (const h of history[c]) f[15]+=sign*comfort(c,h)/Math.max(5,history[c].length);
    }
    return f;
  }
  function score(weights,values) {
    if (weights.length<=values.length) return weights.reduce((sum,w,i)=>sum+w*values[i],0);
    // The optional second block adjusts the logits when recent matches exist.
    const freshness=(1-values[57])**(80/14);
    let total=0;
    for (let i=0;i<values.length;i++) total+=(weights[i]+freshness*weights[values.length+i])*values[i];
    return total;
  }
  function draftLogit(model,state,weights) {
    const f=features(model.stats,state,model.set);
    const logit=score(weights,f),cal=model.calibration;
    return cal?calibration.apply(logit,calibration.terms(cal.state,state.teams,state.date),cal.factors):logit;
  }
  function predict(model,state) {
    const base=draftLogit(model,state,model.weights),fit=model.innovation;
    if(!fit || !state.previousDrafts?.length)return sigmoid(base);
    const weights=model.weights.map((w,i)=>fit.feedbackIndices.includes(i%names.length)?0:w);
    let residual=0,information=fit.priorPrecision;
    for(const previous of state.previousDrafts){
      if(previous.state.game>=state.game || ![1,2].includes(previous.winner))continue;
      const p=sigmoid(draftLogit(model,previous.state,weights));
      residual+=(previous.swapped?-1:1)*(Number(previous.winner===1)-p);
      information+=p*(1-p);
    }
    return sigmoid(base+fit.coefficient*residual/information);
  }
  function compact(stats,set) {
    const {form:historical,...rest}=stats;
    if (set==='joint' || set.startsWith('form')) {
      rest.tables={side:stats.tables.side};
      if (set!=='joint') {
        rest.formSummary=form.summarize(historical,stats.day);
        if (set.includes('Draft')) rest.composition=historical.composition;
      }
    } else rest.formSummary=form.summarize(historical,stats.day);
    return rest;
  }
  const api={names,priorSize,fresh,observe,draft,features,score,sigmoid,predict,compact};
  if (typeof module==='object') module.exports=api;
  else root.KPLOutcome=api;
})(globalThis);
