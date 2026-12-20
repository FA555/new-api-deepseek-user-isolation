# DeepSeek 用户隔离插件

让共用一个 DeepSeek 官方账号的 [New API](https://github.com/QuantumNous/new-api) 用户拥有各自稳定的 `user_id`。插件从网关认证信息读取用户 ID，覆盖客户端自报的身份。无需修改 New API 源码，也不需要额外的代理服务。

已在 New API `v1.0.0-rc.52` 上验证 OpenAI Chat Completions 和 Anthropic Messages，包括流式 Chat 请求。

## 隔离的是谁？

同一位用户换 API Key、客户端或设备，标识不变。不同用户即使共用一个上游 Key，标识也不同。**多人共用一个 New API 账号时，插件无法区分这些人。**

例如，New API 用户 `23` 使用默认前缀 `lab_` 时：

| 最终上游协议 | 写入的 JSON 字段 | 值 |
| --- | --- | --- |
| OpenAI Chat Completions | `user_id` | `"lab_23"` |
| Anthropic Messages | `metadata.user_id` | `"lab_23"` |

DeepSeek 使用该标识进行内容安全、KVCache 和调度隔离。普通账号的并发仍按账号合并计算；传入 `user_id` 不会增加总并发额度。详见 [DeepSeek 官方文档：限速与隔离](https://api-docs.deepseek.com/zh-cn/quick_start/rate_limit)。

## 安装

1. 下载 [plugin.js](https://raw.githubusercontent.com/FA555/new-api-deepseek-user-isolation/main/plugin.js)。只需这一个文件。
2. 使用超级管理员账号在 New API 的插件管理中上传并启用插件。
3. 在请求处理插件设置中创建并启用「DeepSeek 用户隔离」实例。**不要设为全局，也不要绑定整个用户分组**。插件按最终协议处理请求，不会检查上游域名。
4. 编辑需要隔离的 DeepSeek 官方渠道，绑定该实例并保存。有多个可重试或分流的官方渠道时，每个渠道都要绑定。
5. 确认全局和渠道的「请求体透传」均已关闭。透传会跳过 `outbound` 写入，不能依赖 `egress` 补写身份。

实例配置可使用默认值：

```json
{"prefix": "lab_"}
```

前缀允许 1–64 个英文字母、数字、下划线或连字符。多个独立网关共用同一 DeepSeek 账号时，建议使用不同的固定前缀（例如 `lab_a_` 和 `lab_b_`），避免相同数字 ID 撞号。修改前缀会改变所有用户的上游身份。标识包含内部数字 ID，并非匿名化处理；不要在前缀中加入个人信息。

## 验证

在插件试运行中选择内置样例。假设当前登录用户 ID 为 `23`：

- 「覆盖客户端身份」：输入的 `user_id: "forged"` 应变为 `"lab_23"`。
- 「创建 metadata」：输出应包含 `metadata.user_id: "lab_23"`。如果已有 `metadata` 对象，其余字段保留。

再通过绑定的渠道发送一条测试请求，查看使用日志中的插件记录。`outbound` 负责写入，`egress` 在渠道参数覆盖后再次校验。两阶段均应为 `continue`；如果原值已正确，写入阶段不产生修改。仅凭上游返回 HTTP 200 无法判断插件是否执行。

对于受支持的 JSON 请求，缺少有效认证用户、`metadata` 类型非法或最终身份不匹配时，插件会拒绝请求。其他协议原样放行。未绑定、停用或网关跳过插件的请求不受保护。

## 本地测试

使用 Node.js 22.7 或更高版本，无需安装依赖：

```sh
node --test plugin.test.mjs
```

本地测试检查两个 Hook 的返回值和补丁指令，不访问网关或 DeepSeek。
