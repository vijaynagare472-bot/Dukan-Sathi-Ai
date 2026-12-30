const CITY_ALIASES: Record<string, string> = {
  bombay: 'mumbai',
  poona: 'pune',
  ahmednagar: 'ahilyanagar',
  ahmadnagar: 'ahilyanagar',
  aurangabad: 'chhatrapati sambhajinagar',
  osmanabad: 'dharashiv',
  bangalore: 'bengaluru',
  calcutta: 'kolkata',
  madras: 'chennai',
  baroda: 'vadodara',
  gurgaon: 'gurugram',
  allahabad: 'prayagraj',
  mysore: 'mysuru',
  mangalore: 'mangaluru',
  belgaum: 'belagavi',
  hubli: 'hubballi',
  trivandrum: 'thiruvananthapuram',
  cochin: 'kochi',
  pondicherry: 'puducherry',
  banaras: 'varanasi',
  benares: 'varanasi',
  'new delhi': 'delhi',
};

export function normalizeGeoSegment(raw: string | undefined | null): string {
  const cleaned = String(raw ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return CITY_ALIASES[cleaned] ?? cleaned;
}

export function buildNormalizedGeoKey(
  level: string,
  state: string,
  district: string,
  city: string,
  village?: string | null,
): string {
  const lvl = String(level || 'CITY').toUpperCase();
  const s = normalizeGeoSegment(state);
  const d = normalizeGeoSegment(district || city || state);
  const c = normalizeGeoSegment(city || district || state);
  const v = normalizeGeoSegment(village);
  if (lvl === 'STATE') return `state:${s}`;
  if (lvl === 'DISTRICT') return `district:${s}:${d}`;
  if (lvl === 'VILLAGE' && v) return `village:${s}:${d}:${c}:${v}`;
  return `city:${s}:${d}:${c}`;
}

export const INDIA_GEO_SEEDS: Array<{
  level: 'STATE' | 'DISTRICT' | 'CITY' | 'VILLAGE';
  state: string;
  district: string;
  city: string;
  village?: string;
  startingBid?: number;
  minBidIncrement?: number;
}> = [
  // Maharashtra priority cities & villages
  { level: 'CITY', state: 'Maharashtra', district: 'Ahilyanagar', city: 'Sangamner', startingBid: 500, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Ahilyanagar', city: 'Ahilyanagar', startingBid: 600, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Nashik', city: 'Nashik', startingBid: 800, minBidIncrement: 100 },
  { level: 'CITY', state: 'Maharashtra', district: 'Pune', city: 'Pune', startingBid: 1000, minBidIncrement: 100 },
  { level: 'CITY', state: 'Maharashtra', district: 'Mumbai', city: 'Mumbai', startingBid: 1500, minBidIncrement: 100 },
  { level: 'CITY', state: 'Maharashtra', district: 'Thane', city: 'Thane', startingBid: 900, minBidIncrement: 100 },
  { level: 'CITY', state: 'Maharashtra', district: 'Nagpur', city: 'Nagpur', startingBid: 800, minBidIncrement: 100 },
  { level: 'CITY', state: 'Maharashtra', district: 'Chhatrapati Sambhajinagar', city: 'Chhatrapati Sambhajinagar', startingBid: 700, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Kolhapur', city: 'Kolhapur', startingBid: 700, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Solapur', city: 'Solapur', startingBid: 600, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Satara', city: 'Satara', startingBid: 500, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Jalgaon', city: 'Jalgaon', startingBid: 500, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Amravati', city: 'Amravati', startingBid: 500, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Nanded', city: 'Nanded', startingBid: 500, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Latur', city: 'Latur', startingBid: 500, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Ahilyanagar', city: 'Shirdi', startingBid: 500, minBidIncrement: 50 },
  { level: 'CITY', state: 'Maharashtra', district: 'Ahilyanagar', city: 'Kopargaon', startingBid: 400, minBidIncrement: 50 },
  // Sample villages under Sangamner (ready when admin enables VILLAGE level)
  { level: 'VILLAGE', state: 'Maharashtra', district: 'Ahilyanagar', city: 'Sangamner', village: 'Ghulewadi', startingBid: 300, minBidIncrement: 25 },
  { level: 'VILLAGE', state: 'Maharashtra', district: 'Ahilyanagar', city: 'Sangamner', village: 'Nimgaon Jali', startingBid: 300, minBidIncrement: 25 },
  { level: 'VILLAGE', state: 'Maharashtra', district: 'Ahilyanagar', city: 'Sangamner', village: 'Talegaon Dighe', startingBid: 300, minBidIncrement: 25 },
  // Gujarat
  { level: 'CITY', state: 'Gujarat', district: 'Ahmedabad', city: 'Ahmedabad', startingBid: 1000, minBidIncrement: 100 },
  { level: 'CITY', state: 'Gujarat', district: 'Surat', city: 'Surat', startingBid: 900, minBidIncrement: 100 },
  { level: 'CITY', state: 'Gujarat', district: 'Vadodara', city: 'Vadodara', startingBid: 700, minBidIncrement: 50 },
  { level: 'CITY', state: 'Gujarat', district: 'Rajkot', city: 'Rajkot', startingBid: 600, minBidIncrement: 50 },
  // Delhi & NCR
  { level: 'CITY', state: 'Delhi', district: 'Central Delhi', city: 'Delhi', startingBid: 1500, minBidIncrement: 100 },
  { level: 'CITY', state: 'Haryana', district: 'Gurugram', city: 'Gurugram', startingBid: 1000, minBidIncrement: 100 },
  { level: 'CITY', state: 'Uttar Pradesh', district: 'Gautam Buddha Nagar', city: 'Noida', startingBid: 900, minBidIncrement: 100 },
  // Major India Cities across States
  { level: 'CITY', state: 'Karnataka', district: 'Bengaluru Urban', city: 'Bengaluru', startingBid: 1200, minBidIncrement: 100 },
  { level: 'CITY', state: 'Karnataka', district: 'Mysuru', city: 'Mysuru', startingBid: 600, minBidIncrement: 50 },
  { level: 'CITY', state: 'Telangana', district: 'Hyderabad', city: 'Hyderabad', startingBid: 1100, minBidIncrement: 100 },
  { level: 'CITY', state: 'Tamil Nadu', district: 'Chennai', city: 'Chennai', startingBid: 1100, minBidIncrement: 100 },
  { level: 'CITY', state: 'Tamil Nadu', district: 'Coimbatore', city: 'Coimbatore', startingBid: 700, minBidIncrement: 50 },
  { level: 'CITY', state: 'Rajasthan', district: 'Jaipur', city: 'Jaipur', startingBid: 800, minBidIncrement: 50 },
  { level: 'CITY', state: 'Rajasthan', district: 'Udaipur', city: 'Udaipur', startingBid: 600, minBidIncrement: 50 },
  { level: 'CITY', state: 'Madhya Pradesh', district: 'Indore', city: 'Indore', startingBid: 800, minBidIncrement: 50 },
  { level: 'CITY', state: 'Madhya Pradesh', district: 'Bhopal', city: 'Bhopal', startingBid: 700, minBidIncrement: 50 },
  { level: 'CITY', state: 'Uttar Pradesh', district: 'Lucknow', city: 'Lucknow', startingBid: 800, minBidIncrement: 50 },
  { level: 'CITY', state: 'Uttar Pradesh', district: 'Varanasi', city: 'Varanasi', startingBid: 700, minBidIncrement: 50 },
  { level: 'CITY', state: 'Uttar Pradesh', district: 'Prayagraj', city: 'Prayagraj', startingBid: 600, minBidIncrement: 50 },
  { level: 'CITY', state: 'West Bengal', district: 'Kolkata', city: 'Kolkata', startingBid: 1100, minBidIncrement: 100 },
  { level: 'CITY', state: 'Bihar', district: 'Patna', city: 'Patna', startingBid: 700, minBidIncrement: 50 },
  { level: 'CITY', state: 'Punjab', district: 'Ludhiana', city: 'Ludhiana', startingBid: 700, minBidIncrement: 50 },
  { level: 'CITY', state: 'Chandigarh', district: 'Chandigarh', city: 'Chandigarh', startingBid: 800, minBidIncrement: 50 },
  { level: 'CITY', state: 'Odisha', district: 'Khordha', city: 'Bhubaneswar', startingBid: 600, minBidIncrement: 50 },
  { level: 'CITY', state: 'Kerala', district: 'Ernakulam', city: 'Kochi', startingBid: 800, minBidIncrement: 50 },
  { level: 'CITY', state: 'Assam', district: 'Kamrup Metro', city: 'Guwahati', startingBid: 600, minBidIncrement: 50 },
  // State & District entries ready for switching geo levels
  { level: 'STATE', state: 'Maharashtra', district: 'All Districts', city: 'Maharashtra', startingBid: 3000, minBidIncrement: 250 },
  { level: 'DISTRICT', state: 'Maharashtra', district: 'Ahilyanagar', city: 'Ahilyanagar District', startingBid: 1200, minBidIncrement: 100 },
  { level: 'DISTRICT', state: 'Maharashtra', district: 'Nashik', city: 'Nashik District', startingBid: 1500, minBidIncrement: 100 },
  { level: 'DISTRICT', state: 'Maharashtra', district: 'Pune', city: 'Pune District', startingBid: 2000, minBidIncrement: 100 },
];

export const DEFAULT_AD_NOTIFICATION_RULES: Array<{
  eventKey: string;
  cooldownSec: number;
  titleEn: string;
  bodyEn: string;
  titleHi: string;
  bodyHi: string;
  titleMr: string;
  bodyMr: string;
}> = [
  {
    eventKey: 'BID_PLACED',
    cooldownSec: 0,
    titleEn: 'Bid Confirmed — Rank #{{rank}} in {{city}}',
    bodyEn: 'Your bid of ₹{{amount}} for "{{businessName}}" is confirmed at Rank #{{rank}}.',
    titleHi: 'बोली कन्फर्म — {{city}} में रैंक #{{rank}}',
    bodyHi: '"{{businessName}}" के लिए आपकी ₹{{amount}} की बोली रैंक #{{rank}} पर दर्ज हो गई है।',
    titleMr: 'बोली निश्चित — {{city}} मध्ये रँक #{{rank}}',
    bodyMr: '"{{businessName}}" साठी तुमची ₹{{amount}} ची बोली रँक #{{rank}} वर नोंदवली गेली आहे.',
  },
  {
    eventKey: 'RANK_UP',
    cooldownSec: 60,
    titleEn: 'Ranking Improved — Now #{{rank}} in {{city}}',
    bodyEn: 'Great! "{{businessName}}" moved up to Rank #{{rank}} in the {{city}} auction.',
    titleHi: 'रैंकिंग बढ़ी — अब {{city}} में #{{rank}}',
    bodyHi: 'बढ़िया! "{{businessName}}" अब {{city}} नीलामी में रैंक #{{rank}} पर पहुँच गया है।',
    titleMr: 'रँक सुधारला — आता {{city}} मध्ये #{{rank}}',
    bodyMr: 'छान! "{{businessName}}" आता {{city}} लिलावात रँक #{{rank}} वर पोहोचले आहे.',
  },
  {
    eventKey: 'OUTBID',
    cooldownSec: 90,
    titleEn: 'You Have Been Outbid in {{city}}',
    bodyEn: 'Your advertisement moved down to Rank #{{rank}} in {{city}}. Another advertiser placed a higher bid. Increase your bid to improve your position.',
    titleHi: '{{city}} में आपसे बड़ी बोली लग गई है',
    bodyHi: 'आपका विज्ञापन {{city}} नीलामी में रैंक #{{rank}} पर आ गया है। स्थिति सुधारने के लिए नई बोली लगाएं।',
    titleMr: '{{city}} मध्ये तुमच्यापेक्षा मोठी बोली लागली आहे',
    bodyMr: 'तुमची जाहिरात {{city}} लिलावात रँक #{{rank}} वर आली आहे. स्थान सुधारण्यासाठी बोली वाढवा.',
  },
  {
    eventKey: 'RANK_DOWN',
    cooldownSec: 120,
    titleEn: 'Your Advertisement Rank Changed (#{{rank}})',
    bodyEn: 'Your advertisement "{{businessName}}" in {{city}} is now at Rank #{{rank}}.',
    titleHi: 'आपके विज्ञापन की रैंक बदली (#{{rank}})',
    bodyHi: '{{city}} में "{{businessName}}" की नई रैंक #{{rank}} है।',
    titleMr: 'तुमच्या जाहिरातीचा रँक बदलला (#{{rank}})',
    bodyMr: '{{city}} मधील "{{businessName}}" चा नवीन रँक #{{rank}} आहे.',
  },
  {
    eventKey: 'ENTERED_TOP_50',
    cooldownSec: 60,
    titleEn: 'You Are Currently Eligible (Top 50 — #{{rank}})',
    bodyEn: '"{{businessName}}" entered the Top 50 eligible slots in {{city}} at Rank #{{rank}}.',
    titleHi: 'आप टॉप 50 में शामिल हो गए हैं (#{{rank}})',
    bodyHi: '"{{businessName}}" {{city}} के टॉप 50 पात्र स्लॉट में रैंक #{{rank}} पर शामिल हो गया है।',
    titleMr: 'तुम्ही टॉप 50 मध्ये पात्र ठरला आहात (#{{rank}})',
    bodyMr: '"{{businessName}}" {{city}} मधील टॉप 50 पात्र स्लॉटमध्ये रँक #{{rank}} वर आले आहे.',
  },
  {
    eventKey: 'OUTSIDE_TOP_50',
    cooldownSec: 60,
    titleEn: 'Outside Top 50 in {{city}}',
    bodyEn: 'Your advertisement is currently outside the Top 50 slots in {{city}} (Rank #{{rank}}). Place a higher bid to re-enter before the auction closes.',
    titleHi: '{{city}} में टॉप 50 से बाहर',
    bodyHi: 'आपका विज्ञापन अभी {{city}} के टॉप 50 स्लॉट से बाहर है (रैंक #{{rank}})। नीलामी समाप्त होने से पहले बोली बढ़ाएं।',
    titleMr: '{{city}} मध्ये टॉप 50 मधून बाहेर',
    bodyMr: 'तुमची जाहिरात सध्या {{city}} च्या टॉप 50 स्लॉटमधून बाहेर आहे (रँक #{{rank}}). लिलाव संपण्यापूर्वी मोठी बोली लावा.',
  },
  {
    eventKey: 'REACHED_TOP_5',
    cooldownSec: 60,
    titleEn: 'Top 5 Home Banner Opportunity (#{{rank}})!',
    bodyEn: 'Congratulations! "{{businessName}}" reached Rank #{{rank}} in {{city}} for Home Page sliding banner placement.',
    titleHi: 'टॉप 5 होम बैनर में जगह मिली (#{{rank}})!',
    bodyHi: 'बधाई हो! "{{businessName}}" {{city}} में होम पेज स्लाइडिंग बैनर के लिए रैंक #{{rank}} पर है।',
    titleMr: 'टॉप 5 होम बॅनरची संधी मिळाली (#{{rank}})!',
    bodyMr: 'अभिनंदन! "{{businessName}}" {{city}} मध्ये होम पेज स्लायडिंग बॅनरसाठी रँक #{{rank}} वर आहे.',
  },
  {
    eventKey: 'AUCTION_ENDING_SOON',
    cooldownSec: 300,
    titleEn: 'Auction Closing Soon in {{city}}',
    bodyEn: 'The {{city}} advertisement auction is closing soon. Review your rank before the deadline.',
    titleHi: '{{city}} नीलामी जल्द समाप्त हो रही है',
    bodyHi: '{{city}} विज्ञापन नीलामी जल्द बंद होने वाली है। समय सीमा से पहले अपनी रैंक जांचें।',
    titleMr: '{{city}} लिलाव लवकरच संपत आहे',
    bodyMr: '{{city}} जाहिरात लिलाव लवकरच बंद होत आहे. अंतिम वेळेपूर्वी तुमचा रँक तपासा.',
  },
  {
    eventKey: 'AUCTION_CLOSED',
    cooldownSec: 0,
    titleEn: 'Auction Closed — Final Ranking Announced',
    bodyEn: 'Bidding has closed for {{city}}. Provisional ranking for "{{businessName}}" is #{{rank}}.',
    titleHi: '{{city}} नीलामी समाप्त — अंतिम रैंकिंग घोषित',
    bodyHi: '{{city}} के लिए बोली बंद हो गई है। "{{businessName}}" की रैंक #{{rank}} है।',
    titleMr: '{{city}} लिलाव समाप्त — अंतिम रँकिंग जाहीर',
    bodyMr: '{{city}} साठी बोली बंद झाली आहे. "{{businessName}}" चा रँक #{{rank}} आहे.',
  },
  {
    eventKey: 'WINNER_CONFIRMED',
    cooldownSec: 0,
    titleEn: 'Congratulations! You Won Slot #{{rank}} in {{city}}',
    bodyEn: 'Congratulations! Your advertisement has secured Slot #{{rank}} in {{city}}. Complete payment verification to go live.',
    titleHi: 'बधाई हो! आपने {{city}} में स्लॉट #{{rank}} जीता',
    bodyHi: 'बधाई हो! आपके विज्ञापन को {{city}} में स्लॉट #{{rank}} मिला है। लाइव होने के लिए भुगतान पूरा करें।',
    titleMr: 'अभिनंदन! तुम्ही {{city}} मध्ये स्लॉट #{{rank}} जिंकला',
    bodyMr: 'अभिनंदन! तुमच्या जाहिरातीने {{city}} मध्ये स्लॉट #{{rank}} मिळवला आहे. लाइव्ह होण्यासाठी पेमेंट पूर्ण करा.',
  },
  {
    eventKey: 'AD_APPROVED',
    cooldownSec: 0,
    titleEn: 'Advertisement Approved — {{city}}',
    bodyEn: 'Your advertisement "{{title}}" has been verified and approved by Admin.',
    titleHi: 'विज्ञापन स्वीकृत — {{city}}',
    bodyHi: 'आपका विज्ञापन "{{title}}" एडमिन द्वारा सत्यापित और स्वीकृत कर दिया गया है।',
    titleMr: 'जाहिरात मंजूर — {{city}}',
    bodyMr: 'तुमची जाहिरात "{{title}}" ॲडमिनकडून तपासून मंजूर करण्यात आली आहे.',
  },
  {
    eventKey: 'AD_LIVE',
    cooldownSec: 0,
    titleEn: 'Your Advertisement Is Now LIVE in {{city}}!',
    bodyEn: 'Your advertisement is now LIVE! Customers in {{city}} can view "{{businessName}}" and your offer.',
    titleHi: 'आपका विज्ञापन अब {{city}} में लाइव है!',
    bodyHi: 'आपका विज्ञापन अब लाइव है! {{city}} के ग्राहक "{{businessName}}" का ऑफर देख सकते हैं।',
    titleMr: 'तुमची जाहिरात आता {{city}} मध्ये लाइव्ह झाली आहे!',
    bodyMr: 'तुमची जाहिरात आता लाइव्ह आहे! {{city}} मधील ग्राहक "{{businessName}}" ची ऑफर पाहू शकतात.',
  },
  {
    eventKey: 'AD_REJECTED',
    cooldownSec: 0,
    titleEn: 'Advertisement Rejected — Action Required',
    bodyEn: 'Your advertisement "{{title}}" was rejected: {{reason}}',
    titleHi: 'विज्ञापन अस्वीकृत',
    bodyHi: 'आपका विज्ञापन "{{title}}" अस्वीकृत हुआ: {{reason}}',
    titleMr: 'जाहिरात नाकारली गेली',
    bodyMr: 'तुमची जाहिरात "{{title}}" नाकारली गेली: {{reason}}',
  },
  {
    eventKey: 'REFUND_INITIATED',
    cooldownSec: 0,
    titleEn: 'Refund Request Created (₹{{amount}})',
    bodyEn: 'A refund request of ₹{{amount}} has been recorded for "{{title}}". Reason: {{reason}}',
    titleHi: 'रिफंड अनुरोध दर्ज (₹{{amount}})',
    bodyHi: '"{{title}}" के लिए ₹{{amount}} का रिफंड अनुरोध दर्ज किया गया है। कारण: {{reason}}',
    titleMr: 'परतावा विनंती नोंदवली (₹{{amount}})',
    bodyMr: '"{{title}}" साठी ₹{{amount}} ची परतावा विनंती नोंदवली आहे. कारण: {{reason}}',
  },
  {
    eventKey: 'REFUND_APPROVED',
    cooldownSec: 0,
    titleEn: 'Refund Approved & Processing (₹{{amount}})',
    bodyEn: 'Your refund of ₹{{amount}} has been approved ({{reason}}). Ref: {{ref}}',
    titleHi: 'रिफंड स्वीकृत (₹{{amount}})',
    bodyHi: 'आपका ₹{{amount}} का रिफंड स्वीकृत हो गया है। संदर्भ: {{ref}}',
    titleMr: 'परतावा मंजूर (₹{{amount}})',
    bodyMr: 'तुमचा ₹{{amount}} चा परतावा मंजूर झाला आहे. संदर्भ: {{ref}}',
  },
  {
    eventKey: 'AD_EXPIRING',
    cooldownSec: 3600,
    titleEn: 'Advertisement Expiring Soon in {{city}}',
    bodyEn: 'Your live advertisement "{{title}}" in {{city}} will expire soon.',
    titleHi: '{{city}} में विज्ञापन जल्द समाप्त होगा',
    bodyHi: '{{city}} में आपका विज्ञापन "{{title}}" जल्द समाप्त होने वाला है।',
    titleMr: '{{city}} मधील जाहिरात लवकरच संपणार आहे',
    bodyMr: '{{city}} मधील तुमची जाहिरात "{{title}}" लवकरच समाप्त होणार आहे.',
  },
  {
    eventKey: 'AD_EXPIRED',
    cooldownSec: 0,
    titleEn: 'Advertisement Campaign Completed',
    bodyEn: 'Your advertisement "{{title}}" in {{city}} has expired and moved out of live rotation.',
    titleHi: 'विज्ञापन अभियान समाप्त हुआ',
    bodyHi: '{{city}} में आपका विज्ञापन "{{title}}" अब समाप्त हो गया है।',
    titleMr: 'जाहिरात मोहीम पूर्ण झाली',
    bodyMr: '{{city}} मधील तुमची जाहिरात "{{title}}" आता समाप्त झाली आहे.',
  },
];

export const DEFAULT_AD_CATEGORIES: Array<{
  kind: 'BUSINESS' | 'OFFER';
  nameEn: string;
  nameHi: string;
  nameMr: string;
  sortOrder: number;
}> = [
  { kind: 'BUSINESS', nameEn: 'Kirana & Supermarket', nameHi: 'किराना व सुपरमार्केट', nameMr: 'किराणा व सुपरमार्केट', sortOrder: 1 },
  { kind: 'BUSINESS', nameEn: 'Electronics & Mobile', nameHi: 'इलेक्ट्रॉनिक्स व मोबाइल', nameMr: 'इलेक्ट्रॉनिक्स व मोबाईल', sortOrder: 2 },
  { kind: 'BUSINESS', nameEn: 'Clothing & Garments', nameHi: 'कपड़ा व गारमेंट्स', nameMr: 'कापड व गारमेंट्स', sortOrder: 3 },
  { kind: 'BUSINESS', nameEn: 'Medical & Pharmacy', nameHi: 'मेडिकल व फार्मेसी', nameMr: 'मेडिकल व फार्मसी', sortOrder: 4 },
  { kind: 'BUSINESS', nameEn: 'Hotel & Restaurant', nameHi: 'होटल व रेस्टोरेंट', nameMr: 'हॉटेल व रेस्टॉरंट', sortOrder: 5 },
  { kind: 'BUSINESS', nameEn: 'Hardware & Paints', nameHi: 'हार्डवेयर व पेंट्स', nameMr: 'हार्डवेअर व पेंट्स', sortOrder: 6 },
  { kind: 'BUSINESS', nameEn: 'Jewellery & Gifts', nameHi: 'ज्वेलरी व गिफ्ट्स', nameMr: 'ज्वेलरी व गिफ्ट्स', sortOrder: 7 },
  { kind: 'BUSINESS', nameEn: 'Education & Coaching', nameHi: 'शिक्षा व कोचिंग', nameMr: 'शिक्षण व कोचिंग', sortOrder: 8 },
  { kind: 'BUSINESS', nameEn: 'Agriculture & Dairy', nameHi: 'कृषि व डेयरी', nameMr: 'शेती व दुग्धव्यवसाय', sortOrder: 9 },
  { kind: 'BUSINESS', nameEn: 'Other Local Business', nameHi: 'अन्य स्थानीय व्यवसाय', nameMr: 'इतर स्थानिक व्यवसाय', sortOrder: 10 },
  { kind: 'OFFER', nameEn: 'Flat Discount %', nameHi: 'फ्लैट छूट %', nameMr: 'थेट सूट %', sortOrder: 1 },
  { kind: 'OFFER', nameEn: 'Festive Dhamaka', nameHi: 'त्योहार धमाका', nameMr: 'सण धमाका ऑफर', sortOrder: 2 },
  { kind: 'OFFER', nameEn: 'Buy 1 Get 1', nameHi: '1 खरीदें 1 मुफ्त', nameMr: '१ घ्या १ मोफत', sortOrder: 3 },
  { kind: 'OFFER', nameEn: 'Combo Deal', nameHi: 'कॉम्बो डील', nameMr: 'कॉम्बो डील', sortOrder: 4 },
  { kind: 'OFFER', nameEn: 'Wholesale Special', nameHi: 'होलसेल स्पेशल', nameMr: 'होलसेल स्पेशल', sortOrder: 5 },
];
