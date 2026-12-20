export const meta = {
  apiVersion: 1,
  key: "deepseek-user-isolation",
  name: { en: "DeepSeek user isolation", zh: "DeepSeek 用户隔离" },
  description: {
    en: "Bind only to official DeepSeek channels. Set and verify the gateway user's ID.",
    zh: "仅绑定 DeepSeek 官方渠道。按网关认证用户写入并校验上游 user_id。",
  },
  author: { name: "FA555" },
  version: "1.0.0",
  optional: false,
  configSchema: {
    type: "object",
    properties: {
      prefix: {
        type: "string",
        title: { en: "User ID prefix", zh: "用户标识前缀" },
        default: "lab_",
        pattern: "^[A-Za-z0-9_-]{1,64}$",
      },
    },
  },
  samples: [
    {
      name: { en: "Replace a client ID", zh: "覆盖客户端身份" },
      format: "openai",
      body: { model: "deepseek-v4-pro", messages: [{ role: "user", content: "Hi" }], user_id: "forged" },
    },
    {
      name: { en: "Create metadata", zh: "创建 metadata" },
      format: "claude",
      body: { model: "deepseek-v4-pro", max_tokens: 16, messages: [{ role: "user", content: "Hi" }] },
    },
  ],
};

function reject(code, message) {
  return { action: "reject", code, message };
}

function identity(ctx, body, verify) {
  // The host selects instances per channel attempt. Use the final protocol,
  // not the original client URL, which may precede a protocol conversion.
  const claude = ctx.format === "claude";
  if (!claude && ctx.format !== "openai") return { action: "continue" };

  const id = ctx.user && ctx.user.id;
  if (!Number.isSafeInteger(id) || id <= 0) {
    return reject("missing_user", "Authenticated gateway user required");
  }
  const prefix = ctx.config.prefix;
  if (typeof prefix !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(prefix)) {
    return reject("invalid_prefix", "Invalid DeepSeek user ID prefix");
  }
  const expected = prefix + id;
  const target = claude ? body.metadata : body;
  if (target != null && (typeof target !== "object" || Array.isArray(target))) {
    return reject("invalid_identity_container", "Expected a JSON object for the user ID");
  }
  if (target && target.user_id === expected) return { action: "continue" };
  if (verify) return reject("identity_mismatch", "DeepSeek user ID missing or changed before dispatch");

  // RFC 6902 add replaces an existing member but needs its parent to exist.
  let path = "/user_id";
  let value = expected;
  if (claude) {
    if (target == null) {
      path = "/metadata";
      value = { user_id: expected };
    } else {
      path = "/metadata/user_id";
    }
  }
  return { action: "continue", effects: [{ type: "json.patch", ops: [{ op: "add", path, value }] }] };
}

export function outbound(ctx, req) {
  return identity(ctx, req.body, false);
}

export function egress(ctx, req) {
  return identity(ctx, req.body, true);
}
