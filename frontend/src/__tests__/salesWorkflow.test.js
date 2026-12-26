import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import fs from 'fs';
import path from 'path';
import {
  BOTTLES_PER_BOX,
  calculateTotalBottles,
  splitBottlesToBoxesAndLoose,
  evaluateProductCount,
  hydrateProductEntries,
  buildInventoryReviewSummary,
  extractPreviousProductRefs,
  sortInventoryRows,
  formatLocalDateString,
  saveLocalAutoDraft,
  loadLocalAutoDraft,
  clearLocalAutoDraft
} from '../utils/inventoryCount';
import {
  parseVoiceStockSegment,
  parseVoiceStockBatch,
  matchProductByVoice
} from '../utils/voiceStockParser';
import {
  calculateDiscountAmountFromPercent,
  syncDiscountFields,
  calculateOrderGrandTotal
} from '../utils/orderDiscount';
import AddSales from '../pages/AddSales';
import UserDashboard from '../pages/UserDashboard';
import InventoryTab from '../components/admin/InventoryTab';
import SalesReportTab from '../components/admin/SalesReportTab';
import api from '../utils/api';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate
}));

jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', role: 'user', organisationId: 'org-1', username: 'raju', organisationName: 'Demo Shop' },
    logout: jest.fn()
  })
}));

jest.mock('../utils/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn()
  }
}));

const SAMPLE_PRODUCTS = [
  { id: 'p1', product_name: 'Kingfisher Strong', sale_price: '160' },
  { id: 'p2', product_name: 'Kingfisher Ultra', sale_price: '180' },
  { id: 'p3', product_name: 'Tuborg Green', sale_price: '150' },
  { id: 'p4', product_name: 'Budweiser Magnum', sale_price: '210' }
];

const SAMPLE_INVENTORY = [
  { product_id: 'p1', qty: 300 },
  { product_id: 'p2', qty: 50 },
  { product_id: 'p3', qty: 160 },
  { product_id: 'p4', qty: 240 }
];

const setInputValue = (input, value) => {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value'
  ).set;
  nativeSetter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

