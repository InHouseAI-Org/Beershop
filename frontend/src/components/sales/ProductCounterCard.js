import React, { useState } from 'react';
import { Package, Minus, Plus, CheckCircle2, AlertTriangle, Clock, Edit3, ArrowLeft, ArrowRight } from 'lucide-react';
import {
  BOTTLES_PER_BOX,
  evaluateProductCount,
  splitBottlesToBoxesAndLoose
} from '../../utils/inventoryCount';

const BULK_CHIP_STYLE = {
  minHeight: '38px',
  padding: '0.25rem 0.4rem',
  borderRadius: '7px',
  border: '1px solid #bdbdbd',
  backgroundColor: '#fff',
  color: '#111',
  fontSize: '0.78rem',
  fontWeight: '700',
  cursor: 'pointer'
};

const ProductCounterCard = ({
  product,
  entry,
  onSetBoxAndLoose,
  onAdjustBoxAndLoose = null,
  onSubtractOneSold = null,
  onSetDirectClosing,
  onSetDirectSale,
  onResetPending,
  prevRef = null,
  walkControls = null
}) => {
  const [showDirectEntry, setShowDirectEntry] = useState(false);

  const evalState = evaluateProductCount(entry, BOTTLES_PER_BOX);
  const openingSplit = splitBottlesToBoxesAndLoose(evalState.opening, BOTTLES_PER_BOX);
  const salePrice = parseFloat(product.sale_price || 0);
  const saleValue = evalState.isCounted ? evalState.sale * salePrice : 0;
  const hasPrevRef = Boolean(
    prevRef && (prevRef.lastClosing !== null || prevRef.lastSold !== null)
  );

  const borderColor =
    evalState.status === 'invalid'
      ? '#d32f2f'
      : evalState.status === 'counted'
        ? '#2e7d32'
        : '#d0d7de';

  const headerBg =
    evalState.status === 'invalid'
      ? '#ffebee'
      : evalState.status === 'counted'
        ? '#f1f8e9'
        : '#f8f9fa';

  const adjustBoxes = (delta) => {
    if (onAdjustBoxAndLoose) {
      onAdjustBoxAndLoose(product.id, delta, 0);
      return;
    }
    const nextBoxes = Math.max(0, evalState.closedBoxes + delta);
    const nextLoose = evalState.isCounted ? evalState.looseBottles : 0;
    onSetBoxAndLoose(product.id, String(nextBoxes), String(nextLoose));
  };

  const adjustLoose = (delta) => {
    if (onAdjustBoxAndLoose) {
      onAdjustBoxAndLoose(product.id, 0, delta);
      return;
    }
    const currentBoxes = evalState.isCounted ? evalState.closedBoxes : 0;
    const nextLoose = Math.max(0, evalState.looseBottles + delta);
    onSetBoxAndLoose(product.id, String(currentBoxes), String(nextLoose));
  };

  const handleBoxInput = (rawVal) => {
    if (rawVal === '') {
      if (entry?.looseBottles === '' || entry?.looseBottles === undefined) {
        onResetPending(product.id);
        return;
      }
      onSetBoxAndLoose(product.id, '', String(entry.looseBottles));
      return;
    }
    const clean = rawVal.replace(/[^\d]/g, '');
    const nextLoose = entry?.looseBottles !== '' && entry?.looseBottles !== undefined ? String(entry.looseBottles) : '0';
    onSetBoxAndLoose(product.id, clean, nextLoose);
  };

  const handleLooseInput = (rawVal) => {
    if (rawVal === '') {
      if (entry?.closedBoxes === '' || entry?.closedBoxes === undefined) {
        onResetPending(product.id);
        return;
      }
      onSetBoxAndLoose(product.id, String(entry.closedBoxes), '');
      return;
    }
    const clean = rawVal.replace(/[^\d]/g, '');
    const nextBoxes = entry?.closedBoxes !== '' && entry?.closedBoxes !== undefined ? String(entry.closedBoxes) : '0';
    onSetBoxAndLoose(product.id, nextBoxes, clean);
  };

  const handleSameAsOpening = () => {
    onSetBoxAndLoose(
      product.id,
      String(openingSplit.closedBoxes),
      String(openingSplit.looseBottles)
    );
  };

  const handleZeroStock = () => {
    onSetBoxAndLoose(product.id, '0', '0');
  };

  const handleSubtractOneSold = () => {
    if (onSubtractOneSold) {
      onSubtractOneSold(product.id);
      return;
    }
    const baseClosing = evalState.isCounted ? evalState.closing : evalState.opening;
    const nextClosing = Math.max(0, baseClosing - 1);
    const nextSplit = splitBottlesToBoxesAndLoose(nextClosing, BOTTLES_PER_BOX);
    onSetBoxAndLoose(
      product.id,
      String(nextSplit.closedBoxes),
      String(nextSplit.looseBottles)
    );
  };

  const handleWalkPrimary = () => {
    if (!walkControls) return;
    if (evalState.status === 'pending') {
      handleSameAsOpening();
      walkControls.onConfirmNext?.(product.id);
      return;
    }
    if (evalState.status === 'counted') {
      walkControls.onConfirmNext?.(product.id);
    }
  };

  return (
    <div
      data-testid={`product-counter-card-${product.id}`}
      style={{
        border: `2px solid ${borderColor}`,
        borderRadius: '12px',
        backgroundColor: '#fff',
        overflow: 'hidden',
        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)'
      }}
    >
      {/* Top Bar: Name, Image/Icon, Status */}
      <div
        style={{
          padding: '0.875rem 1rem',
          backgroundColor: headerBg,
          borderBottom: '1px solid #e0e0e0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '0.75rem',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: '1 1 180px' }}>
          {product.image_url ? (
            <img
              src={product.image_url}
              alt={product.product_name}
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '8px',
                objectFit: 'cover',
                border: '1px solid #ddd',
                flexShrink: 0
              }}
            />
          ) : (
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: '#000',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <Package size={20} />
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <h3
              style={{
                margin: 0,
                fontSize: '1.05rem',
                fontWeight: '700',
                color: '#000',
                wordBreak: 'break-word'
              }}
            >
              {product.product_name}
            </h3>
            <div style={{ fontSize: '0.8rem', color: '#444', marginTop: '0.2rem' }}>
              Opening: <strong>{evalState.opening}</strong> btls ({openingSplit.closedBoxes} box + {openingSplit.looseBottles}) • ₹{salePrice.toFixed(0)}/btl
            </div>
            {hasPrevRef && (
              <div
                data-testid={`prev-ref-${product.id}`}
                style={{
                  fontSize: '0.75rem',
                  color: '#555',
                  marginTop: '0.2rem',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '0.2rem 0.45rem',
                  alignItems: 'center'
                }}
              >
                {prevRef.lastClosing !== null && (
                  <span>
                    Last Close: <strong>{prevRef.lastClosedBoxes} box + {prevRef.lastLooseBottles}</strong> ({prevRef.lastClosing} btls)
                  </span>
                )}
                {prevRef.lastSold !== null && (
                  <span>• Prev Sold: <strong>{prevRef.lastSold}</strong></span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Status Pill */}
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            padding: '0.3rem 0.65rem',
            borderRadius: '999px',
            fontSize: '0.75rem',
            fontWeight: '700',
            backgroundColor:
              evalState.status === 'invalid'
                ? '#d32f2f'
                : evalState.status === 'counted'
                  ? '#2e7d32'
                  : '#fff3cd',
            color:
              evalState.status === 'pending' ? '#856404' : '#fff',
            flexShrink: 0
          }}
        >
          {evalState.status === 'invalid' && <AlertTriangle size={13} />}
          {evalState.status === 'counted' && <CheckCircle2 size={13} />}
          {evalState.status === 'pending' && <Clock size={13} />}
          {evalState.status === 'invalid'
            ? 'Check Count'
            : evalState.status === 'counted'
              ? 'Counted'
              : 'Pending'}
        </span>
      </div>

      {/* Main Stepper Controls */}
      <div style={{ padding: '1rem' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(185px, 100%), 1fr))',
            gap: '0.75rem',
            marginBottom: '0.875rem'
          }}
        >
          {/* Closed Boxes Stepper */}
          <div
            style={{
              padding: '0.65rem',
              backgroundColor: '#f8f9fa',
              borderRadius: '10px',
              border: '1px solid #dee2e6'
            }}
          >
            <div style={{ fontSize: '0.78rem', fontWeight: '700', color: '#333', marginBottom: '0.45rem', textAlign: 'center' }}>
              Closed Boxes (×24)
              <span style={{ display: 'block', fontWeight: '400', color: '#666', fontSize: '0.7rem' }}>
                बंद पेटी
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <button
                type="button"
                aria-label={`Decrease boxes for ${product.product_name}`}
                onClick={() => adjustBoxes(-1)}
                style={{
                  minWidth: '44px',
                  minHeight: '44px',
                  borderRadius: '8px',
                  border: '2px solid #000',
                  backgroundColor: '#fff',
                  color: '#000',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <Minus size={18} />
              </button>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                aria-label={`Closed boxes for ${product.product_name}`}
                className="form-control no-spinner"
                value={entry?.closedBoxes ?? ''}
                onChange={(e) => handleBoxInput(e.target.value)}
                placeholder="0"
                style={{
                  textAlign: 'center',
                  fontSize: '1.15rem',
                  fontWeight: '700',
                  padding: '0.5rem 0.25rem',
                  minHeight: '44px',
                  minWidth: 0
                }}
              />
              <button
                type="button"
                aria-label={`Increase boxes for ${product.product_name}`}
                onClick={() => adjustBoxes(1)}
                style={{
                  minWidth: '44px',
                  minHeight: '44px',
                  borderRadius: '8px',
                  border: '2px solid #000',
                  backgroundColor: '#000',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <Plus size={18} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.35rem', marginTop: '0.4rem' }}>
              <button
                type="button"
                aria-label={`Subtract 5 boxes for ${product.product_name}`}
                onClick={() => adjustBoxes(-5)}
                style={BULK_CHIP_STYLE}
              >
                -5 Box
              </button>
              <button
                type="button"
                aria-label={`Add 5 boxes for ${product.product_name}`}
                onClick={() => adjustBoxes(5)}
                style={BULK_CHIP_STYLE}
              >
                +5 Box
              </button>
            </div>
          </div>

          {/* Loose Bottles Stepper */}
          <div
            style={{
              padding: '0.65rem',
              backgroundColor: '#f8f9fa',
              borderRadius: '10px',
              border: '1px solid #dee2e6'
            }}
          >
            <div style={{ fontSize: '0.78rem', fontWeight: '700', color: '#333', marginBottom: '0.45rem', textAlign: 'center' }}>
              Loose Bottles
              <span style={{ display: 'block', fontWeight: '400', color: '#666', fontSize: '0.7rem' }}>
                खुली बोतलें
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <button
                type="button"
                aria-label={`Decrease loose bottles for ${product.product_name}`}
                onClick={() => adjustLoose(-1)}
                style={{
                  minWidth: '44px',
                  minHeight: '44px',
                  borderRadius: '8px',
                  border: '2px solid #000',
                  backgroundColor: '#fff',
                  color: '#000',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <Minus size={18} />
              </button>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                aria-label={`Loose bottles for ${product.product_name}`}
                className="form-control no-spinner"
                value={entry?.looseBottles ?? ''}
                onChange={(e) => handleLooseInput(e.target.value)}
                placeholder="0"
                style={{
                  textAlign: 'center',
                  fontSize: '1.15rem',
                  fontWeight: '700',
                  padding: '0.5rem 0.25rem',
                  minHeight: '44px',
                  minWidth: 0
                }}
              />
              <button
                type="button"
                aria-label={`Increase loose bottles for ${product.product_name}`}
                onClick={() => adjustLoose(1)}
                style={{
                  minWidth: '44px',
                  minHeight: '44px',
                  borderRadius: '8px',
                  border: '2px solid #000',
                  backgroundColor: '#000',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <Plus size={18} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.35rem', marginTop: '0.4rem' }}>
              <button
                type="button"
                aria-label={`Add 6 loose bottles for ${product.product_name}`}
                onClick={() => adjustLoose(6)}
                style={BULK_CHIP_STYLE}
              >
                +6 Btl
              </button>
              <button
                type="button"
                aria-label={`Add 12 loose bottles for ${product.product_name}`}
                onClick={() => adjustLoose(12)}
                style={BULK_CHIP_STYLE}
              >
                +12 Btl
              </button>
            </div>
          </div>
        </div>

        {/* Auto-calculated Breakdown Strip */}
        <div
          style={{
            padding: '0.7rem 0.85rem',
            borderRadius: '8px',
            backgroundColor: evalState.exceedsOpening
              ? '#ffebee'
              : evalState.isCounted
                ? '#e8f5e9'
                : '#f5f5f5',
            border: `1px solid ${
              evalState.exceedsOpening ? '#ef5350' : evalState.isCounted ? '#81c784' : '#e0e0e0'
            }`,
            marginBottom: '0.75rem'
          }}
        >
          {evalState.isCounted ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.85rem', color: '#222' }}>
                Closing: <strong>({evalState.closedBoxes} × 24) + {evalState.looseBottles} = {evalState.closing}</strong> btls
              </div>
              <div
                style={{
                  fontSize: '0.95rem',
                  fontWeight: '700',
                  color: evalState.exceedsOpening ? '#c62828' : '#1b5e20'
                }}
              >
                {evalState.exceedsOpening
                  ? `⚠️ Exceeds Opening (${evalState.closing} > ${evalState.opening})`
                  : `Sold: ${evalState.sale} btls (₹${saleValue.toFixed(2)})`}
              </div>
            </div>
          ) : (
            <div style={{ fontSize: '0.85rem', color: '#666' }}>
              Not counted yet — tap <strong>+ / -</strong>, <strong>No Sale</strong>, or enter boxes/bottles.
            </div>
          )}
        </div>

        {/* Quick 1-Tap Actions & Direct Fallback */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <button
            type="button"
            onClick={handleSameAsOpening}
            style={{
              flex: '1 1 130px',
              minHeight: '42px',
              padding: '0.45rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid #1565c0',
              backgroundColor: '#e3f2fd',
              color: '#0d47a1',
              fontSize: '0.8rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            Same as Opening (0 Sold)
          </button>
          <button
            type="button"
            aria-label={`Subtract 1 bottle sold for ${product.product_name}`}
            title="Subtract 1 bottle from Opening or current closing count"
            onClick={handleSubtractOneSold}
            style={{
              flex: '0 1 auto',
              minHeight: '42px',
              padding: '0.45rem 0.7rem',
              borderRadius: '8px',
              border: '1px solid #000',
              backgroundColor: '#f8f9fa',
              color: '#000',
              fontSize: '0.8rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            -1 Sold
          </button>
          <button
            type="button"
            onClick={handleZeroStock}
            style={{
              flex: '0 1 auto',
              minHeight: '42px',
              padding: '0.45rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid #e65100',
              backgroundColor: '#fff3e0',
              color: '#e65100',
              fontSize: '0.8rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            0 Stock
          </button>
          <button
            type="button"
            onClick={() => setShowDirectEntry((prev) => !prev)}
            style={{
              flex: '0 1 auto',
              minHeight: '42px',
              padding: '0.45rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid #ccc',
              backgroundColor: '#fff',
              color: '#333',
              fontSize: '0.78rem',
              fontWeight: '600',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem'
            }}
          >
            <Edit3 size={13} />
            {showDirectEntry ? 'Hide Direct' : 'Direct'}
          </button>
        </div>

        {/* Optional Direct Closing / Sale Override */}
        {showDirectEntry && (
          <div
            style={{
              marginTop: '0.75rem',
              paddingTop: '0.75rem',
              borderTop: '1px dashed #ccc',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(155px, 100%), 1fr))',
              gap: '0.65rem'
            }}
          >
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '600', marginBottom: '0.25rem' }}>
                Direct Closing Total
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                className="form-control"
                value={entry?.closingStock ?? ''}
                onChange={(e) => onSetDirectClosing(product.id, e.target.value)}
                placeholder="Total bottles"
                style={{ padding: '0.6rem', fontSize: '0.95rem' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '600', marginBottom: '0.25rem' }}>
                Direct Sold Qty
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                className="form-control"
                value={entry?.sale ?? ''}
                onChange={(e) => onSetDirectSale(product.id, e.target.value)}
                placeholder="Sold bottles"
                style={{ padding: '0.6rem', fontSize: '0.95rem' }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Optional Guided 1-by-1 Walk Navigation Footer */}
      {walkControls && (
        <div
          data-testid="walk-card-controls"
          style={{
            padding: '0.75rem 1rem',
            borderTop: '2px solid #000',
            backgroundColor: '#f8f9fa',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem'
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.35rem',
              fontSize: '0.78rem',
              color: '#444'
            }}
          >
            <span>
              Walk Step <strong>{walkControls.currentStep}</strong> of <strong>{walkControls.totalSteps}</strong>
            </span>
            <span>
              <strong>{walkControls.remainingCount}</strong> pending/issue left
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={walkControls.onPrev}
              disabled={!walkControls.canGoPrev}
              style={{
                flex: '0 1 auto',
                minHeight: '44px',
                padding: '0.5rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid #bbb',
                backgroundColor: walkControls.canGoPrev ? '#fff' : '#eee',
                color: walkControls.canGoPrev ? '#000' : '#888',
                fontSize: '0.82rem',
                fontWeight: '700',
                cursor: walkControls.canGoPrev ? 'pointer' : 'not-allowed',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}
            >
              <ArrowLeft size={15} />
              Prev
            </button>
            <button
              type="button"
              onClick={walkControls.onSkip}
              disabled={!walkControls.canSkip}
              style={{
                flex: '0 1 auto',
                minHeight: '44px',
                padding: '0.5rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid #ccc',
                backgroundColor: '#fff',
                color: '#333',
                fontSize: '0.82rem',
                fontWeight: '700',
                cursor: walkControls.canSkip ? 'pointer' : 'not-allowed'
              }}
            >
              Skip →
            </button>
            <button
              type="button"
              onClick={handleWalkPrimary}
              disabled={evalState.status === 'invalid'}
              style={{
                flex: '1 1 170px',
                minHeight: '44px',
                padding: '0.55rem 0.9rem',
                borderRadius: '8px',
                border: 'none',
                backgroundColor:
                  evalState.status === 'invalid'
                    ? '#d32f2f'
                    : evalState.status === 'counted'
                      ? '#2e7d32'
                      : '#000',
                color: '#fff',
                fontSize: '0.88rem',
                fontWeight: '700',
                cursor: evalState.status === 'invalid' ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem',
                opacity: evalState.status === 'invalid' ? 0.75 : 1
              }}
            >
              {evalState.status === 'invalid'
                ? 'Fix Count Above'
                : evalState.status === 'counted'
                  ? 'Confirm & Next'
                  : '0 Sold & Next'}
              {evalState.status !== 'invalid' && <ArrowRight size={16} />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductCounterCard;
