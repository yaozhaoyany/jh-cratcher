// Execute in the miniapp logic context through CDP. Credentials stay in memory.
(() => {
  if (globalThis.__jhAutoRun?.running) throw new Error('Collection already running');
  const options = globalThis.__jhCollectOptions || {};
  const packId = Number(options.packId ?? 100027);
  const gameKey = options.gameKey || 'dgm';
  const gameSubKey = options.gameSubKey || 'sc';
  // Keep this script standalone for both the scheduled collector and the worker.
  // Number formats follow gjp-updater/gjp_updater/brands.py.
  const cardNumbers = new Map([
    ['dgm', /^(?:(?:BT|EX|AD|ST|RB|BD|ED|SD)\d+|P|LM)-(?:\d{2,3}|TOKEN(?:\d{2})?)(?:\(★+\))?$/],
    ['gundam', /^(?:GD\d+|ST\d+|EB\d+|T|R|EXR|EXB)-\d{3}$/],
    ['lol', /^(?:OGN|SFD|UNL|VEN|RAD)·(?:\d+a?\*?|R\d+a?|SP\d+|T\d+)(?:\/\d+)?(?:·P)?(?:·SC)?(?:\([^)]*\))?$/],
    ['op', /^(?:(?:OP\d+|EB\d+|PRB\d+|ST\d+|P)-\d{3}|DON(?:\([A-Za-z0-9-]+\)|-[A-Z0-9-]+)?)$/],
    ['ygo', /^[A-Z0-9]+-(?:(?:SC|JP)\d{3}|SCS\d{2})$/]
  ]);
  function classifyProduct(card) {
    const rarity = String(card.rarity ?? '').trim();
    const number = String(card.number ?? '').trim();
    const name = String(card.name_cn ?? '').trim();
    if (['原箱','原盒','原包'].includes(rarity)) {
      return {product_category:'箱盒包', product_type:rarity, needs_review:false};
    }
    const accessory = product_type => ({product_category:'周边', product_type, needs_review:product_type==='未知'});
    if (['卡套','骰子'].includes(rarity)) return accessory(rarity);
    if (rarity === '其他') {
      if (gameKey === 'gundam' && name.startsWith('高达拼装板件')) return accessory('拼装板件');
      if (gameKey === 'lol' && number === 'RAD-SCZ01') return accessory('抽奖券');
      if (gameKey === 'op' && /^EXP\((?:OPC|EB)\d+\)$/.test(number)) return accessory('兑换券');
      return accessory('未知');
    }
    const known = cardNumbers.get(gameKey)?.test(number) && !/未拆封|未開封|未开封/.test(name);
    return known ? {product_category:'单卡', product_type:'单卡', needs_review:false} : accessory('未知');
  }
  const expectedNumber = options.expectedNumber;
  if (!Number.isSafeInteger(packId) || packId <= 0) throw new Error('Invalid pack ID');
  if (!/^[a-z0-9_]+$/.test(gameKey) || !/^[a-z0-9_]+$/.test(gameSubKey)) throw new Error('Invalid game key');
  const utils = require('utils/util.js');
  const state = globalThis.__jhAutoRun = {
    running: true, complete: false, packId, game_key:gameKey, game_sub_key:gameSubKey, startedAt: new Date().toISOString(),
    schema_version: 2, pack: null, expected_total: null,
    summary: {cards:0, boxes:0, others:0, needs_review:0, missing_min_price:0, missing_avg_price:0},
    pages: [], cards: [], boxes: [], others: [], card_ids: []
  };
  const versions = new Set();
  const cardIds = new Set();
  const groups = {'单卡':state.cards, '箱盒包':state.boxes, '周边':state.others};
  globalThis.__jhAutoPromise = (async () => {
    try {
      let end = 1;
      for (let page = 1; page <= end; page++) {
        if (state.cancel) throw new Error('Cancelled');
        const token = getApp().globalData.jwt;
        if (!token) throw new Error('Current app session has no token');
        let timer;
        let response;
        try {
          response = await Promise.race([
            wx.cloud.callFunction({name:'getCardVersions', data:{
              ...utils._9s7fcd(), packId, page, sorting_price_type:'product',
              game_key:gameKey, game_sub_key:gameSubKey, token, env:utils.getEnv()
            }}),
            new Promise((_, reject) => {timer=setTimeout(()=>reject(new Error('Cloud request timeout; no automatic retry')),30000);})
          ]);
        } finally {clearTimeout(timer);}
        const result = response?.result;
        const pagination = result?.data;
        if (!Array.isArray(pagination?.data)) throw new Error('Missing card list: '+String(result?.error || result?.msg || 'invalid response'));
        const rawPack = result.headers?.pack;
        const pack = typeof rawPack === 'string' ? JSON.parse(rawPack) : rawPack;
        if (Number(pack?.id) !== packId || Number(pagination.current_page) !== page) throw new Error('Pack/page mismatch');
        if (expectedNumber && pack.number !== expectedNumber) throw new Error('Pack number does not match requested set');
        if (options.expectedPackName && pack.name_cn !== options.expectedPackName) throw new Error('Pack name does not match the configured child pack');
        const total = Number(pagination.total), last = Number(pagination.last_page);
        if (!Number.isInteger(total) || total < 0 || !Number.isInteger(last) || last < page || last > 100) throw new Error('Invalid pagination');
        if (page === 1) {state.pack=pack;state.expected_total=total;end=last;}
        else if (total!==state.expected_total || last!==end) throw new Error('Pagination changed during collection');
        if (!pagination.data.length && total) throw new Error('Unexpected empty page');
        const observedAt = new Date().toISOString();
        const records = pagination.data.map(c => {
          if (c.card_id==null || c.card_version_id==null) throw new Error('Missing card/version ID');
          if (versions.has(String(c.card_version_id))) throw new Error('Duplicate card version across pages');
          versions.add(String(c.card_version_id));
          return {
            source_index:versions.size-1,
            card_id:c.card_id,card_version_id:c.card_version_id,number:c.number,name:c.name_cn,rarity:c.rarity,
            ...classifyProduct(c),
            image_url:c.image_url ?? null,
            min_price:c.min_price ?? null,avg_price:c.avg_price ?? null,price_observed_at:observedAt
          };
        });
        for (const record of records) {
          groups[record.product_category].push(record);
          if (record.product_category==='单卡') cardIds.add(record.card_id);
          if (record.needs_review) state.summary.needs_review++;
          if (record.min_price===null) state.summary.missing_min_price++;
          if (record.avg_price===null) state.summary.missing_avg_price++;
        }
        for (const key of ['cards','boxes','others']) state.summary[key]=state[key].length;
        state.pages.push({page,count:pagination.data.length});
        state.card_ids=[...cardIds];
        if (page < end) await new Promise(resolve=>setTimeout(resolve,1000));
      }
      if (versions.size!==state.expected_total || state.cards.length+state.boxes.length+state.others.length!==versions.size)
        throw new Error('Unique version count differs from total');
      // Before the first response packId identifies a failed request. Completed snapshots use pack.id.
      delete state.packId;
      state.complete=true;
    } catch (error) {
      state.error=String(error?.message || error).replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[REDACTED]');
    } finally {state.running=false;state.finishedAt=new Date().toISOString();}
  })();
  return {started:true,packId};
})()
