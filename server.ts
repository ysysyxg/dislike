import crypto from "crypto";
import dns from "dns/promises";
import "dotenv/config";
import express from "express";
import fs from "fs";
import net from "net";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
import {
  EVIDENCE_METHODS,
  detectCrisisOrHarmRisk,
  getEvidenceMethodById,
} from "./src/data/evidenceMethods.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const app = express();
app.set("trust proxy", true);
app.use(express.json({ limit: "8mb" }));
app.use((_req, res, next) => {
  res.setHeader(
    "Permissions-Policy",
    "clipboard-read=(self), clipboard-write=(self), microphone=(self)"
  );
  next();
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const PROVIDER_ENDPOINTS: Record<string, string> = {
  deepseek: "https://api.deepseek.com/chat/completions",
  volcengine: "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
  aliyun: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
  openai: "https://api.openai.com/v1/chat/completions",
  xai: "https://api.x.ai/v1/chat/completions",
};

const PROVIDER_MODELS_ENDPOINTS: Record<string, string> = {
  deepseek: "https://api.deepseek.com/models",
  volcengine: "https://ark.cn-beijing.volces.com/api/v3/models",
  aliyun: "https://dashscope.aliyuncs.com/compatible-mode/v1/models",
  openai: "https://api.openai.com/v1/models",
  xai: "https://api.x.ai/v1/models",
};

const PROVIDER_DEFAULT_MODELS: Record<string, string> = {
  deepseek: "deepseek-chat",
  volcengine: "doubao-seed-1-6-250615",
  aliyun: "qwen-plus",
  openai: "gpt-4o-mini",
  gemini: "gemini-3.5-flash-lite",
  xai: "grok-3-mini",
};

async function resolveProviderEndpoint(
  provider: string,
  customBaseUrl: string
): Promise<string> {
  if (provider === "custom") {
    const trimmed = customBaseUrl.trim();
    if (!/^https:\/\//i.test(trimmed)) {
      throw new Error("自定义接口地址必须以 https:// 开头。");
    }
    const safeUrl = await assertSafeResolvedUrl(trimmed);
    return safeUrl.toString();
  }
  const preset = PROVIDER_ENDPOINTS[provider];
  if (!preset) {
    throw new Error("不支持的模型渠道。");
  }
  return preset;
}

async function resolveModelsEndpoint(
  provider: string,
  customBaseUrl: string
): Promise<string> {
  if (provider === "custom") {
    const trimmed = customBaseUrl.trim();
    if (!/^https:\/\//i.test(trimmed)) {
      throw new Error("自定义接口地址必须以 https:// 开头。");
    }
    const safeUrl = await assertSafeResolvedUrl(trimmed);
    const cleaned = safeUrl.pathname.replace(/\/+$/, "");
    if (/\/chat\/completions$/i.test(cleaned)) {
      safeUrl.pathname = cleaned.replace(/\/chat\/completions$/i, "/models");
    } else if (!/\/models$/i.test(cleaned)) {
      safeUrl.pathname = `${cleaned}/models`;
    }
    return safeUrl.toString();
  }
  const preset = PROVIDER_MODELS_ENDPOINTS[provider];
  if (!preset) {
    throw new Error("不支持的模型渠道。");
  }
  return preset;
}

class ContentBlockedError extends Error {
  detail: string;
  constructor(detail = "") {
    super(detail || "content_blocked");
    this.name = "ContentBlockedError";
    this.detail = detail;
  }
}

const MODERATION_PATTERNS = [
  "content_filter",
  "content exists risk",
  "content_policy",
  "data_inspection_failed",
  "inappropriate content",
  "inputtextsensitive",
  "outputtextsensitive",
  "sensitivecontent",
  "sensitive_content",
  "safety_system",
  "moderation",
  "prohibited_content",
  "blocklist",
  "recitation",
  "spii",
  "finish_reason",
  "内容安全",
  "安全审核",
  "安全审查",
  "内容审核",
  "内容审查",
  "触发风控",
  "风险控制",
  "敏感内容",
  "敏感信息",
  "敏感词",
  "不合规",
  "违规内容",
  "安全策略",
  "无法回答",
  "无法生成",
];

function looksLikeModerationMessage(text: string): boolean {
  const lower = text.toLowerCase();
  return MODERATION_PATTERNS.some((pattern) => lower.includes(pattern));
}

function looksLikePlainTextRefusal(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 400) return false;
  return /^(抱歉|对不起|很抱歉|十分抱歉|非常抱歉|我无法|我不能|无法就|不能就|根据相关规定|依据相关政策|涉及敏感|i'm sorry|i am sorry|sorry,|i cannot|i can't|as an ai)/i.test(
    trimmed
  );
}

async function callOpenAICompatible(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  expectJson?: boolean;
  maxTokens?: number;
  extraBody?: Record<string, unknown>;
}): Promise<string> {
  const bodyPayload: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: "system", content: params.systemInstruction },
      { role: "user", content: params.userPrompt },
    ],
    stream: false,
    ...(params.extraBody || {}),
  };
  if (params.expectJson) {
    bodyPayload.response_format = { type: "json_object" };
  }
  if (params.maxTokens) {
    bodyPayload.max_tokens = params.maxTokens;
  }

  const send = async (payload: Record<string, unknown>) =>
    fetch(params.endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(45000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(payload),
    });

  let res = await send(bodyPayload);
  // Retry once without response_format if the chosen model rejects json_object
  if (!res.ok && res.status === 400 && params.expectJson) {
    const errPreview = await res.clone().text().catch(() => "");
    if (!looksLikeModerationMessage(errPreview)) {
      const fallbackPayload = { ...bodyPayload };
      delete fallbackPayload.response_format;
      res = await send(fallbackPayload);
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let detail = "";
    let code = "";
    try {
      const parsed = JSON.parse(errText);
      detail = String(
        parsed?.error?.message ||
          parsed?.message ||
          parsed?.error?.type ||
          ""
      ).trim();
      code = String(parsed?.error?.code || parsed?.code || "").trim();
    } catch {
      // Keep raw text check
    }
    const combined = `${code} ${detail} ${errText}`.trim();
    if (looksLikeModerationMessage(combined)) {
      throw new ContentBlockedError(
        (detail || code || "触发上游内容安全审查").slice(0, 140)
      );
    }
    let errMsg = `上游接口返回 HTTP ${res.status}`;
    if (detail) {
      errMsg = `${errMsg}：${detail.slice(0, 140)}`;
    }
    throw new Error(errMsg);
  }

  const data = (await res.json()) as {
    choices?: Array<{
      finish_reason?: string | null;
      message?: {
        content?: string | Array<{ text?: string }> | null;
        refusal?: string | null;
      };
    }>;
    prompt_filter_results?: Array<{
      content_filter_results?: Record<string, { filtered?: boolean }>;
    }>;
  };
  const choice = data?.choices?.[0];
  const finishReason = String(choice?.finish_reason || "").toLowerCase();
  const refusal =
    typeof choice?.message?.refusal === "string"
      ? choice.message.refusal.trim()
      : "";
  const rawContent = choice?.message?.content;
  let text = "";
  if (typeof rawContent === "string") {
    text = rawContent.trim();
  } else if (Array.isArray(rawContent)) {
    text = rawContent.map((c) => c?.text || "").join("").trim();
  }

  if (!text) {
    if (refusal) {
      throw new ContentBlockedError(refusal.slice(0, 140));
    }
    if (
      finishReason === "content_filter" ||
      finishReason === "sensitive" ||
      finishReason === "safety" ||
      finishReason.includes("filter") ||
      finishReason.includes("prohibited") ||
      finishReason.includes("block") ||
      finishReason.includes("refusal")
    ) {
      throw new ContentBlockedError(`触发安全过滤（${finishReason}）`);
    }
    const promptFiltered = data?.prompt_filter_results?.some((item) =>
      Object.values(item?.content_filter_results || {}).some((r) => r?.filtered)
    );
    if (promptFiltered) {
      throw new ContentBlockedError("输入内容触发安全过滤");
    }
    return "";
  }

  if (
    (finishReason === "content_filter" || finishReason === "sensitive") &&
    text.length < 30
  ) {
    throw new ContentBlockedError(`输出被安全过滤中断（${finishReason}）`);
  }

  return text;
}

const STYLE_INSTRUCTIONS: Record<string, string> = {
  classic:
    "理直气壮直拆派：开门见山直接捅破窗户纸，用东北大实话和连珠反问拍桌算账（可自然穿插'你这话说的'、'怎么的'、'拉倒吧'、'咱就说'、'这账咋算'等口语），不绕弯子。",
  meeting:
    "翻合订本评理派：抓出对方前后矛盾、既要又要的硬伤，一条一条拉到台面上掰扯清楚，像摆账本、翻合订本一样把逻辑打回原形。",
  sarcastic:
    "阴阳怪气锐评派：表面顺着对方的话夸两句，反手用生活化比喻把双标和虚劲儿剥得干干净净，笑里藏针、句句见血。",
};

const TONE_INSTRUCTIONS: Record<string, string> = {
  sharp:
    "辛辣拆台版（默认）：锋芒拉满、直言不讳、狠辣拆穿拧巴与画大饼，多用生动接地气的比喻（但绝不使用仇恨言论、恶毒诅咒或违法威胁）。",
  clean:
    "清洁锐评版：彻底收掉粗口和刺耳脏字，保留全部逻辑锋利度、矛盾拆解与现实算账力度，体面又扎心，适合任何公开平台直接发。",
  praise:
    "只夸不怼版：彻底收起讽刺、反讽和挖苦，老老实实从实在视角提炼亮点与积极面，用接地气、不喊口号的真诚正面反差夸到点子上。",
};