const setTextareaValue = (textarea, value) => {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    'value'
  ).set;
  nativeSetter.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('Inventory Box (x24) & Loose Calculation Helpers', () => {
  test('calculates Closed Boxes x 24 + Loose Bottles accurately', () => {
    expect(BOTTLES_PER_BOX).toBe(24);
    expect(calculateTotalBottles(10, 7)).toBe(247);
    expect(calculateTotalBottles(5, 12)).toBe(132);
    expect(calculateTotalBottles(8, 0)).toBe(192);
    expect(splitBottlesToBoxesAndLoose(247)).toEqual({ closedBoxes: 10, looseBottles: 7 });
  });

  test('detects pending, counted, negative, and closing > opening stock states', () => {
    expect(evaluateProductCount({ openingStock: 100, counted: false }).status).toBe('pending');
    expect(evaluateProductCount({ openingStock: 100, closedBoxes: '3', looseBottles: '5', counted: true })).toMatchObject({
      closedBoxes: 3,
      looseBottles: 5,
      closing: 77,
      sale: 23,
      status: 'counted',
      exceedsOpening: false
    });
    expect(evaluateProductCount({ openingStock: 50, closedBoxes: '3', looseBottles: '0', counted: true })).toMatchObject({
      closing: 72,
      exceedsOpening: true,
      isInvalid: true,
      status: 'invalid'
    });
  });

  test('hydrates legacy and box/loose drafts and isolates localStorage per user/org', () => {
    const hydrated = hydrateProductEntries(SAMPLE_PRODUCTS, SAMPLE_INVENTORY, {
      p1: { closedBoxes: '10', looseBottles: '7', counted: true },
      p2: { closingStock: '38', sale: '12' }
    });
    expect(hydrated.p1).toMatchObject({ closingStock: '247', sale: '53', counted: true });
    expect(hydrated.p2).toMatchObject({ closedBoxes: '1', looseBottles: '14', closingStock: '38', counted: true });
    expect(hydrated.p3).toMatchObject({ counted: false, closingStock: '' });

    const summary = buildInventoryReviewSummary(SAMPLE_PRODUCTS, hydrated);
    expect(summary.totalProducts).toBe(4);
    expect(summary.countedCount).toBe(2);
    expect(summary.pendingCount).toBe(2);
    expect(summary.totalClosedBoxes).toBe(11);
    expect(summary.totalLooseBottles).toBe(21);

    const user = { id: 'u1', organisationId: 'o1' };
    clearLocalAutoDraft(user);
    expect(loadLocalAutoDraft(user)).toBeNull();
    expect(saveLocalAutoDraft(user, { remarks: 'shift-1' })).toBe(true);
    expect(loadLocalAutoDraft(user).remarks).toBe('shift-1');
    clearLocalAutoDraft(user);
  });

  test('formats YYYY-MM-DD dates safely without timezone day shifts', () => {
    expect(formatLocalDateString('2026-12-26')).toBe('2026-12-26');
  });

  test('preserves existing order percentage discount helper behavior', () => {
    expect(calculateDiscountAmountFromPercent(5000, 10)).toBe(500);
    expect(syncDiscountFields([{ qty: 20, buy_price: 250 }], { discountPercent: '10' }, 'percent')).toEqual({
      discountPercent: '10',
      discount: '500.00'
    });
    expect(calculateOrderGrandTotal({
      order_data: [{ qty: 20, buy_price: 250, total: 5000 }],
      tax: 100,
      misc: 50,
      tcs: 0,
      tds: 0,
      scheme: 100,
      discount: 500
    })).toBe(4550);
  });

  test('extracts previous closing reference & velocity without mutating sort input', () => {
    const salesList = [
      {
        date: '2026-12-20',
        closing_stock: [{ product_id: 'p1', closing_stock: 310 }],
        sale: [{ product_id: 'p1', sale: 2 }]
      },
      {
        date: '2026-12-24',
        closing_stock: [
          { product_id: 'p4', closing_stock: 240 },
          { product_id: 'p1', closing_stock: 300 }
        ],
        sale: [
          { product_id: 'p4', sale: 18 },
          { product_id: 'p1', sale: 3 }
        ]
      }
    ];

    const refs = extractPreviousProductRefs(salesList, 24);
    expect(refs.p4).toEqual({
      lastClosing: 240,
      lastClosedBoxes: 10,
      lastLooseBottles: 0,
      lastSold: 18,
      lastDate: '2026-12-24',
      recentSoldTotal: 18
    });
    expect(refs.p1.lastClosing).toBe(300);
    expect(refs.p1.lastClosedBoxes).toBe(12);
    expect(refs.p1.lastLooseBottles).toBe(12);
    expect(refs.p1.lastSold).toBe(3);
    expect(refs.p1.recentSoldTotal).toBe(5);

    const rows = [
      { product: { id: 'p2', product_name: 'Kingfisher Ultra' }, status: 'pending' },
      { product: { id: 'p1', product_name: 'Kingfisher Strong' }, status: 'counted' },
      { product: { id: 'p4', product_name: 'Budweiser Magnum' }, status: 'pending' },
      { product: { id: 'p3', product_name: 'Tuborg Green' }, status: 'invalid' }
    ];

    expect(sortInventoryRows(rows, 'top_movers', refs).map((r) => r.product.id)).toEqual([
      'p4',
      'p1',
      'p2',
      'p3'
    ]);
    expect(sortInventoryRows(rows, 'pending_first', refs).map((r) => r.product.id)).toEqual([
      'p3',
      'p4',
      'p2',
      'p1'
    ]);
    expect(sortInventoryRows(rows, 'alpha', refs).map((r) => r.product.id)).toEqual([
      'p4',
      'p1',
      'p2',
      'p3'
    ]);
    expect(rows.map((r) => r.product.id)).toEqual(['p2', 'p1', 'p4', 'p3']);
  });
});

