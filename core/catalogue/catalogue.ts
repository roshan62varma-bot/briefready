/**
 * Decision catalogue v1 (plan, Appendix A): the closed list of decisions a
 * project of each type must settle. A decision with no evidence in the request
 * becomes "! Missing" — computed by code (check_coverage), never by the model.
 *
 * `keywords` are used only by the rule engine (instant scan and Safe Mode) to
 * guess which decision a sentence talks about. The agent maps evidence to
 * decisions itself.
 */
import type { Criticality, ProjectType } from "../schemas";

export const BRIEF_SECTIONS = [
  { id: "overview", title: "Overview" },
  { id: "deliverables", title: "Deliverables" },
  { id: "features", title: "Pages & features" },
  { id: "content", title: "Content" },
  { id: "design", title: "Design & style" },
  { id: "timeline", title: "Timeline" },
  { id: "budget", title: "Budget" },
  { id: "people", title: "People & approvals" },
  { id: "done", title: "Done criteria & handover" },
  { id: "open", title: "Open items" },
] as const;
export type BriefSectionId = (typeof BRIEF_SECTIONS)[number]["id"];

export type Pack = "generic" | "website" | "mobile_app" | "branding" | "content";

export interface Decision {
  id: string;
  pack: Pack;
  label: string;
  criticality: Criticality;
  section: Exclude<BriefSectionId, "open">;
  /** What counts as evidence, shown to the agent. */
  evidence: string;
  /** Default plain-language question when the decision is missing. */
  question: string;
  /** Rule-engine keywords (lower-case regex sources, matched on word boundaries). */
  keywords: string[];
}