const INTENSITY_GUIDE: Record<number, string> = {
  1: "1档·点到为止（轻巧戳破、话里带钩，适合日常随口回一句）",
  2: "2档·句句见血（账算得明明白白，画面感和比喻感拉满）",
  3: "3档·彻底拆台（火力全开、排比反问压迫感极强，直接骂到痛点上但不越底线）",
};

const RELATIONSHIP_LABELS: Record<string, string> = {
  colleague: "同事/领导",
  relative: "亲戚/长辈",
  partner: "伴侣/家人",
  neighbor: "邻居/熟人",
  friend: "朋友/群友",
  netizen: "评论区网友",
  news_content: "新闻内容/热点报道",
};

function extractShareParts(raw: string): { url: string | null; extractedTitle: string } {
  const urlMatch = raw.match(/https?:\/\/[^\s"'<>]+/i);
  if (!urlMatch) {
    return { url: null, extractedTitle: raw.trim() };
  }
  const foundUrl = urlMatch[0].replace(/[，。！？、；：）】》]+$/g, "");
  const titlePart = raw
    .replace(urlMatch[0], " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-—|·:：]+|[-—|·:：]+$/g, "")
    .trim();
  return { url: foundUrl, extractedTitle: titlePart };
}

const TRACKING_PARAMS = new Set([
  "spss",
  "spsnuid",
  "spsdevid",
  "spsvid",
  "spsshare",
  "spsts",
  "spstoken",
  "spm",
  "from",
  "isappinstalled",
  "share_token",
  "tt_from",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "vd_source",
  "source",
  "req_id",
  "timestamp",
  "app",
]);

function cleanTrackingUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (normalized.startsWith("::ffff:")) {
    return isPrivateIp(normalized.slice(7));
  }
  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map((n) => Number(n));
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return true;
    }
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb") ||
      normalized.startsWith("ff")
    ) {
      return true;
    }
    return false;
  }
  return true;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    if (net.isIP(host) && isPrivateIp(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function assertSafeResolvedUrl(raw: string): Promise<URL> {
  if (!isSafeHttpUrl(raw)) {
    throw new Error("不支持访问该地址。");
  }
  const parsed = new URL(raw);
  if (net.isIP(parsed.hostname)) {
    if (isPrivateIp(parsed.hostname)) {
      throw new Error("不允许访问内网地址。");
    }
    return parsed;
  }
  const records = await dns.lookup(parsed.hostname, { all: true });
  if (records.length === 0 || records.some((r) => isPrivateIp(r.address))) {
    throw new Error("目标地址不可访问。");
  }
  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ldquo;/gi, "“")
    .replace(/&rdquo;/gi, "”")
    .replace(/&lsquo;/gi, "‘")
    .replace(/&rsquo;/gi, "’")
    .replace(/&mdash;/gi, "—")
    .replace(/&hellip;/gi, "…")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function extractMetaContent(html: string, names: string[]): string {
  for (const name of names) {
    const patternA = new RegExp(
      `<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']+)["']`,
      "i"
    );
    const matchA = html.match(patternA);
    if (matchA?.[1]) {
      return decodeHtmlEntities(matchA[1]).trim();
    }
    const patternB = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${name}["']`,
      "i"
    );
    const matchB = html.match(patternB);
    if (matchB?.[1]) {
      return decodeHtmlEntities(matchB[1]).trim();
    }
  }
  return "";
}

function decodeHtmlBuffer(buffer: Uint8Array, contentType: string): string {
  const headerCharset = contentType.match(/charset=([\w-]+)/i)?.[1]?.toLowerCase();
  const utf8Sample = new TextDecoder("utf-8", { fatal: false }).decode(buffer.slice(0, 4096));
  const metaCharset = utf8Sample.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]?.toLowerCase();
  const charset = headerCharset || metaCharset || "utf-8";
  try {
    if (charset.includes("gbk") || charset.includes("gb2312") || charset.includes("gb18030")) {
      return new TextDecoder("gb18030").decode(buffer);
    }
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  }
}

function parseNeteaseCommentUrl(rawUrl: string): {
  docId: string;
  commentId: string;
} | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (!host.endsWith("163.com")) return null;
    const match =
      parsed.pathname.match(/\/news\/comment\/([A-Za-z0-9_-]+)\.html/i) ||
      parsed.pathname.match(/\/comment\/([A-Za-z0-9_-]+)\.html/i) ||
      (host.startsWith("comment.")
        ? parsed.pathname.match(/\/([A-Za-z0-9_-]{8,})\.html/i)
        : null);
    if (!match?.[1]) return null;
    const commentId =
      parsed.searchParams.get("commentId") ||
      parsed.searchParams.get("commentid") ||
      "";
    return {
      docId: match[1],
      commentId: commentId.replace(/[^\d]/g, ""),
    };
  } catch {
    return null;
  }
}

interface NeteaseCommentItem {
  commentId?: number;
  content?: string;
  vote?: number;
  createTime?: string;
  user?: { nickname?: string; location?: string };
}

async function fetchNeteaseCommentThread(
  docId: string,
  commentId: string,
  sourceUrl: string
): Promise<{
  title: string;
  summary: string;
  targetComment: string;
  keyPoints: string[];
  finalUrl: string;
} | null> {
  const productKey = "a2869674571f77b5a0867c3d71db5856";
  const apiUrl = commentId
    ? `https://comment.api.163.com/api/v1/products/${productKey}/threads/${docId}/comments/${commentId}`
    : `https://comment.api.163.com/api/v1/products/${productKey}/threads/${docId}/comments/hotList?offset=0&limit=5`;
  const articleUrl = `https://c.m.163.com/news/a/${docId}.html`;

  const [commentData, articleData] = await Promise.all([
    fetch(apiUrl, {
      method: "GET",
      signal: AbortSignal.timeout(8000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
        Accept: "application/json",
      },
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetchWebpageDirectly(articleUrl, true).catch(() => null),
  ]);

  const payload = commentData as {
    commentIds?: string[];
    comments?: Record<string, NeteaseCommentItem>;
  } | null;
  const commentsMap = payload?.comments || {};
  const chainKeys = payload?.commentIds || [];

  let floorIds: string[] = [];
  if (commentId) {
    const matchingChain = chainKeys.find((k) =>
      k.split(",").includes(commentId)
    );
    floorIds = matchingChain ? matchingChain.split(",") : [commentId];
  } else if (chainKeys.length > 0) {
    floorIds = chainKeys[0].split(",");
  }

  const orderedFloors = floorIds
    .map((id) => commentsMap[id])
    .filter((item): item is NeteaseCommentItem => Boolean(item && item.content));

  // If commentIds lookup missed but comments map has entries, use the map directly
  const finalFloors =
    orderedFloors.length > 0
      ? orderedFloors
      : Object.values(commentsMap).filter((item) => Boolean(item?.content));

  if (finalFloors.length === 0 && !articleData?.summary) {
    return null;
  }

  const targetObj =
    (commentId && commentsMap[commentId]) ||
    finalFloors[finalFloors.length - 1] ||
    null;
  const targetComment = targetObj?.content
    ? decodeHtmlEntities(targetObj.content).trim()
    : "";

  const threadLines = finalFloors.map((floor, idx) => {
    const nick = floor.user?.nickname || "网友";
    const loc = floor.user?.location ? `（${floor.user.location}）` : "";
    const votes = typeof floor.vote === "number" ? ` · ${floor.vote}赞` : "";
    const text = decodeHtmlEntities(floor.content || "").trim();
    return `${idx + 1}楼 ${nick}${loc}${votes}：${text}`;
  });

  const articleTitle = articleData?.title || "";
  const articleBody = articleData?.summary || "";

  const combinedParts: string[] = [];
  if (articleBody) {
    combinedParts.push(`【原文摘要】\n${articleBody}`);
  }
  if (threadLines.length > 1) {
    combinedParts.push(`【盖楼上下文】\n${threadLines.join("\n")}`);
  } else if (threadLines.length === 1 && !articleBody) {
    combinedParts.push(threadLines[0]);
  }

  const keyPoints: string[] = [];
  if (targetObj?.user?.nickname) {
    const loc = targetObj.user.location ? ` · ${targetObj.user.location}` : "";
    const votes =
      typeof targetObj.vote === "number" ? ` · ${targetObj.vote} 赞` : "";
    keyPoints.push(`楼层作者：${targetObj.user.nickname}${loc}${votes}`);
  }
  if (threadLines.length > 1) {
    keyPoints.push(`共 ${threadLines.length} 层盖楼回复`);
  }

  return {
    title: articleTitle,
    summary: combinedParts.join("\n\n").slice(0, 6000),
    targetComment,
    keyPoints,
    finalUrl: sourceUrl,
  };
}

async function fetchWebpageDirectly(
  startUrl: string,
  skipCommentIntercept = false
): Promise<{
  title: string;
  summary: string;
  finalUrl: string;
  targetComment?: string;
  keyPoints?: string[];
  isCommentThread?: boolean;
} | null> {
  let currentUrl = startUrl;
  let response: Response | null = null;

  for (let hop = 0; hop < 5; hop++) {
    if (!skipCommentIntercept) {
      const commentInfo = parseNeteaseCommentUrl(currentUrl);
      if (commentInfo) {
        const thread = await fetchNeteaseCommentThread(
          commentInfo.docId,
          commentInfo.commentId,
          currentUrl
        );
        if (thread) {
          return {
            title: thread.title,
            summary: thread.summary,
            targetComment: thread.targetComment,
            keyPoints: thread.keyPoints,
            finalUrl: thread.finalUrl,
            isCommentThread: true,
          };
        }
      }
    }

    const safeUrl = await assertSafeResolvedUrl(currentUrl);
    const res = await fetch(safeUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(7000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) return null;
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    response = res;
    break;
  }

  if (!response || !response.ok) return null;

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("html") && !contentType.includes("text/plain")) {
    return null;
  }

  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  const MAX_BYTES = 1_500_000;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_BYTES) {
        chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - MAX_BYTES))));
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  }

  const combined = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const html = decodeHtmlBuffer(combined, contentType);
  if (contentType.includes("text/plain")) {
    const plain = html.replace(/\s+/g, " ").trim().slice(0, 6000);
    return plain.length >= 20 ? { title: "", summary: plain, finalUrl: currentUrl } : null;
  }

  const ogTitle = extractMetaContent(html, ["og:title", "twitter:title"]);
  const tagTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = ogTitle || (tagTitleMatch ? stripTags(tagTitleMatch[1]) : "");
  const title = rawTitle.replace(/[_|-]\s*(网易新闻|新浪网|腾讯网|搜狐网|今日头条|百度).*$/g, "").trim();

  const description = extractMetaContent(html, ["og:description", "twitter:description", "description"]);

  const cleanedHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(header|footer|nav|aside)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");

  const articleMatch = cleanedHtml.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const bodySource = articleMatch ? articleMatch[1] : cleanedHtml;

  const paragraphs: string[] = [];
  const pRegex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  let m: RegExpExecArray | null;
  while ((m = pRegex.exec(bodySource)) !== null) {
    const text = stripTags(m[1]);
    if (
      text.length >= 18 &&
      !/^(版权声明|责任编辑|来源：|点击查看|打开APP|登录|下载|特别声明|更多精彩|举报|评论)/.test(text)
    ) {
      paragraphs.push(text);
    }
    if (paragraphs.join("\n").length >= 5800) break;
  }

  const bodyText = paragraphs.join("\n").trim();
  const combinedSummary = bodyText || description;
  if (!combinedSummary || combinedSummary.length < 18) {
    return null;
  }

  return {
    title,
    summary: combinedSummary.slice(0, 6000),
    finalUrl: currentUrl,
  };
}

function extractFirstJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
        return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function extractSources(interaction: { steps?: unknown[] }): Array<{ url: string; title?: string }> {
  const seen = new Set<string>();
  const sources: Array<{ url: string; title?: string }> = [];
  for (const step of interaction.steps ?? []) {
    const typedStep = step as {
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{ type?: string; url?: string; title?: string }>;
      }>;
    };
    if (typedStep.type === "model_output") {
      for (const block of typedStep.content ?? []) {
        if (block.type === "text") {
          for (const ann of block.annotations ?? []) {
            if (ann.type === "url_citation" && ann.url && !seen.has(ann.url)) {
              seen.add(ann.url);
              sources.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }
  return sources.slice(0, 3);
}

async function summarizeTextWithUserProvider(params: {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl: string;
  title?: string;
  text: string;
  enableSearch?: boolean;
}): Promise<{ title: string; summary: string; keyPoints: string[] } | null> {
  const systemPrompt =
    "你是高效客观的新闻摘要编辑。请将用户提供的新闻正文或搜索材料提炼为结构清晰的核心事实概要。严格只输出合法 JSON 对象（不要加解释文字或 Markdown 围栏），字段：title（新闻标题）、summary（核心事实与关键矛盾点概要，150-350字，客观准确不编造）、keyPoints（数组，2-4条关键看点，每条不超过30字）。";
  const userPrompt = `${params.title ? `标题：${params.title}\n` : ""}内容：\n${params.text.slice(0, 10000)}`;

  let rawOutput = "";
  if (params.provider === "gemini") {
    const userGemini = new GoogleGenAI({
      apiKey: params.apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    const interaction = await userGemini.interactions.create({
      model: params.model || "gemini-3.5-flash-lite",
      system_instruction: systemPrompt,
      input: userPrompt,
      tools: params.enableSearch ? [{ type: "google_search" }] : undefined,
      generation_config: { thinking_level: "minimal" },
      store: false,
    });
    rawOutput = interaction.output_text?.trim() || "";
  } else {
    const endpoint = await resolveProviderEndpoint(params.provider, params.baseUrl);
    rawOutput = await callOpenAICompatible({
      endpoint,
      apiKey: params.apiKey,
      model: params.model || PROVIDER_DEFAULT_MODELS[params.provider] || "",
      systemInstruction: systemPrompt,
      userPrompt,
      expectJson: !params.enableSearch,
      extraBody:
        params.enableSearch && params.provider === "aliyun"
          ? { enable_search: true }
          : undefined,
    });
  }

  if (!rawOutput) return null;
  const parsed = extractFirstJsonObject(rawOutput);
  if (parsed && typeof parsed.summary === "string" && parsed.summary.trim()) {
    return {
      title:
        (typeof parsed.title === "string" && parsed.title.trim()) ||
        params.title ||
        "新闻概要",
      summary: parsed.summary.trim(),
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints
            .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
            .slice(0, 4)
        : [],
    };
  }
  return {
    title: params.title || "新闻概要",
    summary: rawOutput.slice(0, 800),
    keyPoints: [],
  };
}

app.post("/api/summarize-news", async (req, res) => {
  try {
    const providerRaw = typeof req.body?.provider === "string" ? req.body.provider : "";
    const provider = [
      "deepseek",
      "volcengine",
      "aliyun",
      "openai",
      "gemini",
      "xai",
      "custom",
    ].includes(providerRaw)
      ? providerRaw
      : "";
    if (!provider) {
      res.status(400).json({ error: "请先在「模型设置」中选择模型渠道并填入 API Key。" });
      return;
    }

    const customApiKeyHeader = req.headers["x-custom-api-key"];
    const customApiKey =
      typeof customApiKeyHeader === "string" ? customApiKeyHeader.trim() : "";
    if (!customApiKey) {
      res.status(400).json({ error: "请先在「模型设置」中填入 API Key。" });
      return;
    }

    const rawText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!rawText) {
      res.status(400).json({ error: "请先粘贴新闻正文或搜索结果再点「AI 总结」。" });
      return;
    }
    if (rawText.length > 12000) {
      res.status(400).json({ error: "内容超过 12000 字，请分段粘贴或精简后再总结。" });
      return;
    }

    const modelName =
      (typeof req.body?.model === "string" && req.body.model.trim()) ||
      PROVIDER_DEFAULT_MODELS[provider] ||
      "";
    const baseUrl = typeof req.body?.baseUrl === "string" ? req.body.baseUrl.trim() : "";

    const digest = await summarizeTextWithUserProvider({
      provider,
      apiKey: customApiKey,
      model: modelName,
      baseUrl,
      title,
      text: rawText,
    });
    if (!digest) {
      res.status(502).json({ error: "总结未返回内容，请重试或直接点击「给我怼」。" });
      return;
    }
    res.json({ ok: true, ...digest });
  } catch (err: unknown) {
    if (err instanceof ContentBlockedError) {
      res.status(422).json({
        blocked: true,
        error: `该内容在 AI 总结时触发了模型安全审查（${err.detail}），可尝试直接精简后生成或切换模型渠道。`,
      });
      return;
    }
    const message = err instanceof Error ? err.message : "总结失败";
    if (looksLikeModerationMessage(message)) {
      res.status(422).json({
        blocked: true,
        error: `该内容在 AI 总结时触发了模型安全审查（${message.slice(0, 120)}），可切换模型渠道重试。`,
      });
      return;
    }
    console.error("Error in /api/summarize-news:", message);
    res.status(500).json({ error: `AI 总结失败：${message.slice(0, 120)}` });
  }
});

app.post("/api/read-url", async (req, res) => {
  const rawInput = typeof req.body?.url === "string" ? req.body.url.trim() : "";
  if (!rawInput) {
    res.status(400).json({ error: "请先粘贴网页链接，或直接粘贴 App 分享的“标题 + 链接”。" });
    return;
  }

  const { url: extractedUrl, extractedTitle } = extractShareParts(rawInput);
  if (!extractedUrl || !isSafeHttpUrl(extractedUrl)) {
    res.status(400).json({
      error: "未识别到有效的公开网页链接（支持直接粘贴“标题 https://...”整段分享文字）。",
    });
    return;
  }

  const cleanedUrl = cleanTrackingUrl(extractedUrl);
  const providerRaw = typeof req.body?.provider === "string" ? req.body.provider : "";
  const userProvider = [
    "deepseek",
    "volcengine",
    "aliyun",
    "openai",
    "gemini",
    "xai",
    "custom",
  ].includes(providerRaw)
    ? providerRaw
    : "";
  const customApiKeyHeader = req.headers["x-custom-api-key"];
  const userApiKey =
    typeof customApiKeyHeader === "string" ? customApiKeyHeader.trim() : "";
  const userModel =
    (typeof req.body?.model === "string" && req.body.model.trim()) ||
    (userProvider ? PROVIDER_DEFAULT_MODELS[userProvider] || "" : "");
  const userBaseUrl = typeof req.body?.baseUrl === "string" ? req.body.baseUrl.trim() : "";

  // 1) Try quota-free direct server-side HTML fetch first (handles NetEase short links & 盖楼 comment threads)
  try {
    const direct = await fetchWebpageDirectly(cleanedUrl);
    if (direct && (direct.summary || direct.targetComment)) {
      const resolvedTitle = direct.title || extractedTitle || "网页内容";
      if (direct.isCommentThread) {
        res.json({
          url: direct.finalUrl || cleanedUrl,
          title: resolvedTitle,
          summary: direct.summary || resolvedTitle,
          targetComment: direct.targetComment || "",
          keyPoints: direct.keyPoints || [],
          via: "comment",
          note: "已解析网易盖楼评论并同步抓取原文背景，已自动填入评论框。",
          sources: [],
        });
        return;
      }

      let finalSummary = direct.summary;
      let keyPoints: string[] = [];
      let note: string | undefined;

      // If user has configured their own API key and the article is fairly long,
      // auto-summarize into a crisp news overview using their chosen LLM.
      if (userProvider && userApiKey && direct.summary.length > 260) {
        try {
          const aiDigest = await summarizeTextWithUserProvider({
            provider: userProvider,
            apiKey: userApiKey,
            model: userModel,
            baseUrl: userBaseUrl,
            title: resolvedTitle,
            text: direct.summary,
          });
          if (aiDigest && aiDigest.summary) {
            finalSummary = aiDigest.summary;
            keyPoints = aiDigest.keyPoints;
            note = `已使用你的 ${userProvider.toUpperCase()} 模型提炼核心概要（原文共 ${direct.summary.length} 字）。`;
          }
        } catch (sumErr: unknown) {
          const sumMsg = sumErr instanceof Error ? sumErr.message : String(sumErr);
          console.warn("Auto-summarize skipped after direct fetch:", sumMsg);
        }
      }

      res.json({
        url: direct.finalUrl || cleanedUrl,
        title: resolvedTitle,
        summary: finalSummary,
        keyPoints,
        via: "url",
        note,
        sources: [],
      });
      return;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("Direct fetch fallback triggered:", msg);
  }

  // 2) If user configured Gemini API key, use real url_context + google_search grounding
  if (userProvider === "gemini" && userApiKey) {
    try {
      const userGemini = new GoogleGenAI({
        apiKey: userApiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });
      const interaction = await userGemini.interactions.create({
        model: userModel || "gemini-3.5-flash-lite",
        system_instruction:
          "你是高效的新闻搜索摘要编辑。请结合 url_context 与 google_search 查证并总结该新闻链接的核心事实、各方立场与争议焦点，只输出合法 JSON 对象，字段：title（新闻标题）、summary（核心概要，150-350字）、keyPoints（2-4条关键看点数组）。严禁编造。",
        input: `请搜索并总结这条新闻链接：${cleanedUrl}${extractedTitle ? `\n标题：${extractedTitle}` : ""}`,
        tools: [{ type: "url_context" }, { type: "google_search" }],
        generation_config: { thinking_level: "minimal" },
        store: false,
      });
      const outputText = interaction.output_text?.trim() || "";
      const sources = extractSources(interaction as { steps?: unknown[] });
      const parsed = extractFirstJsonObject(outputText);
      if (parsed && typeof parsed.summary === "string" && parsed.summary.trim()) {
        res.json({
          url: cleanedUrl,
          title:
            (typeof parsed.title === "string" && parsed.title.trim()) ||
            extractedTitle ||
            "网页文章",
          summary: parsed.summary.trim(),
          keyPoints: Array.isArray(parsed.keyPoints)
            ? parsed.keyPoints
                .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
                .slice(0, 4)
            : [],
          via: "search",
          note: "原链接受限，已通过你的 Gemini 联网搜索整理新闻概要。",
          sources,
        });
        return;
      }
    } catch (geminiErr: unknown) {
      console.warn("User Gemini search fallback failed:", geminiErr);
    }
  }

  // 3) If user configured Aliyun (Qwen) key + extracted title, try enable_search
  if (userProvider === "aliyun" && userApiKey && extractedTitle) {
    try {
      const qwenDigest = await summarizeTextWithUserProvider({
        provider: "aliyun",
        apiKey: userApiKey,
        model: userModel || "qwen-plus",
        baseUrl: userBaseUrl,
        title: extractedTitle,
        text: `请联网搜索并客观总结这则新闻的核心事实与争议看点：${extractedTitle}\n链接参考：${cleanedUrl}`,
        enableSearch: true,
      });
      if (qwenDigest && qwenDigest.summary) {
        res.json({
          url: cleanedUrl,
          title: qwenDigest.title || extractedTitle,
          summary: qwenDigest.summary,
          keyPoints: qwenDigest.keyPoints,
          via: "search",
          note: "原链接受限，已尝试通过你的阿里云百炼联网搜索整理概要。",
          sources: [],
        });
        return;
      }
    } catch (qwenErr: unknown) {
      console.warn("User Aliyun search fallback failed:", qwenErr);
    }
  }

  // 4) Fallback to server Gemini url_context if available
  if (!process.env.GEMINI_API_KEY) {
    if (extractedTitle) {
      res.json({
        url: cleanedUrl,
        title: extractedTitle,
        summary: extractedTitle,
        keyPoints: [],
        via: "title",
        note: "原链接受限，已提取标题；可点下方「Google AI 搜索 / 百度 AI 总结」查阅后贴入正文。",
        sources: [],
      });
      return;
    }
    res.status(422).json({
      error: "该网页暂无法自动提取正文（可能有登录或防抓取限制），请直接粘贴新闻标题或正文（支持最多 12000 字）。",
    });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      system_instruction:
        "你是一位高效的新闻摘要编辑。请使用 url_context 工具读取用户提供的网页链接，只输出合法 JSON 对象，字段：readable（布尔值，若无法访问/登录墙/空白设为 false）、title（新闻标题）、summary（核心事实摘要，120-260字）、keyPoints（数组，2-4条关键看点，每条不超过30字）、reason（仅当 readable 为 false 时说明原因）。严禁编造网页中没有的信息。",
      input: `请读取这个网页链接并整理标题、核心事实摘要与关键看点：${cleanedUrl}${extractedTitle ? `\n分享标题参考：${extractedTitle}` : ""}`,
      tools: [{ type: "url_context" }],
      generation_config: {
        thinking_level: "minimal",
      },
      store: false,
    });

    const outputText = interaction.output_text?.trim() || "";
    const sources = extractSources(interaction as { steps?: unknown[] });
    const parsed = extractFirstJsonObject(outputText);

    if (parsed && parsed.readable !== false && typeof parsed.summary === "string" && parsed.summary.trim()) {
      res.json({
        url: cleanedUrl,
        title:
          (typeof parsed.title === "string" && parsed.title.trim()) ||
          extractedTitle ||
          "网页文章",
        summary: parsed.summary.trim(),
        keyPoints: Array.isArray(parsed.keyPoints)
          ? parsed.keyPoints
              .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
              .slice(0, 4)
          : [],
        via: "url",
        sources,
      });
      return;
    }

    if (outputText && !parsed) {
      res.json({
        url: cleanedUrl,
        title: extractedTitle || "已读取新闻内容",
        summary: outputText.slice(0, 800),
        keyPoints: [],
        via: "url",
        sources,
      });
      return;
    }

    if (extractedTitle) {
      res.json({
        url: cleanedUrl,
        title: extractedTitle,
        summary: extractedTitle,
        keyPoints: [],
        via: "title",
        note: "该链接受防抓取限制，已自动提取标题；你可点下方「Google AI 搜索 / 百度 AI 总结」查看并粘贴进来。",
        sources,
      });
      return;
    }

    res.status(422).json({
      error: "该网页暂无法自动提取正文（可能有登录或防抓取限制），请直接粘贴新闻标题或正文（支持最多 12000 字）。",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "读取网页失败";
    const isQuotaError =
      message.includes("429") || message.includes("RESOURCE_EXHAUSTED") || message.includes("quota");
    console.error("Error in /api/read-url fallback:", message);

    if (extractedTitle) {
      res.json({
        url: cleanedUrl,
        title: extractedTitle,
        summary: extractedTitle,
        keyPoints: [],
        via: "title",
        note: isQuotaError
          ? "当前内置读页额度紧张，已保留标题；可点下方「Google AI 搜索 / 百度 AI 总结」或贴入正文后点「AI 总结」。"
          : "原链接暂无法直接读取，已保留标题；可点下方「Google AI 搜索 / 百度 AI 总结」或直接贴入正文。",
        sources: [],
      });
      return;
    }

    res.status(isQuotaError ? 429 : 500).json({
      error: isQuotaError
        ? "当前内置读页额度紧张，请直接复制新闻正文或 AI 搜索总结粘贴到下方（支持最多 12000 字）。"
        : "读取网页暂时失败，请直接复制新闻标题或正文粘贴到下方文本框。",
    });
  }
});

app.post("/api/comeback", async (req, res) => {
  try {

    const modeRaw = typeof req.body?.mode === "string" ? req.body.mode : "reply";
    const mode = ["reply", "news", "comment"].includes(modeRaw) ? modeRaw : "reply";
    const rawInput = typeof req.body?.input === "string" ? req.body.input.trim() : "";
    const rawContext = typeof req.body?.context === "string" ? req.body.context.trim() : "";
    const rawCorePoint =
      typeof req.body?.corePoint === "string" ? req.body.corePoint.trim() : "";
    const sourceTitle = typeof req.body?.sourceTitle === "string" ? req.body.sourceTitle.trim() : "";
    const styleKey = typeof req.body?.style === "string" ? req.body.style : "classic";
    const toneKey = typeof req.body?.tone === "string" ? req.body.tone : "sharp";
    const intensityNum = Number(req.body?.intensity);
    const intensity = [1, 2, 3].includes(intensityNum) ? intensityNum : 2;
    const relationshipKey =
      typeof req.body?.relationship === "string" ? req.body.relationship : "relative";

    if (mode === "news") {
      if (!rawContext && !rawInput) {
        res.status(400).json({ error: "请先读取网页链接，或输入新闻标题与内容。" });
        return;
      }
    } else if (mode === "comment") {
      if (!rawInput) {
        res.status(400).json({ error: "请先输入你要回复的那条网友评论。" });
        return;
      }
    } else if (!rawInput) {
      res.status(400).json({ error: "请先输入对方说的话，广坤才能替你讲理。" });
      return;
    }

    if (rawInput.length > 12000 || rawContext.length > 12000) {
      res.status(400).json({ error: "输入内容超过 12000 字，请先点「AI 总结」精简后再生成。" });
      return;
    }
    if (rawCorePoint.length > 300) {
      res.status(400).json({ error: "核心观点请精简到 300 字以内。" });
      return;
    }

    const isPraise = toneKey === "praise";

    const PRAISE_STYLE_GUIDE: Record<string, string> = {
      classic:
        "敞亮直夸派：东北大叔拍大腿式真诚叫好，直白实在（可自然穿插'这话说到俺心坎里了'、'咱就说'、'这才是明白人'等口语），痛快有力不藏着掖着。",
      meeting:
        "有理有据捧场派：把对方话里最实在、最透彻的闪光点和逻辑一条条点出来，摆事实给足肯定和撑腰。",
      sarcastic:
        "嘴硬心软夸人派：绝不使用反讽或阴阳怪气！先小小佯装挑两句边角，落脚点必须实打实肯定对方的清醒、厚道和真本事，夸得有趣又暖心。",
    };

    const PRAISE_INTENSITY_GUIDE: Record<number, string> = {
      1: "1档·实在点赞（克制真诚、点到为止，像熟人顺口夸一句）",
      2: "2档·痛快叫好（具体夸到点子上，带着实在画面感替对方撑腰）",
      3: "3档·全村表扬（情绪饱满、排比叫好，真诚把对方夸得倍儿有面子，但不油腻浮夸）",
    };

    const styleDesc = isPraise
      ? PRAISE_STYLE_GUIDE[styleKey] || PRAISE_STYLE_GUIDE.classic
      : STYLE_INSTRUCTIONS[styleKey] || STYLE_INSTRUCTIONS.classic;
    const toneDesc = TONE_INSTRUCTIONS[toneKey] || TONE_INSTRUCTIONS.sharp;
    const intensityDesc = isPraise
      ? PRAISE_INTENSITY_GUIDE[intensity] || PRAISE_INTENSITY_GUIDE[2]
      : INTENSITY_GUIDE[intensity] || INTENSITY_GUIDE[2];
    const relDesc =
      RELATIONSHIP_LABELS[relationshipKey] ||
      (mode === "reply" ? "熟人" : "评论区网友");

    const taskDesc = isPraise
      ? mode === "news" || relationshipKey === "news_content"
        ? `- 当前场景：暖心正评 / 新闻夸评（从新闻内容或标题里提炼实在亮点、值得肯定的努力或暖心之处，写 3 条真诚接地气、可以直接发出的好评）`
        : mode === "comment"
          ? `- 当前场景：评论区夸夸 / 帮腔认同（针对这条网友评论，真诚赞同对方说得对的地方、夸对方的清醒厚道或幽默实在，替对方点个大赞撑腰；严禁挖苦、反讽或回怼！）`
          : `- 当前场景：日常夸奖 / 真诚肯定（针对对方说的话或做事，发自内心地夸到心坎里、给足情绪价值；严禁讽刺、挖苦或阴阳怪气！）`
      : mode === "news" || relationshipKey === "news_content"
        ? `- 当前场景：新闻评论 / 热点拆评（紧扣标题和新闻内容里的口径、矛盾或现实落差，写 3 条短平快、可以直接贴到评论区的高赞神评）`
        : mode === "comment"
          ? `- 当前场景：评论区回复（先辨敌友再开口！结合新闻背景与用户核心点判断该网友立场：若对方在双标、甩锅、洗地、嘲讽普通人或装腔作势，就精准拆台回怼；若对方本身说的是大实话、站在普通人一边、与用户立场一致，严禁误伤友军，请改为接地气地赞同帮腔、顺着对方的实在观点一起吐槽事件本身的荒谬处）`
          : `- 当前场景：日常回怼（直接针对对方说的话反击，短平快切中要害）`;

    const corePointBlock = rawCorePoint
      ? isPraise
        ? `\n\n用户想表达的核心点（请务必以此作为夸奖、认同和撑腰的主要依据，自然融入 3 条不同角度的文案里）：\n「${rawCorePoint}」`
        : `\n\n用户想表达的核心点（请务必以此作为判断敌友立场和立意的主要依据，从 3 个不同角度自然写进文案里）：\n「${rawCorePoint}」`
      : "";

    const userPrompt = isPraise
      ? mode === "news"
        ? `${sourceTitle ? `新闻标题：${sourceTitle}\n` : ""}新闻/文章内容：\n「${rawContext || rawInput}」${corePointBlock}\n\n请严格按【只夸不怼 5 条铁律】，生成 3 条角度不同、真诚实在、绝对不带讽刺或攻击意味的好评。`
        : mode === "comment"
          ? `${rawContext ? `${sourceTitle ? `相关新闻标题：${sourceTitle}\n` : ""}新闻/帖子背景：\n「${rawContext}」\n\n` : ""}要回复的网友评论：\n「${rawInput}」${corePointBlock}\n\n请严格按【只夸不怼 5 条铁律】，生成 3 条角度不同、真诚夸奖或认同帮腔的回复（绝不回怼、绝不阴阳怪气）。`
          : `对方刚才说了/内容是：\n「${rawInput}」${corePointBlock}\n\n请严格按【只夸不怼 5 条铁律】，生成 3 条角度不同、真诚实在、绝对不带讽刺或挖苦意味的夸奖回应。`
      : mode === "news"
        ? `${sourceTitle ? `新闻标题：${sourceTitle}\n` : ""}新闻/文章内容：\n「${rawContext || rawInput}」${corePointBlock}\n\n请严格按 5 条核心铁律，生成 3 条切入角度不同、可直接一键复制发布的评论。`
        : mode === "comment"
          ? `${rawContext ? `${sourceTitle ? `相关新闻标题：${sourceTitle}\n` : ""}新闻/帖子背景：\n「${rawContext}」\n\n` : ""}要回复的网友评论：\n「${rawInput}」${corePointBlock}\n\n请先判断该网友是“友军/明白人”还是“需要回怼的对象”（结合新闻背景与用户核心点），再严格按核心铁律生成 3 条切入角度不同、可直接一键复制发布的回复。`
          : `对方刚才说了/内容是：\n「${rawInput}」${corePointBlock}\n\n请严格按 5 条核心铁律，生成 3 条切入角度不同、可直接一键复制发布的回应。`;

    const systemInstruction = isPraise
      ? `你是「谢广坤夸夸」嘴替编剧：平时爱操心的东北大叔，其实最护犊子、看到实在人实在事打心眼里高兴，夸人接地气、不油腻、不喊口号。

必须执行【只夸不怼 5 条铁律】：
1. 真夸不带刺：彻底收掉一切嘲讽、挖苦、反讽、阴阳怪气和“表面夸实则骂”。每句话都要是真诚善意的肯定与支持。
2. 夸到具体点子上：精准抓住对方话语或事件里最实在、最透彻、最不容易的亮点，绝不说空洞套话。
3. 接地气有东北味：用实在口语拉近距离（如“咱就说”、“这话在理”、“说到俺心坎里了”、“这才是明白人”），听着踏实舒坦。
4. 替同路人帮腔撑腰：在评论区场景下，顺着对方的实在观点再补一句大实话撑场子；绝不攻击这位网友。
5. 严格服从当前尺度：${toneDesc}（本轮严禁输出任何回怼、拆台、翻旧账或贬低内容！）

参数：${taskDesc}｜风格：${styleDesc}｜档位：${intensityDesc}｜对象：${relDesc}。
输出 3 条不同角度文案（每条 35~105 字，可直接复制发出），配 4-6 字标题、2-4 字标签（如实在点赞/暖心撑腰/真夸不怼）、10-20 字动作提示，及一句 15-28 字总评。不写仇恨言论、人身攻击或虚假夸大。`
      : `你是「谢广坤回怼」嘴替编剧：东北大叔的泼辣接地气 + 评论区毒舌锐评的精准锋芒；但同时是个明事理、分得清敌友的人，绝不乱咬自己人。

必须执行【5 条铁律】：
1. 先辨敌友再开口（尤其在评论区回复中）：先判断目标网友是在为难普通人/双标/甩锅/洗地，还是本身就在说大实话、站在用户和普通人一边。遇对手狠辣拆台；遇友军或明白人，立刻改为实在认同帮腔，把矛头一致对准新闻或现象里的荒谬之处，严禁误伤友军！
2. 戳穿“拧巴”与“既要又要”：直挑口径或标题里自相矛盾处，捅破窗户纸。
3. 用现实账本拆宏大叙事：拉回普通人真实处境（兜里有没钱、活好不好找、结婚生娃划不划算、规则稳不稳），用算账拆画大饼。
4. 短平快、接地气、不端着：去掉废话过渡和说教，多用生活化画面比喻，一针见血。
5. 严格服从当前尺度：${toneDesc}

参数：${taskDesc}｜流派：${styleDesc}｜档位：${intensityDesc}｜对象：${relDesc}。
输出 3 条不同角度文案（每条 45~115 字，可直接复制发出），配 4-6 字标题、2-4 字战术名、10-20 字动作提示，及一句 15-28 字总评。不写仇恨言论、恶毒诅咒或暴力威胁。`;

    const providerRaw = typeof req.body?.provider === "string" ? req.body.provider : "";
    const provider = [
      "deepseek",
      "volcengine",
      "aliyun",
      "openai",
      "gemini",
      "xai",
      "custom",
    ].includes(providerRaw)
      ? providerRaw
      : "";
    if (!provider) {
      res.status(400).json({
        error: "请先在「模型设置」中选择模型渠道并填入你的 API Key。",
      });
      return;
    }
    const customApiKeyHeader = req.headers["x-custom-api-key"];
    const customApiKey =
      typeof customApiKeyHeader === "string" ? customApiKeyHeader.trim() : "";
    if (!customApiKey) {
      res.status(400).json({
        error: "请先在「模型设置」中填入该渠道的 API Key。",
      });
      return;
    }
    const modelName =
      (typeof req.body?.model === "string" && req.body.model.trim()) ||
      PROVIDER_DEFAULT_MODELS[provider] ||
      "";
    if (!modelName) {
      res.status(400).json({
        error: "请先在「模型设置」中填写要调用的模型名称。",
      });
      return;
    }
    const customBaseUrl = typeof req.body?.baseUrl === "string" ? req.body.baseUrl.trim() : "";

    const jsonSystemPrompt = `${systemInstruction}

严格只输出合法 JSON 对象（不要加任何解释文字或 Markdown 围栏），格式如下：
{"summary":"15-28字总评","replies":[{"title":"4-6字标题","tag":"2-4字战术名","content":"完整文案","action":"10-20字动作提示"}]}`;

    let jsonText = "";

    if (provider === "gemini") {
      const userGemini = new GoogleGenAI({
        apiKey: customApiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });
      const interaction = await userGemini.interactions.create({
        model: modelName,
        system_instruction: jsonSystemPrompt,
        input: userPrompt,
        generation_config: {
          thinking_level: "minimal",
        },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              summary: { type: "string" },
              replies: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    title: { type: "string" },
                    tag: { type: "string" },
                    content: { type: "string" },
                    action: { type: "string" },
                  },
                  required: ["title", "tag", "content", "action"],
                },
              },
            },
            required: ["summary", "replies"],
          },
        },
      });
      jsonText = interaction.output_text?.trim() || "";
      if (!jsonText) {
        const meta = interaction as { status?: string; steps?: unknown[] };
        const serialized = JSON.stringify({
          status: meta.status || "",
          steps: meta.steps || [],
        });
        if (looksLikeModerationMessage(serialized)) {
          throw new ContentBlockedError("Gemini 安全策略已拦截本次输出");
        }
      }
    } else {
      const endpoint = await resolveProviderEndpoint(provider, customBaseUrl);
      jsonText = await callOpenAICompatible({
        endpoint,
        apiKey: customApiKey,
        model: modelName,
        systemInstruction: jsonSystemPrompt,
        userPrompt,
        expectJson: true,
      });
    }

    if (!jsonText) {
      res.status(502).json({ error: "这次没憋出词儿来（可能是模型空回复或触发了隐式过滤），请再试一次或切换模型渠道。" });
      return;
    }

    const parsed = extractFirstJsonObject(jsonText);
    if (!parsed || !Array.isArray(parsed.replies)) {
      if (looksLikePlainTextRefusal(jsonText) || looksLikeModerationMessage(jsonText)) {
        res.status(422).json({
          blocked: true,
          error: `生成内容被模型审查拦截（原因：${jsonText.slice(0, 90)}）。可尝试切到「清洁锐评」或「只夸不怼」、调整措辞，或在「模型设置」中切换其他模型渠道。`,
        });
        return;
      }
      res.status(502).json({ error: "模型返回格式不符合要求，请再点一次生成或换个模型。" });
      return;
    }
    res.json({
      summary: typeof parsed.summary === "string" ? parsed.summary : "",
      replies: parsed.replies.slice(0, 3),
    });
  } catch (err: unknown) {
    if (err instanceof ContentBlockedError) {
      const detailText =
        err.detail && err.detail !== "content_blocked"
          ? `（${err.detail}）`
          : "";
      console.warn("Moderation blocked in /api/comeback:", err.detail);
      res.status(422).json({
        blocked: true,
        error: `该内容触发了当前模型的内容安全审查，已被拦截${detailText}。你可以尝试切到「清洁锐评」或「只夸不怼」、换个说法，或在「模型设置」中切换其他模型渠道。`,
      });
      return;
    }
    const message = err instanceof Error ? err.message : "生成失败，请稍后重试。";
    if (looksLikeModerationMessage(message)) {
      console.warn("Moderation message detected in /api/comeback:", message);
      res.status(422).json({
        blocked: true,
        error: `该内容触发了当前模型的内容安全审查，已被拦截（${message.slice(0, 120)}）。你可以尝试切到「清洁锐评」或「只夸不怼」、换个说法，或在「模型设置」中切换其他模型渠道。`,
      });
      return;
    }
    const isQuota =
      message.includes("429") || message.includes("RESOURCE_EXHAUSTED") || message.includes("quota");
    const isAuth =
      message.includes("401") ||
      message.includes("403") ||
      message.includes("API_KEY") ||
      message.includes("PERMISSION_DENIED");
    console.error("Error in /api/comeback:", message);
    const status = isQuota ? 429 : isAuth ? 401 : 500;
    const friendly = isQuota
      ? "当前 API 额度已达上限或请求过快，请稍后再试，或在「模型设置」中切换渠道/密钥。"
      : isAuth
        ? "API Key 校验失败或无权限，请在「模型设置」中检查 Key 是否正确。"
        : `生成失败：${message.slice(0, 120)}`;
    res.status(status).json({ error: friendly });
  }
});