describe('Voice Stock Parser', () => {
  test('extracts exact product, boxes, and loose bottles from voice transcript', () => {
    const item = parseVoiceStockSegment('Kingfisher Strong, 10 boxes and 7 bottles', SAMPLE_PRODUCTS);
    expect(item.productId).toBe('p1');
    expect(item.boxes).toBe(10);
    expect(item.looseBottles).toBe(7);
    expect(item.totalBottles).toBe(247);
    expect(item.needsReview).toBe(false);
  });

  test('supports Hindi/Hinglish spoken number words and peti/botal units', () => {
    const item = parseVoiceStockSegment('Tuborg Green paanch peti aur saat botal', SAMPLE_PRODUCTS);
    expect(item.productId).toBe('p3');
    expect(item.boxes).toBe(5);
    expect(item.looseBottles).toBe(7);
    expect(item.totalBottles).toBe(127);
  });

  test('flags ambiguous or unknown product names for explicit review', () => {
    const ambiguous = matchProductByVoice('Kingfisher', SAMPLE_PRODUCTS);
    expect(ambiguous.confidence).toBe('ambiguous');
    expect(ambiguous.candidates.length).toBeGreaterThanOrEqual(2);

    const unknown = parseVoiceStockSegment('Unknown Craft Beer 4 boxes', SAMPLE_PRODUCTS);
    expect(unknown.productId).toBe('');
    expect(unknown.needsReview).toBe(true);
    expect(unknown.warnings.length).toBeGreaterThan(0);

    const batch = parseVoiceStockBatch('Kingfisher Strong 8 boxes; Tuborg Green 5 boxes and 12 bottles', SAMPLE_PRODUCTS);
    expect(batch).toHaveLength(2);
    expect(batch[0].totalBottles).toBe(192);
    expect(batch[1].totalBottles).toBe(132);
  });
});

