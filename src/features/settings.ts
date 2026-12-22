/**
 * AI Compose — Settings Service
 *
 * Manages user preferences and API configuration.
 * Persists settings to localStorage (syncs automatically across sessions).
 *
 * © Rizonetech (Pty) Ltd. — https://rizonesoft.com
 */

import { initGeminiClient } from "../services/gemini";
import { initDeepSeekClient } from "../services/deepseek";

// ---------------------------------------------------------------------------
// Retry configuration (shared by the Gemini & DeepSeek providers)
// ---------------------------------------------------------------------------

/** Maximum automatic retry attempts after the initial call. Defaults to 0 —
 * no automatic retries — so retries never burn API tokens unbeknown to the
 * user. Callers opt back in explicitly via `maxRetries`. */
export const MAX_RETRIES = 0;

/** Initial backoff delay between retries (ms). */
export const INITIAL_RETRY_DELAY_MS = 1000;

/** Exponential backoff factor applied after each retry. */
export const RETRY_BACKOFF_FACTOR = 2;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Tone options available across Draft and Reply features. */
export type Tone = "professional" | "formal" | "friendly" | "casual";

/** Summary style options for the Summarize feature. */
export type SummaryStyle = "bullets" | "paragraph" | "tldr";

/** Reasoning effort for generation. 'fast' disables model thinking (fast,
 * cheap, avoids the empty-response bug); 'balanced' uses default/dynamic
 * thinking; 'high' requests maximum reasoning depth. */
export type ReasoningMode = "fast" | "balanced" | "high";

/** All persisted user preferences. */
export interface AIComposeSettings {
  /** Selected AI Provider: 'gemini' | 'deepseek' */
  aiProvider: 'gemini' | 'deepseek';
  /** Google Gemini API key (stored in plain text in localStorage). */
  geminiApiKey: string;
  /** DeepSeek API key (stored in plain text in localStorage). */
  deepseekApiKey: string;
  /** Legacy API key fallback. */
  apiKey: string;
  /** Active model to use for all features. */
  defaultModel: string;
  /** Default tone for Draft Email and Reply. */
  defaultTone: Tone;
  /** Default summary style for Summarize. */
  defaultSummaryStyle: SummaryStyle;
  /** Default target language shared by Translate, Summarize, and Extract.
   *  May be 'auto' (match the email language) — Translate falls back to
   *  Chinese (Simplified) when displaying/executing 'auto'. */
  defaultLanguage: string;
  /**
   * Persisted Reply-language dropdown value.
   * 'auto' = match the original email's language (the system default).
   * Any other value is the user's chosen language and is reused on the
   * next reply. Empty/missing falls back to 'auto'.
   */
  replyLanguage: string;
  /**
   * Persisted Draft-language dropdown value.
   * Falls back to 'English' if unset.
   */
  draftLanguage: string;
  /** Preset rules toggled on/off by the user. */
  presetRules: Record<string, boolean>;
  /** Free-text custom rules supplied by the user. */
  customRules: string;
  /** ID of the active career profile (see getCareers / saveCareer). Empty = none. */
  activeCareerId: string;
  /** Whether the Reply feature keeps per-email conversation context. */
  conversationContextEnabled: boolean;
  /** Whether the Reply Thread toggle is on (keep more of the original thread). */
  includeThread: boolean;
  /** Reasoning mode for generation. Defaults to 'off' so model thinking
   * (which shares the maxOutputTokens budget) cannot swallow the output. */
  reasoningMode: ReasoningMode;
  /**
   * Reply style mode — controls whether the AI-generated reply is styled
   * to match the original email's font look.
   *
   * Only applied by the Reply feature (draft-reply.ts). Draft Email is
   * unaffected (always plain HTML).
   *
   * - 'match-original': extract font-family/size/color from the original
   *   email HTML and apply as inline styles on each reply paragraph.
   * - 'plain': bare <p>+<br> HTML with no inline styles (current default).
   */
  replyStyleMode: 'match-original' | 'plain';
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

const STORAGE_KEY = "ai_compose_settings";
const LEGACY_STORAGE_KEY = "glide_settings";

const DEFAULT_SETTINGS: AIComposeSettings = {
  aiProvider: "gemini",
  geminiApiKey: "",
  deepseekApiKey: "",
  apiKey: "",
  defaultModel: "gemini-flash-lite-latest",
  defaultTone: "professional",
  defaultSummaryStyle: "bullets",
  defaultLanguage: "Chinese (Simplified)",
  replyLanguage: "English",
  draftLanguage: "English",
  presetRules: {
    useTerminology: true,
    useSimpleLanguage: true,
    keepDetail: false,
    keepConcise: true,
    noCommentary: false,
  },
  customRules: "",
  activeCareerId: "",
  conversationContextEnabled: true,
  includeThread: false,
  reasoningMode: "fast",
  replyStyleMode: "match-original",
};

// ---------------------------------------------------------------------------
// In-memory cache
// ---------------------------------------------------------------------------

let cached: AIComposeSettings | null = null;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Load settings from localStorage (or return defaults).
 */
export function loadSettings(): AIComposeSettings {
  if (cached) return { ...cached };

  try {
    let raw = localStorage.getItem(STORAGE_KEY);

    // One-time migration from legacy "glide_settings" key
    if (!raw) {
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        raw = legacy;
        localStorage.setItem(STORAGE_KEY, legacy);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    }

    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AIComposeSettings>;
      // 迁移旧版单一 API Key
      if (parsed.apiKey && !parsed.geminiApiKey) {
        parsed.geminiApiKey = parsed.apiKey;
      }
      cached = { ...DEFAULT_SETTINGS, ...parsed };
    } else {
      cached = { ...DEFAULT_SETTINGS };
    }
  } catch {
    cached = { ...DEFAULT_SETTINGS };
  }

