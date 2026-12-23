export const roundToTwo = (value) => {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

export const getOrderItemsTotal = (orderData) => {
  if (!Array.isArray(orderData)) return 0;
  return orderData.reduce((sum, item) => {
    const hasQtyAndPrice =
      item?.qty !== undefined &&
      item?.qty !== '' &&
      item?.buy_price !== undefined &&
      item?.buy_price !== '';
    if (hasQtyAndPrice) {
      const qty = parseFloat(item.qty);
      const buyPrice = parseFloat(item.buy_price);
      if (Number.isFinite(qty) && Number.isFinite(buyPrice)) {
        return sum + qty * buyPrice;
      }
    }
    const lineTotal = parseFloat(item?.total || 0);
    return sum + (Number.isFinite(lineTotal) ? lineTotal : 0);
  }, 0);
};

export const calculateDiscountAmountFromPercent = (itemsTotal, discountPercent) => {
  const base = Number(itemsTotal || 0);
  const pct = Number(discountPercent || 0);
  if (!Number.isFinite(base) || base <= 0 || !Number.isFinite(pct) || pct <= 0) {
    return 0;
  }
  return roundToTwo((base * pct) / 100);
};

export const calculateDiscountPercentFromAmount = (itemsTotal, discountAmount) => {
  const base = Number(itemsTotal || 0);
  const amt = Number(discountAmount || 0);
  if (!Number.isFinite(base) || base <= 0 || !Number.isFinite(amt) || amt <= 0) {
    return 0;
  }
  return roundToTwo((amt / base) * 100);
};

export const getEffectiveOrderDiscountPercent = (order) => {
  if (!order) return 0;
  const storedPct = parseFloat(order.discount_percent);
  if (Number.isFinite(storedPct) && storedPct > 0) {
    return roundToTwo(storedPct);
  }
  const discountAmt = parseFloat(order.discount || 0);
  if (Number.isFinite(discountAmt) && discountAmt > 0) {
    const itemsTotal = getOrderItemsTotal(order.order_data);
    return calculateDiscountPercentFromAmount(itemsTotal, discountAmt);
  }
  return 0;
};

export const formatPercentNumber = (percent) => {
  const num = parseFloat(percent || 0);
  if (!Number.isFinite(num) || num <= 0) return '0';
  return String(parseFloat(num.toFixed(2)));
};

export const formatDiscountHeading = (discountAmount, discountPercent) => {
  const amt = parseFloat(discountAmount || 0);
  const pct = parseFloat(discountPercent || 0);
  if (Number.isFinite(pct) && pct > 0 && Number.isFinite(amt) && amt >= 0) {
    return `Discount (${formatPercentNumber(pct)}%)`;
  }
  return 'Discount';
};

export const calculateOrderGrandTotal = (order) => {
  if (!order) return 0;
  const itemsTotal = getOrderItemsTotal(order.order_data);
  return (
    itemsTotal +
    parseFloat(order.tax || 0) +
    parseFloat(order.misc || 0) +
    parseFloat(order.tcs || 0) +
    parseFloat(order.tds || 0) -
    parseFloat(order.scheme || 0) -
    parseFloat(order.discount || 0)
  );
};

export const syncDiscountFields = (orderData, values, sourceMode) => {
  const itemsTotal = getOrderItemsTotal(orderData);
  const rawPct = values?.discountPercent;
  const rawAmt = values?.discount;

  if (sourceMode === 'percent') {
    if (rawPct === '' || rawPct === null || rawPct === undefined) {
      return { discountPercent: '', discount: '' };
    }
    const pct = parseFloat(rawPct);
    if (!Number.isFinite(pct) || pct < 0) {
      return { discountPercent: String(rawPct), discount: '' };
    }
    const computedAmt = calculateDiscountAmountFromPercent(itemsTotal, pct);
    return {
      discountPercent: String(rawPct),
      discount: computedAmt.toFixed(2)
    };
  }

  if (rawAmt === '' || rawAmt === null || rawAmt === undefined) {
    return { discountPercent: '', discount: '' };
  }
  const amt = parseFloat(rawAmt);
  if (!Number.isFinite(amt) || amt < 0) {
    return { discount: String(rawAmt), discountPercent: '' };
  }
  if (amt === 0) {
    return { discount: String(rawAmt), discountPercent: '0.00' };
  }
  const computedPct = calculateDiscountPercentFromAmount(itemsTotal, amt);
  return {
    discount: String(rawAmt),
    discountPercent: itemsTotal > 0 ? computedPct.toFixed(2) : ''
  };
};
