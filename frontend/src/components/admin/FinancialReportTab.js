import React, { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../../utils/api';
import CustomDropdown from '../common/CustomDropdown';
import { exportFinancialReportToPDF } from '../../utils/pdfExport';
import { exportFinancialReportToExcel } from '../../utils/excelExport';
import {
  FileText,
  FileSpreadsheet,
  Calendar,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Wallet,
  Receipt,
  Search,
  RefreshCw
} from 'lucide-react';

const formatCurrency = (amount) => {
  const num = parseFloat(amount || 0);
  const formatted = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Math.abs(num));
  return num < 0 ? `-${formatted}` : formatted;
};

const formatDisplayDate = (dateStr) => {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('-');
  if (parts.length === 3) {
    const [y, m, d] = parts.map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }
  return new Date(dateStr).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

const formatMonthOptionLabel = (monthKey) => {
  if (monthKey === 'all') return 'All Months (Complete History)';
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  });
};

const FinancialReportTab = () => {
  const [selectedMonth, setSelectedMonth] = useState('');
  const [reportData, setReportData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expenseSearch, setExpenseSearch] = useState('');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('all');

  const fetchReport = useCallback(async (monthParam = '') => {
    try {
      setLoading(true);
      setError('');
      const query = monthParam ? `?month=${encodeURIComponent(monthParam)}` : '';
      const response = await api.get(`/financial-report${query}`);
      setReportData(response.data);
      if (!monthParam && response.data?.selectedMonth) {
        setSelectedMonth(response.data.selectedMonth);
      }
    } catch (err) {
      console.error('Error fetching financial report:', err);
      setError(err.response?.data?.error || 'Failed to load financial report');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport('');
  }, [fetchReport]);

  const handleMonthChange = (newMonth) => {
    setSelectedMonth(newMonth);
    fetchReport(newMonth);
  };

  const monthOptions = useMemo(() => {
    const months = reportData?.availableMonths || [];
    const options = [
      { value: 'all', label: 'All Months (Complete History)' },
      ...months.map((m) => ({
        value: m,
        label: formatMonthOptionLabel(m)
      }))
    ];
    return options;
  }, [reportData]);

  const activeMonthLabel = useMemo(() => {
    return formatMonthOptionLabel(selectedMonth || reportData?.selectedMonth || 'all');
  }, [selectedMonth, reportData]);

  const filteredExpenses = useMemo(() => {
    const items = reportData?.expenseItems || [];
    return items.filter((item) => {
      const matchesCategory =
        expenseCategoryFilter === 'all' || item.category === expenseCategoryFilter;
      const q = expenseSearch.trim().toLowerCase();
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        (item.paidFrom || '').toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [reportData, expenseCategoryFilter, expenseSearch]);

  const filteredExpensesTotal = useMemo(() => {
    return filteredExpenses.reduce((sum, item) => sum + parseFloat(item.amount || 0), 0);
  }, [filteredExpenses]);

  const handleDownloadPDF = () => {
    if (!reportData) return;
    exportFinancialReportToPDF(reportData, activeMonthLabel);
  };

  const handleDownloadExcel = () => {
    if (!reportData) return;
    exportFinancialReportToExcel(reportData, activeMonthLabel);
  };

  if (loading && !reportData) {
    return <div style={{ padding: '2rem', textAlign: 'center' }}>Loading financial report...</div>;
  }

  const summary = reportData?.summary || {};
  const cashSummary = reportData?.cashSummary || { accounts: [], totals: {} };
  const dailyRows = reportData?.dailyRows || [];
  const isProfitPositive = (summary.netProfit || 0) >= 0;

  return (
    <div style={{ padding: '0' }}>
      {error && (
        <div className="error" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {/* Header + Month Filter + Export Actions */}
      <div
        className="card"
        style={{
          marginBottom: '1.5rem',
          padding: '1.5rem',
          position: 'relative',
          zIndex: 20,
          transform: 'none'
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: '1.25rem'
          }}
        >
          <div>
            <h2
              style={{
                color: '#000',
                margin: 0,
                fontSize: 'clamp(1.5rem, 4vw, 2rem)',
                fontWeight: '700',
                letterSpacing: '0.5px'
              }}
            >
              Financial Report (Expenses, Profit & Cash)
            </h2>
            <p style={{ color: '#666', margin: '0.35rem 0 0 0', fontSize: '0.9rem' }}>
              Monthly revenue, cost of goods sold, itemized expenses, net profit & cash balances |{' '}
              <strong>{activeMonthLabel}</strong>
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.75rem',
              alignItems: 'flex-end',
              width: '100%'
            }}
          >
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <CustomDropdown
                label={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Calendar size={14} />
                    Filter Month
                  </span>
                }
                value={selectedMonth || reportData?.selectedMonth || ''}
                onChange={handleMonthChange}
                options={monthOptions}
                placeholder="Select Month"
              />
            </div>

            <button
              type="button"
              onClick={() => fetchReport(selectedMonth || reportData?.selectedMonth || '')}
              className="btn btn-secondary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.75rem 1rem',
                width: 'auto'
              }}
              disabled={loading}
            >
              <RefreshCw size={16} />
              Refresh
            </button>

            <button
              type="button"
              onClick={handleDownloadPDF}
              className="btn btn-primary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.75rem 1.25rem',
                backgroundColor: '#d32f2f',
                borderColor: '#d32f2f',
                width: 'auto'
              }}
              disabled={!reportData || loading}
            >
              <FileText size={16} />
              Download PDF
            </button>

            <button
              type="button"
              onClick={handleDownloadExcel}
              className="btn btn-success"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.75rem 1.25rem',
                backgroundColor: '#2e7d32',
                borderColor: '#2e7d32',
                width: 'auto'
              }}
              disabled={!reportData || loading}
            >
              <FileSpreadsheet size={16} />
              Download Excel
            </button>
          </div>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))',
          gap: '1rem',
          marginBottom: '1.75rem'
        }}
      >
        {/* Total Revenue */}
        <div
          className="card"
          style={{
            marginBottom: 0,
            padding: '1.25rem',
            background: 'linear-gradient(135deg, #1e3c72 0%, #2a5298 100%)',
            color: '#fff'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: '700', textTransform: 'uppercase', opacity: 0.9 }}>
              Total Revenue
            </span>
            <TrendingUp size={20} />
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: '700', marginBottom: '0.4rem' }}>
            {formatCurrency(summary.totalRevenue)}
          </div>
          <div style={{ fontSize: '0.75rem', opacity: 0.85, lineHeight: 1.4 }}>
            Sales: {formatCurrency(summary.productSales)} | Extra/Misc: {formatCurrency((summary.extraSales || 0) + (summary.miscIncome || 0))}
          </div>
        </div>

        {/* COGS & Gross Profit */}
        <div
          className="card"
          style={{
            marginBottom: 0,
            padding: '1.25rem',
            background: 'linear-gradient(135deg, #4b6cb7 0%, #182848 100%)',
            color: '#fff'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: '700', textTransform: 'uppercase', opacity: 0.9 }}>
              Gross Profit (After COGS)
            </span>
            <DollarSign size={20} />
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: '700', marginBottom: '0.4rem' }}>
            {formatCurrency(summary.grossProfit)}
          </div>
          <div style={{ fontSize: '0.75rem', opacity: 0.85, lineHeight: 1.4 }}>
            Product Cost (COGS): {formatCurrency(summary.cogs)}
          </div>
        </div>

        {/* Total Expenses */}
        <div
          className="card"
          style={{
            marginBottom: 0,
            padding: '1.25rem',
            background: 'linear-gradient(135deg, #cb2d3e 0%, #ef473a 100%)',
            color: '#fff'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: '700', textTransform: 'uppercase', opacity: 0.9 }}>
              Total Expenses
            </span>
            <Receipt size={20} />
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: '700', marginBottom: '0.4rem' }}>
            {formatCurrency(summary.totalExpenses)}
          </div>
          <div style={{ fontSize: '0.75rem', opacity: 0.85, lineHeight: 1.4 }}>
            Daily: {formatCurrency(summary.dailyExpenses)} | General: {formatCurrency(summary.generalExpenses)}
            {(summary.prepaidAmortized || 0) > 0 ? ` | Prepaid: ${formatCurrency(summary.prepaidAmortized)}` : ''}
          </div>
        </div>

        {/* Net Profit */}
        <div
          className="card"
          style={{
            marginBottom: 0,
            padding: '1.25rem',
            background: isProfitPositive
              ? 'linear-gradient(135deg, #1b5e20 0%, #2e7d32 100%)'
              : 'linear-gradient(135deg, #b71c1c 0%, #e53935 100%)',
            color: '#fff'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: '700', textTransform: 'uppercase', opacity: 0.95 }}>
              Net Profit
            </span>
            {isProfitPositive ? <TrendingUp size={20} /> : <TrendingDown size={20} />}
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: '700', marginBottom: '0.4rem' }}>
            {formatCurrency(summary.netProfit)}
          </div>
          <div style={{ fontSize: '0.75rem', opacity: 0.92, lineHeight: 1.4 }}>
            Net Margin: {(summary.profitMarginPct || 0).toFixed(2)}% (Revenue - COGS - Expenses)
          </div>
        </div>

        {/* Total Cash & Balances */}
        <div
          className="card"
          style={{
            marginBottom: 0,
            padding: '1.25rem',
            background: 'linear-gradient(135deg, #000000 0%, #434343 100%)',
            color: '#fff'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: '700', textTransform: 'uppercase', opacity: 0.9 }}>
              Total Cash & Balances
            </span>
            <Wallet size={20} />
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: '700', marginBottom: '0.4rem' }}>
            {formatCurrency(cashSummary.totals?.closingBalance)}
          </div>
          <div style={{ fontSize: '0.75rem', opacity: 0.85, lineHeight: 1.4 }}>
            Sales Coll.: {formatCurrency(summary.totalCashCollection)} (Cash {formatCurrency(summary.cashCollected)} + UPI {formatCurrency(summary.upiCollected)})
          </div>
        </div>
      </div>

      {/* Section 1: Daily Breakdown Table */}
      <div className="card" style={{ marginBottom: '1.75rem', padding: '1.5rem', transform: 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700', color: '#000' }}>
            Daily Breakdown ({dailyRows.length} days)
          </h3>
          <span style={{ fontSize: '0.85rem', color: '#666' }}>
            Net Profit = (Product Sales + Extra & Misc Income - COGS) - Total Expenses
          </span>
        </div>

        {dailyRows.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2.5rem', backgroundColor: '#f8f9fa', borderRadius: '8px', color: '#666' }}>
            No financial activity recorded for {activeMonthLabel}.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="desktop-only table-container" style={{ borderRadius: '8px' }}>
              <table className="table" style={{ marginBottom: 0 }}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Product Sales</th>
                    <th>Extra & Misc</th>
                    <th>Total Revenue</th>
                    <th>COGS (Cost)</th>
                    <th>Daily Exp.</th>
                    <th>General Exp.</th>
                    <th>Total Expenses</th>
                    <th>Net Profit</th>
                    <th>Cash Coll.</th>
                    <th>UPI Coll.</th>
                    <th>Total Coll.</th>
                  </tr>
                </thead>
                <tbody>
                  {dailyRows.map((row) => {
                    const extraAndMisc = (row.extraSales || 0) + (row.miscIncome || 0);
                    const generalAndPrepaid = (row.generalExpenses || 0) + (row.prepaidAmortized || 0);
                    return (
                      <tr key={row.date}>
                        <td style={{ fontWeight: '600' }}>{formatDisplayDate(row.date)}</td>
                        <td>{formatCurrency(row.productSales)}</td>
                        <td>{formatCurrency(extraAndMisc)}</td>
                        <td style={{ fontWeight: '700', color: '#1565c0' }}>{formatCurrency(row.totalRevenue)}</td>
                        <td style={{ color: '#555' }}>{formatCurrency(row.cogs)}</td>
                        <td style={{ color: '#e65100' }}>{formatCurrency(row.dailyExpenses)}</td>
                        <td style={{ color: '#c62828' }}>{formatCurrency(generalAndPrepaid)}</td>
                        <td style={{ fontWeight: '700', color: '#d32f2f' }}>{formatCurrency(row.totalExpenses)}</td>
                        <td
                          style={{
                            fontWeight: '700',
                            color: row.netProfit >= 0 ? '#2e7d32' : '#d32f2f'
                          }}
                        >
                          {formatCurrency(row.netProfit)}
                        </td>
                        <td>{formatCurrency(row.cashCollected)}</td>
                        <td style={{ color: '#2e7d32' }}>{formatCurrency(row.upiCollected)}</td>
                        <td style={{ fontWeight: '700' }}>{formatCurrency(row.totalCashCollection)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr style={{ backgroundColor: '#000', color: '#fff', fontWeight: '700' }}>
                    <td style={{ padding: '1rem', backgroundColor: '#000', color: '#fff' }}>TOTAL</td>
                    <td style={{ padding: '1rem' }}>{formatCurrency(summary.productSales)}</td>
                    <td style={{ padding: '1rem' }}>{formatCurrency((summary.extraSales || 0) + (summary.miscIncome || 0))}</td>
                    <td style={{ padding: '1rem' }}>{formatCurrency(summary.totalRevenue)}</td>
                    <td style={{ padding: '1rem' }}>{formatCurrency(summary.cogs)}</td>
                    <td style={{ padding: '1rem' }}>{formatCurrency(summary.dailyExpenses)}</td>
                    <td style={{ padding: '1rem' }}>{formatCurrency((summary.generalExpenses || 0) + (summary.prepaidAmortized || 0))}</td>
                    <td style={{ padding: '1rem' }}>{formatCurrency(summary.totalExpenses)}</td>
                    <td
                      style={{
                        padding: '1rem',
                        color: isProfitPositive ? '#69f0ae' : '#ff8a80'
                      }}
                    >
                      {formatCurrency(summary.netProfit)}
                    </td>
                    <td style={{ padding: '1rem' }}>{formatCurrency(summary.cashCollected)}</td>
                    <td style={{ padding: '1rem' }}>{formatCurrency(summary.upiCollected)}</td>
                    <td style={{ padding: '1rem' }}>{formatCurrency(summary.totalCashCollection)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="mobile-only">
              {dailyRows.map((row) => (
                <div
                  key={row.date}
                  className="card"
                  style={{ marginBottom: '0.875rem', padding: '1rem', borderLeft: `4px solid ${row.netProfit >= 0 ? '#2e7d32' : '#d32f2f'}` }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', borderBottom: '1px solid #eee', paddingBottom: '0.5rem' }}>
                    <strong>{formatDisplayDate(row.date)}</strong>
                    <span style={{ fontWeight: '700', color: row.netProfit >= 0 ? '#2e7d32' : '#d32f2f' }}>
                      Profit: {formatCurrency(row.netProfit)}
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(135px, 100%), 1fr))', gap: '0.5rem', fontSize: '0.85rem' }}>
                    <div>Revenue: <strong>{formatCurrency(row.totalRevenue)}</strong></div>
                    <div>COGS: <strong>{formatCurrency(row.cogs)}</strong></div>
                    <div>Expenses: <strong style={{ color: '#d32f2f' }}>{formatCurrency(row.totalExpenses)}</strong></div>
                    <div>Total Cash Coll.: <strong>{formatCurrency(row.totalCashCollection)}</strong></div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Section 2: Itemized Expenses Table */}
      <div className="card" style={{ marginBottom: '1.75rem', padding: '1.5rem', position: 'relative', zIndex: 10, transform: 'none' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
            marginBottom: '1rem'
          }}
        >
          <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700', color: '#000' }}>
            Itemized Expenses Detail ({filteredExpenses.length} items)
          </h3>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', width: '100%' }}>
            <div style={{ position: 'relative', flex: '1 1 180px', minWidth: 0 }}>
              <Search
                size={16}
                style={{
                  position: 'absolute',
                  left: '0.75rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#666'
                }}
              />
              <input
                type="text"
                className="form-control"
                placeholder="Search expenses..."
                value={expenseSearch}
                onChange={(e) => setExpenseSearch(e.target.value)}
                style={{ padding: '0.6rem 0.75rem 0.6rem 2.25rem', fontSize: '0.875rem' }}
              />
            </div>

            <div style={{ flex: '1 1 180px', minWidth: 0 }}>
              <CustomDropdown
                value={expenseCategoryFilter}
                onChange={setExpenseCategoryFilter}
                options={[
                  { value: 'all', label: 'All Expense Categories' },
                  { value: 'Daily Expense (Sales)', label: 'Daily Expense (Sales)' },
                  { value: 'General Expense', label: 'General Expense' },
                  { value: 'Recurring Expense', label: 'Recurring Expense' },
                  { value: 'Prepaid Amortized', label: 'Prepaid Amortized' }
                ]}
                placeholder="Filter by category"
              />
            </div>
          </div>
        </div>

        {filteredExpenses.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2rem', backgroundColor: '#f8f9fa', borderRadius: '8px', color: '#666' }}>
            No expenses found for the current filter.
          </div>
        ) : (
          <>
            <div className="desktop-only table-container" style={{ borderRadius: '8px' }}>
              <table className="table" style={{ marginBottom: 0 }}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Expense Name</th>
                    <th>Category</th>
                    <th>Paid From</th>
                    <th>Description</th>
                    <th style={{ textAlign: 'right' }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExpenses.map((item) => (
                    <tr key={item.id}>
                      <td style={{ fontWeight: '600' }}>{formatDisplayDate(item.date)}</td>
                      <td style={{ fontWeight: '600' }}>{item.name}</td>
                      <td>
                        <span
                          style={{
                            padding: '0.25rem 0.65rem',
                            borderRadius: '12px',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            backgroundColor:
                              item.category === 'Daily Expense (Sales)'
                                ? '#fff3e0'
                                : item.category === 'Recurring Expense'
                                  ? '#e3f2fd'
                                  : item.category === 'Prepaid Amortized'
                                    ? '#f3e5f5'
                                    : '#ffebee',
                            color:
                              item.category === 'Daily Expense (Sales)'
                                ? '#e65100'
                                : item.category === 'Recurring Expense'
                                  ? '#1565c0'
                                  : item.category === 'Prepaid Amortized'
                                    ? '#6a1b9a'
                                    : '#c62828'
                          }}
                        >
                          {item.category}
                        </span>
                      </td>
                      <td>{item.paidFrom}</td>
                      <td style={{ whiteSpace: 'normal', maxWidth: '280px', color: '#555' }}>
                        {item.description || '-'}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '700', color: '#d32f2f' }}>
                        {formatCurrency(item.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr style={{ backgroundColor: '#b71c1c', color: '#fff', fontWeight: '700' }}>
                    <td colSpan="5" style={{ padding: '1rem', backgroundColor: '#b71c1c', color: '#fff' }}>
                      TOTAL EXPENSES ({filteredExpenses.length} items)
                    </td>
                    <td style={{ padding: '1rem', textAlign: 'right', fontSize: '1.1rem' }}>
                      {formatCurrency(filteredExpensesTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mobile-only">
              {filteredExpenses.map((item) => (
                <div key={item.id} className="card" style={{ marginBottom: '0.75rem', padding: '1rem', borderLeft: '4px solid #d32f2f' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                    <strong>{item.name}</strong>
                    <strong style={{ color: '#d32f2f' }}>{formatCurrency(item.amount)}</strong>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#666' }}>
                    {formatDisplayDate(item.date)} • {item.category} • {item.paidFrom}
                  </div>
                  {item.description && (
                    <div style={{ fontSize: '0.8rem', color: '#444', marginTop: '0.35rem' }}>
                      {item.description}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Section 3: Cash & Balance Account Summary Table */}
      <div className="card" style={{ padding: '1.5rem', transform: 'none' }}>
        <h3 style={{ margin: '0 0 1rem 0', fontSize: '1.25rem', fontWeight: '700', color: '#000' }}>
          Cash & Balance Account Summary ({activeMonthLabel})
        </h3>

        <div className="desktop-only table-container" style={{ borderRadius: '8px', marginBottom: '1.25rem' }}>
          <table className="table" style={{ marginBottom: 0 }}>
            <thead>
              <tr>
                <th>Account</th>
                <th style={{ textAlign: 'right' }}>Opening Balance</th>
                <th style={{ textAlign: 'right' }}>Inflows (Credits)</th>
                <th style={{ textAlign: 'right' }}>Outflows (Debits)</th>
                <th style={{ textAlign: 'right' }}>Net Change</th>
                <th style={{ textAlign: 'right' }}>Month Closing Balance</th>
                <th style={{ textAlign: 'right' }}>Current Live Balance</th>
              </tr>
            </thead>
            <tbody>
              {(cashSummary.accounts || []).map((acc) => (
                <tr key={acc.account}>
                  <td style={{ fontWeight: '700' }}>{acc.label}</td>
                  <td style={{ textAlign: 'right' }}>{formatCurrency(acc.openingBalance)}</td>
                  <td style={{ textAlign: 'right', color: '#2e7d32', fontWeight: '600' }}>
                    +{formatCurrency(acc.inflows)}
                  </td>
                  <td style={{ textAlign: 'right', color: '#d32f2f', fontWeight: '600' }}>
                    -{formatCurrency(acc.outflows)}
                  </td>
                  <td
                    style={{
                      textAlign: 'right',
                      fontWeight: '700',
                      color: acc.netChange >= 0 ? '#2e7d32' : '#d32f2f'
                    }}
                  >
                    {formatCurrency(acc.netChange)}
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: '700', color: '#1565c0' }}>
                    {formatCurrency(acc.closingBalance)}
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: '700' }}>
                    {formatCurrency(acc.liveBalance)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ backgroundColor: '#0d47a1', color: '#fff', fontWeight: '700' }}>
                <td style={{ padding: '1rem', backgroundColor: '#0d47a1', color: '#fff' }}>TOTAL CASH & BALANCES</td>
                <td style={{ padding: '1rem', textAlign: 'right' }}>{formatCurrency(cashSummary.totals?.openingBalance)}</td>
                <td style={{ padding: '1rem', textAlign: 'right' }}>{formatCurrency(cashSummary.totals?.inflows)}</td>
                <td style={{ padding: '1rem', textAlign: 'right' }}>{formatCurrency(cashSummary.totals?.outflows)}</td>
                <td style={{ padding: '1rem', textAlign: 'right' }}>{formatCurrency(cashSummary.totals?.netChange)}</td>
                <td style={{ padding: '1rem', textAlign: 'right', fontSize: '1.1rem' }}>
                  {formatCurrency(cashSummary.totals?.closingBalance)}
                </td>
                <td style={{ padding: '1rem', textAlign: 'right', fontSize: '1.1rem' }}>
                  {formatCurrency(cashSummary.totals?.liveBalance)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Mobile Cash & Balance Cards */}
        <div className="mobile-only" style={{ marginBottom: '1.25rem' }}>
          {(cashSummary.accounts || []).map((acc) => (
            <div key={acc.account} className="card" style={{ marginBottom: '0.75rem', padding: '1rem', borderLeft: '4px solid #1565c0', transform: 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <strong>{acc.label}</strong>
                <strong style={{ color: '#1565c0' }}>{formatCurrency(acc.closingBalance)}</strong>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(135px, 100%), 1fr))', gap: '0.4rem', fontSize: '0.8rem' }}>
                <div>Open: <strong>{formatCurrency(acc.openingBalance)}</strong></div>
                <div>Live: <strong>{formatCurrency(acc.liveBalance)}</strong></div>
                <div style={{ color: '#2e7d32' }}>In: +{formatCurrency(acc.inflows)}</div>
                <div style={{ color: '#d32f2f' }}>Out: -{formatCurrency(acc.outflows)}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Additional Cash-Flow Context */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))',
            gap: '1rem',
            padding: '1rem',
            backgroundColor: '#f8f9fa',
            borderRadius: '8px',
            border: '1px solid #dee2e6'
          }}
        >
          <div>
            <div style={{ fontSize: '0.75rem', color: '#666', textTransform: 'uppercase', fontWeight: '600' }}>
              Credit Given (Sales)
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: '700', color: '#e65100' }}>
              {formatCurrency(summary.creditGiven)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#666', textTransform: 'uppercase', fontWeight: '600' }}>
              Credit Collected on Shop
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: '700', color: '#2e7d32' }}>
              {formatCurrency(summary.creditCollectedOnShop)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#666', textTransform: 'uppercase', fontWeight: '600' }}>
              Regular Credit Collected
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: '700', color: '#2e7d32' }}>
              {formatCurrency(summary.regularCreditCollected)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#666', textTransform: 'uppercase', fontWeight: '600' }}>
              Distributor Payments Paid
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: '700', color: '#1565c0' }}>
              {formatCurrency(summary.distributorPaymentsPaid)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FinancialReportTab;
