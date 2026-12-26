import { BOTTLES_PER_BOX, calculateTotalBottles } from './inventoryCount.js';

const NUMBER_WORDS = {
  zero: 0, shunya: 0,
  one: 1, ek: 1, aik: 1,
  two: 2, do: 2,
  three: 3, teen: 3, tin: 3,
  four: 4, char: 4, chaar: 4,
  five: 5, paanch: 5, panch: 5,
  six: 6, chhe: 6, che: 6, chhah: 6,
  seven: 7, saat: 7, sat: 7,
  eight: 8, aath: 8, ath: 8,
  nine: 9, nau: 9, no: 9,
  ten: 10, das: 10,
  eleven: 11, gyarah: 11,
  twelve: 12, barah: 12, baarah: 12,
  thirteen: 13, terah: 13,
  fourteen: 14, chaudah: 14,
  fifteen: 15, pandrah: 15,
  sixteen: 16, solah: 16,
  seventeen: 17, satrah: 17,
  eighteen: 18, atharah: 18,
  nineteen: 19, unnis: 19,
  twenty: 20, bees: 20, bis: 20,
  thirty: 30, tees: 30,
  forty: 40, chalis: 40,
  fifty: 50, pachas: 50
};

const BOX_UNITS = 'box|boxes|case|cases|carton|cartons|peti|petis|petti|crate|crates|baksa|boxe';
const BOTTLE_UNITS = 'bottle|bottles|botal|botals|bottal|btl|btls|loose|piece|pieces|pcs|pc|nag';

const normalizeText = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/(\d+)\s*(ml|l|ltr)\b/g, '$1$2')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const replaceSpokenNumbersInQuantityZone = (text) => {
  const words = text.split(/\s+/);
  return words
    .map((word, index) => {
      const clean = word.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (NUMBER_WORDS[clean] === undefined) return word;

      // Convert spoken number words only when adjacent to unit keywords or connectors
      // so words inside product names stay intact when possible.
      const prev = (words[index - 1] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const next = (words[index + 1] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const unitRegex = new RegExp(`^(${BOX_UNITS}|${BOTTLE_UNITS}|and|aur|plus)$`, 'i');
      if (unitRegex.test(next) || unitRegex.test(prev) || index === words.length - 1) {
        return String(NUMBER_WORDS[clean]);
      }
      return word;
    })
    .join(' ');
};

const levenshtein = (a, b) => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const matrix = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
};

export const matchProductByVoice = (productQuery, products = []) => {
  const normQuery = normalizeText(productQuery);
  if (!normQuery || !Array.isArray(products) || products.length === 0) {
    return { matchedProduct: null, confidence: 'none', candidates: [] };
  }

  const queryTokens = normQuery.split(' ').filter(Boolean);

  const scored = products
    .map((product) => {
      const normName = normalizeText(product.product_name);
      const nameTokens = normName.split(' ').filter(Boolean);

      if (normName === normQuery) {
        return { product, score: 1.0, exact: true };
      }

      let score = 0;
      if (normName.startsWith(normQuery) || normQuery.startsWith(normName)) {
        score = Math.max(score, 0.9);
      } else if (normName.includes(normQuery)) {
        score = Math.max(score, 0.82);
      }

      // Token overlap score
      const matchedTokens = queryTokens.filter((qt) =>
        nameTokens.some((nt) => nt === qt || nt.startsWith(qt) || levenshtein(nt, qt) <= 1)
      );
      const tokenRecall = matchedTokens.length / Math.max(1, queryTokens.length);
      const tokenPrecision = matchedTokens.length / Math.max(1, nameTokens.length);
      const blendedTokenScore = tokenRecall * 0.65 + tokenPrecision * 0.35;
      score = Math.max(score, blendedTokenScore * 0.92);

      // Whole-string fuzzy similarity
      const maxLen = Math.max(normName.length, normQuery.length);
      const editSim = 1 - levenshtein(normName, normQuery) / Math.max(1, maxLen);
      score = Math.max(score, editSim * 0.85);

      return { product, score, exact: false };
    })
    .filter((entry) => entry.score >= 0.4)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return { matchedProduct: null, confidence: 'none', candidates: [] };
  }

  const top = scored[0];
  const candidates = scored.slice(0, 4).map((s) => s.product);

  if (top.exact) {
    return { matchedProduct: top.product, confidence: 'high', candidates };
  }

  const second = scored[1];
  const isCloseTie = second && top.score - second.score < 0.08;

  if (top.score >= 0.78 && !isCloseTie) {
    return { matchedProduct: top.product, confidence: 'high', candidates };
  }

  if (isCloseTie || top.score < 0.65) {
    return {
      matchedProduct: top.score >= 0.65 ? top.product : null,
      confidence: 'ambiguous',
      candidates
    };
  }

  return { matchedProduct: top.product, confidence: 'medium', candidates };
};

