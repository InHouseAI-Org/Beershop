export const BOTTLES_PER_BOX = 24;

export const toSafeNonNegativeInt = (value) => {
  if (value === '' || value === null || value === undefined) return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.floor(parsed);
};

export const splitBottlesToBoxesAndLoose = (totalBottles, bottlesPerBox = BOTTLES_PER_BOX) => {
  const safeTotal = Math.max(0, Math.round(Number(totalBottles) || 0));
  const perBox = bottlesPerBox > 0 ? bottlesPerBox : BOTTLES_PER_BOX;
  return {
    closedBoxes: Math.floor(safeTotal / perBox),
    looseBottles: safeTotal % perBox
  };
};

export const calculateTotalBottles = (closedBoxes, looseBottles, bottlesPerBox = BOTTLES_PER_BOX) => {
  const boxes = toSafeNonNegativeInt(closedBoxes);
  const loose = toSafeNonNegativeInt(looseBottles);
  const perBox = bottlesPerBox > 0 ? bottlesPerBox : BOTTLES_PER_BOX;
  return boxes * perBox + loose;
};

/**
 * Evaluate a single product entry's counting status, totals, and validation errors.
 */
export const evaluateProductCount = (entry, bottlesPerBox = BOTTLES_PER_BOX) => {
  const opening = Number(entry?.openingStock ?? 0);
  const isCounted = Boolean(entry?.counted);
  const perBox = bottlesPerBox > 0 ? bottlesPerBox : BOTTLES_PER_BOX;

  const rawBoxes = entry?.closedBoxes;
  const rawLoose = entry?.looseBottles;
  const rawClosing = entry?.closingStock;

  const hasNegative =
    (rawBoxes !== '' && rawBoxes !== undefined && rawBoxes !== null && Number(rawBoxes) < 0) ||
    (rawLoose !== '' && rawLoose !== undefined && rawLoose !== null && Number(rawLoose) < 0) ||
    (rawClosing !== '' && rawClosing !== undefined && rawClosing !== null && Number(rawClosing) < 0);

  let closedBoxes = 0;
  let looseBottles = 0;
  let closing = 0;
  let sale = 0;

  if (isCounted) {
    if (
      (rawBoxes !== '' && rawBoxes !== undefined && rawBoxes !== null) ||
      (rawLoose !== '' && rawLoose !== undefined && rawLoose !== null)
    ) {
      closedBoxes = toSafeNonNegativeInt(rawBoxes);
      looseBottles = toSafeNonNegativeInt(rawLoose);
      closing = closedBoxes * perBox + looseBottles;
    } else if (rawClosing !== '' && rawClosing !== undefined && rawClosing !== null) {
      closing = Math.max(0, Number(rawClosing) || 0);
      const split = splitBottlesToBoxesAndLoose(closing, perBox);
      closedBoxes = split.closedBoxes;
      looseBottles = split.looseBottles;
    }
    sale = opening - closing;
  }

  const exceedsOpening = isCounted && closing > opening;
  const isInvalid = isCounted && (hasNegative || exceedsOpening);
  const status = !isCounted ? 'pending' : isInvalid ? 'invalid' : 'counted';

  return {
    opening,
    closedBoxes,
    looseBottles,
    closing,
    sale,
    isCounted,
    hasNegative,
    exceedsOpening,
    isInvalid,
    status
  };
};

/**
 * Hydrate product counting state from live inventory and optional saved draft.
 * Supports both new box/loose drafts and legacy flat closingStock/sale drafts.
 */
