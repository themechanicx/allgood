export type ScamCategory =
  | 'digital_arrest'
  | 'otp_remote_access'
  | 'upi_payment_trap'
  | 'malicious_link';

export interface ScamAnalysisResult {
  score: number;
  level: 'safe' | 'caution' | 'danger';
  category: ScamCategory | null;
  signals: string[];
  headline: string;
  advice: string;
}

export interface LiveDubLanguage {
  code: string;
  bcp47: string;
  label: string;
  native: string;
}

export const LIVE_DUB_LANGUAGES: readonly LiveDubLanguage[] = [
  { code: 'en', bcp47: 'en-US', label: 'English', native: 'English' },
  { code: 'hi', bcp47: 'hi-IN', label: 'Hindi', native: 'हिन्दी' },
  { code: 'ta', bcp47: 'ta-IN', label: 'Tamil', native: 'தமிழ்' },
  { code: 'te', bcp47: 'te-IN', label: 'Telugu', native: 'తెలుగు' },
  { code: 'bn', bcp47: 'bn-IN', label: 'Bengali', native: 'বাংলা' },
  { code: 'mr', bcp47: 'mr-IN', label: 'Marathi', native: 'मराठी' },
  { code: 'gu', bcp47: 'gu-IN', label: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'pa', bcp47: 'pa-IN', label: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'es', bcp47: 'es-ES', label: 'Spanish', native: 'Español' },
  { code: 'fr', bcp47: 'fr-FR', label: 'French', native: 'Français' },
  { code: 'de', bcp47: 'de-DE', label: 'German', native: 'Deutsch' },
  { code: 'ja', bcp47: 'ja-JP', label: 'Japanese', native: '日本語' },
  { code: 'ko', bcp47: 'ko-KR', label: 'Korean', native: '한국어' },
  { code: 'ar', bcp47: 'ar-SA', label: 'Arabic', native: 'العربية' },
  { code: 'zh', bcp47: 'zh-CN', label: 'Chinese', native: '中文' },
] as const;

interface ScamRule {
  category: ScamCategory;
  weight: number;
  label: string;
  pattern: RegExp;
}