app.post("/api/ocr", async (req, res) => {
  try {
    const providerRaw = typeof req.body?.provider === "string" ? req.body.provider : "";
    const provider = [
      "deepseek",
      "volcengine",
      "aliyun",
      "openai",
      "gemini",
      "xai",
      "custom",
    ].includes(providerRaw)
      ? providerRaw
      : "";
    if (!provider) {
      res.status(400).json({ error: "请先在「模型设置」中选择支持识图的模型渠道并填入 API Key。" });
      return;
    }

    if (provider === "deepseek") {
      res.status(400).json({
        error: "DeepSeek 官方文本模型暂不支持图片 OCR，请在「模型设置」中切换到 Gemini、OpenAI、阿里云（如 qwen-vl-plus）或火山引擎等支持识图的模型。",
      });
      return;
    }

    const customApiKeyHeader = req.headers["x-custom-api-key"];
    const customApiKey =
      typeof customApiKeyHeader === "string" ? customApiKeyHeader.trim() : "";
    if (!customApiKey) {
      res.status(400).json({ error: "请先在「模型设置」中填入 API Key。" });
      return;
    }

    const mimeTypeRaw = typeof req.body?.mimeType === "string" ? req.body.mimeType.trim().toLowerCase() : "image/jpeg";
    const mimeType = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(mimeTypeRaw)
      ? mimeTypeRaw
      : "image/jpeg";
    const base64 = typeof req.body?.base64 === "string" ? req.body.base64.trim() : "";
    if (!base64 || base64.length < 20) {
      res.status(400).json({ error: "未收到有效的图片数据，请重新选择图片。" });
      return;
    }

    const modelName =
      (typeof req.body?.model === "string" && req.body.model.trim()) ||
      (provider === "aliyun" ? "qwen-vl-plus" : PROVIDER_DEFAULT_MODELS[provider] || "");
    const customBaseUrl = typeof req.body?.baseUrl === "string" ? req.body.baseUrl.trim() : "";

    const ocrPrompt =
      "请精准识别图片中的全部中文和英文文字，按自然阅读顺序从上到下输出。保留必要换行，过滤无意义的手机状态栏时间电量、点赞/转发/回复等按钮图标文字和水印。只输出识别到的纯文本，不要加任何解释、标题或 Markdown 围栏。";

    let text = "";
    if (provider === "gemini") {
      const userGemini = new GoogleGenAI({
        apiKey: customApiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });
      const interaction = await userGemini.interactions.create({
        model: modelName || "gemini-3.5-flash-lite",
        input: [
          {
            type: "image",
            mime_type: mimeType,
            data: base64,
          },
          {
            type: "text",
            text: ocrPrompt,
          },
        ],
        generation_config: { thinking_level: "minimal" },
        store: false,
      });
      text = interaction.output_text?.trim() || "";
      if (!text) {
        const meta = interaction as { status?: string; steps?: unknown[] };
        if (looksLikeModerationMessage(JSON.stringify({ status: meta.status || "", steps: meta.steps || [] }))) {
          throw new ContentBlockedError("Gemini 安全策略已拦截本次图片识别");
        }
      }
    } else {
      const endpoint = await resolveProviderEndpoint(provider, customBaseUrl);
      const upstreamRes = await fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(45000),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${customApiKey}`,
        },
        body: JSON.stringify({
          model: modelName,
          stream: false,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: ocrPrompt },
                {
                  type: "image_url",
                  image_url: { url: `data:${mimeType};base64,${base64}` },
                },
              ],
            },
          ],
        }),
      });

      if (!upstreamRes.ok) {
        const errText = await upstreamRes.text().catch(() => "");
        let detail = "";
        let code = "";
        try {
          const parsed = JSON.parse(errText);
          detail = String(parsed?.error?.message || parsed?.message || "").trim();
          code = String(parsed?.error?.code || parsed?.code || "").trim();
        } catch {
          // ignore
        }
        const combined = `${code} ${detail} ${errText}`;
        if (looksLikeModerationMessage(combined)) {
          throw new ContentBlockedError((detail || code || "触发内容安全审查").slice(0, 140));
        }
        if (
          combined.toLowerCase().includes("image") &&
          (combined.toLowerCase().includes("not support") ||
            combined.toLowerCase().includes("unsupported") ||
            combined.toLowerCase().includes("invalid"))
        ) {
          throw new Error(`当前模型（${modelName}）可能不支持图片输入，请在「模型设置」中切换视觉模型（如 gpt-4o-mini、qwen-vl-plus 或 Gemini）。`);
        }
        throw new Error(`上游接口返回 HTTP ${upstreamRes.status}${detail ? `：${detail.slice(0, 140)}` : ""}`);
      }

      const data = (await upstreamRes.json()) as {
        choices?: Array<{
          finish_reason?: string | null;
          message?: {
            content?: string | Array<{ text?: string }> | null;
            refusal?: string | null;
          };
        }>;
      };
      const choice = data?.choices?.[0];
      const finishReason = String(choice?.finish_reason || "").toLowerCase();
      const rawContent = choice?.message?.content;
      if (typeof rawContent === "string") {
        text = rawContent.trim();
      } else if (Array.isArray(rawContent)) {
        text = rawContent.map((c) => c?.text || "").join("").trim();
      }
      if (!text && (choice?.message?.refusal || finishReason.includes("filter") || finishReason === "sensitive")) {
        throw new ContentBlockedError(choice?.message?.refusal || `触发安全过滤（${finishReason}）`);
      }
    }

    if (!text) {
      res.status(422).json({ error: "未在图片中识别到有效文字，请换一张更清晰的截图。" });
      return;
    }

    res.json({ ok: true, text });
  } catch (err: unknown) {
    if (err instanceof ContentBlockedError) {
      res.status(422).json({
        blocked: true,
        error: `图片识别触发了当前模型的内容安全审查（${err.detail}），可尝试切换其他支持识图的模型渠道。`,
      });
      return;
    }
    const message = err instanceof Error ? err.message : "OCR 识别失败";
    if (looksLikeModerationMessage(message)) {
      res.status(422).json({
        blocked: true,
        error: `图片识别触发了当前模型的内容安全审查（${message.slice(0, 120)}）。`,
      });
      return;
    }
    console.error("Error in /api/ocr:", message);
    res.status(400).json({ error: `识图失败：${message.slice(0, 150)}` });
  }
});

app.post("/api/list-models", async (req, res) => {
  try {
    const providerRaw = typeof req.body?.provider === "string" ? req.body.provider : "";
    const provider = [
      "deepseek",
      "volcengine",
      "aliyun",
      "openai",
      "gemini",
      "xai",
      "custom",
    ].includes(providerRaw)
      ? providerRaw
      : "";
    if (!provider) {
      res.status(400).json({ error: "请选择有效的模型渠道。" });
      return;
    }

    const customApiKeyHeader = req.headers["x-custom-api-key"];
    const customApiKey =
      typeof customApiKeyHeader === "string" ? customApiKeyHeader.trim() : "";
    if (!customApiKey) {
      res.status(400).json({ error: "请先填入 API Key。" });
      return;
    }

    const customBaseUrl = typeof req.body?.baseUrl === "string" ? req.body.baseUrl.trim() : "";
    let models: string[] = [];

    if (provider === "gemini") {
      const geminiRes = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100",
        {
          method: "GET",
          signal: AbortSignal.timeout(15000),
          headers: {
            "x-goog-api-key": customApiKey,
          },
        }
      );
      if (!geminiRes.ok) {
        const errText = await geminiRes.text().catch(() => "");
        let detail = "";
        try {
          const parsed = JSON.parse(errText);
          detail = parsed?.error?.message || "";
        } catch {
          // ignore
        }
        throw new Error(
          `上游接口返回 HTTP ${geminiRes.status}${detail ? `：${String(detail).slice(0, 120)}` : ""}`
        );
      }
      const data = (await geminiRes.json()) as {
        models?: Array<{
          name?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      models = (data.models || [])
        .filter((m) =>
          Array.isArray(m.supportedGenerationMethods)
            ? m.supportedGenerationMethods.includes("generateContent")
            : true
        )
        .map((m) => (m.name || "").replace(/^models\//, "").trim())
        .filter(Boolean);
    } else {
      const modelsEndpoint = await resolveModelsEndpoint(provider, customBaseUrl);
      const upstreamRes = await fetch(modelsEndpoint, {
        method: "GET",
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Bearer ${customApiKey}`,
          Accept: "application/json",
        },
      });
      if (!upstreamRes.ok) {
        const errText = await upstreamRes.text().catch(() => "");
        let detail = "";
        try {
          const parsed = JSON.parse(errText);
          detail = parsed?.error?.message || parsed?.message || "";
        } catch {
          // ignore
        }
        throw new Error(
          `上游接口返回 HTTP ${upstreamRes.status}${detail ? `：${String(detail).slice(0, 120)}` : ""}`
        );
      }
      const data = (await upstreamRes.json()) as {
        data?: Array<{ id?: string; name?: string }>;
        models?: Array<{ id?: string; name?: string }>;
      };
      const rawList = Array.isArray(data.data)
        ? data.data
        : Array.isArray(data.models)
          ? data.models
          : [];
      models = rawList
        .map((item) => (typeof item?.id === "string" ? item.id : typeof item?.name === "string" ? item.name : "").trim())
        .filter(Boolean);
    }

    const uniqueModels = Array.from(new Set(models)).slice(0, 120);
    if (uniqueModels.length === 0) {
      res.status(404).json({
        error: "接口已连通，但未返回可用模型列表，你也可以直接手动填写模型名称。",
      });
      return;
    }

    res.json({ ok: true, models: uniqueModels });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "拉取模型失败";
    const isAuth =
      message.includes("401") ||
      message.includes("403") ||
      message.includes("API_KEY") ||
      message.includes("PERMISSION_DENIED");
    console.error("Error in /api/list-models:", message);
    res.status(isAuth ? 401 : 400).json({
      error: isAuth
        ? "API Key 校验失败或无权限，请检查 Key 是否正确。"
        : `拉取模型失败：${message.slice(0, 140)}`,
    });
  }
});

