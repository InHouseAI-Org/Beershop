import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, Mic, Save, CheckCircle2, ArrowRight, ArrowLeft } from 'lucide-react';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import CustomDropdown from '../components/common/CustomDropdown';
import ProductCounterCard from '../components/sales/ProductCounterCard';
import VoiceCountModal from '../components/sales/VoiceCountModal';
import SalesReviewModal from '../components/sales/SalesReviewModal';
import { useFormSubmit } from '../hooks/useFormSubmit';
import {
  BOTTLES_PER_BOX,
  calculateTotalBottles,
  splitBottlesToBoxesAndLoose,
  hydrateProductEntries,
  buildInventoryReviewSummary,
  extractPreviousProductRefs,
  sortInventoryRows,
  formatLocalDateString,
  saveLocalAutoDraft,
  loadLocalAutoDraft,
  clearLocalAutoDraft
} from '../utils/inventoryCount';

const AddSales = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isSubmitting, handleSubmit: handleFormSubmit } = useFormSubmit();
  const [products, setProducts] = useState([]);
  const [creditHolders, setCreditHolders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Workflow step ('stock' | 'cash')
  const [activeStep, setActiveStep] = useState('stock');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'pending' | 'counted' | 'sold' | 'invalid'
  const [sortMode, setSortMode] = useState('top_movers'); // 'top_movers' | 'pending_first' | 'alpha'
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'walk'
  const [walkProductId, setWalkProductId] = useState(null);
  const [walkCompleted, setWalkCompleted] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [salesHistory, setSalesHistory] = useState([]);

  // Form data
  const [saleDate, setSaleDate] = useState(formatLocalDateString(new Date()));
  const [productData, setProductData] = useState({});
  const [upiTotal, setUpiTotal] = useState('');
  const [miscellaneousCash, setMiscellaneousCash] = useState('');
  const [miscellaneousUPI, setMiscellaneousUPI] = useState('');
  const [creditEntries, setCreditEntries] = useState([]);
  const [creditTaken, setCreditTaken] = useState([]);
  const [dailyExpenses, setDailyExpenses] = useState([]);
  const [remarks, setRemarks] = useState('');
  const [dateError, setDateError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [galaBalanceYesterday, setGalaBalanceYesterday] = useState(0);
  const [lastSalesReportDate, setLastSalesReportDate] = useState(null);
  const [latestOrderDate, setLatestOrderDate] = useState(null);

  // Draft & auto-save state
  const [isDraftLoaded, setIsDraftLoaded] = useState(false);
  const [draftNotice, setDraftNotice] = useState('');
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState('');
  const hasHydratedRef = useRef(false);

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-save form changes locally so reloads never lose counting progress
  useEffect(() => {
    if (!hasHydratedRef.current || loading || products.length === 0) return;

    const timer = setTimeout(() => {
      const ok = saveLocalAutoDraft(user, {
        saleDate,
        productData,
        upiTotal,
        miscellaneousCash,
        miscellaneousUPI,
        creditEntries,
        creditTaken,
        dailyExpenses,
        remarks
      });
      if (ok) {
        setLastAutoSavedAt(
          new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
        );
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [
    user,
    loading,
    products.length,
    saleDate,
    productData,
    upiTotal,
    miscellaneousCash,
    miscellaneousUPI,
    creditEntries,
    creditTaken,
    dailyExpenses,
    remarks
  ]);

  const fetchData = async () => {
    try {
      const [productsRes, creditHoldersRes, inventoryRes, balancesRes, salesRes] = await Promise.all([
        api.get('/products'),
        api.get('/credit-holders'),
        api.get('/inventory'),
        api.get('/balances/organisation'),
        api.get('/sales')
      ]);

      setProducts(productsRes.data);
      setCreditHolders(creditHoldersRes.data);

      // Find the last sales report date using safe local YYYY-MM-DD comparisons
      const allSales = [...(salesRes.data || [])];
      setSalesHistory(allSales);
      if (allSales.length > 0) {
        allSales.sort((a, b) => formatLocalDateString(b.date).localeCompare(formatLocalDateString(a.date)));
        const lastYmd = formatLocalDateString(allSales[0].date);
        if (lastYmd) {
          const [y, m, d] = lastYmd.split('-').map(Number);
          setLastSalesReportDate(new Date(y, m - 1, d));
        }
      }

      // Try to find the latest order date (optional - admin-only endpoint may return 403 for salesperson)
      try {
        const ordersRes = await api.get('/orders');
        const allOrders = [...(ordersRes.data || [])];
        if (allOrders.length > 0) {
          allOrders.sort((a, b) => formatLocalDateString(b.order_date).localeCompare(formatLocalDateString(a.order_date)));
          const latestYmd = formatLocalDateString(allOrders[0].order_date);
          if (latestYmd) {
            const [y, m, d] = latestYmd.split('-').map(Number);
            setLatestOrderDate(new Date(y, m - 1, d));
          }
        }
      } catch {
        // Expected for salesperson role
      }

      if (balancesRes.data) {
        setGalaBalanceYesterday(parseFloat(balancesRes.data.galaBalance || 0));
      }

      // Restore draft from server first, or fall back to newer local auto-save
      let serverDraft = null;
      let serverDraftUpdated = 0;
      try {
        const draftRes = await api.get('/sales-drafts');
        if (draftRes.data?.draft?.draft_data) {
          serverDraft = draftRes.data.draft.draft_data;
          serverDraftUpdated = new Date(draftRes.data.draft.updated_at || 0).getTime();
        }
      } catch {
        // No server draft
      }

      const localDraft = loadLocalAutoDraft(user);
      const localDraftUpdated = localDraft?.savedAt ? new Date(localDraft.savedAt).getTime() : 0;

      const activeDraft =
        localDraft && localDraftUpdated > serverDraftUpdated
          ? localDraft
          : serverDraft;

      const hydratedProducts = hydrateProductEntries(
        productsRes.data,
        inventoryRes.data,
        activeDraft?.productData || null,
        BOTTLES_PER_BOX
      );
      setProductData(hydratedProducts);

      if (activeDraft) {
        if (Array.isArray(activeDraft.creditEntries)) {
          setCreditEntries(
            activeDraft.creditEntries.filter((entry) => {
              const holderExists = creditHoldersRes.data.some((ch) => ch.id === entry.creditHolderId);
              return holderExists || !entry.creditHolderId;
            })
          );
        }
        if (Array.isArray(activeDraft.creditTaken)) {
          setCreditTaken(
            activeDraft.creditTaken.filter((entry) => {
              const holderExists = creditHoldersRes.data.some((ch) => ch.id === entry.creditHolderId);
              return holderExists || !entry.creditHolderId;
            })
          );
        }
        if (activeDraft.saleDate) setSaleDate(formatLocalDateString(activeDraft.saleDate));
        if (activeDraft.upiTotal !== undefined) setUpiTotal(activeDraft.upiTotal);
        if (activeDraft.miscellaneousCash !== undefined) setMiscellaneousCash(activeDraft.miscellaneousCash);
        if (activeDraft.miscellaneousUPI !== undefined) setMiscellaneousUPI(activeDraft.miscellaneousUPI);
        if (Array.isArray(activeDraft.dailyExpenses)) setDailyExpenses(activeDraft.dailyExpenses);
        if (activeDraft.remarks !== undefined) setRemarks(activeDraft.remarks);

        setIsDraftLoaded(true);
        setDraftNotice(
          activeDraft === localDraft && localDraftUpdated > serverDraftUpdated
            ? 'Restored auto-saved session from this device with live inventory opening stock.'
            : 'Draft loaded with fresh opening stock and balances.'
        );
      }

      hasHydratedRef.current = true;
      setLoading(false);
    } catch (err) {
      setError('Failed to load sales form data. Please check connection and retry.');
      setLoading(false);
    }
  };

  // Update product from Closed Boxes & Loose Bottles
  const handleSetBoxAndLoose = (productId, rawBoxes, rawLoose) => {
    setProductData((prev) => {
      const current = prev[productId] || { openingStock: 0 };
      const opening = Number(current.openingStock || 0);
      const closing = calculateTotalBottles(rawBoxes, rawLoose, BOTTLES_PER_BOX);
      const sale = opening - closing;
      return {
        ...prev,
        [productId]: {
          ...current,
          closedBoxes: rawBoxes,
          looseBottles: rawLoose,
          closingStock: String(closing),
          sale: String(sale),
          counted: true
        }
      };
    });
  };

  // Atomic relative delta update so rapid mobile thumb taps never suffer stale closures
  const handleAdjustBoxAndLoose = (productId, deltaBoxes = 0, deltaLoose = 0) => {
    setProductData((prev) => {
      const current = prev[productId] || { openingStock: 0 };
      const opening = Number(current.openingStock || 0);
      const isCounted = Boolean(current.counted);
      const baseBoxes = isCounted ? Math.max(0, parseInt(current.closedBoxes || 0, 10) || 0) : 0;
      const baseLoose = isCounted ? Math.max(0, parseInt(current.looseBottles || 0, 10) || 0) : 0;
      const nextBoxes = Math.max(0, baseBoxes + deltaBoxes);
      const nextLoose = Math.max(0, baseLoose + deltaLoose);
      const closing = calculateTotalBottles(nextBoxes, nextLoose, BOTTLES_PER_BOX);
      return {
        ...prev,
        [productId]: {
          ...current,
          closedBoxes: String(nextBoxes),
          looseBottles: String(nextLoose),
          closingStock: String(closing),
          sale: String(opening - closing),
          counted: true
        }
      };
    });
  };

  // Atomic -1 bottle sold shortcut (counts backward from Opening when pending, or current closing)
  const handleSubtractOneSold = (productId) => {
    setProductData((prev) => {
      const current = prev[productId] || { openingStock: 0 };
      const opening = Number(current.openingStock || 0);
      const isCounted = Boolean(current.counted);
      const currentClosing = isCounted
        ? Number(current.closingStock ?? calculateTotalBottles(current.closedBoxes, current.looseBottles, BOTTLES_PER_BOX))
        : opening;
      const nextClosing = Math.max(0, currentClosing - 1);
      const nextSplit = splitBottlesToBoxesAndLoose(nextClosing, BOTTLES_PER_BOX);
      return {
        ...prev,
        [productId]: {
          ...current,
          closedBoxes: String(nextSplit.closedBoxes),
          looseBottles: String(nextSplit.looseBottles),
          closingStock: String(nextClosing),
          sale: String(opening - nextClosing),
          counted: true
        }
      };
    });
  };

  // Fallback direct Closing Stock input (auto-splits into Closed Boxes + Loose Bottles)
  const handleSetDirectClosing = (productId, rawClosing) => {
    if (rawClosing === '') {
      handleResetPending(productId);
      return;
    }
    const numeric = Math.max(0, Number(rawClosing) || 0);
    const split = splitBottlesToBoxesAndLoose(numeric, BOTTLES_PER_BOX);
    setProductData((prev) => {
      const current = prev[productId] || { openingStock: 0 };
      const opening = Number(current.openingStock || 0);
      return {
        ...prev,
        [productId]: {
          ...current,
          closedBoxes: String(split.closedBoxes),
          looseBottles: String(split.looseBottles),
          closingStock: rawClosing,
          sale: String(opening - numeric),
          counted: true
        }
      };
    });
  };

  // Fallback direct Sold Qty input
  const handleSetDirectSale = (productId, rawSale) => {
    if (rawSale === '') {
      handleResetPending(productId);
      return;
    }
    const saleQty = Math.max(0, Number(rawSale) || 0);
    setProductData((prev) => {
      const current = prev[productId] || { openingStock: 0 };
      const opening = Number(current.openingStock || 0);
      const closing = opening - saleQty;
      const split = splitBottlesToBoxesAndLoose(Math.max(0, closing), BOTTLES_PER_BOX);
      return {
        ...prev,
        [productId]: {
          ...current,
          closedBoxes: closing >= 0 ? String(split.closedBoxes) : '0',
          looseBottles: closing >= 0 ? String(split.looseBottles) : '0',
          closingStock: String(closing),
          sale: rawSale,
          counted: true
        }
      };
    });
  };

  const handleResetPending = (productId) => {
    setProductData((prev) => {
      const current = prev[productId] || { openingStock: 0 };
      return {
        ...prev,
        [productId]: {
          ...current,
          closedBoxes: '',
          looseBottles: '',
          closingStock: '',
          sale: '',
          counted: false
        }
      };
    });
  };

  const handleApplyVoiceEntries = (verifiedItems) => {
    setProductData((prev) => {
      const next = { ...prev };
      verifiedItems.forEach((item) => {
        if (!item.productId || !next[item.productId]) return;
        const opening = Number(next[item.productId].openingStock || 0);
        const closing = calculateTotalBottles(item.boxes, item.looseBottles, BOTTLES_PER_BOX);
        next[item.productId] = {
          ...next[item.productId],
          closedBoxes: String(item.boxes),
          looseBottles: String(item.looseBottles),
          closingStock: String(closing),
          sale: String(opening - closing),
          counted: true
        };
      });
      return next;
    });
  };

  const handleMarkPendingAsNoSale = () => {
    setProductData((prev) => {
      const next = { ...prev };
      products.forEach((product) => {
        const entry = next[product.id];
        if (!entry || !entry.counted) {
          const opening = Number(entry?.openingStock || 0);
          const split = splitBottlesToBoxesAndLoose(opening, BOTTLES_PER_BOX);
          next[product.id] = {
            ...(entry || { openingStock: opening }),
            closedBoxes: String(split.closedBoxes),
            looseBottles: String(split.looseBottles),
            closingStock: String(opening),
            sale: '0',
            counted: true
          };
        }
      });
      return next;
    });
  };

  // Credit Given handlers (immutable updates)
  const addCreditEntry = () => {
    setCreditEntries((prev) => [...prev, { creditHolderId: '', amount: '' }]);
  };

  const updateCreditEntry = (index, field, value) => {
    setCreditEntries((prev) =>
      prev.map((entry, i) => (i === index ? { ...entry, [field]: value } : entry))
    );
  };

  const removeCreditEntry = (index) => {
    setCreditEntries((prev) => prev.filter((_, i) => i !== index));
  };

  // Credit Collected handlers
  const addCreditTaken = () => {
    setCreditTaken((prev) => [...prev, { creditHolderId: '', amount: '', collectedIn: 'cash_balance' }]);
  };

  const updateCreditTaken = (index, field, value) => {
    setCreditTaken((prev) =>
      prev.map((entry, i) => (i === index ? { ...entry, [field]: value } : entry))
    );
  };

  const removeCreditTaken = (index) => {
    setCreditTaken((prev) => prev.filter((_, i) => i !== index));
  };

  // Daily Expenses handlers
  const addDailyExpense = () => {
    setDailyExpenses((prev) => [...prev, { name: '', description: '', amount: '' }]);
  };

  const updateDailyExpense = (index, field, value) => {
    setDailyExpenses((prev) =>
      prev.map((exp, i) => (i === index ? { ...exp, [field]: value } : exp))
    );
  };

  const removeDailyExpense = (index) => {
    setDailyExpenses((prev) => prev.filter((_, i) => i !== index));
  };

  const reviewSummary = useMemo(
    () => buildInventoryReviewSummary(products, productData, BOTTLES_PER_BOX),
    [products, productData]
  );

  const calculateTotals = () => {
    const totalSales = Math.max(0, reviewSummary.totalSaleValue);

    const totalCreditGiven = creditEntries.reduce((sum, entry) => {
      return sum + (entry.creditHolderId && entry.amount ? Math.max(0, parseFloat(entry.amount) || 0) : 0);
    }, 0);

    const creditTakenCash = creditTaken
      .filter((c) => c.collectedIn === 'cash_balance')
      .reduce((sum, c) => sum + Math.max(0, parseFloat(c.amount) || 0), 0);

    const creditTakenUPI = creditTaken
      .filter((c) => c.collectedIn === 'bank_balance')
      .reduce((sum, c) => sum + Math.max(0, parseFloat(c.amount) || 0), 0);

    const miscCash = Math.max(0, parseFloat(miscellaneousCash || 0) || 0);
    const miscUPI = Math.max(0, parseFloat(miscellaneousUPI || 0) || 0);

    const totalExpenses = dailyExpenses.reduce((sum, expense) => {
      return sum + Math.max(0, parseFloat(expense.amount) || 0);
    }, 0);

    const upiTotalValue = Math.max(0, parseFloat(upiTotal || 0) || 0);

    const upiSales = Math.max(0, upiTotalValue - creditTakenUPI - miscUPI);
    const cashSales = Math.max(0, totalSales - upiSales + miscCash);
    const cashCollected = Math.max(0, cashSales + creditTakenCash - totalCreditGiven - totalExpenses);

    return {
      totalSales,
      totalCreditGiven,
      creditTakenCash,
      creditTakenUPI,
      miscCash,
      miscUPI,
      totalExpenses,
      upiSales,
      cashSales,
      cashCollected
    };
  };

  const totals = calculateTotals();

  const prevRefs = useMemo(
    () => extractPreviousProductRefs(salesHistory, BOTTLES_PER_BOX),
    [salesHistory]
  );

  const sortedRows = useMemo(
    () => sortInventoryRows(reviewSummary.rows, sortMode, prevRefs),
    [reviewSummary.rows, sortMode, prevRefs]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedRows.filter((row) => {
      const matchesSearch = !q || row.product.product_name.toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (statusFilter === 'pending') return row.status === 'pending';
      if (statusFilter === 'counted') return row.isCounted;
      if (statusFilter === 'sold') return row.isCounted && row.sale > 0;
      if (statusFilter === 'invalid') return row.status === 'invalid';
      return true;
    });
  }, [sortedRows, searchQuery, statusFilter]);

  const walkQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedRows;
    return sortedRows.filter((row) =>
      row.product.product_name.toLowerCase().includes(q)
    );
  }, [sortedRows, searchQuery]);

  const activeWalkIndex = useMemo(() => {
    if (walkQueue.length === 0) return -1;
    const idx = walkQueue.findIndex((row) => row.product.id === walkProductId);
    if (idx >= 0) return idx;
    const firstRemainingIdx = walkQueue.findIndex(
      (row) => row.status === 'pending' || row.status === 'invalid'
    );
    return firstRemainingIdx >= 0 ? firstRemainingIdx : 0;
  }, [walkQueue, walkProductId]);

  const handleEnterWalkMode = () => {
    const firstRemaining = walkQueue.find(
      (row) => row.status === 'pending' || row.status === 'invalid'
    );
    setViewMode('walk');
    if (firstRemaining) {
      setWalkCompleted(false);
      setWalkProductId(firstRemaining.product.id);
    } else if (reviewSummary.pendingCount === 0 && reviewSummary.invalidCount === 0) {
      setWalkCompleted(true);
      setWalkProductId(walkQueue[0]?.product?.id || null);
    } else {
      setWalkCompleted(false);
      setWalkProductId(walkQueue[0]?.product?.id || null);
    }
  };

  const handleWalkConfirmNext = (completedProductId) => {
    const currentIdx = walkQueue.findIndex((row) => row.product.id === completedProductId);
    const isUnresolved = (row) =>
      row.product.id !== completedProductId &&
      (row.status === 'pending' || row.status === 'invalid');

    let nextRow = null;
    for (let i = currentIdx + 1; i < walkQueue.length; i += 1) {
      if (isUnresolved(walkQueue[i])) {
        nextRow = walkQueue[i];
        break;
      }
    }
    if (!nextRow) {
      for (let i = 0; i < Math.max(0, currentIdx); i += 1) {
        if (isUnresolved(walkQueue[i])) {
          nextRow = walkQueue[i];
          break;
        }
      }
    }

    if (nextRow) {
      setWalkCompleted(false);
      setWalkProductId(nextRow.product.id);
    } else {
      setWalkCompleted(true);
    }
  };

  const handleWalkSkip = () => {
    if (walkQueue.length <= 1 || activeWalkIndex < 0) return;
    let nextRow = null;
    for (let i = activeWalkIndex + 1; i < walkQueue.length; i += 1) {
      if (walkQueue[i].status === 'pending' || walkQueue[i].status === 'invalid') {
        nextRow = walkQueue[i];
        break;
      }
    }
    if (!nextRow) {
      for (let i = 0; i < activeWalkIndex; i += 1) {
        if (walkQueue[i].status === 'pending' || walkQueue[i].status === 'invalid') {
          nextRow = walkQueue[i];
          break;
        }
      }
    }
    if (!nextRow) {
      nextRow = walkQueue[(activeWalkIndex + 1) % walkQueue.length];
    }
    if (nextRow) {
      setWalkCompleted(false);
      setWalkProductId(nextRow.product.id);
    }
  };

  const handleWalkPrev = () => {
    if (activeWalkIndex <= 0) return;
    setWalkCompleted(false);
    setWalkProductId(walkQueue[activeWalkIndex - 1].product.id);
  };

  const checkDateAvailability = async (selectedDate) => {
    setDateError('');
    if (!selectedDate) return true;

    try {
      const response = await api.get('/sales');
      const userSales = (response.data || []).filter((sale) => sale.user_id);
      const existingSale = userSales.find(
        (sale) => sale.date && formatLocalDateString(sale.date) === selectedDate
      );

      if (existingSale) {
        setDateError(
          'Sale already exists for this date! Please select a different date. | इस तारीख के लिए बिक्री पहले से मौजूद है!'
        );
        return false;
      }
      return true;
    } catch {
      return true;
    }
  };

  const handleDateChange = async (newDate) => {
    setSaleDate(newDate);
    await checkDateAvailability(newDate);
  };

  const handleSubmit = async () => {
    await handleFormSubmit(
      async () => {
        if (reviewSummary.invalidCount > 0) {
          throw new Error('Please fix invalid product counts before submitting.');
        }
        if (reviewSummary.pendingCount > 0) {
          throw new Error('Please count all pending products or mark them as 0 Sold before submitting.');
        }

        const response = await api.get('/sales');
        const userSales = (response.data || []).filter((sale) => sale.user_id);
        const existingSale = userSales.find(
          (sale) => sale.date && formatLocalDateString(sale.date) === saleDate
        );

        if (existingSale) {
          throw new Error(
            'Sale already exists for this date. Cannot submit duplicate.\n\nइस तारीख के लिए बिक्री पहले से मौजूद है।'
          );
        }

        const openingStockData = [];
        const closingStockData = [];
        const saleData = [];

        reviewSummary.rows.forEach((row) => {
          openingStockData.push({
            product_id: row.product.id,
            opening_stock: row.opening
          });
          closingStockData.push({
            product_id: row.product.id,
            closing_stock: row.closing
          });
          saleData.push({
            product_id: row.product.id,
            sale: row.sale
          });
        });

        const creditData = creditEntries
          .filter((entry) => entry.creditHolderId && parseFloat(entry.amount) > 0)
          .map((entry) => ({
            credit_holder_id: entry.creditHolderId,
            creditgiven: parseFloat(entry.amount)
          }));

        const creditTakenData = creditTaken
          .filter((ct) => ct.creditHolderId && parseFloat(ct.amount) > 0)
          .map((ct) => ({
            creditHolderId: ct.creditHolderId,
            amount: parseFloat(ct.amount),
            collectedIn: ct.collectedIn || 'cash_balance'
          }));

        const expensesData = dailyExpenses
          .filter((exp) => exp.name && parseFloat(exp.amount) > 0)
          .map((exp) => ({
            name: exp.name.trim(),
            description: exp.description || '',
            amount: parseFloat(exp.amount)
          }));

        const payload = {
          date: saleDate,
          openingStock: openingStockData.length > 0 ? openingStockData : null,
          closingStock: closingStockData.length > 0 ? closingStockData : null,
          sale: saleData.length > 0 ? saleData : null,
          cashCollected: totals.cashCollected,
          upi: parseFloat(upiTotal) || 0,
          miscellaneous:
            (parseFloat(miscellaneousCash || 0) || 0) + (parseFloat(miscellaneousUPI || 0) || 0),
          miscellaneousType: 'both',
          miscellaneousCash: parseFloat(miscellaneousCash) || 0,
          miscellaneousUPI: parseFloat(miscellaneousUPI) || 0,
          credit: creditData.length > 0 ? creditData : null,
          creditTaken: creditTakenData.length > 0 ? creditTakenData : null,
          dailyExpenses: expensesData.length > 0 ? expensesData : null,
          remarks: remarks || null
        };

        await api.post('/sales', payload);

        try {
          await api.delete('/sales-drafts');
        } catch {
          // Ignore if no server draft
        }
        clearLocalAutoDraft(user);

        return payload;
      },
      {
        successMessage:
          '✅ Sales report submitted successfully!\n\nबिक्री रिपोर्ट सफलतापूर्वक सबमिट की गई!',
        onSuccess: () => {
          navigate('/dashboard');
        }
      }
    );
  };

  const handleSaveDraft = async () => {
    await handleFormSubmit(
      async () => {
        const draftPayload = {
          saleDate,
          productData,
          upiTotal,
          miscellaneousCash,
          miscellaneousUPI,
          creditEntries,
          creditTaken,
          dailyExpenses,
          remarks
        };

        await api.post('/sales-drafts', draftPayload);
        saveLocalAutoDraft(user, draftPayload);
        setIsDraftLoaded(true);
        setDraftNotice('Draft saved to server and device.');
      },
      {
        successMessage:
          '✅ Draft saved successfully! You can resume later.\n\nड्राफ्ट सफलतापूर्वक सहेजा गया!'
      }
    );
  };

  const handleClearDraft = async () => {
    const confirmed = window.confirm(
      'Clear saved draft and reset all counts?\n\nक्या आप सहेजा गया ड्राफ्ट हटाकर फॉर्म रीसेट करना चाहते हैं?'
    );
    if (!confirmed) return;

    await handleFormSubmit(
      async () => {
        try {
          await api.delete('/sales-drafts');
        } catch {
          // Ignore if only local draft existed
        }
        clearLocalAutoDraft(user);

        setIsDraftLoaded(false);
        setDraftNotice('');
        setSaleDate(formatLocalDateString(new Date()));
        setUpiTotal('');
        setMiscellaneousCash('');
        setMiscellaneousUPI('');
        setCreditEntries([]);
        setCreditTaken([]);
        setDailyExpenses([]);
        setRemarks('');
        hasHydratedRef.current = false;
        await fetchData();
      },
      {
        successMessage: '✅ Draft cleared successfully!\n\nड्राफ्ट सफलतापूर्वक हटा दिया गया!'
      }
    );
  };

  if (loading) {
    return (
      <div className="container" style={{ marginTop: '2rem', textAlign: 'center' }}>
        Loading... | लोड हो रहा है...
      </div>
    );
  }

  const maxAllowedExpenses = Math.max(
    0,
    galaBalanceYesterday + totals.cashSales + totals.creditTakenCash - totals.totalCreditGiven
  );
  const isExpenseExceeding = totals.totalExpenses > maxAllowedExpenses;

  const minSaleDateString = (() => {
    let salesReportMin = null;
    let orderMin = null;
    if (lastSalesReportDate) {
      salesReportMin = new Date(lastSalesReportDate);
      salesReportMin.setDate(salesReportMin.getDate() + 1);
    }
    if (latestOrderDate) {
      orderMin = new Date(latestOrderDate);
    }
    let minDate = null;
    if (salesReportMin && orderMin) {
      minDate = salesReportMin > orderMin ? salesReportMin : orderMin;
    } else {
      minDate = salesReportMin || orderMin;
    }
    if (minDate) return formatLocalDateString(minDate);
    const fallback = new Date();
    fallback.setDate(fallback.getDate() - 30);
    return formatLocalDateString(fallback);
  })();

  const maxSaleDateString = formatLocalDateString(new Date());

  return (
    <div style={{ paddingBottom: '175px' }}>
      <div className="header">
        <div className="header-content">
          <div>
            <h1>Daily Sales & Stock | दैनिक बिक्री रिपोर्ट</h1>
            <p style={{ color: '#ccc', fontSize: '0.85rem', marginTop: '0.2rem' }}>
              Count Closed Boxes (×24) + Loose Bottles • बंद पेटी + खुली बोतलें
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="btn btn-secondary"
            style={{ width: 'auto', minHeight: '44px' }}
          >
            Back | वापस
          </button>
        </div>
      </div>

      <div className="container" style={{ paddingTop: '1rem' }}>
        {error && (
          <div className="error" style={{ marginBottom: '1rem' }}>
            {error}
          </div>
        )}

        {/* Draft / Auto-Save Notice */}
        {(isDraftLoaded || draftNotice) && (
          <div
            style={{
              backgroundColor: '#fff8e1',
              border: '2px solid #ffc107',
              borderRadius: '10px',
              padding: '0.85rem 1rem',
              marginBottom: '1rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}
          >
            <div style={{ flex: '1 1 200px' }}>
              <strong style={{ color: '#856404', fontSize: '0.9rem' }}>
                📝 Draft Active | ड्राफ्ट लोड किया गया
              </strong>
              <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.8rem', color: '#6d4c00' }}>
                {draftNotice || 'Restored with live opening stock and refreshed totals.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearDraft}
              className="btn btn-secondary"
              style={{ width: 'auto', minHeight: '42px', fontSize: '0.82rem', padding: '0.45rem 0.85rem', borderColor: '#856404', color: '#856404' }}
            >
              Reset Draft | रीसेट
            </button>
          </div>
        )}

        {/* Step Navigation Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '0.5rem',
            marginBottom: '1rem'
          }}
        >
          <button
            type="button"
            onClick={() => setActiveStep('stock')}
            style={{
              minHeight: '48px',
              padding: '0.6rem 0.5rem',
              borderRadius: '10px',
              border: '2px solid #000',
              backgroundColor: activeStep === 'stock' ? '#000' : '#fff',
              color: activeStep === 'stock' ? '#fff' : '#000',
              fontWeight: '700',
              fontSize: '0.88rem',
              lineHeight: '1.25',
              wordBreak: 'break-word',
              cursor: 'pointer'
            }}
          >
            1. Stock Count ({reviewSummary.countedCount}/{reviewSummary.totalProducts})
          </button>
          <button
            type="button"
            onClick={() => setActiveStep('cash')}
            style={{
              minHeight: '48px',
              padding: '0.6rem 0.5rem',
              borderRadius: '10px',
              border: '2px solid #000',
              backgroundColor: activeStep === 'cash' ? '#000' : '#fff',
              color: activeStep === 'cash' ? '#fff' : '#000',
              fontWeight: '700',
              fontSize: '0.88rem',
              lineHeight: '1.25',
              wordBreak: 'break-word',
              cursor: 'pointer'
            }}
          >
            2. Cash, UPI & Credit
          </button>
        </div>

        {/* STEP 1: SIMPLIFIED INVENTORY COUNTING */}
        {activeStep === 'stock' && (
          <>
            {/* Compact Date Strip */}
            <div className="card" style={{ padding: '1rem', marginBottom: '1rem', transform: 'none' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ flex: '1 1 180px' }}>
                  <label htmlFor="saleDate" style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', marginBottom: '0.3rem' }}>
                    Sale Date | बिक्री तारीख
                  </label>
                  <input
                    type="date"
                    id="saleDate"
                    className="form-control"
                    value={saleDate}
                    onChange={(e) => handleDateChange(e.target.value)}
                    min={minSaleDateString}
                    max={maxSaleDateString}
                    style={{
                      fontSize: '1rem',
                      padding: '0.65rem 0.75rem',
                      minHeight: '44px',
                      borderColor: dateError ? '#dc3545' : '#e0e0e0'
                    }}
                    required
                  />
                </div>
                <div style={{ flex: '1 1 200px', fontSize: '0.8rem', color: '#555', backgroundColor: '#f8f9fa', padding: '0.6rem 0.75rem', borderRadius: '8px' }}>
                  Allowed: <strong>{minSaleDateString}</strong> to <strong>{maxSaleDateString}</strong>
                </div>
              </div>
              {dateError && (
                <div style={{ marginTop: '0.65rem', padding: '0.65rem', backgroundColor: '#ffebee', color: '#b71c1c', borderRadius: '8px', fontWeight: '700', fontSize: '0.85rem' }}>
                  ⚠️ {dateError}
                </div>
              )}
            </div>

            {/* Search, Progress & Voice Bar */}
            <div
              className="card"
              style={{
                padding: '1rem',
                marginBottom: '1rem',
                transform: 'none',
                border: '2px solid #000'
              }}
            >
              {/* Progress Indicator */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.88rem', fontWeight: '700', color: '#000' }}>
                  Progress: {reviewSummary.countedCount} / {reviewSummary.totalProducts} Counted ({reviewSummary.progressPct}%)
                </span>
                <span style={{ fontSize: '0.9rem', fontWeight: '700', color: '#2e7d32' }}>
                  Sale: ₹{totals.totalSales.toFixed(2)}
                </span>
              </div>
              <div style={{ width: '100%', height: '8px', backgroundColor: '#e0e0e0', borderRadius: '999px', overflow: 'hidden', marginBottom: '0.75rem' }}>
                <div
                  style={{
                    width: `${reviewSummary.progressPct}%`,
                    height: '100%',
                    backgroundColor: reviewSummary.invalidCount > 0 ? '#d32f2f' : '#2e7d32',
                    transition: 'width 0.2s ease'
                  }}
                />
              </div>

              {/* Search + Voice CTA */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.7rem' }}>
                <div style={{ position: 'relative', flex: '1 1 190px', minWidth: 0 }}>
                  <Search
                    size={18}
                    style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#666', pointerEvents: 'none' }}
                  />
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Search product... | खोजें..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{ padding: '0.65rem 2.4rem 0.65rem 2.4rem', fontSize: '0.95rem', minHeight: '44px' }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear product search"
                      onClick={() => setSearchQuery('')}
                      style={{
                        position: 'absolute',
                        right: '0.25rem',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: '38px',
                        height: '38px',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#666'
                      }}
                    >
                      <X size={17} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowVoiceModal(true)}
                  className="btn btn-primary"
                  style={{
                    width: 'auto',
                    flex: '0 1 auto',
                    minHeight: '44px',
                    padding: '0.55rem 0.95rem',
                    backgroundColor: '#1565c0',
                    borderColor: '#1565c0',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    fontSize: '0.88rem'
                  }}
                >
                  <Mic size={17} />
                  Voice Count
                </button>
              </div>

              {/* View Mode Toggle + Smart Priority Sort */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginBottom: '0.65rem'
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  <button
                    type="button"
                    aria-pressed={viewMode === 'list'}
                    onClick={() => setViewMode('list')}
                    style={{
                      minHeight: '38px',
                      padding: '0.35rem 0.75rem',
                      borderRadius: '8px',
                      border: viewMode === 'list' ? '2px solid #000' : '1px solid #ccc',
                      backgroundColor: viewMode === 'list' ? '#000' : '#fff',
                      color: viewMode === 'list' ? '#fff' : '#333',
                      fontSize: '0.8rem',
                      fontWeight: '700',
                      cursor: 'pointer'
                    }}
                  >
                    All Cards
                  </button>
                  <button
                    type="button"
                    aria-pressed={viewMode === 'walk'}
                    onClick={handleEnterWalkMode}
                    style={{
                      minHeight: '38px',
                      padding: '0.35rem 0.75rem',
                      borderRadius: '8px',
                      border: viewMode === 'walk' ? '2px solid #1565c0' : '1px solid #1565c0',
                      backgroundColor: viewMode === 'walk' ? '#1565c0' : '#e3f2fd',
                      color: viewMode === 'walk' ? '#fff' : '#0d47a1',
                      fontSize: '0.8rem',
                      fontWeight: '700',
                      cursor: 'pointer'
                    }}
                  >
                    {`Walk 1-by-1 (${reviewSummary.pendingCount + reviewSummary.invalidCount} left)`}
                  </button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.3rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#555' }}>Sort:</span>
                  {[
                    { key: 'top_movers', label: 'Top Movers' },
                    { key: 'pending_first', label: 'Pending First' },
                    { key: 'alpha', label: 'A–Z' }
                  ].map((option) => {
                    const active = sortMode === option.key;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSortMode(option.key)}
                        style={{
                          minHeight: '34px',
                          padding: '0.25rem 0.6rem',
                          borderRadius: '999px',
                          border: active ? '2px solid #000' : '1px solid #ccc',
                          backgroundColor: active ? '#000' : '#fff',
                          color: active ? '#fff' : '#333',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          cursor: 'pointer'
                        }}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Filter Chips */}
              {viewMode === 'list' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  {[
                    { key: 'all', label: `All (${reviewSummary.totalProducts})` },
                    { key: 'pending', label: `Pending (${reviewSummary.pendingCount})` },
                    { key: 'counted', label: `Counted (${reviewSummary.countedCount})` },
                    { key: 'sold', label: `Sold (${reviewSummary.soldCount})` },
                    ...(reviewSummary.invalidCount > 0
                      ? [{ key: 'invalid', label: `Issues (${reviewSummary.invalidCount})` }]
                      : [])
                  ].map((chip) => {
                    const active = statusFilter === chip.key;
                    return (
                      <button
                        key={chip.key}
                        type="button"
                        onClick={() => setStatusFilter(chip.key)}
                        style={{
                          minHeight: '36px',
                          padding: '0.3rem 0.7rem',
                          borderRadius: '999px',
                          border: active ? '2px solid #000' : '1px solid #ccc',
                          backgroundColor: active ? '#000' : '#fff',
                          color: active ? '#fff' : '#333',
                          fontSize: '0.78rem',
                          fontWeight: '700',
                          cursor: 'pointer'
                        }}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Product Counter Area: Guided Walk or All Cards Grid */}
            {viewMode === 'walk' ? (
              walkQueue.length === 0 ? (
                <div className="card" style={{ padding: '2rem', textAlign: 'center', color: '#666' }}>
                  No products match your search in Walk Mode.
                </div>
              ) : walkCompleted && reviewSummary.pendingCount === 0 && reviewSummary.invalidCount === 0 ? (
                <div
                  data-testid="walk-complete-banner"
                  className="card"
                  style={{
                    maxWidth: '560px',
                    margin: '0 auto 1.5rem auto',
                    padding: '1.5rem 1.25rem',
                    border: '2px solid #2e7d32',
                    backgroundColor: '#f1f8e9',
                    textAlign: 'center'
                  }}
                >
                  <CheckCircle2 size={36} color="#2e7d32" style={{ marginBottom: '0.5rem' }} />
                  <h3 style={{ margin: '0 0 0.4rem 0', fontSize: '1.15rem', color: '#1b5e20' }}>
                    {`All ${reviewSummary.totalProducts} products counted!`}
                  </h3>
                  <div style={{ fontSize: '0.9rem', color: '#222', marginBottom: '1rem' }}>
                    {reviewSummary.totalClosedBoxes} boxes + {reviewSummary.totalLooseBottles} loose ={' '}
                    <strong>{reviewSummary.totalClosingBottles} closing btls</strong> • Sold:{' '}
                    <strong>{reviewSummary.totalSoldBottles} btls</strong> (₹{totals.totalSales.toFixed(2)})
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', justifyContent: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setActiveStep('cash')}
                      style={{
                        width: 'auto',
                        minHeight: '44px',
                        padding: '0.65rem 1.15rem',
                        backgroundColor: '#2e7d32',
                        borderColor: '#2e7d32',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem'
                      }}
                    >
                      Next: Cash & Expenses
                      <ArrowRight size={17} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setWalkCompleted(false);
                        setViewMode('list');
                      }}
                      style={{ width: 'auto', minHeight: '44px', padding: '0.65rem 1rem' }}
                    >
                      View All Cards
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ maxWidth: '560px', margin: '0 auto 1.5rem auto' }}>
                  {(() => {
                    const currentWalkRow = walkQueue[activeWalkIndex];
                    if (!currentWalkRow) return null;
                    return (
                      <ProductCounterCard
                        key={currentWalkRow.product.id}
                        product={currentWalkRow.product}
                        entry={productData[currentWalkRow.product.id]}
                        prevRef={prevRefs[currentWalkRow.product.id]}
                        onSetBoxAndLoose={handleSetBoxAndLoose}
                        onAdjustBoxAndLoose={handleAdjustBoxAndLoose}
                        onSubtractOneSold={handleSubtractOneSold}
                        onSetDirectClosing={handleSetDirectClosing}
                        onSetDirectSale={handleSetDirectSale}
                        onResetPending={handleResetPending}
                        walkControls={{
                          currentStep: activeWalkIndex + 1,
                          totalSteps: walkQueue.length,
                          remainingCount: reviewSummary.pendingCount + reviewSummary.invalidCount,
                          canGoPrev: activeWalkIndex > 0,
                          canSkip: walkQueue.length > 1,
                          onPrev: handleWalkPrev,
                          onSkip: handleWalkSkip,
                          onConfirmNext: handleWalkConfirmNext
                        }}
                      />
                    );
                  })()}
                </div>
              )
            ) : filteredRows.length === 0 ? (
              <div className="card" style={{ padding: '2rem', textAlign: 'center', color: '#666' }}>
                No products match your search or status filter.
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))',
                  gap: '0.9rem',
                  marginBottom: '1.5rem'
                }}
              >
                {filteredRows.map((row) => (
                  <ProductCounterCard
                    key={row.product.id}
                    product={row.product}
                    entry={productData[row.product.id]}
                    prevRef={prevRefs[row.product.id]}
                    onSetBoxAndLoose={handleSetBoxAndLoose}
                    onAdjustBoxAndLoose={handleAdjustBoxAndLoose}
                    onSubtractOneSold={handleSubtractOneSold}
                    onSetDirectClosing={handleSetDirectClosing}
                    onSetDirectSale={handleSetDirectSale}
                    onResetPending={handleResetPending}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {/* STEP 2: CASH, UPI, CREDIT & DAILY EXPENSES */}
        {activeStep === 'cash' && (
          <>
            {/* Extra Cash / UPI */}
            <div className="card" style={{ marginBottom: '1.25rem', padding: '1.15rem', transform: 'none' }}>
              <h2 style={{ color: '#000', marginBottom: '1rem', fontWeight: '700', fontSize: '1.15rem' }}>
                Extra (Chakhna, Bag, etc.) | अतिरिक्त
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '1rem' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="miscellaneousCash">Extra Cash (₹)</label>
                  <input
                    type="number"
                    id="miscellaneousCash"
                    className="form-control"
                    value={miscellaneousCash}
                    onChange={(e) => setMiscellaneousCash(e.target.value)}
                    step="0.01"
                    min="0"
                    placeholder="₹ 0.00"
                    style={{ fontSize: '1.1rem', padding: '0.85rem' }}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="miscellaneousUPI">Extra UPI (₹)</label>
                  <input
                    type="number"
                    id="miscellaneousUPI"
                    className="form-control"
                    value={miscellaneousUPI}
                    onChange={(e) => setMiscellaneousUPI(e.target.value)}
                    step="0.01"
                    min="0"
                    placeholder="₹ 0.00"
                    style={{ fontSize: '1.1rem', padding: '0.85rem' }}
                  />
                </div>
              </div>
            </div>

            {/* Credit Collected on Shop */}
            <div className="card" style={{ marginBottom: '1.25rem', padding: '1.15rem', transform: 'none' }}>
              <h2 style={{ color: '#000', marginBottom: '1rem', fontWeight: '700', fontSize: '1.15rem' }}>
                Credit Collected (On Shop) | उधार वसूली
              </h2>
              {creditHolders.length === 0 && (
                <div style={{ marginBottom: '1rem', padding: '0.85rem', backgroundColor: '#fff3cd', borderRadius: '8px', fontSize: '0.9rem', color: '#856404' }}>
                  No credit holders found. Ask admin to add credit holders first.
                </div>
              )}

              {creditTaken.map((entry, index) => {
                const selectedHolder = creditHolders.find((ch) => String(ch.id) === String(entry.creditHolderId));
                const currentOutstanding = selectedHolder ? parseFloat(selectedHolder.amount_payable || 0) : 0;
                const amountCollecting = parseFloat(entry.amount || 0);
                const newOutstanding = Math.max(0, currentOutstanding - amountCollecting);

                return (
                  <div key={index} style={{ marginBottom: '1rem', padding: '1rem', border: '1px solid #ddd', borderRadius: '8px', backgroundColor: '#f9f9f9' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      <CustomDropdown
                        label="Credit Holder | उधार धारक"
                        value={entry.creditHolderId}
                        onChange={(value) => updateCreditTaken(index, 'creditHolderId', value)}
                        options={[
                          { value: '', label: 'Select | चुनें' },
                          ...creditHolders.map((ch) => ({
                            value: ch.id,
                            label: ch.name
                          }))
                        ]}
                        placeholder="Select | चुनें"
                      />

                      {entry.creditHolderId && (
                        <div style={{ padding: '0.75rem', backgroundColor: '#e3f2fd', borderRadius: '8px', fontSize: '0.85rem' }}>
                          <div>Current Outstanding: <strong>₹{currentOutstanding.toFixed(2)}</strong></div>
                          <div>After Collection: <strong style={{ color: '#2e7d32' }}>₹{newOutstanding.toFixed(2)}</strong></div>
                        </div>
                      )}

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))', gap: '0.75rem' }}>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label>Amount (₹)</label>
                          <input
                            type="number"
                            className="form-control"
                            value={entry.amount}
                            onChange={(e) => updateCreditTaken(index, 'amount', e.target.value)}
                            step="0.01"
                            min="0"
                            placeholder="₹ 0.00"
                          />
                        </div>
                        <CustomDropdown
                          label="Collected In"
                          value={entry.collectedIn}
                          onChange={(value) => updateCreditTaken(index, 'collectedIn', value)}
                          options={[
                            { value: 'cash_balance', label: 'Cash | नकद' },
                            { value: 'bank_balance', label: 'UPI' }
                          ]}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => removeCreditTaken(index)}
                        className="btn btn-danger"
                        style={{ minHeight: '44px' }}
                      >
                        Remove | हटाएं
                      </button>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={addCreditTaken}
                className="btn btn-success"
                style={{ width: '100%', minHeight: '46px' }}
              >
                + Add Credit Collected | उधार वसूली जोड़ें
              </button>
            </div>

            {/* Credit Given */}
            <div className="card" style={{ marginBottom: '1.25rem', padding: '1.15rem', transform: 'none' }}>
              <h2 style={{ color: '#000', marginBottom: '1rem', fontWeight: '700', fontSize: '1.15rem' }}>
                Credit Given | उधार दिया गया
              </h2>

              {creditEntries.map((entry, index) => {
                const selectedHolder = creditHolders.find((ch) => String(ch.id) === String(entry.creditHolderId));
                const currentOutstanding = selectedHolder ? parseFloat(selectedHolder.amount_payable || 0) : 0;
                const amountGiving = parseFloat(entry.amount || 0);
                const newOutstanding = currentOutstanding + amountGiving;

                return (
                  <div key={index} style={{ marginBottom: '1rem', padding: '1rem', border: '1px solid #ddd', borderRadius: '8px', backgroundColor: '#f9f9f9' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      <CustomDropdown
                        label="Credit Holder | उधार धारक"
                        value={entry.creditHolderId}
                        onChange={(value) => updateCreditEntry(index, 'creditHolderId', value)}
                        options={[
                          { value: '', label: 'Select | चुनें' },
                          ...creditHolders.map((ch) => ({
                            value: ch.id,
                            label: ch.name
                          }))
                        ]}
                        placeholder="Select | चुनें"
                      />

                      {entry.creditHolderId && (
                        <div style={{ padding: '0.75rem', backgroundColor: '#fff3e0', borderRadius: '8px', fontSize: '0.85rem' }}>
                          <div>Current Outstanding: <strong>₹{currentOutstanding.toFixed(2)}</strong></div>
                          <div>After Credit: <strong style={{ color: '#d32f2f' }}>₹{newOutstanding.toFixed(2)}</strong></div>
                        </div>
                      )}

                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label>Amount (₹)</label>
                        <input
                          type="number"
                          className="form-control"
                          value={entry.amount}
                          onChange={(e) => updateCreditEntry(index, 'amount', e.target.value)}
                          step="0.01"
                          min="0"
                          placeholder="₹ 0.00"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => removeCreditEntry(index)}
                        className="btn btn-danger"
                        style={{ minHeight: '44px' }}
                      >
                        Remove | हटाएं
                      </button>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={addCreditEntry}
                className="btn btn-success"
                style={{ width: '100%', minHeight: '46px' }}
              >
                + Add Credit Given | उधार जोड़ें
              </button>
            </div>

            {/* UPI & Gala */}
            <div className="card" style={{ marginBottom: '1.25rem', padding: '1.15rem', transform: 'none' }}>
              <h2 style={{ color: '#000', marginBottom: '1rem', fontWeight: '700', fontSize: '1.15rem' }}>
                UPI Collection | UPI संग्रह
              </h2>
              <div className="form-group">
                <label htmlFor="upiTotal">Total UPI Received Today | आज कुल UPI प्राप्त</label>
                <input
                  type="number"
                  id="upiTotal"
                  className="form-control"
                  value={upiTotal}
                  onChange={(e) => setUpiTotal(e.target.value)}
                  step="0.01"
                  min="0"
                  placeholder="₹ 0.00"
                  style={{ fontSize: '1.15rem', padding: '0.9rem' }}
                />
              </div>
              <div style={{ padding: '0.75rem', backgroundColor: '#e3f2fd', borderRadius: '8px', fontSize: '0.85rem', color: '#1565c0' }}>
                Current Gala Opening Balance: <strong>₹{galaBalanceYesterday.toFixed(2)}</strong>
              </div>
            </div>

            {/* Daily Expenses */}
            <div className="card" style={{ marginBottom: '1.25rem', padding: '1.15rem', transform: 'none' }}>
              <h2 style={{ color: '#000', marginBottom: '1rem', fontWeight: '700', fontSize: '1.15rem' }}>
                Daily Expenses (From Gala) | दैनिक खर्चे
              </h2>

              <div
                style={{
                  marginBottom: '1rem',
                  padding: '0.9rem',
                  backgroundColor: isExpenseExceeding ? '#ffebee' : '#e3f2fd',
                  borderRadius: '10px',
                  border: `1px solid ${isExpenseExceeding ? '#ef5350' : '#90caf9'}`
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', fontSize: '0.88rem' }}>
                  <span>Available Funds:</span>
                  <strong>₹{maxAllowedExpenses.toFixed(2)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', fontSize: '0.92rem', marginTop: '0.35rem' }}>
                  <span>Total Expenses:</span>
                  <strong style={{ color: isExpenseExceeding ? '#c62828' : '#2e7d32' }}>
                    ₹{totals.totalExpenses.toFixed(2)}
                  </strong>
                </div>
                {isExpenseExceeding && (
                  <div style={{ marginTop: '0.5rem', fontSize: '0.82rem', color: '#b71c1c', fontWeight: '700' }}>
                    ⚠️ Expenses exceed available funds by ₹{(totals.totalExpenses - maxAllowedExpenses).toFixed(2)}
                  </div>
                )}
              </div>

              {dailyExpenses.map((expense, index) => (
                <div key={index} style={{ marginBottom: '1rem', padding: '1rem', border: '1px solid #ddd', borderRadius: '8px', backgroundColor: '#f9f9f9' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label>Name | नाम</label>
                      <input
                        type="text"
                        className="form-control"
                        value={expense.name}
                        onChange={(e) => updateDailyExpense(index, 'name', e.target.value)}
                        placeholder="e.g., Ice, Supplies"
                      />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label>Description (Optional)</label>
                      <input
                        type="text"
                        className="form-control"
                        value={expense.description}
                        onChange={(e) => updateDailyExpense(index, 'description', e.target.value)}
                        placeholder="Additional details"
                      />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label>Amount (₹)</label>
                      <input
                        type="number"
                        className="form-control"
                        value={expense.amount}
                        onChange={(e) => updateDailyExpense(index, 'amount', e.target.value)}
                        step="0.01"
                        min="0"
                        placeholder="₹ 0.00"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeDailyExpense(index)}
                      className="btn btn-danger"
                      style={{ minHeight: '44px' }}
                    >
                      Remove | हटाएं
                    </button>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={addDailyExpense}
                className="btn btn-success"
                style={{ width: '100%', minHeight: '46px' }}
              >
                + Add Expense | खर्चा जोड़ें
              </button>
            </div>

            {/* Live Totals Card */}
            <div className="card" style={{ marginBottom: '1.25rem', padding: '1.15rem', backgroundColor: '#f8f9fa', transform: 'none' }}>
              <h2 style={{ color: '#000', marginBottom: '1rem', fontWeight: '700', fontSize: '1.15rem' }}>
                Calculated Summary | गणना किए गए मान
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: '0.75rem' }}>
                <div style={{ padding: '0.85rem', backgroundColor: '#e8f5e9', borderRadius: '8px', border: '1px solid #81c784' }}>
                  <div style={{ fontSize: '0.78rem', color: '#2e7d32' }}>UPI Sales</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: '700', color: '#1b5e20' }}>₹{totals.upiSales.toFixed(2)}</div>
                </div>
                <div style={{ padding: '0.85rem', backgroundColor: '#e3f2fd', borderRadius: '8px', border: '1px solid #64b5f6' }}>
                  <div style={{ fontSize: '0.78rem', color: '#1565c0' }}>Cash Sales</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: '700', color: '#0d47a1' }}>₹{totals.cashSales.toFixed(2)}</div>
                </div>
                <div style={{ padding: '0.85rem', backgroundColor: '#fff3e0', borderRadius: '8px', border: '2px solid #ff9800' }}>
                  <div style={{ fontSize: '0.78rem', color: '#e65100', fontWeight: '700' }}>Cash Collected</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: '700', color: '#e65100' }}>₹{totals.cashCollected.toFixed(2)}</div>
                </div>
              </div>
            </div>

            {/* Remarks */}
            <div className="card" style={{ marginBottom: '1.25rem', padding: '1.15rem', transform: 'none' }}>
              <label htmlFor="remarks" style={{ display: 'block', fontWeight: '700', marginBottom: '0.5rem' }}>
                Remarks | टिप्पणियाँ
              </label>
              <textarea
                id="remarks"
                className="form-control"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                rows="3"
                placeholder="Optional notes..."
              />
            </div>
          </>
        )}
      </div>

      {/* Sticky Bottom Thumb-Friendly Action Bar */}
      <div
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: '#fff',
          borderTop: '2px solid #000',
          padding: '0.65rem 1rem',
          boxShadow: '0 -4px 16px rgba(0, 0, 0, 0.12)',
          zIndex: 50
        }}
      >
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: '#555', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.35rem' }}>
            <span>
              <strong>{reviewSummary.countedCount}/{reviewSummary.totalProducts}</strong> counted • Sale: <strong style={{ color: '#2e7d32' }}>₹{totals.totalSales.toFixed(2)}</strong>
            </span>
            {lastAutoSavedAt && <span>Auto-saved {lastAutoSavedAt}</span>}
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={isSubmitting}
              className="btn btn-secondary"
              style={{
                flex: '1 1 95px',
                minHeight: '44px',
                padding: '0.55rem 0.65rem',
                fontSize: '0.82rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.3rem'
              }}
            >
              <Save size={15} />
              Save Draft
            </button>

            {activeStep === 'stock' ? (
              <button
                type="button"
                onClick={() => setActiveStep('cash')}
                className="btn btn-primary"
                style={{
                  flex: '1.5 1 130px',
                  minHeight: '44px',
                  padding: '0.55rem 0.75rem',
                  fontSize: '0.84rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.3rem'
                }}
              >
                Cash & Credit
                <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveStep('stock')}
                className="btn btn-secondary"
                style={{
                  flex: '1 1 110px',
                  minHeight: '44px',
                  padding: '0.55rem 0.75rem',
                  fontSize: '0.84rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.3rem'
                }}
              >
                <ArrowLeft size={16} />
                Stock
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowPreview(true)}
              disabled={Boolean(dateError) || isSubmitting}
              className="btn btn-success"
              style={{
                flex: '1.5 1 140px',
                minHeight: '44px',
                padding: '0.55rem 0.85rem',
                fontSize: '0.85rem',
                backgroundColor: dateError || isSubmitting ? '#9e9e9e' : '#2e7d32',
                borderColor: dateError || isSubmitting ? '#9e9e9e' : '#2e7d32',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.35rem'
              }}
            >
              <CheckCircle2 size={16} />
              Review & Submit
            </button>
          </div>
        </div>
      </div>

      {/* Voice Counting Modal */}
      <VoiceCountModal
        isOpen={showVoiceModal}
        onClose={() => setShowVoiceModal(false)}
        products={products}
        productData={productData}
        onApplyVerifiedEntries={handleApplyVoiceEntries}
      />

      {/* Final Review & Submission Modal */}
      <SalesReviewModal
        isOpen={showPreview}
        onClose={() => setShowPreview(false)}
        onConfirmSubmit={handleSubmit}
        onJumpToPending={() => {
          setShowPreview(false);
          setActiveStep('stock');
          setStatusFilter('pending');
        }}
        onJumpToInvalid={() => {
          setShowPreview(false);
          setActiveStep('stock');
          setStatusFilter('invalid');
        }}
        onMarkPendingAsNoSale={handleMarkPendingAsNoSale}
        isSubmitting={isSubmitting}
        dateError={dateError}
        saleDate={saleDate}
        reviewSummary={reviewSummary}
        totals={totals}
        upiTotal={upiTotal}
        miscellaneousCash={miscellaneousCash}
        miscellaneousUPI={miscellaneousUPI}
        creditEntries={creditEntries}
        creditTaken={creditTaken}
        creditHolders={creditHolders}
        dailyExpenses={dailyExpenses}
        remarks={remarks}
      />
    </div>
  );
};

export default AddSales;