describe('AddSales Interactive Salesperson Workflow', () => {
  let container;
  let root;

  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    window.alert = jest.fn();
    window.confirm = jest.fn(() => true);

    api.get.mockImplementation((url) => {
      if (url === '/products') return Promise.resolve({ data: SAMPLE_PRODUCTS });
      if (url === '/inventory') return Promise.resolve({ data: SAMPLE_INVENTORY });
      if (url === '/credit-holders') return Promise.resolve({ data: [{ id: 'ch1', name: 'Ramesh', amount_payable: 250 }] });
      if (url === '/balances/organisation') return Promise.resolve({ data: { galaBalance: 1500 } });
      if (url === '/sales') return Promise.resolve({ data: [] });
      if (url === '/orders') return Promise.reject({ response: { status: 403 } });
      if (url === '/sales-drafts') return Promise.resolve({ data: { draft: null } });
      return Promise.resolve({ data: {} });
    });
    api.post.mockResolvedValue({ data: { id: 'created-sale-1', status: 'pending' } });
    api.delete.mockResolvedValue({ data: { ok: true } });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  test('counts stock via +/- steppers, voice modal verification (no auto-submit), and review confirmation', async () => {
    await act(async () => {
      root.render(<AddSales />);
    });

    expect(container.textContent).toContain('Progress: 0 / 4 Counted (0%)');

    // Tap + Closed Boxes & + Loose Bottles for Kingfisher Strong (opening 300)
    const incBoxBtn = container.querySelector('button[aria-label="Increase boxes for Kingfisher Strong"]');
    const incLooseBtn = container.querySelector('button[aria-label="Increase loose bottles for Kingfisher Strong"]');
    await act(async () => {
      incBoxBtn.click();
    });
    await act(async () => {
      incLooseBtn.click();
    });

    expect(container.textContent).toContain('(1 × 24) + 1 = 25');
    expect(container.textContent).toContain('Sold: 275 btls');
    expect(container.textContent).toContain('Progress: 1 / 4 Counted (25%)');

    // Open Voice Count modal & parse Budweiser Magnum, 8 boxes -> must NOT auto-submit
    const voiceBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Voice Count')
    );
    await act(async () => {
      voiceBtn.click();
    });

    const transcriptArea = container.querySelector('#voiceTranscriptInput');
    await act(async () => {
      setTextareaValue(transcriptArea, 'Budweiser Magnum, 8 boxes');
    });

    expect(container.textContent).toContain('Calculated Closing Stock: 192 bottles');
    expect(api.post).not.toHaveBeenCalled();

    const applyVoiceBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Apply 1 Verified Item')
    );
    await act(async () => {
      applyVoiceBtn.click();
    });

    // Draft updated locally without submitting API
    expect(api.post).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Progress: 2 / 4 Counted (50%)');

    // Open Review & Confirm modal while 2 items are still pending -> Confirm button must stay disabled
    const reviewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Review & Submit')
    );
    await act(async () => {
      reviewBtn.click();
    });

    expect(container.textContent).toContain('2 Uncounted Products Remaining');
    const confirmBtnBefore = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Confirm & Submit')
    );
    expect(confirmBtnBefore.disabled).toBe(true);

    // Explicitly mark remaining pending items as 0 Sold (Same as Opening)
    const markPendingBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Mark 2 Pending as 0 Sold')
    );
    await act(async () => {
      markPendingBtn.click();
    });

    const confirmBtnAfter = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Confirm & Submit')
    );
    expect(confirmBtnAfter.disabled).toBe(false);

    await act(async () => {
      confirmBtnAfter.click();
    });

    expect(api.post).toHaveBeenCalledWith(
      '/sales',
      expect.objectContaining({
        closingStock: expect.arrayContaining([
          { product_id: 'p1', closing_stock: 25 },
          { product_id: 'p4', closing_stock: 192 }
        ]),
        sale: expect.arrayContaining([
          { product_id: 'p1', sale: 275 },
          { product_id: 'p4', sale: 48 }
        ])
      })
    );
  });

  test('blocks submission when entered closing stock exceeds opening stock', async () => {
    await act(async () => {
      root.render(<AddSales />);
    });

    const p2BoxInput = container.querySelector('input[aria-label="Closed boxes for Kingfisher Ultra"]');
    await act(async () => {
      setInputValue(p2BoxInput, '3'); // 72 > 50 opening
    });

    expect(container.textContent).toContain('Exceeds Opening (72 > 50)');

    const reviewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Review & Submit')
    );
    await act(async () => {
      reviewBtn.click();
    });

    expect(container.textContent).toContain('1 Invalid Stock Entry');
    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Confirm & Submit')
    );
    expect(confirmBtn.disabled).toBe(true);
  });

  test('supports previous closing refs, Top Movers sort, bulk steppers, -1 Sold, and Guided Walk 1-by-1', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/products') return Promise.resolve({ data: SAMPLE_PRODUCTS });
      if (url === '/inventory') return Promise.resolve({ data: SAMPLE_INVENTORY });
      if (url === '/credit-holders') return Promise.resolve({ data: [] });
      if (url === '/balances/organisation') return Promise.resolve({ data: { galaBalance: 1500 } });
      if (url === '/sales') {
        return Promise.resolve({
          data: [
            {
              id: 'prev-sale-1',
              date: '2026-12-24',
              closing_stock: [
                { product_id: 'p4', closing_stock: 240 },
                { product_id: 'p1', closing_stock: 300 }
              ],
              sale: [
                { product_id: 'p4', sale: 18 },
                { product_id: 'p1', sale: 4 }
              ]
            }
          ]
        });
      }
      if (url === '/orders') return Promise.reject({ response: { status: 403 } });
      if (url === '/sales-drafts') return Promise.resolve({ data: { draft: null } });
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<AddSales />);
    });

    // Reference-only: shows Last Close without auto-counting
    const p4Ref = container.querySelector('[data-testid="prev-ref-p4"]');
    expect(p4Ref.textContent).toContain('Last Close: 10 box + 0 (240 btls)');
    expect(p4Ref.textContent).toContain('Prev Sold: 18');
    expect(container.textContent).toContain('Progress: 0 / 4 Counted');

    // Default Top Movers sort puts p4 (18 sold) first, p1 (4 sold) second
    const cardIdsTopMovers = Array.from(
      container.querySelectorAll('[data-testid^="product-counter-card-"]')
    ).map((el) => el.getAttribute('data-testid'));
    expect(cardIdsTopMovers).toEqual([
      'product-counter-card-p4',
      'product-counter-card-p1',
      'product-counter-card-p2',
      'product-counter-card-p3'
    ]);

    // Reverse "-1 Sold" from Opening (240 -> 238 = 9 box + 22 btls, 2 sold)
    const p4Sub1Btn = container.querySelector('button[aria-label="Subtract 1 bottle sold for Budweiser Magnum"]');
    await act(async () => {
      p4Sub1Btn.click();
    });
    await act(async () => {
      p4Sub1Btn.click();
    });
    const p4Card = container.querySelector('[data-testid="product-counter-card-p4"]');
    expect(p4Card.textContent).toContain('(9 × 24) + 22 = 238');
    expect(p4Card.textContent).toContain('Sold: 2 btls');

    // Bulk steppers (+5 Box, -5 Box, +6 Btl, +12 Btl) on p1 (300 opening)
    const p1Plus5 = container.querySelector('button[aria-label="Add 5 boxes for Kingfisher Strong"]');
    const p1Minus5 = container.querySelector('button[aria-label="Subtract 5 boxes for Kingfisher Strong"]');
    const p1Plus6 = container.querySelector('button[aria-label="Add 6 loose bottles for Kingfisher Strong"]');
    const p1Plus12 = container.querySelector('button[aria-label="Add 12 loose bottles for Kingfisher Strong"]');
    await act(async () => {
      p1Plus5.click();
      p1Plus5.click();
      p1Plus6.click();
    });
    await act(async () => {
      p1Minus5.click();
      p1Plus12.click();
    });
    const p1Card = container.querySelector('[data-testid="product-counter-card-p1"]');
    expect(p1Card.textContent).toContain('(5 × 24) + 18 = 138');
    expect(p1Card.textContent).toContain('Sold: 162 btls');

    // Pending First sort pushes counted p4 & p1 after remaining pending p2 & p3
    const pendingFirstSortBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.trim() === 'Pending First'
    );
    await act(async () => {
      pendingFirstSortBtn.click();
    });
    const cardIdsPendingFirst = Array.from(
      container.querySelectorAll('[data-testid^="product-counter-card-"]')
    ).map((el) => el.getAttribute('data-testid'));
    expect(cardIdsPendingFirst).toEqual([
      'product-counter-card-p2',
      'product-counter-card-p3',
      'product-counter-card-p4',
      'product-counter-card-p1'
    ]);

    // Enter Guided Walk 1-by-1 mode (2 uncounted left: p2 then p3)
    const walkToggleBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Walk 1-by-1')
    );
    await act(async () => {
      walkToggleBtn.click();
    });

    expect(container.querySelectorAll('[data-testid^="product-counter-card-"]').length).toBe(1);
    expect(container.querySelector('[data-testid="product-counter-card-p2"]')).not.toBeNull();
    expect(container.textContent).toContain('2 pending/issue left');

    // Adjust p2 in Walk mode (card stays open while adjusting) then Confirm & Next -> p3
    const walkPlus6 = container.querySelector('button[aria-label="Add 6 loose bottles for Kingfisher Ultra"]');
    await act(async () => {
      walkPlus6.click();
    });
    expect(container.querySelector('[data-testid="product-counter-card-p2"]')).not.toBeNull();

    const confirmNextBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Confirm & Next')
    );
    await act(async () => {
      confirmNextBtn.click();
    });

    expect(container.querySelector('[data-testid="product-counter-card-p3"]')).not.toBeNull();

    // Complete last item via "0 Sold & Next" -> shows Walk Complete banner
    const zeroSoldNextBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('0 Sold & Next')
    );
    await act(async () => {
      zeroSoldNextBtn.click();
    });

    expect(container.querySelector('[data-testid="walk-complete-banner"]')).not.toBeNull();
    expect(container.textContent).toContain('All 4 products counted!');
  });
});