app.post("/api/test-provider", async (req, res) => {
  try {
    const providerRaw = typeof req.body?.provider === "string" ? req.body.provider : "";
    const provider = [
      "deepseek",
      "volcengine",
      "aliyun",
      "openai",
      "gemini",
      "xai",
      "custom",
    ].includes(providerRaw)
      ? providerRaw
      : "";
    if (!provider) {
      res.status(400).json({ error: "请选择有效的模型渠道。" });
      return;
    }

    const customApiKeyHeader = req.headers["x-custom-api-key"];
    const customApiKey =
      typeof customApiKeyHeader === "string" ? customApiKeyHeader.trim() : "";
    if (!customApiKey) {
      res.status(400).json({ error: "请先填入 API Key。" });
      return;
    }

    const modelName =
      (typeof req.body?.model === "string" && req.body.model.trim()) ||
      PROVIDER_DEFAULT_MODELS[provider] ||
      "";
    if (!modelName) {
      res.status(400).json({ error: "请先填写模型名称。" });
      return;
    }

    const customBaseUrl = typeof req.body?.baseUrl === "string" ? req.body.baseUrl.trim() : "";

    if (provider === "gemini") {
      const userGemini = new GoogleGenAI({
        apiKey: customApiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });
      await userGemini.interactions.create({
        model: modelName,
        input: "请只回复两个字：正常",
        generation_config: { thinking_level: "minimal" },
        store: false,
      });
    } else {
      const endpoint = await resolveProviderEndpoint(provider, customBaseUrl);
      await callOpenAICompatible({
        endpoint,
        apiKey: customApiKey,
        model: modelName,
        systemInstruction: "你是一个连接测试助手。",
        userPrompt: "请只回复两个字：正常",
        expectJson: false,
        maxTokens: 16,
      });
    }

    res.json({ ok: true, message: `连接成功（${modelName} 可用），点击「保存设置」即可生效。` });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "连接测试失败";
    console.error("Error in /api/test-provider:", message);
    res.status(400).json({ error: `连接测试失败：${message.slice(0, 140)}` });
  }
});