export const hydrateProductEntries = (
  products = [],
  inventoryList = [],
  draftProductData = null,
  bottlesPerBox = BOTTLES_PER_BOX
) => {
  const initialData = {};

  products.forEach((product) => {
    const invItem = inventoryList.find((inv) => inv.product_id === product.id);
    const currentOpening = invItem ? parseFloat(invItem.qty || 0) : 0;
    const draftEntry = draftProductData?.[product.id];

    if (!draftEntry) {
      initialData[product.id] = {
        openingStock: currentOpening,
        closedBoxes: '',
        looseBottles: '',
        closingStock: '',
        sale: '',
        counted: false
      };
      return;
    }

    const hasExplicitBoxFields =
      draftEntry.closedBoxes !== undefined || draftEntry.looseBottles !== undefined;
    const draftWasCounted =
      draftEntry.counted !== undefined
        ? Boolean(draftEntry.counted)
        : (draftEntry.closingStock !== '' &&
            draftEntry.closingStock !== undefined &&
            draftEntry.closingStock !== null &&
            (parseFloat(draftEntry.sale || 0) !== 0 ||
              parseFloat(draftEntry.closingStock) !== currentOpening));

    if (!draftWasCounted) {
      initialData[product.id] = {
        openingStock: currentOpening,
        closedBoxes: '',
        looseBottles: '',
        closingStock: '',
        sale: '',
        counted: false
      };
      return;
    }

    let closedBoxes = 0;
    let looseBottles = 0;
    let closing = 0;

    if (hasExplicitBoxFields) {
      closedBoxes = toSafeNonNegativeInt(draftEntry.closedBoxes);
      looseBottles = toSafeNonNegativeInt(draftEntry.looseBottles);
      closing = closedBoxes * bottlesPerBox + looseBottles;
    } else {
      const draftSale = parseFloat(draftEntry.sale || 0);
      closing = Math.max(0, currentOpening - draftSale);
      const split = splitBottlesToBoxesAndLoose(closing, bottlesPerBox);
      closedBoxes = split.closedBoxes;
      looseBottles = split.looseBottles;
    }

    const sale = currentOpening - closing;
    initialData[product.id] = {
      openingStock: currentOpening,
      closedBoxes: String(closedBoxes),
      looseBottles: String(looseBottles),
      closingStock: String(closing),
      sale: String(sale),
      counted: true
    };
  });

  return initialData;
};

/**
 * Compute progress, totals, and product-wise review breakdown for the salesperson workflow.
 */
export const buildInventoryReviewSummary = (
  products = [],
  productData = {},
  bottlesPerBox = BOTTLES_PER_BOX
) => {
  let countedCount = 0;
  let pendingCount = 0;
  let invalidCount = 0;
  let soldCount = 0;
  let totalClosedBoxes = 0;
  let totalLooseBottles = 0;
  let totalClosingBottles = 0;
  let totalSoldBottles = 0;
  let totalSaleValue = 0;

  const pendingProducts = [];
  const invalidProducts = [];
  const rows = [];

  products.forEach((product) => {
    const raw = productData[product.id] || { openingStock: 0, counted: false };
    const evalItem = evaluateProductCount(raw, bottlesPerBox);
    const salePrice = parseFloat(product.sale_price || 0);

    if (evalItem.status === 'pending') {
      pendingCount++;
      pendingProducts.push({ product, ...evalItem });
    } else if (evalItem.status === 'invalid') {
      invalidCount++;
      countedCount++;
      invalidProducts.push({ product, ...evalItem });
    } else {
      countedCount++;
      totalClosedBoxes += evalItem.closedBoxes;
      totalLooseBottles += evalItem.looseBottles;
      totalClosingBottles += evalItem.closing;
      totalSoldBottles += evalItem.sale;
      totalSaleValue += evalItem.sale * salePrice;
      if (evalItem.sale > 0) soldCount++;
    }

    rows.push({
      product,
      salePrice,
      lineValue: evalItem.status === 'counted' ? evalItem.sale * salePrice : 0,
      ...evalItem
    });
  });

  return {
    totalProducts: products.length,
    countedCount,
    pendingCount,
    invalidCount,
    soldCount,
    progressPct: products.length > 0 ? Math.round((countedCount / products.length) * 100) : 0,
    totalClosedBoxes,
    totalLooseBottles,
    totalClosingBottles,
    totalSoldBottles,
    totalSaleValue,
    pendingProducts,
    invalidProducts,
    rows
  };
};

export const formatLocalDateString = (value) => {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const dateObj = new Date(value);
  if (Number.isNaN(dateObj.getTime())) return '';
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const formatDisplayDateSafe = (value, locale = 'en-GB') => {
  const ymd = formatLocalDateString(value);
  if (!ymd) return '-';
  const [year, month, day] = ymd.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};

export const getLocalDraftKey = (user) => {
  const orgId = user?.organisationId || 'default-org';
  const userId = user?.id || 'default-user';
  return `beershop_sales_autosave_${orgId}_${userId}`;
};

export const saveLocalAutoDraft = (user, draftPayload) => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(
      getLocalDraftKey(user),
      JSON.stringify({ ...draftPayload, savedAt: new Date().toISOString() })
    );
    return true;
  } catch {
    return false;
  }
};

