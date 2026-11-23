// 在 cloudRequest 的 [CloudRequest Start] 条件断点处，通过 Console 执行。
// 保存原函数引用及源码，为它设置函数断点；不调用网络或参数生成函数。
if (typeof e !== "string" || e !== "getCardVersions" ||
    typeof a !== "object" || typeof a._9s7fcd !== "function") {
  throw new Error("请先暂停在 [CloudRequest Start]，选中 cloudRequest 调用帧");
}
globalThis.__jhExtraProbe = {
  function_ref: a._9s7fcd,
  function_source: Function.prototype.toString.call(a._9s7fcd),
  api_host: a.apiHost(),
  environment: a.getEnv(),
  http_path: r,
  http_method: l
};
debug(globalThis.__jhExtraProbe.function_ref);
console.log("函数断点已设置。取消原日志行断点的勾选，再点击 Resume，等待停入 _9s7fcd。");