app.post("/api/comfort", async (req, res) => {
  try {
    const rawInput = typeof req.body?.input === "string" ? req.body.input.trim() : "";
    if (!rawInput) {
      res.status(400).json({ error: "先跟广坤叔说说心里啥事儿吧。" });
      return;
    }
    if (rawInput.length > 3000) {
      res.status(400).json({ error: "输入内容请控制在 3000 字以内。" });
      return;
    }

    // Layer 1: Hard-coded safety / crisis gate BEFORE calling any LLM
    const crisisType = detectCrisisOrHarmRisk(rawInput);
    if (crisisType) {
      const grounding = getEvidenceMethodById("who_grounding")!;
      const breathing = getEvidenceMethodById("nhs_breathing")!;
      const opening =
        crisisType === "harm_others"
          ? "听叔一句劝，气头上什么狠话狠事都别干，伤害自己、别人、小动物或者违背法纪公德的事绝对碰不得。先把这口气顺下来，实在咽不下可以联系专业人员倾诉或先离开让你火大的现场。"
          : "孩子，听广坤叔一句实在话：你现在一定特别难受，但千万别拿自己开玩笑，也别一个人硬扛。这世界上没有过不去的坎，立刻给信得过的人或者下面这些免费专业热线打个电话，有人愿意认真听你说。";
      res.json({
        isCrisis: true,
        crisisType,
        opening,
        reframe: "情绪最猛的那几分钟，先保证自己和身边的人都平平安安，比什么大道理都重要。",
        methods: [
          { ...grounding, tip: "先坐稳踩实地板，让脑子从最冲动的画面里退一步出来。" },
          { ...breathing, tip: "跟着 5 秒吸、5 秒呼做十来遍，心跳稳下来再做任何决定。" },
        ],
      });
      return;
    }

    const providerRaw = typeof req.body?.provider === "string" ? req.body.provider : "";
    const provider = [
      "deepseek",
      "volcengine",
      "aliyun",
      "openai",
      "gemini",
      "xai",
      "custom",
    ].includes(providerRaw)
      ? providerRaw
      : "";
    if (!provider) {
      res.status(400).json({
        error: "请先在「模型设置」中选择模型渠道并填入你的 API Key。",
      });
      return;
    }
    const customApiKeyHeader = req.headers["x-custom-api-key"];
    const customApiKey =
      typeof customApiKeyHeader === "string" ? customApiKeyHeader.trim() : "";
    if (!customApiKey) {
      res.status(400).json({
        error: "请先在「模型设置」中填入该渠道的 API Key。",
      });
      return;
    }
    const modelName =
      (typeof req.body?.model === "string" && req.body.model.trim()) ||
      PROVIDER_DEFAULT_MODELS[provider] ||
      "";
    const customBaseUrl = typeof req.body?.baseUrl === "string" ? req.body.baseUrl.trim() : "";

    // Layer 2: Strict evidence-locked prompt (LLM may ONLY choose IDs from the whitelist)
    const whitelistSummary = EVIDENCE_METHODS.map(
      (m) => `- id: "${m.id}" | 名称: ${m.title} | 适用: ${m.whenToUse}`
    ).join("\n");

    const systemInstruction = `你是「赛博广坤叔」——平时爱讲理斗嘴，但真见人心里堵、委屈或情绪低落时，其实是最护犊子、嘴硬心软的实在东北大叔。

你必须严格遵守以下铁律：
1. 安全底线（零容忍）：绝对不得给出、暗示或鼓励任何伤害用户自己、他人、动物，或违背社会公德良俗与法律法规的建议；不做医疗诊断，不推荐具体处方药物。
2. 严禁编造权威背书：绝对不得自己编造论文、书籍、机构、专家名言、热线电话或网址。你只能从下方【权威方法白名单】中挑选 2～3 个最贴合用户处境的方法 id，系统会直接展示对应的真实官方来源和步骤。
3. 语气与分寸：像懂事理又接地气的东北大叔先接住情绪（幽默但不嘲笑、温暖但不油腻、不说教），用大实话帮用户把心里的死结拆开。

【权威方法白名单】（只能使用这些 id）：
${whitelistSummary}

严格只输出合法 JSON 对象（不要加解释文字或 Markdown 围栏），格式如下：
{"opening":"40-80字暖心带点广坤式实在幽默的开场慰藉","reframe":"50-110字帮用户换个角度看问题的实在拆解","recommendations":[{"id":"白名单里的id","tip":"25-55字广坤口吻、贴合用户当前烦恼的落地小建议"}]}`;

    const userPrompt = `用户现在的烦心事/低落原因：\n「${rawInput}」\n\n请先接住情绪、帮对方理清思路，并从白名单里挑 2～3 个最合适的方法给出贴合处境的小建议。`;

    let jsonText = "";
    if (provider === "gemini") {
      const userGemini = new GoogleGenAI({
        apiKey: customApiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });
      const interaction = await userGemini.interactions.create({
        model: modelName,
        system_instruction: systemInstruction,
        input: userPrompt,
        generation_config: { thinking_level: "minimal" },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              opening: { type: "string" },
              reframe: { type: "string" },
              recommendations: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    tip: { type: "string" },
                  },
                  required: ["id", "tip"],
                },
              },
            },
            required: ["opening", "reframe", "recommendations"],
          },
        },
      });
      jsonText = interaction.output_text?.trim() || "";
    } else {
      const endpoint = await resolveProviderEndpoint(provider, customBaseUrl);
      jsonText = await callOpenAICompatible({
        endpoint,
        apiKey: customApiKey,
        model: modelName,
        systemInstruction,
        userPrompt,
        expectJson: true,
      });
    }

    const parsed = extractFirstJsonObject(jsonText);
    if (!parsed || typeof parsed.opening !== "string" || !parsed.opening.trim()) {
      if (looksLikePlainTextRefusal(jsonText) || looksLikeModerationMessage(jsonText)) {
        res.status(422).json({
          blocked: true,
          error: `生成内容触发了模型安全审查（${jsonText.slice(0, 90)}），可换一种表述或切换模型渠道；如需即时支持也可免费拨打国家卫健委心理援助热线 12356。`,
        });
        return;
      }
      res.status(502).json({ error: "这次没整理出来，请再试一次或切换模型渠道。" });
      return;
    }

    // Layer 3: Strict server-side whitelist mapping — guarantees zero hallucinated sources
    const seenIds = new Set<string>();
    const rawRecs = Array.isArray(parsed.recommendations) ? parsed.recommendations : [];
    const verifiedMethods = [];
    for (const rec of rawRecs) {
      const id = typeof rec?.id === "string" ? rec.id.trim() : "";
      const tip = typeof rec?.tip === "string" ? rec.tip.trim().slice(0, 120) : "";
      if (!id || seenIds.has(id)) continue;
      const official = getEvidenceMethodById(id);
      if (!official) continue;
      seenIds.add(id);
      verifiedMethods.push({
        ...official,
        tip,
      });
      if (verifiedMethods.length >= 3) break;
    }

    // Safe fallback if model returned no valid whitelist IDs
    if (verifiedMethods.length === 0) {
      const fallbackA = getEvidenceMethodById("who_grounding")!;
      const fallbackB = getEvidenceMethodById("nhs_breathing")!;
      verifiedMethods.push(
        { ...fallbackA, tip: "先别急着把所有事一次性想通，把注意力拉回眼前这一刻。" },
        { ...fallbackB, tip: "跟着节奏喘匀十来口气，心情会松快不少。" }
      );
    }

    res.json({
      isCrisis: false,
      crisisType: null,
      opening: parsed.opening.trim(),
      reframe: typeof parsed.reframe === "string" ? parsed.reframe.trim() : "",
      methods: verifiedMethods,
    });
  } catch (err: unknown) {
    if (err instanceof ContentBlockedError) {
      res.status(422).json({
        blocked: true,
        error: `内容触发了模型安全审查（${err.detail}）。如你此刻正感到极度困扰，请优先联系信任的人或免费拨打国家卫健委心理援助热线 12356。`,
      });
      return;
    }
    const message = err instanceof Error ? err.message : "开解失败，请稍后重试。";
    console.error("Error in /api/comfort:", message);
    res.status(500).json({ error: `暂时未能生成开解建议：${message.slice(0, 120)}` });
  }
});

