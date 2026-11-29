import divisions from '@/data/vnDivisionsV2.json';

type Ward = string;
interface Province { n: string; fn: string; c: number; w: Ward[] }

const provinces: Province[] = divisions as Province[];

function removeDiacritics(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function normalize(str: string): string {
  return removeDiacritics(str).toLowerCase().trim();
}

const PROVINCE_ABBREVS: Record<string, string> = {
  'tphcm': 'Ho Chi Minh',
  'tp.hcm': 'Ho Chi Minh',
  'tp hcm': 'Ho Chi Minh',
  'tp. hcm': 'Ho Chi Minh',
  'tp.ho chi minh': 'Ho Chi Minh',
  'tp. ho chi minh': 'Ho Chi Minh',
  'thanh pho ho chi minh': 'Ho Chi Minh',
  'sai gon': 'Ho Chi Minh',
  'sg': 'Ho Chi Minh',
  'hn': 'Ha Noi',
  'ha noi': 'Ha Noi',
  'thanh pho ha noi': 'Ha Noi',
  'hp': 'Hai Phong',
  'hai phong': 'Hai Phong',
  'dn': 'Da Nang',
  'da nang': 'Da Nang',
  'ct': 'Can Tho',
  'can tho': 'Can Tho',
  'hue': 'Huế',
  'thanh pho hue': 'Huế',
};

function wordBoundaryMatch(haystack: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(haystack);
}

function stripPrefix(name: string): string {
  return name
    .replace(/^(Thành phố |Tỉnh |Quận |Huyện |Thị xã |Phường |Xã |Thị trấn |Tp\.\s*|TP\.\s*)/i, '')
    .trim();
}

let _provinceMap: Map<string, Province> | null = null;
function getProvinceMap(): Map<string, Province> {
  if (_provinceMap) return _provinceMap;
  _provinceMap = new Map();
  for (const p of provinces) {
    _provinceMap.set(normalize(p.fn), p);
    _provinceMap.set(normalize(p.n), p);
    _provinceMap.set(normalize(stripPrefix(p.fn)), p);
  }
  for (const [abbr, normalized] of Object.entries(PROVINCE_ABBREVS)) {
    const found = provinces.find(p => normalize(p.n) === normalized.toLowerCase());
    if (found) _provinceMap.set(abbr, found);
  }
  return _provinceMap;
}

function expandAbbreviations(text: string): string {
  return text
    .replace(/\.p\.\s*/gi, 'Phường ')
    .replace(/\.q\.\s*/gi, 'Quận ')
    .replace(/\bQ\.?\s*(\d+)\b/gi, 'Quận $1')
    .replace(/(?<![a-zà-ỹ])P\.?\s+(?=[A-ZÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ])/gi, 'Phường ')
    .replace(/(?<![a-zà-ỹ])H\.?\s+(?=[A-ZÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ])/gi, 'Huyện ')
    .replace(/\bTX\.?\s+(?=[A-ZÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ])/gi, 'Thị xã ')
    .replace(/\bTT\.?\s+(?=[A-ZÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ])/gi, 'Thị trấn ')
    .replace(/\bTP\.?\s+(?!HCM|hcm)(?=[A-ZÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ])/gi, 'Thành phố ')
    .trim();
}

function splitOnAdminKeywords(token: string): string[] {
  const match = token.match(/\s+(phường|xã|thị\s+trấn|quận|huyện|thị\s+xã|tỉnh|thành\s+phố)\s+/i);
  if (match && match.index && match.index > 0) {
    return [token.slice(0, match.index).trim(), token.slice(match.index).trim()].filter(Boolean);
  }
  return [token];
}

function tokenize(address: string): string[] {
  const parts: string[] = [];
  const parenContent = address.match(/\(([^)]+)\)/g);
  if (parenContent) {
    for (const p of parenContent) {
      parts.push(p.replace(/[()]/g, '').trim());
    }
  }
  const main = address.replace(/\([^)]*\)/g, ',');
  const mainParts = main.split(/[,\-–]+/).map(t => t.trim()).filter(Boolean);
  const splitParts = mainParts.flatMap(splitOnAdminKeywords);
  return [...splitParts, ...parts];
}

