// 本次用户成功运行的分页脚本，保留原逻辑。
// 执行前取消代码断点并 Resume，在同一逻辑层确认 __cardListPOC 存在。
// 一次运行一次；运行中不要重复提交。失败时完整结果 complete 仍为 false。
globalThis.__cardListRun = (async () => {
  const ctx = globalThis.__cardListPOC;
  if (!ctx) throw new Error("找不到保存的参数，请先完成第一步");
  const state = {
    complete: false,
    pack: null,
    expected_total: null,
    pages: [],
    cards: [],
    card_ids: []
  };
  globalThis.__cardListOutput = state;
  const versions = new Map();
  let lastPage = 1;
  try {
    for (let page = 1; page <= lastPage; page++) {
      const response = await ctx.call({
        name: "getCardVersions",
        data: { ...ctx.params, page }
      });
      const result = response?.result;
      const pagination = result?.data;
      const rows = pagination?.data;
      if (!Array.isArray(rows)) throw new Error(`第 ${page} 页没有返回卡牌数组`);
      if (Number(pagination.current_page) !== page) {
        throw new Error(`返回页码与请求第 ${page} 页不一致`);
      }
      const packHeader = result.headers?.pack;
      const pack = typeof packHeader === "string" ? JSON.parse(packHeader) : packHeader;
      if (Number(pack?.id) !== Number(ctx.params.packId)) {
        throw new Error(`第 ${page} 页卡包不匹配或缺少卡包信息`);
      }
      const total = Number(pagination.total);
      const end = Number(pagination.last_page);
      if (!Number.isInteger(end) || end < page || end > 100 ||
          !Number.isInteger(total) || total < 0) {
        throw new Error("分页信息异常，已停止");
      }
      if (page === 1) {
        state.pack = pack;
        state.expected_total = total;
        lastPage = end;
      } else if (total !== state.expected_total || end !== lastPage) {
        throw new Error("采集期间总数或页数发生变化，请重新采集");
      }
      if (!rows.length && total > 0) throw new Error(`第 ${page} 页意外返回空列表`);
      for (const c of rows) {
        if (c.card_id == null || c.card_version_id == null) {
          throw new Error(`第 ${page} 页存在缺少 ID 的记录`);
        }
        versions.set(String(c.card_version_id), {
          card_id: c.card_id,
          card_version_id: c.card_version_id,
          number: c.number,
          name: c.name_cn,
          image_url: c.image_url ?? null,
          rarity: c.rarity
        });
      }
      state.pages.push({ page, count: rows.length });
      state.cards = [...versions.values()];
      state.card_ids = [...new Set(state.cards.map(c => c.card_id))];
      console.log(`第 ${page}/${lastPage} 页完成；已取得 ${state.cards.length}/${total} 条版本记录`);
      if (page < lastPage) await new Promise(resolve => setTimeout(resolve, 1000));
    }
    if (state.cards.length !== state.expected_total) {
      throw new Error(`数量不符：去重后 ${state.cards.length} 条，接口总数 ${state.expected_total} 条`);
    }
    state.complete = true;
    console.log(`采集完成：${state.cards.length} 个版本，${state.card_ids.length} 个不同 card_id`);
  } catch (error) {
    console.error("采集停止；已完成的数据仍保留。", error);
  }
})();
