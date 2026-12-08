/* Historical form and opponent-adjusted team ratings for the win predictor. */
(function(root) {
  'use strict';
  const logistic=x=>1/(1+Math.exp(-x));
  const dayOf=s=>Math.floor(Date.parse(s)/86400000);
  const decay=(days,half)=>.5**(Math.max(0,days)/half);
  const windows=[65,220];
  const names=['scheduleShort','scheduleLong','marginShort','marginLong','playerStrength',
    'recentSide','staleStrength','lateGameStrength','bo7Strength','earlierHeroStrength',
    'blueWonLast','seriesLead','lastResultKnown','seriesSurprise','sideChoice','choiceWithResult',
    'previousBlue','inferredLead','firstBlue','earlierBlueWins','lastBlueWon',
    'clubHero','alliedHeroes','opposingHeroes','sidePickMeta','sideBanMeta',
    'recentMeeting','longMeeting','meetingMargin','clubSideBias','extremeGap','staleSide',
    'adaptiveBlueEdge','unexpectedSeriesWins','unexpectedLastWin','withinSeriesBlueEdge',
    'earlierKills','lastKills','killSurprise'];
  const fresh=()=>({edges:[{},{}],players:{},rosters:{},composition:{},clubSide:{},side:[0,0,0],
    sidePosterior:[0,0,0],choice:[0,0,0],n:0});
  function add(row,day,x,half) {
    const d=decay(day-row[2],half);
    return [row[0]*d+1,row[1]*d+x,day];
  }
  function strength(form,name,day) {
    const r=form.players[name];
    return r?r[0]*decay(day-r[1],220):0;
  }
  function lineupRating(form,roster,day) {
    if (!roster?.length) return 0;
    return roster.reduce((a,name)=>a+strength(form,name,day),0)/5;
  }
  function margin(performance,win) {
    let total=.48*win,weight=.48;
    const [kills,towers,gold,seconds]=performance || [];
    for (const [value,scale,w] of [[kills,9,.16],[towers,4,.16],[gold,.075,.14]]) {
      if (Number.isFinite(value)) {total+=w*Math.tanh(value/scale);weight+=w;}
    }
    if (seconds>0) {total+=.06*win*Math.tanh((1400-seconds)/380);weight+=.06;}
    return .5+.5*total/weight;
  }
  // Jointly fit sparse club, ally and opponent interactions to the unexplained
  // result after accounting for the teams and the individual heroes.
  function composition(table,day,teams,picks,bans,training) {
    const values=[0,0,0,0,0],entries=[];
    function term(group,key,sign,rate) {
      const id=group+'/'+key,row=table[id];
      const value=row?row[0]*decay(day-row[1],270):0;
      values[group]+=sign*value;
      if (training) entries.push({id,value,sign,rate});
    }
    for (const [c,heroes] of picks.entries()) {
      const sign=c===0?1:-1;
      for (const [i,h] of heroes.entries()) {
        term(0,teams[c]+'/'+h,sign,.035);
        for (const a of heroes.slice(0,i)) term(1,Math.min(h,a)+'/'+Math.max(h,a),sign,.016);
        if (c===0) for (const e of picks[1]) term(2,Math.min(h,e)+'/'+Math.max(h,e),h<e?1:-1,.012);
        term(3,h,1,.012);
      }
      for (const h of bans[c]) term(4,h,1,.012);
    }
    if (training) {
      const err=training.win-logistic(training.offset+values.reduce((a,b)=>a+b,0));
      for (const {id,value,sign,rate} of entries) table[id]=[value+rate*(sign*err-.16*value),day];
    }
    return values;
  }
  function observe(form,g,expected=.5,neutral=.5) {
    const day=dayOf(g.date),win=Number(g.winnerCamp===1),sign=2*win-1;
    const marginTarget=margin(g.performance,sign);
    const [a,b]=g.teams,blueFirst=a<b,key=blueFirst?a+'/'+b:b+'/'+a;
    for (const [i,half] of windows.entries()) {
      const row=form.edges[i][key] || [0,0,0,day],d=decay(day-row[3],half);
      form.edges[i][key]=[1+row[0]*d,row[1]*d+(blueFirst?win:1-win),
        row[2]*d+(blueFirst?marginTarget:1-marginTarget),day];
    }
    form.side=add(form.side,day,sign,65);
    const [res,information,last]=form.sidePosterior,forget=decay(day-last,100)*decay(1,140);
    form.sidePosterior=[res*forget+win-neutral,information*forget+neutral*(1-neutral),day];
    for (const t of g.teams) form.clubSide[t]=add(form.clubSide[t] || [0,0,0],day,win-expected,100);
    const match=g.league+'/'+g.match;
    if (form.last?.match===match && form.last.game+1===g.game)
      form.choice=add(form.choice,day,form.last.winner===a?1:-1,65);
    form.last={match,game:g.game,winner:g.teams[g.winnerCamp-1]};
    // Post-game identities update the player pool. Future drafts use only each
    // club's last observed five, never the roster attached to the target game.
    if (g.rosters?.length===2 && g.rosters.every(r=>r.length===5)) {
      const line=g.rosters.map(r=>lineupRating(form,r,day));
      const error=marginTarget-logistic(line[0]-line[1]);
      for (const [c,roster] of g.rosters.entries()) {
        form.rosters[g.teams[c]]=roster;
        for (const name of roster) form.players[name]=[strength(form,name,day)+.17*(c===0?1:-1)*error,day];
      }
    }
    form.n++;
  }
  // Regularized Bradley–Terry fits use the whole weighted opponent graph.
  // Reassessing an opponent changes the value of earlier wins against them.
  function solve(table,day,half) {
    const teams=new Map(),ids=[];
    function index(id) {
      if (!teams.has(id)) {teams.set(id,ids.length);ids.push(id);}
      return teams.get(id);
    }
    const edges=[];
    for (const [key,[count,wins,margin,last]] of Object.entries(table)) {
      const d=decay(day-last,half);
      if (count*d<.01) continue;
      const [a,b]=key.split('/');
      edges.push([index(a),index(b),count*d,wins*d,margin*d]);
    }
    const fits=[3,4].map(target=>{
      const r=new Float64Array(ids.length),g=new Float64Array(ids.length),h=new Float64Array(ids.length);
      for (let it=0;it<35;it++) {
        for (let i=0;i<r.length;i++) {g[i]=-2.5*r[i];h[i]=2.5;}
        for (const e of edges) {
          const [a,b,n]=e,p=logistic(r[a]-r[b]),res=e[target]-n*p,curvature=n*p*(1-p);
          g[a]+=res;g[b]-=res;h[a]+=curvature;h[b]+=curvature;
        }
        let change=0;
        for (let i=0;i<r.length;i++) {const step=.65*g[i]/h[i];r[i]+=step;change=Math.max(change,Math.abs(step));}
        if (change<1e-5) break;
      }
      return r;
    });
    return Object.fromEntries(ids.map((id,i)=>[id,[fits[0][i],fits[1][i]]]));
  }
  function summarize(form,day) {
    if (form.snapshot?.n===form.n) return form.snapshot;
    const graphs=windows.map((half,i)=>solve(form.edges[i],day,half));
    const players=Object.fromEntries(Object.entries(form.rosters).map(([t,line])=>[t,lineupRating(form,line,day)]));
    const meetings=form.edges.map((table,i)=>Object.fromEntries(Object.entries(table).map(([key,[n,w,m,last]])=>{
      const d=decay(day-last,windows[i]);
      return [key,[n*d,w*d,m*d]];
    }).filter(([,r])=>r[0]>.01)));
    const clubSide=Object.fromEntries(Object.entries(form.clubSide).map(([id,[n,w,last]])=>[id,w*decay(day-last,100)/(15+n)]));
    const edge=form.sidePosterior[0]/(12+form.sidePosterior[1]);
    return form.snapshot={n:form.n,graphs,meetings,clubSide,players,edge,side:form.side[1]/(15+form.side[0]),choice:form.choice[1]/(20+form.choice[0])};
  }
  function features(summary,state,day,oldStrength,spent) {
    const {teams,game,bo,date,priorResults=[]}=state;
    const lag=Math.max(0,(date?dayOf(date):day)-day)||0;
    const difference=(table,i)=>(table[teams[0]]?.[i] || 0)-(table[teams[1]]?.[i] || 0);
    const [short,long]=summary.graphs;
    const s=difference(short,0),l=difference(long,0),side=summary.side*decay(lag,65);
    const score=priorResults.filter(r=>r.game<game && (r.winner===1 || r.winner===2));
    const sum=score.reduce((v,r)=>v+(r.winner===1?1:-1),0);
    const last=score.find(r=>r.game===game-1);
    const lastSign=last?(last.winner===1?1:-1):0;
    const choice=summary.choice*decay(lag,120);
    const sides=(state.priorSides || []).filter(r=>r.game<game && (r.blue===1 || r.blue===2));
    const oriented=n=>n===1?1:n===2?-1:0;
    const previous=sides.find(r=>r.game===game-1),first=sides.find(r=>r.game===1);
    const earlierChoices=sides.filter(r=>r.game>1);
    const blueWins=score.flatMap(r=>{
      const side=sides.find(s=>s.game===r.game);
      return side?[oriented(r.winner)*oriented(side.blue)]:[];
    });
    return [s*decay(lag,110),l*decay(lag,240),difference(short,1)*decay(lag,110),
      difference(long,1)*decay(lag,240),((summary.players[teams[0]]||0)-(summary.players[teams[1]]||0))*decay(lag,200),
      side,oldStrength*(1-decay(lag,55)),oldStrength*Math.min(1,(game-1)/4),bo===7?oldStrength:0,spent,
      lastSign,sum/Math.sqrt(Math.max(1,score.length)),Number(!!last),
      score.length?(sum-score.length*Math.tanh(l*.5))/Math.sqrt(score.length):0,game>1?choice:0,last?choice:0,
      oriented(previous?.blue),choice*earlierChoices.reduce((v,r)=>v+oriented(r.blue),0)/Math.sqrt(Math.max(1,earlierChoices.length)),
      oriented(first?.blue),blueWins.reduce((a,b)=>a+b,0)/Math.sqrt(Math.max(1,blueWins.length)),lastSign*oriented(previous?.blue)];
  }
  function matchup(summary,{teams,date},day) {
    const [a,b]=teams,sign=a<b?1:-1,key=a<b?a+'/'+b:b+'/'+a;
    const lag=Math.max(0,(date?dayOf(date):day)-day)||0;
    const diff=(summary.graphs[1][a]?.[0]||0)-(summary.graphs[1][b]?.[0]||0);
    const estimates=summary.meetings.map((table,i)=>{
      const [n,w,m]=table[key] || [0,0,0];
      return [w,m].map(x=>sign*(2*x-n)/(6+n)*decay(lag,windows[i]));
    });
    return [estimates[0][0],estimates[1][0],estimates[1][1],
      ((summary.clubSide[a]||0)+(summary.clubSide[b]||0))*decay(lag,100),diff-Math.tanh(diff),1-decay(lag,80)];
  }
  function posterior(summary,{teams,date,game,priorResults=[],priorSides=[]},day) {
    const lag=Math.max(0,(date?dayOf(date):day)-day)||0;
    const edge=summary.edge*decay(lag,75),choice=summary.choice*decay(lag,130);
    const short=summary.graphs[0],gap=((short[teams[0]]?.[0]||0)-(short[teams[1]]?.[0]||0))*decay(lag,110);
    const sides=new Map(priorSides.filter(r=>r.game<game).map(r=>[r.game,r.blue===1?1:-1]));
    sides.set(game,1);
    let sum=0,n=0,last=0,sideEvidence=0;
    for (const r of priorResults) {
      if (r.game>=game || ![1,2].includes(r.winner)) continue;
      const won=r.winner===1?1:-1,side=sides.get(r.game)||0;
      // A subsequent side assignment already conveys some evidence about who
      // won. Add only the part of the result unexplained by that assignment.
      const next=sides.get(r.game+1)||0;
      const selectionLogit=2*Math.atanh(Math.max(-.85,Math.min(.85,next*choice)));
      const unexpected=won-Math.tanh((gap+side*edge+selectionLogit)/2);
      sum+=unexpected;n++;
      if (r.game===game-1) last=unexpected;
      sideEvidence+=side*(won-Math.tanh(gap/2));
    }
    return [edge,sum/Math.sqrt(Math.max(1,n)),last,sideEvidence/Math.sqrt(Math.max(1,n))];
  }
  function pastKills(summary,{teams,game,priorKills=[],priorResults=[]}) {
    const long=summary.graphs[1];
    const expected=Math.tanh(((long[teams[0]]?.[1]||0)-(long[teams[1]]?.[1]||0))/2);
    let n=0,sum=0,last=0;
    for (const r of priorKills) {
      if (r.game>=game || !Number.isFinite(r.diff)) continue;
      const winner=priorResults.find(w=>w.game===r.game)?.winner;
      const signal=Math.tanh(r.diff/9)-(winner===1?.6:winner===2?-.6:0);
      sum+=signal;n++;if (r.game===game-1) last=signal;
    }
    const norm=Math.sqrt(Math.max(1,n));
    return [sum/norm,last,(sum-n*expected)/norm];
  }
  const api={names,fresh,observe,summarize,features,composition,matchup,posterior,pastKills};
  if (typeof module==='object') module.exports=api; else root.KPLForm=api;
})(globalThis);