function stripHouseNumber(token: string): string {
  // Remove leading house number (e.g. "27/71/20R4 Điện Biên Phủ" → "Điện Biên Phủ")
  return token.replace(/^[\d\/\.\-\w]*\d\s+/, '').trim();
}

function matchProvince(tokens: string[]): { province: Province; tokenIndex: number } | null {
  const pMap = getProvinceMap();

  const tryMatch = (norm: string, token: string, i: number) => {
    if (pMap.has(norm)) return { province: pMap.get(norm)!, tokenIndex: i };
    const noSpace = norm.replace(/\s+/g, '');
    if (pMap.has(noSpace)) return { province: pMap.get(noSpace)!, tokenIndex: i };
    const noDot = norm.replace(/\./g, '').replace(/\s+/g, '');
    if (pMap.has(noDot)) return { province: pMap.get(noDot)!, tokenIndex: i };
    const stripped = normalize(stripPrefix(token));
    if (stripped && pMap.has(stripped)) return { province: pMap.get(stripped)!, tokenIndex: i };
    return null;
  };

  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i].trim();
    const norm = normalize(token);
    // Try exact match first
    const exact = tryMatch(norm, token, i);
    if (exact) return exact;
    // If token starts with number, strip house number and retry
    if (/^\d/.test(token)) {
      const cleaned = stripHouseNumber(token);
      if (cleaned && cleaned !== token) {
        const retry = tryMatch(normalize(cleaned), cleaned, i);
        if (retry) return retry;
      }
    }
  }

  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i].trim();
    const norms = [normalize(token)];
    if (/^\d/.test(token)) {
      const cleaned = stripHouseNumber(token);
      if (cleaned && cleaned !== token) norms.push(normalize(cleaned));
    }
    for (const norm of norms) {
      for (const p of provinces) {
        const pNorm = normalize(p.n);
        if (pNorm.length >= 4 && wordBoundaryMatch(norm, pNorm)) {
          return { province: p, tokenIndex: i };
        }
      }
      // Check abbreviations (e.g. "TPHCM") embedded in longer tokens
      for (const [abbr, ] of Object.entries(PROVINCE_ABBREVS)) {
        if (abbr.length >= 2 && wordBoundaryMatch(norm, abbr)) {
          const found = pMap.get(abbr);
          if (found) return { province: found, tokenIndex: i };
        }
      }
    }
  }

  return null;
}

function matchWardInTokenFull(token: string, wards: Ward[]): string | null {
  const norm = normalize(token);
  for (const w of wards) {
    const wNorm = normalize(w);
    if (norm === wNorm) return w;
  }
  return null;
}

function matchWardInTokenExact(token: string, wards: Ward[]): string | null {
  const norm = normalize(token);
  const stripped = normalize(stripPrefix(token));

  for (const w of wards) {
    const wNorm = normalize(w);
    const wStripped = normalize(stripPrefix(w));

    if (norm === wNorm || norm === wStripped || stripped === wStripped || stripped === wNorm) {
      return w;
    }
  }

  return null;
}

function matchWardInTokenFuzzy(token: string, wards: Ward[]): string | null {
  const norm = normalize(token);
  const stripped = normalize(stripPrefix(token));

  for (const w of wards) {
    const wStripped = normalize(stripPrefix(w));

    if (wStripped.length >= 1 && (norm.includes(wStripped) || stripped.includes(wStripped))) {
      if (wStripped.length < 4 && /^\d+$/.test(wStripped)) {
        const wardPattern = new RegExp(`(?:phuong|p\\.?)\\s*${wStripped}(?:\\s|$|,)`, 'i');
        if (wardPattern.test(norm)) return w;
      } else if (wStripped.length >= 4) {
        // Require word-boundary match to avoid false positives
        // e.g. "uong bi" should NOT match inside "phuong binh tan"
        const wbRegex = new RegExp(`(?:^|\\s)${wStripped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`);
        if (wbRegex.test(norm) || wbRegex.test(stripped)) {
          return w;
        }
      }
    }
  }

  return null;
}

function matchWardInToken(token: string, wards: Ward[]): string | null {
  return matchWardInTokenExact(token, wards) ?? matchWardInTokenFuzzy(token, wards);
}

