export type ClipboardPermissionStatus =
  | "granted"
  | "prompt"
  | "denied"
  | "iframe_blocked"
  | "insecure"
  | "unsupported";

export type ClipboardReadFailureReason =
  | "empty"
  | "denied"
  | "dismissed"
  | "iframe_blocked"
  | "insecure"
  | "unsupported";

export type ClipboardReadResult =
  | { ok: true; text: string }
  | { ok: false; reason: ClipboardReadFailureReason; detail?: string };

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function isEmbeddedIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isPermissionsPolicyError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message}`.toLowerCase()
      : String(error).toLowerCase();
  return (
    msg.includes("permissions policy") ||
    msg.includes("permission policy") ||
    msg.includes("disallowed") ||
    msg.includes("not allowed in this document")
  );
}

export async function getClipboardReadPermission(): Promise<ClipboardPermissionStatus> {
  if (!window.isSecureContext) {
    return "insecure";
  }
  if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
    return "unsupported";
  }
  if (!navigator.permissions || typeof navigator.permissions.query !== "function") {
    return isEmbeddedIframe() ? "prompt" : "prompt";
  }
  try {
    const result = await navigator.permissions.query({
      name: "clipboard-read" as PermissionName,
    });
    if (result.state === "granted" || result.state === "prompt" || result.state === "denied") {
      return result.state;
    }
    return "prompt";
  } catch {
    // Safari / Firefox do not support querying "clipboard-read"
    return "prompt";
  }
}

function classifyClipboardError(
  error: unknown,
  permAfter: ClipboardPermissionStatus
): { reason: ClipboardReadFailureReason; detail: string } {
  const raw =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error || "");

  if (isPermissionsPolicyError(error)) {
    return {
      reason: "iframe_blocked",
      detail: raw,
    };
  }

  if (permAfter === "denied") {
    return {
      reason: "denied",
      detail: raw,
    };
  }

  if (permAfter === "prompt") {
    return {
      reason: "dismissed",
      detail: raw,
    };
  }

  if (error instanceof DOMException && error.name === "NotFoundError") {
    return {
      reason: "empty",
      detail: raw,
    };
  }

  return {
    reason: "denied",
    detail: raw,
  };
}

/**
 * Must be invoked directly inside a user click gesture (no awaits beforehand)
 * so Chromium/Edge/Safari can display the native clipboard authorization popup
 * when the browser permission state is "prompt".
 */
export async function readFromClipboard(): Promise<ClipboardReadResult> {
  if (!window.isSecureContext) {
    return { ok: false, reason: "insecure" };
  }
  if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
    return { ok: false, reason: "unsupported" };
  }

  try {
    // Ensure document has focus; Chrome rejects readText() with "Document is not focused"
    // in preview panes or right after switching apps.
    window.focus();
  } catch {
    // ignore
  }

  const attemptRead = async () => navigator.clipboard.readText();

  try {
    const text = await attemptRead();
    if (!text || !text.trim()) {
      return { ok: false, reason: "empty" };
    }
    return { ok: true, text };
  } catch (firstErr: unknown) {
    const firstMsg =
      firstErr instanceof Error ? firstErr.message.toLowerCase() : "";

    // Retry once immediately if Chrome reported missing focus
    if (firstMsg.includes("focus")) {
      try {
        window.focus();
        const retryText = await attemptRead();
        if (!retryText || !retryText.trim()) {
          return { ok: false, reason: "empty" };
        }
        return { ok: true, text: retryText };
      } catch (retryErr: unknown) {
        const permAfter = await getClipboardReadPermission();
        return {
          ok: false,
          ...classifyClipboardError(retryErr, permAfter),
        };
      }
    }

    const permAfter = await getClipboardReadPermission();
    return {
      ok: false,
      ...classifyClipboardError(firstErr, permAfter),
    };
  }
}

export async function requestClipboardPermission(): Promise<{
  status: ClipboardPermissionStatus;
  sampleLength?: number;
  message: string;
}> {
  if (!window.isSecureContext) {
    return {
      status: "insecure",
      message: "当前不是 HTTPS 安全连接，浏览器不会弹起剪贴板授权弹窗，请使用 HTTPS 地址访问。",
    };
  }
  if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
    return {
      status: "unsupported",
      message: "当前浏览器不支持网页主动申请剪贴板读取权限，请使用长按或 Ctrl+V / ⌘+V 粘贴。",
    };
  }

  // Trigger readText synchronously inside the user click gesture to pop up
  // the native browser permission dialog when state is "prompt".
  const res = await readFromClipboard();
  if (res.ok) {
    return {
      status: "granted",
      sampleLength: res.text.trim().length,
      message: `授权成功！已成功读取剪贴板（共 ${res.text.trim().length} 字），现在所有「一键粘贴」按钮都能直接读取。`,
    };
  }

  if (res.reason === "empty") {
    return {
      status: "granted",
      sampleLength: 0,
      message: "授权成功！目前剪贴板为空，复制任意文字后即可一键粘贴。",
    };
  }

  if (res.reason === "iframe_blocked") {
    return {
      status: "iframe_blocked",
      message:
        "当前嵌入预览窗口禁用了剪贴板自动读取策略（Permissions Policy），浏览器不会在此窗口弹出授权提问。请点击下方「在独立标签页打开」后，再点「立即授权」即可弹出浏览器授权弹窗。",
    };
  }

  if (res.reason === "dismissed") {
    return {
      status: "prompt",
      message:
        "授权弹窗被关闭或未确认。再次点击「立即授权并测试」，即可重新弹起浏览器的剪贴板授权提问弹窗。",
    };
  }

  if (res.reason === "insecure") {
    return {
      status: "insecure",
      message: "当前连接非 HTTPS，浏览器不允许自动读取剪贴板。",
    };
  }

  if (res.reason === "unsupported") {
    return {
      status: "unsupported",
      message: "当前浏览器暂不支持主动请求剪贴板权限。",
    };
  }

  return {
    status: "denied",
    message:
      "浏览器已记住「禁止」读取剪贴板。请点击地址栏左侧的锁形/网站设置图标，将「剪贴板」改为「询问」或「允许」，然后回到这里重新点击授权。",
  };
}

export function getClipboardFailureMessage(
  reason: ClipboardReadFailureReason
): string {
  switch (reason) {
    case "empty":
      return "剪贴板里暂时没有文字内容。";
    case "iframe_blocked":
      return "当前预览窗口限制了自动读取剪贴板，请点输入框底部的「剪贴板授权」或在新标签页打开后使用（也可用 Ctrl+V / ⌘+V）。";
    case "dismissed":
      return "未完成剪贴板授权，再点一次「一键粘贴」可重新弹起浏览器授权提问弹窗。";
    case "denied":
      return "浏览器已禁止读取剪贴板，请点输入框底部「剪贴板授权」查看恢复方法，或直接 Ctrl+V / ⌘+V 粘贴。";
    case "insecure":
      return "当前不是 HTTPS 安全连接，浏览器不支持自动读取剪贴板，请按 Ctrl+V / ⌘+V 粘贴。";
    case "unsupported":
    default:
      return "当前浏览器不支持自动读取剪贴板，已为你聚焦输入框，请长按或按 Ctrl+V / ⌘+V 粘贴。";
  }
}
