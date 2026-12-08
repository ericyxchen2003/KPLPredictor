/* Shared by the browser, data checks and chronological replay. */
(function (root) {
  'use strict';
  const common = '1b 2b 1b 2b 1p 2p 2p 1p 1p 2p 2b 1b 2b 1b';
  const ending = ' 2p 1p 1p 2p';
  const orders = {18: (common + ending).split(' '), 20: (common + ' 2b 1b' + ending).split(' ')};
  function blocked(order, prefix, history, family) {
    const turn = order[prefix.length];
    if (!turn) throw Error('本局 BP 已结束');
    const camp = Number(turn[0]) - 1;
    const used = history[turn[1] === 'p' ? camp : 1 - camp];
    const mask = new Set([...prefix, ...used]);
    // Picking a multi-class hero consumes the shared pick, while banning one form consumes that form.
    if (family.some(id => used.includes(id)) ||
        prefix.some((id, i) => order[i][1] === 'p' && family.includes(id))) {
      for (const id of family) mask.add(id);
    }
    return mask;
  }
  function picks(order, sequence, camp) {
    return sequence.filter((_, i) => order[i] === String(camp + 1) + 'p');
  }
  // The endpoint can permute two allies selected in one turn. The pick-slot field
  // is stable. Never move an observation across a team or action boundary.
  function orderedDraft(actions) {
    const draft=actions.slice();
    for (let i=1;i<draft.length;i++) {
      const a=draft[i-1], b=draft[i];
      if (a[1]==='p' && b[1]==='p' && a[0]===b[0] && a[4]>b[4]) [draft[i-1],draft[i]]=[b,a];
    }
    return draft;
  }
  const api = {orders, blocked, picks, orderedDraft};
  if (typeof module === 'object') module.exports = api;
  else root.KPLRules = api;
})(globalThis);