function matchWard(tokens: string[], wards: Ward[], usedIndices: Set<number>): string | null {
  // Pass 1: exact match on non-used tokens
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (usedIndices.has(i)) continue;
    const result = matchWardInTokenExact(tokens[i].trim(), wards);
    if (result) return result;
  }
  // Pass 2: exact match on used tokens
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (!usedIndices.has(i)) continue;
    const result = matchWardInTokenExact(tokens[i].trim(), wards);
    if (result) return result;
  }
  // Pass 3: fuzzy on tokens with explicit ward prefix (phường/xã/thị trấn) — high confidence
  const wardPrefixRe = /(?:^|\s)(?:phường|xã|thị\s*trấn)\s+/i;
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (wardPrefixRe.test(tokens[i])) {
      const result = matchWardInTokenFuzzy(tokens[i].trim(), wards);
      if (result) return result;
    }
  }
  // Pass 4: fuzzy on non-used tokens
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (usedIndices.has(i)) continue;
    const result = matchWardInTokenFuzzy(tokens[i].trim(), wards);
    if (result) return result;
  }
  // Pass 5: fuzzy on used tokens
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (!usedIndices.has(i)) continue;
    const result = matchWardInTokenFuzzy(tokens[i].trim(), wards);
    if (result) return result;
  }
  return null;
}

function matchWardInTokenSuffix(token: string, wards: Ward[]): string | null {
  const norm = normalize(token);
  const stripped = normalize(stripPrefix(token));

  for (const w of wards) {
    const wNorm = normalize(w);
    const wStripped = normalize(stripPrefix(w));

    if (wStripped.length >= 4) {
      const suffixRegex = new RegExp(`(?:^|\\s)${wStripped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
      if (suffixRegex.test(norm) || suffixRegex.test(stripped)) {
        return w;
      }
      const fullSuffixRegex = new RegExp(`(?:^|\\s)${wNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
      if (fullSuffixRegex.test(norm)) {
        return w;
      }
    }
  }

  return null;
}

function matchWardGlobal(tokens: string[]): { province: Province; ward: string; tokenIndex: number } | null {
  // Pass 1: full name match (e.g. "phuong binh tan" === "phuong binh tan")
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i].trim();
    for (const p of provinces) {
      const result = matchWardInTokenFull(token, p.w);
      if (result) return { province: p, ward: result, tokenIndex: i };
    }
  }
  // Pass 2: stripped exact matches (e.g. "binh tan" === "binh tan")
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i].trim();
    for (const p of provinces) {
      const result = matchWardInTokenExact(token, p.w);
      if (result) return { province: p, ward: result, tokenIndex: i };
    }
  }
  // Pass 3: suffix match (ward name at end of token, avoids mid-string false positives)
  // Collect all candidates and prefer province with most ward hits across all tokens
  const candidates: { province: Province; ward: string; tokenIndex: number }[] = [];
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i].trim();
    for (const p of provinces) {
      const result = matchWardInTokenSuffix(token, p.w);
      if (result) candidates.push({ province: p, ward: result, tokenIndex: i });
    }
  }
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  // Count how many distinct wards from each province appear across all tokens
  const provinceHits = new Map<number, number>();
  const allText = tokens.map(t => normalize(t)).join(' ');
  for (const c of candidates) {
    let hits = 0;
    for (const w of c.province.w) {
      const wStripped = normalize(stripPrefix(w));
      if (wStripped.length >= 4 && wordBoundaryMatch(allText, wStripped)) {
        hits++;
      }
    }
    provinceHits.set(c.province.c, hits);
  }
  candidates.sort((a, b) => (provinceHits.get(b.province.c) ?? 0) - (provinceHits.get(a.province.c) ?? 0));
  return candidates[0];
}

export interface AddressLookupResult {
  province: string;
  ward: string;
  district: string;
}

function formatProvinceName(p: Province): string {
  const centralCities = ['Hà Nội', 'Hồ Chí Minh', 'Đà Nẵng', 'Hải Phòng', 'Cần Thơ', 'Huế'];
  if (centralCities.includes(p.n)) return `TP. ${p.n}`;
  return p.n;
}

