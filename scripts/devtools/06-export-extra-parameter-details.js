// 05 设置的函数断点触发后，在 _9s7fcd 调用帧的 Console 执行。
// 依据用户本次源码中的闭包 v（字符串解码函数）读取实际字符串。
// 不计算签名、不发请求、不读取完整 globalData 或 Token。
(() => {
  const probe = globalThis.__jhExtraProbe;
  if (!probe || typeof v !== "function") {
    throw new Error("请选中 _9s7fcd 的调用帧；此处应能访问闭包函数 v");
  }
  const indexes = [...new Set(Array.from(probe.function_source.matchAll(/\ba\((\d+)\)/g), m => Number(m[1])))];
  if (!indexes.length) throw new Error("实际源码与现有变量命名不同，请先提供函数源码文件");
  const decoded = {};
  for (const index of indexes) decoded[index] = v(index);
  const app = getApp();
  const clockContainerName = decoded[425];
  const clockOffsetName = decoded[428];
  let clockOffset = null;
  if (typeof clockContainerName === "string" && typeof clockOffsetName === "string") {
    const container = app[clockContainerName];
    if (container && typeof container === "object") {
      const candidate = container[clockOffsetName];
      // 只导出数值形式的时间偏移，不导出其他状态值。
      if (typeof candidate === "number" && Number.isFinite(candidate)) clockOffset = candidate;
    }
  }
  const report = {
    api_host: probe.api_host,
    environment: probe.environment,
    http_path: probe.http_path,
    http_method: probe.http_method,
    function_source: probe.function_source,
    decoded_strings: decoded,
    clock_container_name: clockContainerName,
    clock_offset_name: clockOffsetName,
    clock_offset_value: clockOffset,
    other_input_field_name: decoded[426]
  };
  copy(JSON.stringify(report, null, 2));
  console.log("已复制原始源码和字符串映射。请保存为 extra-parameters.json 文件后上传。");
})();
