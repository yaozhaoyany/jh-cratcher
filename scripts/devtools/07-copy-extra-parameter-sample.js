// 05/06 执行后的同一逻辑层 Console 可用；先移除该函数的调试断点。
// 执行原始默认参数生成函数一次，只计算本地辅助字段，不调用网络。
if (!globalThis.__jhExtraProbe || typeof globalThis.__jhExtraProbe.function_ref !== "function") {
  throw new Error("保存的函数引用已丢失，请先重新执行05准备脚本");
}
undebug(globalThis.__jhExtraProbe.function_ref);
copy(JSON.stringify(globalThis.__jhExtraProbe.function_ref(), null, 2));
console.log("原函数的一次真实返回已复制；请粘贴或保存后发送。复制完可 Resume。");
