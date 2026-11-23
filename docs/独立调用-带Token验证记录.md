# 独立调用：带 Token 验证记录

时间：2026-09-20 23:34（北京时间）。用户执行 collect.ps1 probe -DebugToken。

## 已验证

- 输入通过格式检查，Authorization 请求头已发送。
- HTTPS 列表路径返回 HTTP 200，但业务 error 为 MARKET_PERMISSION_DENY，msg 为“抱歉，无权限操作”。
- 本次正文哈希与匿名请求一致，未取得卡牌数组。
- 本地只解码 JWT 的 header / payload，声明 alg=HS256、typ=JWT、env=production。
- iat / nbf：2026-09-20 21:41:12 +08:00；exp：2026-11-19 21:41:12 +08:00，声明生命周期为60天。
- 当前位于声明的时间窗口内；未验证签名，也没有证明服务端认可该账号/权限或未撤销令牌。

Token 原文及用户标识不归档到此记录。raw 调试日志保留在 Git 忽略的 runs 中。

## 能得出的结论

当前“独立 HTTPS GET + Bearer + 明文业务参数”的组合不足以取得列表。不能从通用权限错误唯一判断是 Token 无效、缺少客户端字段、加密参数、账号权限或入口差异。

已有源码显示生产路径可能通过 ft.encrypt 构造 raw_data，另一分支由 wx.cloud.callFunction 添加微信运行时调用身份。两条路径不是只替换 URL 即可互换。

## 下一步只取证，不盲试头部

在 Sources 的 cloudRequest 内，找到 `[CloudRequest Start]` 的 console.log 行，设置条件断点 `e === "getCardVersions"`，正常触发列表请求。执行 `scripts/devtools/04-inspect-http-context.js`，取得：

- HTTP 路径参数 r、方法 l 和限定范围的业务参数。
- inFinChat/devtools 状态，ft 是否存在。
- apiHost、getEnv、_9s7fcd 的函数源码（不执行这三个函数）。

该取证脚本新增且只经过语法检查，尚未在用户 DevTools 实测。不把其预期输出写成已知事实。它不导出 jwt 或完整 globalData。

根据返回代码继续定位真实 host、额外参数和 ft 所属实现。若全部是宿主原生能力，需要明确新增适配工作；若存在可独立使用的 HTTP 逻辑，再实现对应传输适配。当前 Python 分页/落盘逻辑可保留。