  return { ...cached };
}

/**
 * Save settings to localStorage and update the in-memory cache.
 * Re-initializes the underlying client for the active provider so that
 * switching providers takes effect immediately — even when the API key
 * itself did not change (e.g. selecting DeepSeek with a previously saved
 * key would otherwise leave its client uninitialized).
 */
export function saveSettings(settings: AIComposeSettings): void {
  cached = { ...settings };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cached));
  } catch {
    // localStorage might be unavailable in some sandboxed environments
  }

  // 根据当前配置对应初始化底层模型客户端
  if (settings.aiProvider === "gemini" && settings.geminiApiKey) {
    try {
      initGeminiClient(settings.geminiApiKey);
    } catch {
      // Will be retried on next action
    }
  } else if (settings.aiProvider === "deepseek" && settings.deepseekApiKey) {
    try {
      initDeepSeekClient(settings.deepseekApiKey);
    } catch {
      // Will be retried on next action
    }
  }
}

/**
 * Get the current API key (loads settings if not cached).
 */
export function getApiKey(): string {
  const s = loadSettings();
  return s.aiProvider === 'deepseek' ? s.deepseekApiKey : s.geminiApiKey;
}

/**
 * Update just the API key (convenience method).
 */
export function setApiKey(key: string): void {
  const settings = loadSettings();
  settings.apiKey = key;
  saveSettings(settings);
}

/**
 * Get a single setting value.
 */
export function getSetting<K extends keyof AIComposeSettings>(key: K): AIComposeSettings[K] {
  return loadSettings()[key];
}

/**
 * Reset all settings to defaults and clear localStorage.
 */