function findProvince(name: string): Province | undefined {
  const stripped = name.startsWith('TP. ') ? name.slice(4) : name;
  return provinces.find(pr => pr.n === stripped || pr.n === name);
}

function extractDistrictFromAddress(address: string): string {
  const patterns = [
    /(?:Quận\s*)(\d+)/i,
    /(Quận\s+[A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*(?:\s+[A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*)*)/i,
    /(Huyện\s+[A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*(?:\s+[A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*)*)/i,
    /(Thành\s+phố\s+[A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*(?:\s+[A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*)*)/i,
    /(Thị\s+xã\s+[A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*(?:\s+[A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*)*)/i,
  ];
  for (const re of patterns) {
    const m = address.match(re);
    if (m) {
      if (/^Quận\s*\d+$/i.test(m[0])) return m[0].replace(/\s+/g, ' ').trim();
      return m[1]?.trim() || m[0].trim();
    }
  }
  return '';
}

function extractDistrictFromWard(wardName: string): string {
  // "Phường 3 Bảo Lộc" → "Bảo Lộc"
  const numMatch = wardName.match(/^(?:Phường|Xã|Thị trấn)\s+\d+\s+(.+)$/);
  if (numMatch) return numMatch[1].trim();
  // "Phường Lâm Viên - Đà Lạt" → "Đà Lạt"
  const dashMatch = wardName.match(/^(?:Phường|Xã|Thị trấn)\s+.+\s+-\s+(.+)$/);
  if (dashMatch) return dashMatch[1].trim();
  return '';
}

// Strip embedded district from ward name: "Phường 3 Bảo Lộc" → "Phường 3"
export function stripDistrictFromWard(wardName: string): string {
  // "Phường 3 Bảo Lộc" → "Phường 3"
  const numMatch = wardName.match(/^((?:Phường|Xã|Thị trấn)\s+\d+)\s+.+$/);
  if (numMatch) return numMatch[1].trim();
  // "Phường Lâm Viên - Đà Lạt" → "Phường Lâm Viên"
  const dashMatch = wardName.match(/^((?:Phường|Xã|Thị trấn)\s+.+?)\s+-\s+.+$/);
  if (dashMatch) return dashMatch[1].trim();
  return wardName;
}

export function lookupAddress(address: string): AddressLookupResult {
  const empty: AddressLookupResult = { province: '', ward: '', district: '' };
  if (!address || !address.trim()) return empty;

  const expanded = expandAbbreviations(address);
  const tokens = tokenize(expanded);

  if (tokens.length === 0) return empty;

  const result: AddressLookupResult = { province: '', ward: '', district: '' };

  const pMatch = matchProvince(tokens);

  if (pMatch) {
    result.province = formatProvinceName(pMatch.province);
    const usedIndices = new Set([pMatch.tokenIndex]);
    const ward = matchWard(tokens, pMatch.province.w, usedIndices);
    if (ward) {
      result.ward = ward;
    } else {
      // Province matched but no ward in it → likely street name (e.g. "Điện Biên Phủ")
      // Use ward-based detection to find correct province
      const globalMatch = matchWardGlobal(tokens);
      if (globalMatch) {
        result.province = formatProvinceName(globalMatch.province);
        result.ward = globalMatch.ward;
      }
    }
  } else {
    const globalMatch = matchWardGlobal(tokens);
    if (!globalMatch) return empty;
    result.province = formatProvinceName(globalMatch.province);
    result.ward = globalMatch.ward;
  }

  // Extract district: first try from address text, then from matched ward name
  result.district = extractDistrictFromAddress(expanded);
  if (!result.district && result.ward) {
    result.district = extractDistrictFromWard(result.ward);
  }

  return result;
}

export function getFullProvinceName(storedName: string): string {
  if (!storedName) return '';
  const p = findProvince(storedName);
  return p ? p.fn : storedName;
}

export function getProvinceNames(): string[] {
  return provinces.map(formatProvinceName);
}

export function getWardNames(provinceName: string): string[] {
  const p = findProvince(provinceName);
  return p ? p.w : [];
}

// Old address detection
const OLD_PROVINCE_MAP: Record<string, string> = {
  'Hà Giang': 'Tuyên Quang',
  'Bắc Kạn': 'Thái Nguyên',
  'Yên Bái': 'Lào Cai',
  'Hoà Bình': 'Phú Thọ',
  'Hòa Bình': 'Phú Thọ',
  'Bắc Giang': 'Bắc Ninh',
  'Vĩnh Phúc': 'Phú Thọ',
  'Hải Dương': 'Hải Phòng',
  'Thái Bình': 'Hưng Yên',
  'Hà Nam': 'Ninh Bình',
  'Nam Định': 'Ninh Bình',
  'Quảng Bình': 'Quảng Trị',
  'Quảng Nam': 'Đà Nẵng',
  'Bình Định': 'Quảng Ngãi',
  'Phú Yên': 'Đắk Lắk',
  'Ninh Thuận': 'Khánh Hòa',
  'Bình Thuận': 'Lâm Đồng',
  'Kon Tum': 'Quảng Ngãi',
  'Đắk Nông': 'Lâm Đồng',
  'Bình Phước': 'Đồng Nai',
  'Bình Dương': 'Hồ Chí Minh',
  'Bà Rịa - Vũng Tàu': 'Hồ Chí Minh',
  'Bà Rịa Vũng Tàu': 'Hồ Chí Minh',
  'Long An': 'Tây Ninh',
  'Tiền Giang': 'Đồng Tháp',
  'Bến Tre': 'Vĩnh Long',
  'Trà Vinh': 'Vĩnh Long',
  'Kiên Giang': 'An Giang',
  'Hậu Giang': 'Cần Thơ',
  'Sóc Trăng': 'Cần Thơ',
  'Bạc Liêu': 'Cà Mau',
};

let _oldProvinceMap: Map<string, { oldName: string; newName: string }> | null = null;
function getOldProvinceMap() {
  if (_oldProvinceMap) return _oldProvinceMap;
  _oldProvinceMap = new Map();
  for (const [oldName, newName] of Object.entries(OLD_PROVINCE_MAP)) {
    _oldProvinceMap.set(normalize(oldName), { oldName, newName });
    _oldProvinceMap.set(normalize(`Tỉnh ${oldName}`), { oldName, newName });
  }
  return _oldProvinceMap;
}

export interface OldAddressWarning {
  oldProvince: string | null;
  newProvince: string | null;
  oldDistrict: string | null;
  message: string;
}

function extractOldDistrict(text: string): string | null {
  const match = text.match(/(?:Quận\s*|Q\.?\s*)(\d+)|(?:Quận|Huyện|Thị\s*xã)\s+([A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*(?:\s+[A-ZÀ-Ỹa-zà-ỹ][a-zà-ỹ]*)*)/i);
  if (match) return match[0].trim();
  return null;
}

export function detectOldAddress(address: string): OldAddressWarning | null {
  if (!address || !address.trim()) return null;

  const expanded = expandAbbreviations(address);
  const tokens = tokenize(expanded);
  const oldMap = getOldProvinceMap();

  let oldProvince: string | null = null;
  let newProvince: string | null = null;

  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i].trim();
    const norm = normalize(token);
    const stripped = normalize(stripPrefix(token));

    for (const key of [norm, stripped]) {
      if (oldMap.has(key)) {
        const val = oldMap.get(key)!;
        oldProvince = val.oldName;
        const p = provinces.find(pr => pr.n === val.newName);
        newProvince = p ? formatProvinceName(p) : val.newName;
        break;
      }
    }
    if (oldProvince) break;
  }

  const oldDistrict = extractOldDistrict(address);

  if (!oldProvince && !oldDistrict) return null;

  const parts: string[] = [];
  if (oldProvince) {
    parts.push(`"${oldProvince}" đã sát nhập vào "${newProvince}".`);
  }
  if (oldDistrict) {
    parts.push(`Cấp Quận/Huyện ("${oldDistrict}") không còn tồn tại sau sát nhập.`);
  }
  parts.push('Vui lòng xin lại địa chỉ mới từ khách hàng (chỉ cần Phường/Xã/Ấp + Tỉnh/TP).');

  return {
    oldProvince,
    newProvince,
    oldDistrict,
    message: parts.join(' '),
  };
}
