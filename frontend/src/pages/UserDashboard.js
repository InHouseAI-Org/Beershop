import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { Clock, CheckCircle2, FileText, X } from 'lucide-react';
import api from '../utils/api';
import {
  formatLocalDateString,
  formatDisplayDateSafe,
  loadLocalAutoDraft
} from '../utils/inventoryCount';

const UserDashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sales, setSales] = useState([]);
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [selectedSale, setSelectedSale] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [currentDate, setCurrentDate] = useState(new Date());

  useEffect(() => {
    fetchDashboardData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchDashboardData = async () => {
    try {
      const response = await api.get('/sales');
      setSales(response.data || []);

      let draftFound = Boolean(loadLocalAutoDraft(user));
      if (!draftFound) {
        try {
          const draftRes = await api.get('/sales-drafts');
          draftFound = Boolean(draftRes.data?.draft);
        } catch {
          // Ignore 404 when no draft
        }
      }
      setHasSavedDraft(draftFound);
      setError('');
    } catch (err) {
      setError('Failed to fetch sales data');
    } finally {
      setLoading(false);
    }
  };

  const getDaysInMonth = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();

    return { daysInMonth, startingDayOfWeek, year, month };
  };

  const getSaleForDate = (day) => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    return sales.find((sale) => sale.date && formatLocalDateString(sale.date) === dateStr) || null;
  };

  const changeMonth = (offset) => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + offset, 1));
  };

  if (loading) {
    return <div className="container" style={{ paddingTop: '2rem', textAlign: 'center' }}>Loading...</div>;
  }

  const { daysInMonth, startingDayOfWeek, year, month } = getDaysInMonth(currentDate);
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthNamesHindi = ['जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayNamesHindi = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'];

  const myRecentSales = [...sales]
    .filter((s) => !user?.id || !s.user_id || s.user_id === user.id)
    .sort((a, b) => formatLocalDateString(b.date).localeCompare(formatLocalDateString(a.date)))
    .slice(0, 7);

  const pendingCount = myRecentSales.filter((s) => s.status === 'pending').length;

  return (
    <>
      <div className="header">
        <div className="header-content">
          <div>
            <h1>User Dashboard | उपयोगकर्ता डैशबोर्ड</h1>
            <p style={{ color: '#ccc', fontSize: '0.875rem', marginTop: '0.25rem' }}>
              Welcome | स्वागत है, {user?.username}
              {user?.organisationName && (
                <span style={{ marginLeft: '0.5rem', color: '#2196F3', fontWeight: '600' }}>
                  | {user.organisationName}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="btn btn-secondary"
            style={{ width: 'auto', minHeight: '44px' }}
          >
            Logout | लॉगआउट
          </button>
        </div>
      </div>

      <div className="container">
        {error && <div className="error" style={{ marginBottom: '1rem' }}>{error}</div>}

        <div style={{ marginBottom: '1.25rem' }}>
          <button
            type="button"
            onClick={() => navigate('/add-sales')}
            className="btn btn-success"
            style={{
              width: '100%',
              fontSize: '1.15rem',
              minHeight: '56px',
              padding: '0.95rem 1rem',
              backgroundColor: hasSavedDraft ? '#e65100' : '#000',
              borderColor: hasSavedDraft ? '#e65100' : '#000'
            }}
          >
            {hasSavedDraft
              ? 'Resume Draft Sales Report | ड्राफ्ट जारी रखें'
              : 'Add Daily Sales & Stock | दैनिक बिक्री जोड़ें'}
          </button>
        </div>

        {/* Calendar Card */}
        <div className="card" style={{ padding: '1rem', marginBottom: '1.25rem', transform: 'none' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem' }}>
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              className="btn btn-secondary"
              aria-label="Previous month"
              style={{ width: 'auto', minWidth: '44px', minHeight: '44px', padding: '0.5rem 0.9rem' }}
            >
              ←
            </button>
            <h2 style={{ fontSize: '1.1rem', color: '#000', margin: 0, textAlign: 'center' }}>
              {monthNames[month]} {year}
              <br />
              <span style={{ fontSize: '0.78rem', fontWeight: '400' }}>{monthNamesHindi[month]} {year}</span>
            </h2>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              className="btn btn-secondary"
              aria-label="Next month"
              style={{ width: 'auto', minWidth: '44px', minHeight: '44px', padding: '0.5rem 0.9rem' }}
            >
              →
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', width: '100%', gap: 'clamp(2px, 1vw, 0.35rem)' }}>
            {dayNames.map((day, idx) => (
              <div
                key={day}
                style={{
                  textAlign: 'center',
                  fontWeight: '700',
                  fontSize: 'clamp(0.6rem, 2.2vw, 0.72rem)',
                  lineHeight: 1.2,
                  paddingBottom: '0.35rem',
                  borderBottom: '2px solid #000',
                  overflow: 'hidden'
                }}
              >
                {day}
                <br />
                <span style={{ fontSize: 'clamp(0.54rem, 1.9vw, 0.65rem)', fontWeight: '400' }}>{dayNamesHindi[idx]}</span>
              </div>
            ))}

            {Array.from({ length: startingDayOfWeek }).map((_, idx) => (
              <div key={`empty-${idx}`} />
            ))}

            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const saleForDay = getSaleForDate(day);
              const isPending = saleForDay?.status === 'pending';
              const isApproved = Boolean(saleForDay) && !isPending;

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => saleForDay && setSelectedSale(saleForDay)}
                  style={{
                    textAlign: 'center',
                    minHeight: '42px',
                    padding: '0.25rem 0.05rem',
                    border: '1px solid #e0e0e0',
                    borderRadius: '8px',
                    backgroundColor: isPending ? '#ff9800' : isApproved ? '#000' : '#fff',
                    color: saleForDay ? '#fff' : '#000',
                    fontWeight: saleForDay ? '700' : '400',
                    fontSize: 'clamp(0.75rem, 2.5vw, 0.85rem)',
                    cursor: saleForDay ? 'pointer' : 'default',
                    minWidth: 0
                  }}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div style={{ marginTop: '1rem', padding: '0.75rem', backgroundColor: '#f5f5f5', borderRadius: '8px', display: 'flex', flexWrap: 'wrap', gap: '0.75rem 1.25rem', fontSize: '0.8rem' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ display: 'inline-block', width: '14px', height: '14px', backgroundColor: '#000', borderRadius: '3px' }} />
              Approved | स्वीकृत
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ display: 'inline-block', width: '14px', height: '14px', backgroundColor: '#ff9800', borderRadius: '3px' }} />
              Pending Approval | लंबित ({pendingCount})
            </span>
          </div>
        </div>

        {/* Recent Submitted Reports */}
        <div className="card" style={{ padding: '1rem', transform: 'none' }}>
          <h3 style={{ margin: '0 0 0.75rem 0', fontSize: '1.05rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <FileText size={18} />
            Recent Submissions | हाल की रिपोर्ट
          </h3>
          {myRecentSales.length === 0 ? (
            <div style={{ padding: '1.25rem', textAlign: 'center', color: '#666', fontSize: '0.9rem' }}>
              No sales reports submitted yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {myRecentSales.map((sale) => {
                const isPending = sale.status === 'pending';
                const totalBottlesSold = Array.isArray(sale.sale)
                  ? sale.sale.reduce((sum, s) => sum + (parseFloat(s.sale || 0) || 0), 0)
                  : 0;
                return (
                  <button
                    key={sale.id}
                    type="button"
                    onClick={() => setSelectedSale(sale)}
                    style={{
                      width: '100%',
                      padding: '0.85rem',
                      borderRadius: '10px',
                      border: '1px solid #e0e0e0',
                      backgroundColor: '#f8f9fa',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: '700', color: '#000', fontSize: '0.95rem' }}>
                        {formatDisplayDateSafe(sale.date)}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#555', marginTop: '0.15rem' }}>
                        Sold: {totalBottlesSold} btls • Cash: ₹{parseFloat(sale.cash_collected || 0).toFixed(0)} • UPI: ₹{parseFloat(sale.upi || 0).toFixed(0)}
                      </div>
                    </div>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        padding: '0.25rem 0.65rem',
                        borderRadius: '999px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        backgroundColor: isPending ? '#fff3cd' : '#e8f5e9',
                        color: isPending ? '#856404' : '#2e7d32'
                      }}
                    >
                      {isPending ? <Clock size={12} /> : <CheckCircle2 size={12} />}
                      {isPending ? 'Pending' : 'Approved'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Read-only Sale Summary Modal */}
      {selectedSale && (
        <div className="modal-overlay" onClick={() => setSelectedSale(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '560px', padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
                Report Summary — {formatDisplayDateSafe(selectedSale.date)}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedSale(null)}
                aria-label="Close report summary"
                style={{ minWidth: '44px', minHeight: '44px', border: '1px solid #ddd', borderRadius: '8px', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={20} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(140px, 100%), 1fr))', gap: '0.65rem', marginBottom: '1rem' }}>
              <div style={{ padding: '0.75rem', backgroundColor: '#f8f9fa', borderRadius: '8px' }}>
                <div style={{ fontSize: '0.75rem', color: '#666' }}>Status</div>
                <strong style={{ color: selectedSale.status === 'pending' ? '#e65100' : '#2e7d32' }}>
                  {selectedSale.status === 'pending' ? 'Pending Approval' : 'Approved'}
                </strong>
              </div>
              <div style={{ padding: '0.75rem', backgroundColor: '#e8f5e9', borderRadius: '8px' }}>
                <div style={{ fontSize: '0.75rem', color: '#2e7d32' }}>Cash Collected</div>
                <strong>₹{parseFloat(selectedSale.cash_collected || 0).toFixed(2)}</strong>
              </div>
              <div style={{ padding: '0.75rem', backgroundColor: '#e3f2fd', borderRadius: '8px' }}>
                <div style={{ fontSize: '0.75rem', color: '#1565c0' }}>UPI Total</div>
                <strong>₹{parseFloat(selectedSale.upi || 0).toFixed(2)}</strong>
              </div>
            </div>
            {selectedSale.remarks && (
              <div style={{ padding: '0.75rem', backgroundColor: '#fff8e1', borderRadius: '8px', fontSize: '0.85rem' }}>
                <strong>Remarks:</strong> {selectedSale.remarks}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default UserDashboard;
