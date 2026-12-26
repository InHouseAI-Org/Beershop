import React, { useState } from 'react';
import { X, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { formatDisplayDateSafe } from '../../utils/inventoryCount';

const SalesReviewModal = ({
  isOpen,
  onClose,
  onConfirmSubmit,
  onJumpToPending,
  onJumpToInvalid,
  onMarkPendingAsNoSale,
  isSubmitting,
  dateError,
  saleDate,
  reviewSummary,
  totals,
  upiTotal,
  miscellaneousCash,
  miscellaneousUPI,
  creditEntries,
  creditTaken,
  creditHolders,
  dailyExpenses,
  remarks
}) => {
  const [showAllProducts, setShowAllProducts] = useState(false);

  if (!isOpen) return null;

  const hasInvalid = reviewSummary.invalidCount > 0;
  const hasPending = reviewSummary.pendingCount > 0;
  const canSubmit = !isSubmitting && !dateError && !hasInvalid && !hasPending;

  const visibleRows = showAllProducts
    ? reviewSummary.rows
    : reviewSummary.rows.filter((row) => row.isCounted || row.status === 'invalid');

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '860px', maxHeight: '92vh', overflowY: 'auto', padding: '1.25rem' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem' }}>
            Review & Confirm Report | रिपोर्ट समीक्षा और पुष्टि
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            style={{
              minWidth: '44px',
              minHeight: '44px',
              background: '#fff',
              border: '1px solid #ddd',
              borderRadius: '8px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <X size={22} />
          </button>
        </div>

        {/* Date Header */}
        <div style={{ marginBottom: '1rem', padding: '0.85rem 1rem', backgroundColor: '#f8f9fa', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '0.78rem', color: '#666' }}>Report Date | रिपोर्ट तारीख</div>
            <div style={{ fontSize: '1.15rem', fontWeight: '700', color: '#000' }}>
              {formatDisplayDateSafe(saleDate)}
            </div>
          </div>
          <div style={{ fontSize: '0.85rem', fontWeight: '700', color: hasInvalid ? '#c62828' : hasPending ? '#e65100' : '#2e7d32' }}>
            {reviewSummary.countedCount} / {reviewSummary.totalProducts} Counted
          </div>
        </div>

        {/* Missing / Invalid Validation Alerts */}
        {dateError && (
          <div style={{ marginBottom: '1rem', padding: '0.85rem', backgroundColor: '#ffebee', border: '2px solid #d32f2f', borderRadius: '8px', color: '#b71c1c', fontWeight: '600', fontSize: '0.9rem' }}>
            ⚠️ {dateError}
          </div>
        )}

        {hasInvalid && (
          <div style={{ marginBottom: '1rem', padding: '0.9rem', backgroundColor: '#ffebee', border: '2px solid #d32f2f', borderRadius: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#b71c1c', fontWeight: '700', marginBottom: '0.45rem' }}>
              <AlertTriangle size={18} />
              <span>{reviewSummary.invalidCount} Invalid Stock {reviewSummary.invalidCount === 1 ? 'Entry' : 'Entries'} (Must Fix Before Submitting)</span>
            </div>
            <ul style={{ margin: '0 0 0.75rem 1.2rem', padding: 0, fontSize: '0.85rem', color: '#b71c1c' }}>
              {reviewSummary.invalidProducts.map((item) => (
                <li key={item.product.id}>
                  <strong>{item.product.product_name}</strong>: Closing {item.closing} &gt; Opening {item.opening}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={onJumpToInvalid}
              className="btn btn-danger"
              style={{ width: 'auto', minHeight: '42px', padding: '0.45rem 0.9rem', fontSize: '0.85rem', backgroundColor: '#d32f2f', borderColor: '#d32f2f' }}
            >
              Fix Invalid Items
            </button>
          </div>
        )}

        {hasPending && (
          <div style={{ marginBottom: '1rem', padding: '0.9rem', backgroundColor: '#fff8e1', border: '2px solid #ffb300', borderRadius: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#8d5800', fontWeight: '700', marginBottom: '0.4rem' }}>
              <Clock size={18} />
              <span>{reviewSummary.pendingCount} Uncounted {reviewSummary.pendingCount === 1 ? 'Product' : 'Products'} Remaining</span>
            </div>
            <p style={{ margin: '0 0 0.75rem 0', fontSize: '0.84rem', color: '#6d4c00' }}>
              Either finish counting remaining items or explicitly confirm that none of them sold today (Closing = Opening).
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={onJumpToPending}
                className="btn btn-secondary"
                style={{ width: 'auto', minHeight: '42px', padding: '0.45rem 0.85rem', fontSize: '0.85rem' }}
              >
                Go Back & Count Pending
              </button>
              <button
                type="button"
                onClick={onMarkPendingAsNoSale}
                className="btn btn-primary"
                style={{ width: 'auto', minHeight: '42px', padding: '0.45rem 0.85rem', fontSize: '0.85rem', backgroundColor: '#e65100', borderColor: '#e65100' }}
              >
                Mark {reviewSummary.pendingCount} Pending as 0 Sold (Same as Opening)
              </button>
            </div>
          </div>
        )}

        {/* Inventory Totals KPIs (Boxes + Loose + Total) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(130px, 100%), 1fr))', gap: '0.65rem', marginBottom: '1rem' }}>
          <div style={{ padding: '0.75rem', backgroundColor: '#e3f2fd', borderRadius: '8px', border: '1px solid #90caf9' }}>
            <div style={{ fontSize: '0.72rem', color: '#1565c0', fontWeight: '700' }}>Closed Boxes</div>
            <div style={{ fontSize: '1.3rem', fontWeight: '700', color: '#0d47a1' }}>{reviewSummary.totalClosedBoxes}</div>
          </div>
          <div style={{ padding: '0.75rem', backgroundColor: '#e3f2fd', borderRadius: '8px', border: '1px solid #90caf9' }}>
            <div style={{ fontSize: '0.72rem', color: '#1565c0', fontWeight: '700' }}>Loose Bottles</div>
            <div style={{ fontSize: '1.3rem', fontWeight: '700', color: '#0d47a1' }}>{reviewSummary.totalLooseBottles}</div>
          </div>
          <div style={{ padding: '0.75rem', backgroundColor: '#f3e5f5', borderRadius: '8px', border: '1px solid #ce93d8' }}>
            <div style={{ fontSize: '0.72rem', color: '#6a1b9a', fontWeight: '700' }}>Closing Total (Btls)</div>
            <div style={{ fontSize: '1.3rem', fontWeight: '700', color: '#4a148c' }}>{reviewSummary.totalClosingBottles}</div>
          </div>
          <div style={{ padding: '0.75rem', backgroundColor: '#e8f5e9', borderRadius: '8px', border: '1px solid #81c784' }}>
            <div style={{ fontSize: '0.72rem', color: '#2e7d32', fontWeight: '700' }}>Sold (Btls)</div>
            <div style={{ fontSize: '1.3rem', fontWeight: '700', color: '#1b5e20' }}>{reviewSummary.totalSoldBottles}</div>
          </div>
        </div>

        {/* Product-wise Closing Stock Summary */}
        <div style={{ marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.6rem' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: '700', margin: 0 }}>
              Product-wise Closing Stock | समापन स्टॉक विवरण
            </h3>
            <button
              type="button"
              onClick={() => setShowAllProducts((prev) => !prev)}
              style={{
                padding: '0.35rem 0.65rem',
                borderRadius: '6px',
                border: '1px solid #ccc',
                backgroundColor: '#fff',
                fontSize: '0.78rem',
                fontWeight: '600',
                cursor: 'pointer'
              }}
            >
              {showAllProducts ? 'Show Counted Only' : `Show All (${reviewSummary.totalProducts})`}
            </button>
          </div>

          <div style={{ maxHeight: '260px', overflowY: 'auto', overflowX: 'auto', border: '1px solid #dee2e6', borderRadius: '8px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
              <thead style={{ position: 'sticky', top: 0, backgroundColor: '#000', color: '#fff' }}>
                <tr>
                  <th style={{ padding: '0.6rem', textAlign: 'left' }}>Product</th>
                  <th style={{ padding: '0.6rem', textAlign: 'right' }}>Open</th>
                  <th style={{ padding: '0.6rem', textAlign: 'right' }}>Boxes</th>
                  <th style={{ padding: '0.6rem', textAlign: 'right' }}>Loose</th>
                  <th style={{ padding: '0.6rem', textAlign: 'right' }}>Close</th>
                  <th style={{ padding: '0.6rem', textAlign: 'right' }}>Sold</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan="6" style={{ padding: '1rem', textAlign: 'center', color: '#666' }}>
                      No counted products yet.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row, idx) => (
                    <tr
                      key={row.product.id}
                      style={{
                        backgroundColor: row.status === 'invalid' ? '#ffebee' : idx % 2 === 0 ? '#fff' : '#f8f9fa',
                        borderBottom: '1px solid #eee'
                      }}
                    >
                      <td style={{ padding: '0.55rem 0.6rem', fontWeight: '600' }}>
                        {row.product.product_name}
                        {row.status === 'pending' && (
                          <span style={{ marginLeft: '0.35rem', fontSize: '0.7rem', color: '#e65100' }}>(Pending)</span>
                        )}
                      </td>
                      <td style={{ padding: '0.55rem 0.6rem', textAlign: 'right' }}>{row.opening}</td>
                      <td style={{ padding: '0.55rem 0.6rem', textAlign: 'right' }}>{row.isCounted ? row.closedBoxes : '-'}</td>
                      <td style={{ padding: '0.55rem 0.6rem', textAlign: 'right' }}>{row.isCounted ? row.looseBottles : '-'}</td>
                      <td style={{ padding: '0.55rem 0.6rem', textAlign: 'right', fontWeight: '700' }}>{row.isCounted ? row.closing : '-'}</td>
                      <td style={{ padding: '0.55rem 0.6rem', textAlign: 'right', fontWeight: '700', color: row.status === 'invalid' ? '#c62828' : '#2e7d32' }}>
                        {row.isCounted ? row.sale : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Financial Summary */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: '0.65rem', marginBottom: '1rem' }}>
          <div style={{ padding: '0.85rem', backgroundColor: '#fff3e0', borderRadius: '8px', border: '1px solid #ffb74d' }}>
            <div style={{ fontSize: '0.75rem', color: '#e65100' }}>Product Sale Value</div>
            <div style={{ fontSize: '1.25rem', fontWeight: '700', color: '#e65100' }}>
              ₹{Math.max(0, totals.totalSales).toFixed(2)}
            </div>
          </div>
          <div style={{ padding: '0.85rem', backgroundColor: '#e8f5e9', borderRadius: '8px', border: '1px solid #81c784' }}>
            <div style={{ fontSize: '0.75rem', color: '#2e7d32' }}>Cash Sales</div>
            <div style={{ fontSize: '1.25rem', fontWeight: '700', color: '#1b5e20' }}>
              ₹{Math.max(0, totals.cashSales).toFixed(2)}
            </div>
          </div>
          <div style={{ padding: '0.85rem', backgroundColor: '#e3f2fd', borderRadius: '8px', border: '1px solid #64b5f6' }}>
            <div style={{ fontSize: '0.75rem', color: '#1565c0' }}>UPI Sales (Total: ₹{parseFloat(upiTotal || 0).toFixed(0)})</div>
            <div style={{ fontSize: '1.25rem', fontWeight: '700', color: '#0d47a1' }}>
              ₹{Math.max(0, totals.upiSales).toFixed(2)}
            </div>
          </div>
          <div style={{ padding: '0.85rem', backgroundColor: '#fff8e1', borderRadius: '8px', border: '2px solid #ff9800' }}>
            <div style={{ fontSize: '0.75rem', color: '#e65100', fontWeight: '700' }}>Cash Collected</div>
            <div style={{ fontSize: '1.35rem', fontWeight: '700', color: '#e65100' }}>
              ₹{Math.max(0, totals.cashCollected).toFixed(2)}
            </div>
          </div>
        </div>

        {/* Extra / Credit / Expense Digest */}
        <div style={{ padding: '0.75rem 0.9rem', backgroundColor: '#f8f9fa', borderRadius: '8px', fontSize: '0.85rem', marginBottom: '1rem', display: 'flex', flexWrap: 'wrap', gap: '0.75rem 1.5rem' }}>
          <span>Extra Cash: <strong>₹{parseFloat(miscellaneousCash || 0).toFixed(2)}</strong></span>
          <span>Extra UPI: <strong>₹{parseFloat(miscellaneousUPI || 0).toFixed(2)}</strong></span>
          <span>Credit Given: <strong>₹{totals.totalCreditGiven.toFixed(2)}</strong> ({creditEntries.filter((e) => e.creditHolderId && e.amount).length})</span>
          <span>Credit Collected: <strong>₹{(totals.creditTakenCash + totals.creditTakenUPI).toFixed(2)}</strong> ({creditTaken.filter((e) => e.creditHolderId && e.amount).length})</span>
          <span>Expenses: <strong>₹{totals.totalExpenses.toFixed(2)}</strong> ({dailyExpenses.filter((e) => e.name && e.amount).length})</span>
          {creditHolders.length > 0 && remarks ? <span>Remarks: <strong>{remarks}</strong></span> : null}
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '1rem' }}>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-secondary"
            style={{ flex: '1 1 130px', minHeight: '46px' }}
          >
            Back / Edit | संपादित करें
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={onConfirmSubmit}
            className="btn btn-success"
            style={{
              flex: '2 1 200px',
              minHeight: '48px',
              backgroundColor: canSubmit ? '#2e7d32' : '#9e9e9e',
              borderColor: canSubmit ? '#2e7d32' : '#9e9e9e',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              cursor: canSubmit ? 'pointer' : 'not-allowed'
            }}
          >
            <CheckCircle2 size={18} />
            {isSubmitting ? 'Submitting...' : 'Confirm & Submit | पुष्टि करें'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SalesReviewModal;