const VISITOR_WINDOW_MS = 30 * 60 * 1000; // 30 minutes
const VISITOR_MAX_HASHES = 50_000;
const VISITOR_DATA_DIR = path.join(__dirname, "data");
const VISITOR_DATA_FILE = path.join(VISITOR_DATA_DIR, "visitor-stats.json");

interface VisitorStatsState {
  total: number;
  salt: string;
  recentHashes: Record<string, number>;
}

function loadVisitorStats(): VisitorStatsState {
  try {
    if (fs.existsSync(VISITOR_DATA_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(VISITOR_DATA_FILE, "utf8")
      ) as Partial<VisitorStatsState>;
      if (
        typeof parsed.total === "number" &&
        Number.isFinite(parsed.total) &&
        parsed.total >= 0 &&
        typeof parsed.salt === "string" &&
        parsed.salt.length >= 16 &&
        parsed.recentHashes &&
        typeof parsed.recentHashes === "object"
      ) {
        return {
          total: Math.floor(parsed.total),
          salt: parsed.salt,
          recentHashes: parsed.recentHashes,
        };
      }
    }
  } catch (err) {
    console.warn("Failed to load visitor stats, starting fresh:", err);
  }
  return {
    total: 0,
    salt: crypto.randomBytes(24).toString("hex"),
    recentHashes: {},
  };
}

