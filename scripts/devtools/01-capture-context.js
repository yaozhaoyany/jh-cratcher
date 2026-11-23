// 在 Sources 的 wx.cloud.callFunction({ name: a, data: o }) 调用前暂停。
// 必须选择含有局部变量 a、o 的调用帧。本脚本只保存当前调用环境。
// 这是本次成功 POC 使用的代码；参数包含会话信息，只保存在运行时内存。
if (a !== "getCardVersions" || Number(o.packId) !== 100027) {
  throw new Error("当前不是 BT-26 的列表请求，请继续到正确断点");
}
globalThis.__cardListPOC = {
  call: wx.cloud.callFunction.bind(wx.cloud),
  params: JSON.parse(JSON.stringify(o))
};
console.log("参数已保存，卡包：", o.packId);
