/* Recalibrate odds with residuals from earlier completed match days. */
(function(root) {
  'use strict';
  const fresh=()=>({global:[0,0,0,0,0],teams:{}});
  const dayOf=date=>Math.floor(Date.parse(date)/86400000);
  const decay=(gap,half)=>.5**(Math.max(0,gap)/half);
  function observe(state,{teams,date,y},logit) {
    const day=dayOf(date),p=1/(1+Math.exp(-logit)),error=y-p,info=p*(1-p);
    const global=state.global,d=decay(day-global[4],85)*decay(1,125);
    state.global=[global[0]*d+error,global[1]*d+info,global[2]*d+error*logit,
      global[3]*d+info*logit*logit,day];
    for (const [c,id] of teams.entries()) {
      const [e,i,last]=state.teams[id] || [0,0,day];
      const keep=decay(day-last,100)*decay(1,24);
      state.teams[id]=[e*keep+(c===0?error:-error),i*keep+info,day];
    }
  }
  function terms(state,teams,date) {
    const [e,i,k,h,last]=state.global,day=date?Math.max(last,dayOf(date)):last;
    const d=decay(day-last,45);
    const offsets=teams.map(id=>{
      const r=state.teams[id];
      if (!r) return 0;
      const keep=decay(day-r[2],75);
      return keep*r[0]/(10+keep*r[1]);
    });
    return [d*e/(12+d*i),offsets[0]-offsets[1],d*k/(16+d*h),1-decay(day-last,35)];
  }
  function apply(logit,values,[side,team,slope,scale=1,staleScale=0]) {
    return logit*(scale+staleScale*values[3]+slope*values[2])+side*values[0]+team*values[1];
  }
  const api={fresh,observe,terms,apply};
  if (typeof module==='object') module.exports=api; else root.KPLCalibration=api;
})(globalThis);
