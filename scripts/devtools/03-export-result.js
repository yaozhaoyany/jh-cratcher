// 分页任务结束后执行；copy 是 DevTools Console 提供的命令。
// 此处增加完成检查，避免把部分结果误当成完成结果导出。
if (globalThis.__cardListOutput?.complete !== true) {
  throw new Error("尚未完整采集，请先检查分页日志");
}
copy(JSON.stringify(globalThis.__cardListOutput, null, 2));
// Console 显示 undefined 正常。将剪贴板粘贴到 UTF-8 JSON 文件。