describe('UserDashboard & Mobile Responsive Rules', () => {
  let container;
  let root;

  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  test('displays Resume Draft indicator, pending status badge, and clickable date modal', async () => {
    const todayYmd = formatLocalDateString(new Date());
    saveLocalAutoDraft(
      { id: 'user-1', organisationId: 'org-1' },
      { saleDate: todayYmd, productData: {} }
    );

    api.get.mockImplementation((url) => {
      if (url === '/sales') {
        return Promise.resolve({
          data: [
            {
              id: 's1',
              user_id: 'user-1',
              date: todayYmd,
              status: 'pending',
              cash_collected: '1250.00',
              upi: '300.00',
              sale: [{ product_id: 'p1', sale: 10 }],
              remarks: 'Evening shift closing'
            }
          ]
        });
      }
      if (url === '/sales-drafts') return Promise.resolve({ data: { draft: null } });
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<UserDashboard />);
    });

    expect(container.textContent).toContain('Resume Draft Sales Report');
    expect(container.textContent).toContain('Pending Approval');
    expect(container.textContent).toContain('Recent Submissions');

    const recentBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Sold: 10 btls')
    );
    await act(async () => {
      recentBtn.click();
    });

    expect(container.textContent).toContain('Report Summary');
    expect(container.textContent).toContain('Evening shift closing');
  });

  test('index.css defines responsive breakpoints and mobile-friendly touch controls', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8');
    expect(css).toContain('@media (max-width: 767px)');
    expect(css).toContain('@media (min-width: 768px)');
    expect(css).toContain('@media (min-width: 1024px)');
    expect(css).toContain('min-height: 44px');
    expect(css).toContain('.admin-sidebar');
    expect(css).toContain('.admin-main-content');
    expect(css).toContain('background-color: inherit;');
  });
});