export function resetSettings(): void {
  cached = { ...DEFAULT_SETTINGS };
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

// ---------------------------------------------------------------------------
// Rules helpers
// ---------------------------------------------------------------------------

/** Human-readable labels for each preset rule. */
const PRESET_RULE_LABELS: Record<string, string> = {
  useTerminology:
    'Use accurate, standard professional terminology for the relevant industry.',
  useSimpleLanguage:
    'Use plain,simple and easy-to-understand language,Avoid complex vocabulary and overly long sentences.',
  keepDetail:
    'Keep the output detailed and focused. Cover all key information points and stay strictly on topic.',
  keepConcise:
    'Keep the output concise and straight to the point. Respond directly to the core request without redundant wording.',
  noCommentary:
    'Don\'t add any commentary outside the reply.',
};

export { PRESET_RULE_LABELS };

/**
 * Build a combined rules string from preset + custom rules.
 * Returns an empty string if no rules are active.
 */
export function buildRulesText(): string {
  const settings = loadSettings();
  const lines: string[] = [];

  for (const [key, enabled] of Object.entries(settings.presetRules)) {
    if (enabled && PRESET_RULE_LABELS[key]) {
      lines.push(`- ${PRESET_RULE_LABELS[key]}`);
    }
  }

  if (settings.customRules.trim()) {
    lines.push(`- ${settings.customRules.trim()}`);
  }

//  return lines.length > 0 ? `\n\nAdditional rules:\n${lines.join("\n")}` : "";
  return lines.length > 0 ? `${lines.join("\n")}` : "";
}

// ---------------------------------------------------------------------------
// Goal-oriented email strategies
// ---------------------------------------------------------------------------

/** Strategic prompt instructions for each email goal. */
export const GOAL_PROMPTS: Record<string, string> = {
  'close-deal':
    'Write with the strategic goal of CLOSING A DEAL. Create appropriate urgency, reinforce value and benefits, proactively address potential objections, and end with a clear, specific call to action. Use confident but not pushy language.',
  'get-approval':
    'Write with the strategic goal of GETTING A QUOTE OR PROPOSAL APPROVED. Summarize key value propositions concisely, address any likely concerns preemptively, create a sense of momentum, and make it easy to say yes with a clear next step.',
  'schedule-meeting':
    'Write with the strategic goal of SCHEDULING A MEETING. Propose specific times (if context allows), emphasize the value of the meeting, keep it brief and action-oriented, and make it effortless to confirm.',
  'follow-up':
    'Write with the strategic goal of FOLLOWING UP ON AN OVERDUE ITEM. Be firm but professional, reference the original timeline, express understanding while maintaining urgency, and request a specific response or action by a clear date.',
  'request-intro':
    'Write with the strategic goal of REQUESTING A FAVOR OR INTRODUCTION. Be respectful of the recipient\'s time, clearly explain the mutual benefit, make it easy to say yes by providing context they can forward, and express genuine appreciation.',
  'resolve-complaint':
    'Write with the strategic goal of RESOLVING A COMPLAINT. Acknowledge the issue with empathy, take ownership where appropriate, propose a concrete resolution, and aim to turn a negative experience into a positive one.',
  'business-development':
    'Write as a trusted commercial partner: proactively solve the client\'s problems with clear options, fully disclose costs and risks, and guide the conversation toward a quick commercial decision that benefits both sides.',
  'project-cargo':
    'All email communications shall be aligned with the following goals:\n' +
    '- Develop new project cargo clients across the Latin American trade lane.\n' +
    '- Secure and lock in ocean freight service contracts and booking commitments.\n' +
    '- Resolve pricing, space allocation and operational challenges for project shipments.\n' +
    '- Build and sustain long-term, stable, mutually beneficial cooperative relationships with clients and partners.',
};

/**
 * Build goal context text to append to prompts.
 * Returns empty string if goal is 'none' or not recognized.
 */
export function buildGoalText(goal: string, customGoalText?: string): string {
  if (!goal || goal === 'none') return '';

  if (goal === 'custom' && customGoalText?.trim()) {
    return `Core Goals: ${customGoalText.trim()}`;
  }

  const prompt = GOAL_PROMPTS[goal];
  return prompt ? `Core Goals: ${prompt}` : '';
}

// ---------------------------------------------------------------------------
// Email Templates
// ---------------------------------------------------------------------------

const TEMPLATES_KEY = 'aic_templates';

export interface EmailTemplate {
  id: string;
  name: string;
  instructions: string;
  type: 'draft' | 'reply' | 'both';
}

export function getTemplates(): EmailTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveTemplate(template: Omit<EmailTemplate, 'id'>): EmailTemplate {
  const templates = getTemplates();
  const newTemplate: EmailTemplate = {
    ...template,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  };
  templates.push(newTemplate);
  localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates));
  return newTemplate;
}

export function deleteTemplate(id: string): void {
  const templates = getTemplates().filter((t) => t.id !== id);
  localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates));
}

// ---------------------------------------------------------------------------
// Career Profiles
// ---------------------------------------------------------------------------

const CAREERS_KEY = 'aic_careers';

/** A saved career profile used to personalize drafted emails and replies. */
export interface CareerProfile {
  id: string;
  name: string;
  description: string;
}

export function getCareers(): CareerProfile[] {
  try {
    const raw = localStorage.getItem(CAREERS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCareer(career: Omit<CareerProfile, 'id'>): CareerProfile {
  const careers = getCareers();
  const newCareer: CareerProfile = {
    ...career,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  };
  careers.push(newCareer);
  localStorage.setItem(CAREERS_KEY, JSON.stringify(careers));
  return newCareer;
}

export function deleteCareer(id: string): void {
  const careers = getCareers().filter((c) => c.id !== id);
  localStorage.setItem(CAREERS_KEY, JSON.stringify(careers));
  const settings = loadSettings();
  if (settings.activeCareerId === id) {
    saveSettings({ ...settings, activeCareerId: '' });
  }
}

/**
 * Build a "sender profile" section for composition prompts (draft/reply).
 * Uses the active career profile's description. Returns '' when no profile
 * is selected or the description is empty.
 */
export function buildProfileText(): string {
  const settings = loadSettings();
  if (!settings.activeCareerId) return '';

  const career = getCareers().find((c) => c.id === settings.activeCareerId);
  if (!career || !career.description.trim()) return '';
//  return `\n\nRole and profile:\n${career.description.trim()}`;
  return `${career.description.trim()}`;
}
