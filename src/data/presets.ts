import type {
  ComebackStyle,
  RelationshipType,
  ScenarioPreset,
  StudioMode,
  ToneMode,
} from "../types.ts";

export const MODE_OPTIONS: Array<{
  key: StudioMode;
  label: string;
  desc: string;
}> = [
  {
    key: "reply",
    label: "日常回怼",
    desc: "对方说了啥，直接回过去",
  },
  {
    key: "news",
    label: "新闻评论",
    desc: "读网页链接或粘贴新闻，生成热评",
  },
  {
    key: "comment",
    label: "评论回复",
    desc: "结合新闻背景，回怼评论区网友",
  },
];

export const TONE_OPTIONS: Array<{
  key: ToneMode;
  label: string;
  hint: string;
}> = [
  {
    key: "sharp",
    label: "辛辣拆台",
    hint: "直戳拧巴与痛点，比喻狠辣、短平快",
  },
  {
    key: "clean",
    label: "清洁锐评",
    hint: "收掉粗口，保留锋利度与算账逻辑",
  },
  {
    key: "praise",
    label: "只夸不怼",
    hint: "收起讽刺，用实在反差给出正面肯定",
  },
];

export const STYLE_OPTIONS: Array<{
  key: ComebackStyle;
  label: string;
  hint: string;
}> = [
  {
    key: "classic",
    label: "理直气壮",
    hint: "先声夺人、直捅窗户纸、满嘴东北接地气大实话",
  },
  {
    key: "meeting",
    label: "开会评理",
    hint: "翻合订本摆账本，拉起全场一条条掰扯清楚",
  },
  {
    key: "sarcastic",
    label: "阴阳怪气",
    hint: "明褒暗贬、笑里藏针，把双标绕得无话可说",
  },
];

export const RELATIONSHIP_OPTIONS: Array<{
  key: RelationshipType;
  label: string;
}> = [
  { key: "relative", label: "亲戚长辈" },
  { key: "colleague", label: "同事领导" },
  { key: "partner", label: "伴侣家人" },
  { key: "friend", label: "朋友群友" },
  { key: "neighbor", label: "邻居熟人" },
  { key: "netizen", label: "评论区网友" },
  { key: "news_content", label: "新闻内容" },
];

export const INTENSITY_LABELS: Record<number, { label: string; desc: string }> = {
  1: { label: "小急眼", desc: "爱面子、带点小别扭，适合轻度调侃" },
  2: { label: "上头了", desc: "拍大腿叉腰，理直气壮把嗓门拉满" },
  3: { label: "彻底爆发", desc: "象牙山辩论天花板，反问排比连珠炮" },
};

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: "marriage-pressure",
    mode: "reply",
    category: "家庭聚会",
    title: "催婚催生连环问",
    prompt: "你都这么大岁数了，怎么还不找对象？别挑三拣四了，差不多就得了。",
    relationship: "relative",
    style: "classic",
    intensity: 2,
  },
  {
    id: "news-overtime",
    mode: "news",
    category: "新闻热评",
    title: "职场取消打卡热议",
    prompt: "",
    context:
      "某科技公司宣布取消上下班打卡，改为任务结果导向，部分员工表示更自由，也有人担心隐形加班时间更长。",
    relationship: "news_content",
    style: "sarcastic",
    intensity: 2,
  },
  {
    id: "comment-coffee",
    mode: "comment",
    category: "评论回复",
    title: "回怼“年轻人太矫情”",
    context: "多地讨论落实带薪休假与减少无意义加班。",
    prompt: "我们当年一天干十二个小时都没喊累，现在的年轻人就是太矫情，吃不了苦。",
    relationship: "netizen",
    style: "classic",
    intensity: 3,
  },
  {
    id: "work-blame",
    mode: "reply",
    category: "职场周会",
    title: "同事当众甩黑锅",
    prompt: "这项目延期的锅不能算我头上吧，当时沟通的时候你也没提醒我啊。",
    relationship: "colleague",
    style: "meeting",
    intensity: 3,
  },
  {
    id: "news-price",
    mode: "news",
    category: "社会新闻",
    title: "景区天价烤肠引发争议",
    prompt: "",
    context:
      "有游客吐槽某热门景区一根普通烤肠卖到 18 元，景区回应称物流成本高且明码标价。",
    relationship: "news_content",
    style: "meeting",
    intensity: 2,
  },
  {
    id: "borrow-money",
    mode: "reply",
    category: "亲戚群聊",
    title: "远房亲戚开口借钱",
    prompt: "听说你今年混得挺好，先借我五万块周转周转，咱都是一家人谈啥利息。",
    relationship: "relative",
    style: "sarcastic",
    intensity: 2,
  },
];

export const RANDOM_PROMPTS: Array<{
  mode: StudioMode;
  prompt: string;
  context?: string;
  relationship: RelationshipType;
  style: ComebackStyle;
  intensity: number;
}> = [
  {
    mode: "reply",
    prompt: "你这人怎么开不起玩笑呢，我说话直，你别往心里去。",
    relationship: "friend",
    style: "sarcastic",
    intensity: 2,
  },
  {
    mode: "news",
    prompt: "",
    context: "调查显示超过七成上班族希望把周末双休改成两天半，专家认为需兼顾企业成本。",
    relationship: "netizen",
    style: "meeting",
    intensity: 2,
  },
  {
    mode: "comment",
    context: "关于城市商圈停车费涨价的新闻引发讨论。",
    prompt: "嫌贵别开车啊，坐地铁不挺好的吗，有啥好抱怨的。",
    relationship: "netizen",
    style: "classic",
    intensity: 3,
  },
  {
    mode: "reply",
    prompt: "我也是为你好，听不听是你的事，以后别后悔就行。",
    relationship: "relative",
    style: "meeting",
    intensity: 3,
  },
  {
    mode: "reply",
    prompt: "你买这件衣服太贵了，换我就肯定不花这冤枉钱。",
    relationship: "relative",
    style: "classic",
    intensity: 2,
  },
];

export function getModeLabel(mode: StudioMode): string {
  return MODE_OPTIONS.find((item) => item.key === mode)?.label || "日常回怼";
}

export function getToneLabel(tone: ToneMode): string {
  return TONE_OPTIONS.find((item) => item.key === tone)?.label || "辛辣拆台";
}

export function getStyleLabel(style: ComebackStyle): string {
  return STYLE_OPTIONS.find((item) => item.key === style)?.label || "理直气壮";
}

export function getRelationshipLabel(rel: RelationshipType): string {
  return RELATIONSHIP_OPTIONS.find((item) => item.key === rel)?.label || "熟人";
}