export const loadLocalAutoDraft = (user) => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(getLocalDraftKey(user));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const clearLocalAutoDraft = (user) => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(getLocalDraftKey(user));
  } catch {
    // Ignore storage errors cleanly
  }
};

const safeParseArray = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

/**
 * Extract per-product previous closing stock & recent sales velocity
 * strictly as read-only visual reference and sorting metadata.
 */
export const extractPreviousProductRefs = (salesList = [], bottlesPerBox = BOTTLES_PER_BOX) => {
  if (!Array.isArray(salesList) || salesList.length === 0) return {};

  const sortedSales = [...salesList].sort((a, b) =>
    formatLocalDateString(b?.date).localeCompare(formatLocalDateString(a?.date))
  );

  const refs = {};

  sortedSales.forEach((saleRecord, index) => {
    const saleYmd = formatLocalDateString(saleRecord?.date);
    const closingItems = safeParseArray(saleRecord?.closing_stock ?? saleRecord?.closingStock);
    const soldItems = safeParseArray(saleRecord?.sale);
    const withinVelocityWindow = index < 7;

    closingItems.forEach((item) => {
      const productId = item?.product_id ?? item?.productId;
      if (!productId) return;
      if (!refs[productId]) {
        refs[productId] = {
          lastClosing: null,
          lastClosedBoxes: 0,
          lastLooseBottles: 0,
          lastSold: null,
          lastDate: '',
          recentSoldTotal: 0
        };
      }
      if (refs[productId].lastClosing === null && item?.closing_stock !== undefined && item?.closing_stock !== null) {
        const closingQty = toSafeNonNegativeInt(item.closing_stock, 0);
        const split = splitBottlesToBoxesAndLoose(closingQty, bottlesPerBox);
        refs[productId].lastClosing = closingQty;
        refs[productId].lastClosedBoxes = split.closedBoxes;
        refs[productId].lastLooseBottles = split.looseBottles;
        refs[productId].lastDate = saleYmd;
      }
    });

    soldItems.forEach((item) => {
      const productId = item?.product_id ?? item?.productId;
      if (!productId) return;
      if (!refs[productId]) {
        refs[productId] = {
          lastClosing: null,
          lastClosedBoxes: 0,
          lastLooseBottles: 0,
          lastSold: null,
          lastDate: '',
          recentSoldTotal: 0
        };
      }
      const soldQty = toSafeNonNegativeInt(item?.sale, 0);
      if (refs[productId].lastSold === null && item?.sale !== undefined && item?.sale !== null) {
        refs[productId].lastSold = soldQty;
        if (!refs[productId].lastDate) {
          refs[productId].lastDate = saleYmd;
        }
      }
      if (withinVelocityWindow) {
        refs[productId].recentSoldTotal += soldQty;
      }
    });
  });

  return refs;
};

/**
 * Sort evaluated inventory rows safely without mutating the source array.
 * - top_movers: fastest-selling recent SKUs first (falls back to A-Z)
 * - pending_first: Check Count (invalid) -> Pending -> Counted, then velocity / A-Z
 * - alpha: A-Z by product_name
 */
export const sortInventoryRows = (rows = [], sortMode = 'top_movers', prevRefs = {}) => {
  const getVelocity = (row) => {
    const ref = prevRefs?.[row?.product?.id];
    if (!ref) return 0;
    return Number(ref.recentSoldTotal || ref.lastSold || 0);
  };

  const getLastSold = (row) => Number(prevRefs?.[row?.product?.id]?.lastSold || 0);

  const getStatusPriority = (status) => {
    if (status === 'invalid') return 0;
    if (status === 'pending') return 1;
    return 2;
  };

  const compareByName = (a, b) =>
    String(a?.product?.product_name || '').localeCompare(
      String(b?.product?.product_name || ''),
      undefined,
      { sensitivity: 'base' }
    );

  return [...rows].sort((a, b) => {
    if (sortMode === 'alpha') {
      return compareByName(a, b);
    }

    if (sortMode === 'pending_first') {
      const rankDiff = getStatusPriority(a.status) - getStatusPriority(b.status);
      if (rankDiff !== 0) return rankDiff;
    }

    const velDiff = getVelocity(b) - getVelocity(a);
    if (velDiff !== 0) return velDiff;

    const lastDiff = getLastSold(b) - getLastSold(a);
    if (lastDiff !== 0) return lastDiff;

    return compareByName(a, b);
  });
};