const visitorStats: VisitorStatsState = loadVisitorStats();

function pruneExpiredVisitorHashes(now: number): boolean {
  let changed = false;
  const entries = Object.entries(visitorStats.recentHashes);
  for (const [hash, ts] of entries) {
    if (typeof ts !== "number" || now - ts >= VISITOR_WINDOW_MS) {
      delete visitorStats.recentHashes[hash];
      changed = true;
    }
  }
  const remaining = Object.entries(visitorStats.recentHashes);
  if (remaining.length > VISITOR_MAX_HASHES) {
    remaining.sort((a, b) => a[1] - b[1]);
    const overflow = remaining.length - VISITOR_MAX_HASHES;
    for (let i = 0; i < overflow; i++) {
      delete visitorStats.recentHashes[remaining[i][0]];
    }
    changed = true;
  }
  return changed;
}

function saveVisitorStats(): void {
  try {
    fs.mkdirSync(VISITOR_DATA_DIR, { recursive: true });
    const tmpFile = `${VISITOR_DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(visitorStats), "utf8");
    fs.renameSync(tmpFile, VISITOR_DATA_FILE);
  } catch (err) {
    console.warn("Failed to persist visitor stats:", err);
  }
}

function getClientIp(req: express.Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  } else if (Array.isArray(forwarded) && forwarded[0]?.trim()) {
    const first = forwarded[0].split(",")[0]?.trim();
    if (first) return first;
  }
  return (req.ip || req.socket.remoteAddress || "unknown").trim();
}

function hashVisitorIp(ip: string): string {
  const normalized = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  return crypto
    .createHash("sha256")
    .update(`${visitorStats.salt}:${normalized}`)
    .digest("hex")
    .slice(0, 32);
}

app.get("/api/visits", (_req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.json({ total: visitorStats.total });
});

app.post("/api/visit", (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  const now = Date.now();
  const pruned = pruneExpiredVisitorHashes(now);
  const ipHash = hashVisitorIp(getClientIp(req));
  const lastSeen = visitorStats.recentHashes[ipHash];

  let counted = false;
  if (typeof lastSeen !== "number" || now - lastSeen >= VISITOR_WINDOW_MS) {
    visitorStats.total += 1;
    visitorStats.recentHashes[ipHash] = now;
    counted = true;
    saveVisitorStats();
  } else if (pruned) {
    saveVisitorStats();
  }

  res.json({ total: visitorStats.total, counted });
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === "production";

  app.use((req, res, next) => {
    if (req.path.startsWith("/api/") || req.path === "/version.json" || req.path === "/manifest.webmanifest") {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
    }
    next();
  });

  if (!isProduction) {
    app.get("/version.json", (_req, res) => {
      res.json({ buildId: "dev" });
    });
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(
        express.static(distPath, {
          setHeaders: (res, filePath) => {
            if (filePath.endsWith("index.html") || filePath.endsWith("version.json") || filePath.endsWith("manifest.webmanifest")) {
              res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
              res.setHeader("Pragma", "no-cache");
              res.setHeader("Expires", "0");
            } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            } else {
              res.setHeader("Cache-Control", "public, max-age=3600");
            }
          },
        })
      );
      // Return real 404 for missing API or hashed asset files instead of HTML fallback
      app.get(["/assets/*", "/api/*"], (_req, res) => {
        res.status(404).end();
      });
      app.get("*", (_req, res) => {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