const SCAM_RULES: readonly ScamRule[] = [
  // Digital Arrest / Law-Enforcement Impersonation (EN + HI/Hinglish)
  {
    category: 'digital_arrest',
    weight: 60,
    label: 'Mentions "digital arrest"',
    pattern: /\bdigital\s+arrest\b|\bdigital\s+giraftar/i,
  },
  {
    category: 'digital_arrest',
    weight: 45,
    label: 'Arrest warrant or custody threat',
    pattern: /\barrest\s+warrant\b|\bgiraftari\s+warrant\b|\bmoney\s+laundering\s+case\b|\bnarcotics\s+case\b/i,
  },
  {
    category: 'digital_arrest',
    weight: 35,
    label: 'Agency impersonation (CBI / ED / Customs / Cyber Crime)',
    pattern:
      /\b(cbi|enforcement\s+directorate|ed\s+officer|narcotics\s+(bureau|department|police)|customs\s+(officer|department)|cyber\s*crime\s+(cell|branch|police)|trai\s+(officer|disconnect))\b/i,
  },
  {
    category: 'digital_arrest',
    weight: 35,
    label: 'Seized parcel lure (FedEx / DHL / Drugs)',
    pattern:
      /\b(fedex|dhl|courier|parcel).{0,40}(seized|illegal|drugs|narcotics|passport|pakda)\b|\bparcel\s+pakda\b/i,
  },
  {
    category: 'digital_arrest',
    weight: 35,
    label: 'Coercing you to stay on video call',
    pattern:
      /\b(stay\s+on\s+(the\s+)?video\s*call|don'?t\s+(hang\s+up|disconnect|tell\s+anyone)|do\s+not\s+disconnect|video\s*call\s+mat\s+katna|kisi\s+ko\s+mat\s+batana)\b/i,
  },

  // OTP / Remote-Access / Bank KYC Takeover (EN + HI/Hinglish)
  {
    category: 'otp_remote_access',
    weight: 55,
    label: 'Asks you to share OTP / CVV / PIN',
    pattern:
      /\b(share|tell|send|give|read|forward|batao|bhejo|do)\b.{0,24}\b(otp|6[\s-]*digit\s+code|verification\s+code|cvv|atm\s+pin|mpin)\b|\b(otp|cvv|atm\s+pin)\s+(batao|bhejo|share\s+karo|de\s+do|chahiye)\b/i,
  },
  {
    category: 'otp_remote_access',
    weight: 60,
    label: 'Requests remote-access app (AnyDesk / TeamViewer / RustDesk)',
    pattern:
      /\b(anydesk|teamviewer|rustdesk|quicksupport|team\s*viewer|airmirror|download\s+remote)\b/i,
  },
  {
    category: 'otp_remote_access',
    weight: 35,
    label: 'Urgent KYC or bank account freeze threat',
    pattern:
      /\b(kyc\s+(expired|pending|update|suspended|blocked)|account\s+(will\s+be\s+)?(blocked|suspended|frozen)|khata\s+band|sim\s+(will\s+be\s+)?blocked)\b/i,
  },
  {
    category: 'otp_remote_access',
    weight: 30,
    label: 'Pushes screen sharing on a suspicious call',
    pattern: /\b(share\s+your\s+screen|turn\s+on\s+screen\s*share|screen\s+share\s+karo|apni\s+screen\s+dikh)\b/i,
  },

  // UPI / QR / Lottery / Task Payment Traps (EN + HI/Hinglish)
  {
    category: 'upi_payment_trap',
    weight: 60,
    label: 'UPI PIN or QR trick to "receive" money',
    pattern:
      /\b(enter|type|put|dalo)\b.{0,24}\b(upi\s+pin|mpin)\b.{0,30}\b(receive|refund|cashback|credit|prize|paise|milenge)\b|\bscan\s+(this\s+|the\s+)?qr\b.{0,30}\b(receive|refund|cashback|prize|win|get\s+money)\b|\b(upi\s+pin\s+dalo|qr\s+scan\s+karo\s+refund)\b/i,
  },
  {
    category: 'upi_payment_trap',
    weight: 40,
    label: 'Advance micro-payment to unlock reward',
    pattern:
      /\b(pay|send|transfer)\s*(rs\.?|inr|₹)?\s*(1|10|50|99|100|500)\b.{0,35}\b(unlock|verify|activate|claim|refund|prize|reward)\b/i,
  },
  {
    category: 'upi_payment_trap',
    weight: 45,
    label: 'Lottery / KBC / guaranteed double-return scam',
    pattern:
      /\b(kbc\s+(lottery|winner)|won\s+(lottery|jackpot|25\s*lakh|crore)|guaranteed\s+(double|10x|daily)\s+return|part[\s-]*time\s+job.{0,30}(youtube|instagram|like|subscribe|telegram))\b/i,
  },

  // Malicious APK / Phishing / Spoofed Links
  {
    category: 'malicious_link',
    weight: 65,
    label: 'Suspicious Android .apk download link',
    pattern: /https?:\/\/[^\s]+\.apk(\?[^\s]*)?\b|\binstall\s+[^\s]{1,40}\.apk\b/i,
  },
  {
    category: 'malicious_link',
    weight: 55,
    label: 'Spoofed banking/KYC/refund domain',
    pattern:
      /https?:\/\/[^\s]*(kyc[\s_-]*update|sbi[\s_-]*(kyc|online|verify|reward)|hdfc[\s_-]*(kyc|verify|reward)|icici[\s_-]*(kyc|verify)|income[\s_-]*tax[\s_-]*refund|electricity[\s_-]*bill[\s_-]*update|challan[\s_-]*pay)[^\s]*/i,
  },
  {
    category: 'malicious_link',
    weight: 55,
    label: 'Shortened link paired with urgent money/account bait',
    pattern:
      /(https?:\/\/(bit\.ly|tinyurl\.com|cutt\.ly|rb\.gy|t\.co|is\.gd)\/[^\s]+).{0,60}(kyc|bank|otp|refund|prize|parcel|challan|bill|verify|blocked)|(kyc|bank|otp|refund|prize|parcel|challan|bill|verify|blocked).{0,60}(https?:\/\/(bit\.ly|tinyurl\.com|cutt\.ly|rb\.gy|t\.co|is\.gd)\/[^\s]+)/i,
  },
];

const CATEGORY_COPY: Record<ScamCategory, { headline: string; advice: string }> = {
  digital_arrest: {
    headline: 'Possible "Digital Arrest" Scam',
    advice:
      'Real police, CBI, ED, or Customs never arrest or interrogate people on video calls. Hang up immediately and call a trusted family member.',
  },
  otp_remote_access: {
    headline: 'Possible OTP / Account Takeover Scam',
    advice:
      'Never share OTPs, CVV, PINs, or install AnyDesk/TeamViewer. Never share your screen with an unknown caller.',
  },
  upi_payment_trap: {
    headline: 'Possible UPI / Payment Trap',
    advice:
      'You NEVER need to enter a UPI PIN or scan a QR code to receive money or refunds. Verify directly with your bank.',
  },
  malicious_link: {
    headline: 'Suspicious APK or Phishing Link',
    advice:
      'Do not open this link or install APK files sent over chat. Official banks and agencies never send APK updates.',
  },
};

const SAFE_RESULT: ScamAnalysisResult = {
  score: 0,
  level: 'safe',
  category: null,
  signals: [],
  headline: '',
  advice: '',
};

export function analyzeScamText(rawText: string): ScamAnalysisResult {
  const text = (rawText ?? '').trim();
  if (text.length < 4) return SAFE_RESULT;

  const categoryTotals: Record<ScamCategory, number> = {
    digital_arrest: 0,
    otp_remote_access: 0,
    upi_payment_trap: 0,
    malicious_link: 0,
  };
  const signals: string[] = [];
  let totalScore = 0;

  for (const rule of SCAM_RULES) {
    if (rule.pattern.test(text)) {
      totalScore += rule.weight;
      categoryTotals[rule.category] += rule.weight;
      signals.push(rule.label);
    }
  }

  if (signals.length === 0) return SAFE_RESULT;

  const capped = Math.min(100, totalScore);
  const level: ScamAnalysisResult['level'] =
    capped >= 55 ? 'danger' : capped >= 25 ? 'caution' : 'safe';
  if (level === 'safe') return SAFE_RESULT;

  let topCategory: ScamCategory = 'otp_remote_access';
  let topScore = -1;
  for (const cat of Object.keys(categoryTotals) as ScamCategory[]) {
    if (categoryTotals[cat] > topScore) {
      topScore = categoryTotals[cat];
      topCategory = cat;
    }
  }

  return {
    score: capped,
    level,
    category: topCategory,
    signals: signals.slice(0, 4),
    headline: CATEGORY_COPY[topCategory].headline,
    advice: CATEGORY_COPY[topCategory].advice,
  };
}