export const DECISIONS: readonly Decision[] = [
  // ---------------- Generic (every request) ----------------
  {
    id: "deliverables",
    pack: "generic",
    label: "Deliverables and quantity",
    criticality: "critical",
    section: "deliverables",
    evidence: "What will be delivered (a website, an app, a logo, 10 posts…) and how many.",
    question: "What exactly should we deliver, and how many of each?",
    keywords: ["website", "web ?site", "site", "app", "application", "logo", "brand(ing)?", "posts?", "articles?", "blogs?", "videos?", "landing page", "store", "e-?commerce", "design"],
  },
  {
    id: "features",
    pack: "generic",
    label: "Key features",
    criticality: "critical",
    section: "features",
    evidence: "Specific functions the result must have (contact form, booking, gallery, search…).",
    question: "Which features must it have at launch?",
    keywords: ["feature", "contact form", "form", "gallery", "search", "chat", "booking", "ordering", "order online", "cart", "checkout", "login", "sign ?up", "newsletter", "map", "reviews?", "testimonials?", "filters?", "dashboard"],
  },
  {
    id: "deadline",
    pack: "generic",
    label: "Deadline",
    criticality: "critical",
    section: "timeline",
    evidence: "A calendar date by which the work must be delivered or live.",
    question: "By what calendar date do you need it delivered or live?",
    keywords: ["deadline", "due", "deliver(ed)? by", "live by", "launch", "by \\d", "asap", "urgent", "quickly", "soon", "next week", "end of"],
  },
  {
    id: "goal",
    pack: "generic",
    label: "Goal / purpose",
    criticality: "high",
    section: "overview",
    evidence: "Why the client wants it or what it should achieve (more orders, showcase work…).",
    question: "What is the main goal of this project — what should it achieve for you?",
    keywords: ["goal", "aim", "purpose", "so that", "to get more", "to attract", "to sell", "to showcase", "increase", "grow"],
  },
  {
    id: "content",
    pack: "generic",
    label: "Content responsibility (text, images)",
    criticality: "high",
    section: "content",
    evidence: "Who provides the text, photos, videos or other content.",
    question: "Who will provide the content — the text and the images?",
    keywords: ["content", "photos?", "images?", "pictures?", "text", "copy", "copywriting", "videos?", "write", "we will send", "we'll send", "provide"],
  },
  {
    id: "budget",
    pack: "generic",
    label: "Budget",
    criticality: "high",
    section: "budget",
    evidence: "A budget amount or range.",
    question: "What budget range should we work within?",
    keywords: ["budget", "cost", "price", "pay", "₹", "\\$", "rs\\.?", "inr", "rupees", "lakh", "affordable", "cheap", "expensive"],
  },
  {
    id: "approvals",
    pack: "generic",
    label: "Decision-maker and review rounds",
    criticality: "high",
    section: "people",
    evidence: "Who approves the work and how many rounds of changes are included.",
    question: "Who will approve the work, and how many rounds of changes should we plan for?",
    keywords: ["approve", "approval", "sign off", "review", "feedback", "revisions?", "rounds?", "changes", "my (partner|boss|manager|team)"],
  },
  {
    id: "done",
    pack: "generic",
    label: "Definition of done",
    criticality: "high",
    section: "done",
    evidence: "What 'finished' includes — acceptance criteria, what is handed over, when the job is complete.",
    question: "What should “finished” include — how will we both know the work is complete?",
    keywords: ["done", "finished", "complete", "acceptance", "go live", "handover", "test"],
  },
  {
    id: "client",
    pack: "generic",
    label: "Client and business context",
    criticality: "medium",
    section: "overview",
    evidence: "Who the client is or what their business does.",
    question: "Could you tell us a little about your business and who it serves?",
    keywords: ["i run", "we run", "my (business|shop|company|store|startup|bakery|restaurant|clinic|salon|cafe)", "our (business|shop|company|store|startup|brand)", "we are", "i am a", "i'm a"],
  },
  {
    id: "audience",
    pack: "generic",
    label: "Audience",
    criticality: "medium",
    section: "overview",
    evidence: "Who will use or see the result.",
    question: "Who is the main audience — who should this be designed for?",
    keywords: ["audience", "customers", "users", "visitors", "students", "patients", "clients", "people who", "target"],
  },
  {
    id: "style",
    pack: "generic",
    label: "Style references",
    criticality: "medium",
    section: "design",
    evidence: "Reference sites, brand colours, fonts or examples the client likes.",
    question: "Are there 2–3 examples (sites, brands or designs) whose style you like?",
    keywords: ["style", "look", "design", "colou?rs?", "fonts?", "theme", "like (apple|this|that)", "reference", "inspiration", "brand guidelines"],
  },
  {
    id: "handover",
    pack: "generic",
    label: "Handover and ownership of files and accounts",
    criticality: "medium",
    section: "done",
    evidence: "Who owns the source files, accounts and passwords at the end.",
    question: "At the end, which files and accounts should be handed over to you?",
    keywords: ["source files?", "ownership", "own the", "hand over", "handover", "credentials", "access"],
  },
  {
    id: "support",
    pack: "generic",
    label: "Support after delivery",
    criticality: "medium",
    section: "done",
    evidence: "Maintenance, updates or support after delivery.",
    question: "Do you need support or maintenance after delivery? If so, for how long?",
    keywords: ["support", "maintenance", "maintain", "updates", "after launch", "warranty", "bug fixes?"],
  },

  // ---------------- Website ----------------
  {
    id: "pages",
    pack: "website",
    label: "Pages / sitemap",
    criticality: "critical",
    section: "features",
    evidence: "Which pages the site needs (named pages or a full list).",
    question: "Which pages do you need on the site?",
    keywords: ["pages?", "home ?page", "about( us)?", "services", "portfolio", "menu", "contact", "gallery", "blog", "faq", "sitemap"],
  },
  {
    id: "hosting",
    pack: "website",
    label: "Domain and hosting",
    criticality: "high",
    section: "features",
    evidence: "Whether a domain and hosting exist and who arranges them.",
    question: "Do you already have a domain name and hosting, or should we arrange them?",
    keywords: ["domain", "hosting", "host", "server", "⟦link_\\d+⟧"],
  },
  {
    id: "integrations",
    pack: "website",
    label: "Integrations (payments, booking, forms)",
    criticality: "high",
    section: "features",
    evidence: "Third-party systems the site must connect to (payment gateway, booking tool, CRM, WhatsApp…).",
    question: "Does the site need to connect to anything — online payments, bookings, WhatsApp or a CRM?",
    keywords: ["payments?", "pay online", "razorpay", "stripe", "paypal", "upi", "booking", "appointments?", "ordering", "delivery", "whatsapp", "crm", "integrat\\w*", "instagram feed"],
  },
  {
    id: "cms",
    pack: "website",
    label: "Self-editing / CMS",
    criticality: "high",
    section: "features",
    evidence: "Whether the client must be able to edit content themselves (CMS, WordPress…).",
    question: "Will you want to update the content yourself after launch (e.g. menu or prices)?",
    keywords: ["cms", "wordpress", "edit (it|the|content) (myself|ourselves)", "update (it|the) (myself|ourselves)", "admin panel", "shopify", "wix", "webflow"],
  },
  {
    id: "devices",
    pack: "website",
    label: "Device support",
    criticality: "medium",
    section: "features",
    evidence: "Mobile, tablet, desktop or browser requirements.",
    question: "Which devices must it work well on — phones, tablets, desktops?",
    keywords: ["mobile", "responsive", "phones?", "tablets?", "desktop", "browsers?"],
  },
  {
    id: "languages",
    pack: "website",
    label: "Languages",
    criticality: "medium",
    section: "features",
    evidence: "Which languages the site must support.",
    question: "Which language(s) should the site be in?",
    keywords: ["languages?", "english", "hindi", "marathi", "tamil", "telugu", "kannada", "bengali", "multilingual", "translation"],
  },
  {
    id: "seo",
    pack: "website",
    label: "SEO and analytics",
    criticality: "medium",
    section: "features",
    evidence: "Search optimisation or analytics requirements.",
    question: "Do you need search engine optimisation or visitor analytics set up?",
    keywords: ["seo", "google", "search engine", "analytics", "ranking", "rank"],
  },

  // ---------------- Mobile app ----------------
  {
    id: "platforms",
    pack: "mobile_app",
    label: "Platforms (iOS, Android, both)",
    criticality: "critical",
    section: "deliverables",
    evidence: "Which platforms the app must run on.",
    question: "Should the app be for iPhone, Android, or both?",
    keywords: ["ios", "iphone", "android", "both platforms", "play store", "app store", "cross-?platform"],
  },
  {
    id: "accounts",
    pack: "mobile_app",
    label: "User accounts and login",
    criticality: "high",
    section: "features",
    evidence: "Whether users sign up / log in, and how.",
    question: "Will users need to create accounts and log in? If so, how (email, phone, Google)?",
    keywords: ["login", "log in", "sign ?up", "sign ?in", "accounts?", "otp", "profiles?", "register"],
  },
  {
    id: "backend",
    pack: "mobile_app",
    label: "Backend and data",
    criticality: "high",
    section: "features",
    evidence: "Where data is stored and whether an admin panel or existing backend is involved.",
    question: "Where should the app's data live — do you have an existing backend, or should we build one?",
    keywords: ["backend", "server", "database", "api", "admin panel", "firebase", "data"],
  },
  {
    id: "store",
    pack: "mobile_app",
    label: "Store publishing",
    criticality: "high",
    section: "deliverables",
    evidence: "Who publishes the app to the stores, under whose account.",
    question: "Should we publish the app to the stores, and under whose developer account?",
    keywords: ["publish", "play store", "app store", "launch on", "developer account", "listing"],
  },
  {
    id: "offline",
    pack: "mobile_app",
    label: "Offline use",
    criticality: "medium",
    section: "features",
    evidence: "Whether the app must work without internet.",
    question: "Does the app need to work without an internet connection?",
    keywords: ["offline", "without internet", "no internet"],
  },
  {
    id: "notifications",
    pack: "mobile_app",
    label: "Notifications",
    criticality: "medium",
    section: "features",
    evidence: "Whether push notifications are needed.",
    question: "Should the app send notifications? If yes, about what?",
    keywords: ["notifications?", "push", "alerts?", "reminders?"],
  },

  // ---------------- Branding / design ----------------
  {
    id: "formats",
    pack: "branding",
    label: "Deliverable formats and sizes",
    criticality: "critical",
    section: "deliverables",
    evidence: "Which files, formats and sizes are expected (logo PNG/SVG, A4 poster, Instagram post size…).",
    question: "Which files and formats do you need (for example PNG, SVG, PDF), and at what sizes?",
    keywords: ["png", "svg", "pdf", "jpe?g", "ai file", "formats?", "sizes?", "a4", "a3", "print", "vector"],
  },
  {
    id: "concepts",
    pack: "branding",
    label: "Number of concepts and revision rounds",
    criticality: "high",
    section: "design",
    evidence: "How many initial concepts and how many revision rounds.",
    question: "How many initial concepts would you like, and how many rounds of revisions?",
    keywords: ["concepts?", "options", "versions?", "drafts?", "revisions?", "iterations?"],
  },
  {
    id: "rights",
    pack: "branding",
    label: "Usage rights",
    criticality: "high",
    section: "done",
    evidence: "Who owns the design and where it may be used (copyright, exclusivity).",
    question: "Do you need full ownership and copyright of the final designs?",
    keywords: ["rights", "copyright", "ownership", "exclusive", "licen[cs]e", "trademark"],
  },
  {
    id: "usage",
    pack: "branding",
    label: "Where it will be used",
    criticality: "medium",
    section: "design",
    evidence: "Where the design will appear (signage, packaging, social media, website…).",
    question: "Where will the design be used — print, signage, packaging, social media or the web?",
    keywords: ["signage", "packaging", "social media", "instagram", "print", "business cards?", "letterhead", "merch"],
  },

  // ---------------- Content / marketing ----------------
  {
    id: "quantity",
    pack: "content",
    label: "Quantity and length",
    criticality: "critical",
    section: "deliverables",
    evidence: "How many pieces and how long each one is (e.g. 8 posts, 1,000-word articles).",
    question: "How many pieces do you need, and roughly how long should each be?",
    keywords: ["\\d+ (posts?|articles?|blogs?|reels?|videos?|words?)", "per (week|month)", "words?", "length", "long"],
  },
  {
    id: "channels",
    pack: "content",
    label: "Channels",
    criticality: "high",
    section: "deliverables",
    evidence: "Where the content will be published (Instagram, LinkedIn, blog, newsletter…).",
    question: "Where will the content be published — which platforms or channels?",
    keywords: ["instagram", "linkedin", "facebook", "twitter", "youtube", "blog", "newsletter", "email", "website", "channels?"],
  },
  {
    id: "tone",
    pack: "content",
    label: "Tone of voice",
    criticality: "high",
    section: "design",
    evidence: "The voice the content should use (formal, playful, expert…).",
    question: "What tone of voice should the content use — for example formal, friendly or playful?",
    keywords: ["tone", "voice", "formal", "casual", "friendly", "playful", "professional"],
  },
  {
    id: "keywords",
    pack: "content",
    label: "Keywords and research sources",
    criticality: "medium",
    section: "content",
    evidence: "Target keywords, topics or sources to research.",
    question: "Are there topics, keywords or sources the content should cover?",
    keywords: ["keywords?", "topics?", "research", "sources?", "hashtags?"],
  },
];

