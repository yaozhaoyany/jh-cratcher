// 在 api/cloud.js 的 [CloudRequest Start] 日志行设置条件断点：
// e === "getCardVersions"
// 触发一次正常列表加载，暂停后选择此 cloudRequest 调用帧，再执行本脚本。
// 仅读取现有业务配置和函数源码；不调用接口、不调用加密或参数生成函数。
(() => {
  if (typeof e !== "string" || e !== "getCardVersions" ||
      typeof a !== "object" || typeof a.apiHost !== "function") {
    throw new Error("请暂停在 cloudRequest 的 [CloudRequest Start] 行，选中该调用帧");
  }
  const appData = getApp().globalData;
  const params = {};
  for (const key of ["packId", "page", "sorting_price_type", "game_key", "game_sub_key"]) {
    if (t[key] !== undefined) params[key] = t[key];
  }
  const codeOf = fn => typeof fn === "function" ? Function.prototype.toString.call(fn) : null;
  const report = {
    cloud_function: e,
    http_path_argument: r,
    http_method_argument: l,
    business_params: params,
    in_finchat: Boolean(appData.inFinChat),
    devtools_flag: Boolean(appData.devtools),
    host_app: appData.hostApp,
    client_version: appData.version,
    ft_available: typeof ft !== "undefined",
    api_host_function_source: codeOf(a.apiHost),
    environment_function_source: codeOf(a.getEnv),
    extra_parameters_function_source: codeOf(a._9s7fcd)
  };
  // 不导出全量 globalData、jwt 或最终云函数请求对象。
  copy(JSON.stringify(report, null, 2));
  console.log("HTTP 上下文已复制；请粘贴保存。源码若含密钥字面量，请先移除该值。");
})();
