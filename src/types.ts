export type StudioMode = "reply" | "news" | "comment" | "comfort";

export type ComebackStyle = "classic" | "meeting" | "sarcastic";

export type ToneMode = "sharp" | "clean" | "praise";

export type RelationshipType =
  | "relative"
  | "colleague"
  | "partner"
  | "neighbor"
  | "friend"
  | "netizen"
  | "news_content";

export interface UrlDigest {
  url: string;
  title: string;
  summary: string;
  keyPoints: string[];
  via?: "url" | "search" | "title" | "comment";
  targetComment?: string;
  note?: string;
  sources?: Array<{ url: string; title?: string }>;
}

export interface ComebackReply {
  title: string;
  tag: string;
  content: string;
  action: string;
}

export interface ComebackResponse {
  summary: string;
  replies: ComebackReply[];
}

export interface ComfortMethodCard {
  id: string;
  title: string;
  institution: string;
  sourceTitle: string;
  sourceUrl: string;
  steps: string[];
  tip: string;
}

export interface ComfortResponse {
  isCrisis?: boolean;
  crisisType?: "self_harm" | "harm_others" | null;
  opening: string;
  reframe: string;
  methods: ComfortMethodCard[];
}

export interface SavedComeback extends ComebackReply {
  id: string;
  mode?: StudioMode;
  prompt: string;
  sourceTitle?: string;
  sourceUrl?: string;
  style: ComebackStyle;
  intensity: number;
  relationship: RelationshipType;
  savedAt: string;
}

export interface ScenarioPreset {
  id: string;
  mode: StudioMode;
  category: string;
  title: string;
  prompt: string;
  context?: string;
  relationship: RelationshipType;
  style: ComebackStyle;
  intensity: number;
}