describe('AddSales Step 2 & Admin Sales/Inventory Flows', () => {
  let container;
  let root;

  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    window.alert = jest.fn();
    window.confirm = jest.fn(() => true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  test('saves Step 1 box counts + Step 2 UPI/expense data to /sales-drafts', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/products') return Promise.resolve({ data: SAMPLE_PRODUCTS });
      if (url === '/inventory') return Promise.resolve({ data: SAMPLE_INVENTORY });
      if (url === '/credit-holders') return Promise.resolve({ data: [{ id: 'ch1', name: 'Ramesh', amount_payable: 250 }] });
      if (url === '/balances/organisation') return Promise.resolve({ data: { galaBalance: 1500 } });
      if (url === '/sales') return Promise.resolve({ data: [] });
      if (url === '/orders') return Promise.reject({ response: { status: 403 } });
      if (url === '/sales-drafts') return Promise.resolve({ data: { draft: null } });
      return Promise.resolve({ data: {} });
    });
    api.post.mockResolvedValue({ data: { ok: true } });

    await act(async () => {
      root.render(<AddSales />);
    });

    const incBoxBtn = container.querySelector('button[aria-label="Increase boxes for Kingfisher Strong"]');
    await act(async () => {
      incBoxBtn.click();
    });

    const step2Btn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('2. Cash, UPI & Credit')
    );
    await act(async () => {
      step2Btn.click();
    });

    const upiInput = container.querySelector('#upiTotal');
    await act(async () => {
      setInputValue(upiInput, '1250');
    });

    const saveDraftBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Save Draft')
    );
    await act(async () => {
      saveDraftBtn.click();
    });

    expect(api.post).toHaveBeenCalledWith(
      '/sales-drafts',
      expect.objectContaining({
        upiTotal: '1250',
        productData: expect.objectContaining({
          p1: expect.objectContaining({
            closedBoxes: '1',
            looseBottles: '0',
            closingStock: '24',
            counted: true
          })
        })
      })
    );
  });

  test('InventoryTab search, low-stock badge, invalid quantity block, and update', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/inventory') {
        return Promise.resolve({
          data: [
            { id: 'inv-1', product_id: 'p1', qty: 10 },
            { id: 'inv-2', product_id: 'p2', qty: 80 }
          ]
        });
      }
      if (url === '/products') {
        return Promise.resolve({
          data: [
            { id: 'p1', product_name: 'Kingfisher Strong', sale_price: '160', alert_qty: '24', organisation_id: 'org-1' },
            { id: 'p2', product_name: 'Tuborg Green', sale_price: '150', alert_qty: '10', organisation_id: 'org-1' }
          ]
        });
      }
      return Promise.resolve({ data: [] });
    });
    api.put.mockResolvedValue({ data: { id: 'inv-1', qty: 120 } });

    await act(async () => {
      root.render(<InventoryTab />);
    });

    expect(container.textContent).toContain('Low (Alert < 24)');

    const searchInput = container.querySelector('input[placeholder="Search inventory by product name..."]');
    await act(async () => {
      setInputValue(searchInput, 'Kingfisher');
    });

    expect(container.textContent).toContain('Kingfisher Strong');
    expect(container.textContent).not.toContain('Tuborg Green');

    const lockBtn = container.querySelector('button[title="Click to unlock table for editing"]');
    await act(async () => {
      lockBtn.click();
    });

    const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Edit Quantity')
    );
    await act(async () => {
      editBtn.click();
    });

    const qtyInput = container.querySelector('input[type="number"]');
    await act(async () => {
      setInputValue(qtyInput, '');
    });

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Save');
    await act(async () => {
      saveBtn.click();
    });

    expect(container.textContent).toContain('Please enter a valid non-negative quantity');
    expect(api.put).not.toHaveBeenCalled();

    await act(async () => {
      setInputValue(qtyInput, '120');
    });
    await act(async () => {
      saveBtn.click();
    });

    expect(api.put).toHaveBeenCalledWith('/inventory/inv-1', { qty: 120 });
  });

  test('SalesReportTab approval modal shows Gala Balance Today and submits /approve payload', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/sales') {
        return Promise.resolve({
          data: [
            {
              id: 'sale-pending-1',
              user_id: 'u1',
              username: 'Santosh',
              date: '2026-12-26',
              status: 'pending',
              opening_stock: [{ product_id: 'p1', opening_stock: 100 }],
              closing_stock: [{ product_id: 'p1', closing_stock: 90 }],
              sale: [{ product_id: 'p1', sale: 10 }],
              cash_collected: '1000',
              upi: '600',
              gala_balance_today: '400',
              miscellaneous_cash: '0',
              miscellaneous_upi: '0',
              credit: [],
              creditTaken: [],
              dailyExpenses: []
            }
          ]
        });
      }
      if (url === '/products') {
        return Promise.resolve({
          data: [
            { id: 'p1', product_name: 'Kingfisher Strong', sale_price: '160' },
            { id: 'p2', product_name: 'New Beer SKU', sale_price: '180' }
          ]
        });
      }
      if (url === '/credit-holders') return Promise.resolve({ data: [] });
      if (url === '/balances') return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });
    api.post.mockResolvedValue({ data: { message: 'Approved' } });

    await act(async () => {
      root.render(<SalesReportTab />);
    });

    const reviewApproveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Review & Approve')
    );
    await act(async () => {
      reviewApproveBtn.click();
    });

    expect(container.textContent).toContain('Gala Balance Today');
    expect(container.textContent).toContain('New Beer SKU');

    const approveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.trim() === 'Approve Sale'
    );
    await act(async () => {
      approveBtn.click();
    });

    expect(api.post).toHaveBeenCalledWith(
      '/sales/sale-pending-1/approve',
      expect.objectContaining({
        galaBalanceToday: 400
      })
    );
  });
});