export const parseVoiceStockSegment = (rawSegment, products = [], bottlesPerBox = BOTTLES_PER_BOX) => {
  const cleanedSegment = String(rawSegment || '').trim();
  if (!cleanedSegment) return null;

  const normalized = replaceSpokenNumbersInQuantityZone(cleanedSegment);
  const boxRegex = new RegExp(`(\\d+)\\s*(?:${BOX_UNITS})\\b`, 'gi');
  const bottleRegex = new RegExp(`(\\d+)\\s*(?:${BOTTLE_UNITS})\\b`, 'gi');

  let boxes = 0;
  let looseBottles = 0;
  let foundBoxUnit = false;
  let foundBottleUnit = false;

  const matchesToStrip = [];

  for (const m of normalized.matchAll(boxRegex)) {
    boxes += parseInt(m[1], 10);
    foundBoxUnit = true;
    matchesToStrip.push(m[0]);
  }

  for (const m of normalized.matchAll(bottleRegex)) {
    looseBottles += parseInt(m[1], 10);
    foundBottleUnit = true;
    matchesToStrip.push(m[0]);
  }

  let productCandidateText = normalized;
  matchesToStrip.forEach((snippet) => {
    productCandidateText = productCandidateText.replace(snippet, ' ');
  });

  // Fallback check if user spoke a trailing number without units (e.g. "Beer A 10")
  let trailingBareNumber = null;
  if (!foundBoxUnit && !foundBottleUnit) {
    const trailingMatch = productCandidateText.match(/^(.*?)\b(\d+)\s*$/);
    if (trailingMatch && trailingMatch[1].trim().length > 0) {
      productCandidateText = trailingMatch[1];
      trailingBareNumber = parseInt(trailingMatch[2], 10);
    }
  }

  productCandidateText = productCandidateText
    .replace(/\b(and|aur|plus|with|ke|ka|ki|hai|total|closing|stock)\b/gi, ' ')
    .replace(/[,:;.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const productMatch = matchProductByVoice(productCandidateText, products);

  const warnings = [];
  if (!foundBoxUnit && !foundBottleUnit) {
    if (trailingBareNumber !== null) {
      looseBottles = trailingBareNumber;
      warnings.push('No "boxes" or "bottles" unit heard — defaulted to loose bottles. Please verify.');
    } else {
      warnings.push('No stock quantity detected. Enter boxes/bottles manually.');
    }
  }
  if (productMatch.confidence === 'none') {
    warnings.push(`Could not recognize product "${productCandidateText || cleanedSegment}". Please select manually.`);
  } else if (productMatch.confidence === 'ambiguous') {
    warnings.push('Multiple matching products found — please confirm exact product.');
  } else if (productMatch.confidence === 'medium') {
    warnings.push('Approximate product match — please verify product name.');
  }

  const totalBottles = calculateTotalBottles(boxes, looseBottles, bottlesPerBox);

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    rawSegment: cleanedSegment,
    productQuery: productCandidateText,
    matchedProduct: productMatch.matchedProduct,
    productId: productMatch.matchedProduct?.id || '',
    confidence: productMatch.confidence,
    candidates: productMatch.candidates,
    boxes,
    looseBottles,
    totalBottles,
    hasQuantity: foundBoxUnit || foundBottleUnit || trailingBareNumber !== null,
    needsReview:
      !productMatch.matchedProduct ||
      productMatch.confidence === 'ambiguous' ||
      (!foundBoxUnit && !foundBottleUnit),
    warnings
  };
};

export const parseVoiceStockBatch = (transcript, products = [], bottlesPerBox = BOTTLES_PER_BOX) => {
  const raw = String(transcript || '').trim();
  if (!raw) return [];

  // Split by newlines, semicolons, periods between items, or spoken "next"/"then"
  const segments = raw
    .split(/(?:[\n;]+|\.\s+|\b(?:next|then|uske baad)\b)/i)
    .map((s) => s.trim())
    .filter(Boolean);

  return segments
    .map((seg) => parseVoiceStockSegment(seg, products, bottlesPerBox))
    .filter(Boolean);
};