const PACKS_FOR_TYPE: Record<ProjectType, Pack[]> = {
  website: ["generic", "website"],
  mobile_app: ["generic", "mobile_app"],
  branding: ["generic", "branding"],
  content: ["generic", "content"],
  other: ["generic"],
};

const DECISION_INDEX = new Map(DECISIONS.map((d) => [d.id, d]));

export function decisionsFor(type: ProjectType): Decision[] {
  const packs = PACKS_FOR_TYPE[type];
  return DECISIONS.filter((d) => packs.includes(d.pack));
}

export function getDecision(id: string): Decision | undefined {
  return DECISION_INDEX.get(id);
}

export const CRITICALITY_WEIGHT: Record<Criticality, number> = { critical: 3, high: 2, medium: 1 };

const keywordRegexCache = new Map<string, RegExp>();
export function decisionKeywordRegex(d: Decision): RegExp {
  let re = keywordRegexCache.get(d.id);
  if (!re) {
    re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${d.keywords.join("|")})(?![\\p{L}\\p{N}])`, "iu");
    keywordRegexCache.set(d.id, re);
  }
  return re;
}

/** Decisions (of the given type) whose keywords appear in the text. */
export function decisionsMentionedIn(text: string, type: ProjectType): Decision[] {
  return decisionsFor(type).filter((d) => decisionKeywordRegex(d).test(text));
}

const TYPE_SIGNALS: Record<Exclude<ProjectType, "other">, RegExp> = {
  website: /(?<![\p{L}])(website|web ?site|site|landing page|web ?page|homepage|e-?commerce|online store|wordpress|shopify|domain)(?![\p{L}])/giu,
  mobile_app: /(?<![\p{L}])(mobile app|app|ios|android|iphone|play store|app store|application)(?![\p{L}])/giu,
  branding: /(?<![\p{L}])(logo|branding|brand identity|visiting card|business card|poster|flyer|brochure|packaging|banner|graphic design|label design)(?![\p{L}])/giu,
  content: /(?<![\p{L}])(blog posts?|articles?|content writing|copywriting|social media posts?|instagram posts?|reels?|newsletter|captions?|seo content|posts per)(?![\p{L}])/giu,
};

/** Rule-based project-type detection for the "Auto-detect" option. */
export function detectProjectType(text: string): ProjectType {
  let best: ProjectType = "other";
  let bestScore = 0;
  for (const [type, re] of Object.entries(TYPE_SIGNALS) as [Exclude<ProjectType, "other">, RegExp][]) {
    const score = (text.match(re) ?? []).length;
    if (score > bestScore) {
      best = type;
      bestScore = score;
    }
  }
  return best;
}
