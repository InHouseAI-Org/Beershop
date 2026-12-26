const db = require('../models/data');
const pool = require('../config/database');
const { createTimer } = require('../utils/timing');

const isNonNegativeNumber = (value) => {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value === 'boolean') return false;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0;
};

const validateSalePayload = ({
  closingStock,
  sale,
  cashCollected,
  upi,
  miscellaneous,
  miscellaneousCash,
  miscellaneousUPI,
  galaBalanceToday,
  credit,
  creditTaken,
  dailyExpenses
}) => {
  const scalarFields = [
    ['cashCollected', cashCollected],
    ['upi', upi],
    ['miscellaneous', miscellaneous],
    ['miscellaneousCash', miscellaneousCash],
    ['miscellaneousUPI', miscellaneousUPI],
    ['galaBalanceToday', galaBalanceToday]
  ];
  for (const [label, value] of scalarFields) {
    if (!isNonNegativeNumber(value)) {
      return `${label} must be a non-negative number`;
    }
  }

  if (Array.isArray(closingStock)) {
    for (const item of closingStock) {
      if (!isNonNegativeNumber(item?.closing_stock)) {
        return 'Closing stock quantities must be non-negative numbers';
      }
    }
  }

  if (Array.isArray(sale)) {
    for (const item of sale) {
      if (!isNonNegativeNumber(item?.sale)) {
        return 'Sale quantities must be non-negative numbers';
      }
    }
  }

  if (Array.isArray(credit)) {
    for (const item of credit) {
      if (!isNonNegativeNumber(item?.creditgiven)) {
        return 'Credit given amounts must be non-negative numbers';
      }
    }
  }

  if (Array.isArray(creditTaken)) {
    for (const item of creditTaken) {
      if (!isNonNegativeNumber(item?.amount)) {
        return 'Credit collected amounts must be non-negative numbers';
      }
    }
  }

  if (Array.isArray(dailyExpenses)) {
    for (const item of dailyExpenses) {
      if (!isNonNegativeNumber(item?.amount)) {
        return 'Daily expense amounts must be non-negative numbers';
      }
    }
  }

  return null;
};

const assertCreditHolderAccess = async (creditHolderId, organisationId, dbClient) => {
  const creditHolder = await db.getCreditHolderById(creditHolderId, dbClient);
  if (!creditHolder || creditHolder.organisation_id !== organisationId) {
    const err = new Error('Credit holder not found or access denied');
    err.statusCode = 403;
    throw err;
  }
  return creditHolder;
};

const getAllSales = async (req, res) => {
  const timer = createTimer('GET /api/sales');
  try {
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    const sales = await timer.measureDb(() => db.getSalesByOrganisationId(organisationId));

    // Fetch all daily expenses in one query instead of N queries (fixes N+1 problem)
    if (sales.length === 0) {
      return res.json([]);
    }

    const saleIds = sales.map(s => s.id);
    const dailyExpensesQuery = await timer.measureDb(() => pool.query(
      `SELECT * FROM daily_expenses WHERE sale_id = ANY($1) ORDER BY expense_date DESC`,
      [saleIds]
    ));

    // Group expenses by sale_id for O(1) lookup
    const expensesBySaleId = {};
    dailyExpensesQuery.rows.forEach(expense => {
      if (!expensesBySaleId[expense.sale_id]) {
        expensesBySaleId[expense.sale_id] = [];
      }
      expensesBySaleId[expense.sale_id].push(expense);
    });

    // Map sales with their expenses (no async needed)
    const salesWithDetails = sales.map(sale => ({
      ...sale,
      creditTaken: sale.credit_taken || [],
      dailyExpenses: expensesBySaleId[sale.id] || []
    }));

    timer.finish();
    res.json(salesWithDetails);
  } catch (error) {
    timer.finish();
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

const getSale = async (req, res) => {
  try {
    const { id } = req.params;
    const sale = await db.getSaleById(id);

    if (!sale) {
      return res.status(404).json({ error: 'Sale not found' });
    }

    // Check if sale belongs to user's organisation
    if (sale.organisation_id !== req.user.organisationId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Fetch daily expenses for this sale
    // Note: creditTaken is now in sales.credit_taken column
    const dailyExpenses = await db.getDailyExpensesBySaleId(sale.id);

    const saleWithDetails = {
      ...sale,
      creditTaken: sale.credit_taken || [],
      dailyExpenses: dailyExpenses || []
    };

    res.json(saleWithDetails);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

const createSale = async (req, res) => {
  const client = await pool.connect();
  try {
    // Note: openingStock from frontend is ignored - we calculate it from inventory
    const {
      date, closingStock, sale, cashCollected, upi, miscellaneous, miscellaneousType,
      miscellaneousCash, miscellaneousUPI,
      galaBalanceToday, credit, creditTaken, dailyExpenses, remarks
    } = req.body;

    const validationError = validateSalePayload({
      closingStock,
      sale,
      cashCollected,
      upi,
      miscellaneous,
      miscellaneousCash,
      miscellaneousUPI,
      galaBalanceToday,
      credit,
      creditTaken,
      dailyExpenses
    });
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    await client.query('BEGIN');

    console.log('=== CREATE SALE REQUEST ===');
    console.log('Closing Stock:', closingStock);
    console.log('Sale:', sale);
    console.log('Credit (credit given):', credit);
    console.log('Credit Collected:', creditTaken);
    console.log('Daily Expenses:', dailyExpenses);

    const organisationId = req.user.organisationId;
    const userId = req.user.role === 'user' ? req.user.id : req.body.userId;

    // Parse the sale date first
    let saleDate;
    if (date) {
      const parsedDate = new Date(date);
      const year = parsedDate.getFullYear();
      const month = String(parsedDate.getMonth() + 1).padStart(2, '0');
      const day = String(parsedDate.getDate()).padStart(2, '0');
      saleDate = `${year}-${month}-${day}`;
    } else {
      const today = new Date();
      const year = today.getFullYear();
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const day = String(today.getDate()).padStart(2, '0');
      saleDate = `${year}-${month}-${day}`;
    }

    // Auto-fetch opening stock from inventory table
    console.log('Fetching inventory for opening stock...');
    const inventory = await db.getInventoryByOrganisationId(organisationId, client);

    // Check if there were any orders on this date (optimized: only fetch orders for the specific date)
    const ordersQuery = await client.query(
      `SELECT * FROM orders WHERE organisation_id = $1 AND order_date = $2`,
      [organisationId, saleDate]
    );
    const ordersOnSameDate = ordersQuery.rows;

    console.log(`Found ${ordersOnSameDate.length} orders on date ${saleDate}`);

    // Calculate opening stock: current inventory minus orders placed on same day
    const openingStock = inventory.map(item => {
      let openingQty = item.qty || 0;

      // Subtract quantities from orders placed on the same date
      ordersOnSameDate.forEach(order => {
        if (order.order_data && Array.isArray(order.order_data)) {
          order.order_data.forEach(orderItem => {
            if (orderItem.product_id === item.product_id) {
              openingQty -= parseFloat(orderItem.qty || 0);
            }
          });
        }
      });

      return {
        product_id: item.product_id,
        opening_stock: openingQty
      };
    });

    console.log('Opening Stock (inventory - same day orders):', openingStock);

    // For regular users, always check for duplicates (optimized: query only for specific user and date)
    if (req.user.role === 'user') {
      if (!userId) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'User ID is required' });
      }

      // Optimized: Check for duplicate with a single targeted query instead of fetching all sales
      const duplicateCheck = await client.query(
        `SELECT id FROM sales WHERE user_id = $1 AND DATE(date) = DATE($2)`,
        [userId, saleDate]
      );

      if (duplicateCheck.rows.length > 0) {
        console.log(`Duplicate sale detected for user ${userId} on date ${saleDate}`);
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Sale already exists for this date. You can only submit one sale report per day. | इस तारीख के लिए बिक्री पहले से मौजूद है। आप प्रति दिन केवल एक बिक्री रिपोर्ट सबमिट कर सकते हैं।'
        });
      }
    }

    // Verify all referenced credit holders belong to this organisation
    if (Array.isArray(credit)) {
      for (const creditItem of credit) {
        if (creditItem.credit_holder_id && creditItem.creditgiven) {
          await assertCreditHolderAccess(creditItem.credit_holder_id, organisationId, client);
        }
      }
    }
    if (Array.isArray(creditTaken)) {
      for (const takenItem of creditTaken) {
        if (takenItem.creditHolderId && takenItem.amount) {
          await assertCreditHolderAccess(takenItem.creditHolderId, organisationId, client);
        }
      }
    }

    // Set status based on user role: 'pending' for users, 'approved' for admins
    const status = req.user.role === 'user' ? 'pending' : 'approved';

    const newSale = await db.createSale({
      organisationId,
      userId,
      date,
      openingStock,
      closingStock,
      sale,
      cashCollected: cashCollected || 0,
      upi: upi || 0,
      miscellaneous: miscellaneous || 0,
      miscellaneousType: miscellaneousType || 'cash',
      miscellaneousCash: miscellaneousCash || 0,
      miscellaneousUPI: miscellaneousUPI || 0,
      galaBalanceToday: galaBalanceToday || 0,
      credit,
      creditTaken,
      remarks,
      status
    }, client);

    // Only update inventory and credit for approved sales (admin-created)
    // Pending sales will be processed after admin approval
    if (status === 'approved') {
      // Update inventory: inventory_new = inventory_old - sale
      console.log('Updating inventory after sale...');
      if (Array.isArray(sale) && sale.length > 0) {
        for (const saleItem of sale) {
          if (saleItem.product_id && saleItem.sale) {
            const saleQty = parseFloat(saleItem.sale);
            await db.decrementInventory(organisationId, saleItem.product_id, saleQty, client);
            console.log(`Decreased inventory for product ${saleItem.product_id} by ${saleQty}`);
          }
        }
      }

      // Update credit holder outstanding: add credit given to outstanding amount
      console.log('Updating credit holder outstanding amounts...');
      console.log('Credit array:', credit);
      console.log('Credit is array?', Array.isArray(credit));
      console.log('Credit length:', credit?.length);

      if (Array.isArray(credit) && credit.length > 0) {
        console.log('Processing credit entries...');
        for (const creditItem of credit) {
          console.log('Processing credit item:', creditItem);
          if (creditItem.credit_holder_id && creditItem.creditgiven) {
            const creditAmount = parseFloat(creditItem.creditgiven);
            console.log(`Processing credit: ${creditAmount} for holder ${creditItem.credit_holder_id}`);

            // Get current outstanding before incrementing
            const creditHolder = await assertCreditHolderAccess(creditItem.credit_holder_id, organisationId, client);
            const previousOutstanding = parseFloat(creditHolder.amount_payable || 0);
            console.log(`Previous outstanding: ${previousOutstanding}`);

            // Increment outstanding
            await db.incrementCreditHolderOutstanding(creditItem.credit_holder_id, creditAmount, client);
            const newOutstanding = previousOutstanding + creditAmount;
            console.log(`Added ${creditAmount} to credit holder ${creditItem.credit_holder_id} outstanding`);
            console.log(`New outstanding: ${newOutstanding}`);

            // Record transaction history
            console.log('Creating credit collection history entry...');
            const historyEntry = await db.createCreditCollectionHistory({
              organisationId,
              creditHolderId: creditItem.credit_holder_id,
              amountCollected: creditAmount,
              previousOutstanding: previousOutstanding,
              newOutstanding: newOutstanding,
              collectedBy: req.user.id,
              notes: null,
              transactionType: 'given',
              saleId: newSale.id
            }, client);
            console.log('Created history entry:', historyEntry);
          } else {
            console.log('Skipping credit item - missing credit_holder_id or creditgiven');
          }
        }
      } else {
        console.log('No credit to process (not array or empty)');
      }

      // Process credit Collected (collected on shop)
      console.log('Processing credit Collected entries...');
      if (Array.isArray(creditTaken) && creditTaken.length > 0) {
        for (const takenItem of creditTaken) {
          if (takenItem.creditHolderId && takenItem.amount && takenItem.collectedIn) {
            const takenAmount = parseFloat(takenItem.amount);
            console.log(`Processing credit Collected: ${takenAmount} from holder ${takenItem.creditHolderId}`);

            // Get current outstanding before decrementing
            const creditHolder = await assertCreditHolderAccess(takenItem.creditHolderId, organisationId, client);
            const previousOutstanding = parseFloat(creditHolder.amount_payable || 0);

            // Decrement outstanding (collecting credit)
            await db.decrementCreditHolderOutstanding(takenItem.creditHolderId, takenAmount, client);
            const newOutstanding = Math.max(0, previousOutstanding - takenAmount);
            console.log(`Reduced ${takenAmount} from credit holder ${takenItem.creditHolderId} outstanding`);

            // Record transaction history with collection_type='collected_on_shop'
            await db.createCreditCollectionHistory({
              organisationId,
              creditHolderId: takenItem.creditHolderId,
              amountCollected: takenAmount,
              previousOutstanding: previousOutstanding,
              newOutstanding: newOutstanding,
              collectedBy: req.user.id,
              notes: 'Collected on shop during sales',
              transactionType: 'collected',
              saleId: newSale.id,
              collectedIn: takenItem.collectedIn, // 'cash_balance' or 'bank_balance'
              collectionType: 'collected_on_shop'
            }, client);
            console.log(`Recorded credit Collected in history as 'collected_on_shop'`);
          }
        }
      }

      // Save daily expenses
      console.log('Processing daily expenses...');
      if (Array.isArray(dailyExpenses) && dailyExpenses.length > 0) {
        for (const expense of dailyExpenses) {
          if (expense.name && expense.amount) {
            await db.createDailyExpense({
              organisationId,
              saleId: newSale.id,
              name: expense.name,
              description: expense.description || null,
              amount: parseFloat(expense.amount),
              expenseDate: date || new Date()
            }, client);
            console.log(`Created expense: ${expense.name} - ₹${expense.amount}`);
          }
        }
      }
    } else {
      console.log('Sale created with pending status - waiting for admin approval');

      // For pending sales, save dailyExpenses
      // Note: creditTaken is already saved in sales.credit_taken column
      console.log('Processing daily expenses for pending sale...');
      if (Array.isArray(dailyExpenses) && dailyExpenses.length > 0) {
        for (const expense of dailyExpenses) {
          if (expense.name && expense.amount) {
            await db.createDailyExpense({
              organisationId,
              saleId: newSale.id,
              name: expense.name,
              description: expense.description || null,
              amount: parseFloat(expense.amount),
              expenseDate: date || new Date()
            }, client);
            console.log(`Created expense (pending): ${expense.name} - ₹${expense.amount}`);
          }
        }
      }
    }

    await client.query('COMMIT');
    res.status(201).json(newSale);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error creating sale:', error);
    if (error.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    // Check if it's an inventory validation error
    if (error.message && error.message.includes('Insufficient inventory')) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

const updateSale = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { id } = req.params;
    const { date, openingStock, closingStock, sale, cashCollected, upi, credit, remarks } = req.body;

    const existingSale = await db.getSaleById(id, client);

    if (!existingSale) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Sale not found' });
    }

    // Check if sale belongs to user's organisation
    if (existingSale.organisation_id !== req.user.organisationId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Access denied' });
    }

    // Users can only update their own sales
    if (req.user.role === 'user' && existingSale.user_id !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Access denied' });
    }

    // Users cannot edit reports once an admin has approved them
    if (req.user.role === 'user' && existingSale.status === 'approved') {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Approved sales cannot be modified by salesperson' });
    }

    const validationError = validateSalePayload({ closingStock, sale, cashCollected, upi, credit });
    if (validationError) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: validationError });
    }

    // Only adjust inventory and credit holders if the sale is already approved
    if (existingSale.status === 'approved') {
      // Handle inventory adjustments if sale data changed
      if (sale !== undefined && Array.isArray(sale)) {
        const oldSale = existingSale.sale || [];
        console.log('Adjusting inventory for sale update...');

        // First, reverse the old sale (add back to inventory)
        for (const oldItem of oldSale) {
          if (oldItem.product_id && oldItem.sale) {
            const oldSaleQty = parseFloat(oldItem.sale);
            await db.incrementInventory(existingSale.organisation_id, oldItem.product_id, oldSaleQty, client);
            console.log(`Added back ${oldSaleQty} to inventory for product ${oldItem.product_id}`);
          }
        }

        // Then, apply the new sale (subtract from inventory)
        for (const newItem of sale) {
          if (newItem.product_id && newItem.sale) {
            const newSaleQty = parseFloat(newItem.sale);
            await db.decrementInventory(existingSale.organisation_id, newItem.product_id, newSaleQty, client);
            console.log(`Decreased inventory for product ${newItem.product_id} by ${newSaleQty}`);
          }
        }
      }

      // Handle credit holder adjustments if credit data changed
      if (credit !== undefined && Array.isArray(credit)) {
        const oldCredit = existingSale.credit || [];
        console.log('Adjusting credit holder amounts for sale update...');

        // First, reverse the old credit (subtract from credit holder outstanding)
        for (const oldItem of oldCredit) {
          if (oldItem.credit_holder_id && oldItem.creditgiven) {
            const oldCreditAmount = parseFloat(oldItem.creditgiven);
            const holder = await db.getCreditHolderById(oldItem.credit_holder_id, client);
            const prev = parseFloat(holder?.amount_payable || 0);
            await db.decrementCreditHolderOutstanding(oldItem.credit_holder_id, oldCreditAmount, client);
            await db.createCreditCollectionHistory({
              organisationId: existingSale.organisation_id,
              creditHolderId: oldItem.credit_holder_id,
              amountCollected: oldCreditAmount,
              previousOutstanding: prev,
              newOutstanding: Math.max(0, prev - oldCreditAmount),
              collectedBy: req.user.id,
              notes: 'Credit given reversed - Sale updated',
              transactionType: 'collected',
              saleId: id,
              collectionType: 'regular'
            }, client);
          }
        }

        // Then, apply the new credit (add to credit holder outstanding)
        for (const newItem of credit) {
          if (newItem.credit_holder_id && newItem.creditgiven) {
            const newCreditAmount = parseFloat(newItem.creditgiven);
            const holder = await assertCreditHolderAccess(newItem.credit_holder_id, existingSale.organisation_id, client);
            const prev = parseFloat(holder.amount_payable || 0);
            await db.incrementCreditHolderOutstanding(newItem.credit_holder_id, newCreditAmount, client);
            await db.createCreditCollectionHistory({
              organisationId: existingSale.organisation_id,
              creditHolderId: newItem.credit_holder_id,
              amountCollected: newCreditAmount,
              previousOutstanding: prev,
              newOutstanding: prev + newCreditAmount,
              collectedBy: req.user.id,
              notes: 'Credit given - Sale updated',
              transactionType: 'given',
              saleId: id,
              collectionType: 'regular'
            }, client);
          }
        }
      }
    }

    const updates = {};
    if (date !== undefined) updates.date = date;
    if (openingStock !== undefined) updates.openingStock = openingStock;
    if (closingStock !== undefined) updates.closingStock = closingStock;
    if (sale !== undefined) updates.sale = sale;
    if (cashCollected !== undefined) updates.cashCollected = cashCollected;
    if (upi !== undefined) updates.upi = upi;
    if (credit !== undefined) updates.credit = credit;
    if (remarks !== undefined) updates.remarks = remarks;

    const updatedSale = await db.updateSale(id, updates, client);
    await client.query('COMMIT');
    res.json(updatedSale);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    if (error.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    // Check if it's an inventory validation error
    if (error.message && error.message.includes('Insufficient inventory')) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

const approveSale = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { id } = req.params;
    const {
      date, openingStock, closingStock, sale, cashCollected, upi, credit, remarks,
      creditTaken, dailyExpenses, miscellaneousCash, miscellaneousUPI,
      miscellaneousType, galaBalanceToday
    } = req.body;

    console.log('=== APPROVE SALE REQUEST ===');
    console.log('Sale ID:', id);
    console.log('Updated data:', { date, cashCollected, upi, credit, creditTaken, remarks });

    const existingSale = await db.getSaleById(id, client);

    if (!existingSale) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Sale not found' });
    }

    // Check if sale belongs to user's organisation
    if (existingSale.organisation_id !== req.user.organisationId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Access denied' });
    }

    // Only admins can approve sales
    if (req.user.role !== 'admin') {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Only admins can approve sales' });
    }

    // Check if sale is already approved
    if (existingSale.status === 'approved') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Sale is already approved' });
    }

    const organisationId = req.user.organisationId;

    const approvalValidationError = validateSalePayload({
      closingStock,
      sale,
      cashCollected,
      upi,
      miscellaneousCash,
      miscellaneousUPI,
      galaBalanceToday,
      credit,
      creditTaken,
      dailyExpenses
    });
    if (approvalValidationError) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: approvalValidationError });
    }

    // If date is being changed, check for conflicts with other sales by the same user
    if (date !== undefined) {
      // Parse existing date
      const existingDate = new Date(existingSale.date);
      const existingYear = existingDate.getFullYear();
      const existingMonth = String(existingDate.getMonth() + 1).padStart(2, '0');
      const existingDay = String(existingDate.getDate()).padStart(2, '0');
      const existingDateStr = `${existingYear}-${existingMonth}-${existingDay}`;

      // Parse the new date
      const newDate = new Date(date);
      const newYear = newDate.getFullYear();
      const newMonth = String(newDate.getMonth() + 1).padStart(2, '0');
      const newDay = String(newDate.getDate()).padStart(2, '0');
      const newDateStr = `${newYear}-${newMonth}-${newDay}`;

      // Only check if date actually changed
      if (existingDateStr !== newDateStr) {
        // Optimized: Check for conflicting sale with a single targeted query
        const conflictCheck = await client.query(
          `SELECT id FROM sales WHERE user_id = $1 AND DATE(date) = DATE($2) AND id != $3`,
          [existingSale.user_id, newDateStr, id]
        );

        if (conflictCheck.rows.length > 0) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            error: 'Cannot change date: Another sale already exists for this user on the selected date. | तारीख बदल नहीं सकते: इस उपयोगकर्ता के लिए चयनित तारीख पर पहले से बिक्री मौजूद है।'
          });
        }
      }
    }

    // Update the sale with admin's changes (if any) and set status to approved
    const updates = { status: 'approved' };
    if (date !== undefined) updates.date = date;
    if (openingStock !== undefined) updates.openingStock = openingStock;
    if (closingStock !== undefined) updates.closingStock = closingStock;
    if (sale !== undefined) updates.sale = sale;
    if (cashCollected !== undefined) updates.cashCollected = cashCollected;
    if (upi !== undefined) updates.upi = upi;
    if (credit !== undefined) updates.credit = credit;
    if (creditTaken !== undefined) updates.creditTaken = creditTaken;
    if (remarks !== undefined) updates.remarks = remarks;
    if (miscellaneousCash !== undefined) updates.miscellaneousCash = miscellaneousCash;
    if (miscellaneousUPI !== undefined) updates.miscellaneousUPI = miscellaneousUPI;
    if (miscellaneousType !== undefined) updates.miscellaneousType = miscellaneousType;
    if (galaBalanceToday !== undefined) updates.galaBalanceToday = galaBalanceToday;

    const updatedSale = await db.updateSale(id, updates, client);

    // Use the updated sale data for inventory and credit processing
    const finalSale = updates.sale || existingSale.sale;
    const finalCredit = updates.credit || existingSale.credit;
    const finalCreditTaken = creditTaken || existingSale.credit_taken || [];

    // Update inventory: inventory_new = inventory_old - sale
    console.log('Updating inventory after approval...');
    if (Array.isArray(finalSale) && finalSale.length > 0) {
      for (const saleItem of finalSale) {
        if (saleItem.product_id && saleItem.sale) {
          const saleQty = parseFloat(saleItem.sale);
          await db.decrementInventory(organisationId, saleItem.product_id, saleQty, client);
          console.log(`Decreased inventory for product ${saleItem.product_id} by ${saleQty}`);
        }
      }
    }

    // Update credit holder outstanding: add credit given to outstanding amount
    console.log('Updating credit holder outstanding amounts (credit given)...');
    if (Array.isArray(finalCredit) && finalCredit.length > 0) {
      for (const creditItem of finalCredit) {
        if (creditItem.credit_holder_id && creditItem.creditgiven) {
          const creditAmount = parseFloat(creditItem.creditgiven);

          // Get current outstanding before incrementing
          const creditHolder = await assertCreditHolderAccess(creditItem.credit_holder_id, organisationId, client);
          const previousOutstanding = parseFloat(creditHolder.amount_payable || 0);

          // Increment outstanding
          await db.incrementCreditHolderOutstanding(creditItem.credit_holder_id, creditAmount, client);
          const newOutstanding = previousOutstanding + creditAmount;
          console.log(`Added ${creditAmount} to credit holder ${creditItem.credit_holder_id} outstanding`);

          // Record transaction history
          await db.createCreditCollectionHistory({
            organisationId,
            creditHolderId: creditItem.credit_holder_id,
            amountCollected: creditAmount,
            previousOutstanding: previousOutstanding,
            newOutstanding: newOutstanding,
            collectedBy: req.user.id,
            notes: 'Credit given - Approved from pending sale',
            transactionType: 'given',
            saleId: updatedSale.id,
            collectionType: 'regular'
          }, client);
        }
      }
    }

    // Process credit Collected: deduct from outstanding amount
    // Note: creditTaken is now in sales.credit_taken column
    console.log('Processing credit Collected (credit collected on shop)...');

    if (Array.isArray(finalCreditTaken) && finalCreditTaken.length > 0) {
      for (const creditTakenItem of finalCreditTaken) {
        if (creditTakenItem.creditHolderId && creditTakenItem.amount) {
          const collectionAmount = parseFloat(creditTakenItem.amount);
          const collectedIn = creditTakenItem.collectedIn || 'cash_balance';

          // Get current outstanding before decrementing
          const creditHolder = await assertCreditHolderAccess(creditTakenItem.creditHolderId, organisationId, client);
          const previousOutstanding = parseFloat(creditHolder.amount_payable || 0);

          // Decrement outstanding
          await db.decrementCreditHolderOutstanding(creditTakenItem.creditHolderId, collectionAmount, client);
          const newOutstanding = Math.max(0, previousOutstanding - collectionAmount);
          console.log(`Deducted ${collectionAmount} from credit holder ${creditTakenItem.creditHolderId} outstanding`);

          // Record transaction history
          await db.createCreditCollectionHistory({
            organisationId,
            creditHolderId: creditTakenItem.creditHolderId,
            amountCollected: collectionAmount,
            previousOutstanding: previousOutstanding,
            newOutstanding: newOutstanding,
            collectedBy: req.user.id,
            notes: 'Credit collected on shop - Approved from pending sale',
            transactionType: 'collected',
            saleId: updatedSale.id,
            collectedIn: collectedIn,
            collectionType: 'collected_on_shop'
          }, client);
        }
      }
    }

    // Process daily expenses - update if provided in approval (including empty array [])
    console.log('Processing daily expenses...');

    if (Array.isArray(dailyExpenses) || dailyExpenses === null) {
      // Delete existing expenses for this sale
      const existingExpenses = await db.getDailyExpensesBySaleId(id, client);

      if (existingExpenses.length > 0) {
        console.log(`Found ${existingExpenses.length} existing daily expenses - deleting to update`);
        for (const expense of existingExpenses) {
          await db.deleteDailyExpense(expense.id, client);
        }
      }

      // Create new expenses from approval form
      if (Array.isArray(dailyExpenses)) {
        for (const expense of dailyExpenses) {
          if (expense.name && expense.amount) {
            await db.createDailyExpense({
              organisationId,
              saleId: updatedSale.id,
              name: expense.name,
              description: expense.description || '',
              amount: parseFloat(expense.amount),
              expenseDate: updates.date || existingSale.date
            }, client);
            console.log(`Created daily expense: ${expense.name} - ${expense.amount}`);
          }
        }
      }
    } else if (updates.date) {
      await client.query(
        `UPDATE daily_expenses SET expense_date = $1 WHERE sale_id = $2`,
        [updates.date, id]
      );
    }

    // Recalculate cash_collected based on final approved values
    console.log('Recalculating cash_collected after approval...');

    // Get the final values after all updates
    const finalSaleData = await db.getSaleById(id, client);
    const finalExpenses = await db.getDailyExpensesBySaleId(id, client);

    // Calculate total sales from sale items - need to get product prices
    let totalSales = 0;
    if (Array.isArray(finalSaleData.sale) && finalSaleData.sale.length > 0) {
      for (const item of finalSaleData.sale) {
        if (item.product_id && item.sale) {
          const product = await db.getProductById(item.product_id, client);
          if (product && product.sale_price) {
            totalSales += parseFloat(item.sale) * parseFloat(product.sale_price);
          }
        }
      }
    }

    // Calculate total credit given
    let totalCreditGiven = 0;
    if (Array.isArray(finalSaleData.credit) && finalSaleData.credit.length > 0) {
      finalSaleData.credit.forEach(item => {
        if (item.creditgiven) {
          totalCreditGiven += parseFloat(item.creditgiven);
        }
      });
    }

    // Calculate credit collected in cash
    let creditCollectedCash = 0;
    const finalCreditTakenData = finalSaleData.credit_taken || [];
    if (Array.isArray(finalCreditTakenData) && finalCreditTakenData.length > 0) {
      finalCreditTakenData.forEach(item => {
        if (item.collectedIn === 'cash_balance' && item.amount) {
          creditCollectedCash += parseFloat(item.amount);
        }
      });
    }

    // Calculate total expenses
    let totalExpenses = 0;
    if (Array.isArray(finalExpenses) && finalExpenses.length > 0) {
      finalExpenses.forEach(exp => {
        if (exp.amount) {
          totalExpenses += parseFloat(exp.amount);
        }
      });
    }

    // Get misc cash and UPI values
    const miscCash = parseFloat(finalSaleData.miscellaneous_cash || 0);
    const miscUPI = parseFloat(finalSaleData.miscellaneous_upi || 0);
    const upiValue = parseFloat(finalSaleData.upi || 0);

    // Calculate credit collected in UPI
    let creditCollectedUPI = 0;
    if (Array.isArray(finalCreditTakenData) && finalCreditTakenData.length > 0) {
      finalCreditTakenData.forEach(item => {
        if (item.collectedIn === 'bank_balance' && item.amount) {
          creditCollectedUPI += parseFloat(item.amount);
        }
      });
    }

    // Calculate UPI sales and cash sales
    // upiValue includes: UPI from sales + credit collected via UPI + misc UPI
    // So we need to subtract credit and misc to get just the sales portion
    const upiSales = Math.max(0, upiValue - creditCollectedUPI - miscUPI);
    const cashSales = Math.max(0, totalSales - upiSales + miscCash);

    // Calculate final cash_collected
    const recalculatedCashCollected = Math.max(0, cashSales + creditCollectedCash - totalCreditGiven - totalExpenses);

    console.log('Cash collected recalculation:', {
      totalSales,
      upiValue,
      upiSales,
      cashSales,
      creditCollectedCash,
      creditCollectedUPI,
      totalCreditGiven,
      totalExpenses,
      miscCash,
      miscUPI,
      recalculatedCashCollected
    });

    // Update cash_collected with recalculated value
    await db.updateSale(id, { cashCollected: recalculatedCashCollected }, client);

    const finalUpdatedSale = await db.getSaleById(id, client);
    await client.query('COMMIT');
    res.json({ message: 'Sale approved successfully', sale: finalUpdatedSale });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error approving sale:', error);
    if (error.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    // Check if it's an inventory validation error
    if (error.message && error.message.includes('Insufficient inventory')) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

const deleteSale = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { id } = req.params;
    const organisationId = req.user.organisationId;

    // Only admins can delete sales
    if (req.user.role !== 'admin') {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Only admins can delete sales reports' });
    }

    const sale = await db.getSaleById(id, client);

    if (!sale) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Sale not found' });
    }

    // Check if sale belongs to user's organisation
    if (sale.organisation_id !== organisationId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Access denied' });
    }

    console.log('=== DELETE/REJECT SALE ===');
    console.log('Sale ID:', id);
    console.log('Sale Status:', sale.status);

    // If sale is approved, we need to reverse all changes
    if (sale.status === 'approved') {
      console.log('Sale is approved - reversing all changes...');

      // 0. Reverse balance allocation if balances were allocated for this sale
      const existingBalance = await db.getBalanceBySalesId(id, client);
      if (existingBalance) {
        await client.query(
          `DELETE FROM balance_transactions WHERE reference_id = $1 AND reference_table = 'balances'`,
          [id]
        );
        await db.incrementOrganisationBalances(organisationId, {
          cashBalance: -parseFloat(existingBalance.cash_balance || 0),
          bankBalance: -parseFloat(existingBalance.bank_balance || 0),
          galaBalance: -parseFloat(existingBalance.gala_balance || 0)
        }, client);
      }

      // 1. Reverse inventory changes (add back the sold quantities)
      console.log('Reversing inventory changes...');
      if (Array.isArray(sale.sale) && sale.sale.length > 0) {
        for (const saleItem of sale.sale) {
          if (saleItem.product_id && saleItem.sale) {
            const saleQty = parseFloat(saleItem.sale);
            await db.incrementInventory(organisationId, saleItem.product_id, saleQty, client);
            console.log(`Added back ${saleQty} to inventory for product ${saleItem.product_id}`);
          }
        }
      }

      // 2. Reverse credit given (deduct from credit holders' outstanding)
      console.log('Reversing credit given...');
      if (Array.isArray(sale.credit) && sale.credit.length > 0) {
        for (const creditItem of sale.credit) {
          if (creditItem.credit_holder_id && creditItem.creditgiven) {
            const creditAmount = parseFloat(creditItem.creditgiven);

            // Get current outstanding before decrementing
            const creditHolder = await db.getCreditHolderById(creditItem.credit_holder_id, client);
            const previousOutstanding = parseFloat(creditHolder.amount_payable || 0);

            // Decrement outstanding (reverse the credit given)
            await db.decrementCreditHolderOutstanding(creditItem.credit_holder_id, creditAmount, client);
            const newOutstanding = Math.max(0, previousOutstanding - creditAmount);
            console.log(`Reversed credit given: deducted ${creditAmount} from credit holder ${creditItem.credit_holder_id}`);

            // Record transaction history
            await db.createCreditCollectionHistory({
              organisationId,
              creditHolderId: creditItem.credit_holder_id,
              amountCollected: creditAmount,
              previousOutstanding: previousOutstanding,
              newOutstanding: newOutstanding,
              collectedBy: req.user.id,
              notes: 'Credit given reversed - Sale rejected/deleted',
              transactionType: 'collected', // Reversing "given" is like "collected"
              saleId: null, // Sale will be deleted
              collectionType: 'regular'
            }, client);
          }
        }
      }

      // 3. Reverse credit collected (add back to credit holders' outstanding)
      console.log('Reversing credit collected...');
      const creditTaken = sale.credit_taken || [];
      if (Array.isArray(creditTaken) && creditTaken.length > 0) {
        for (const creditTakenItem of creditTaken) {
          if (creditTakenItem.creditHolderId && creditTakenItem.amount) {
            const collectionAmount = parseFloat(creditTakenItem.amount);

            // Get current outstanding before incrementing
            const creditHolder = await db.getCreditHolderById(creditTakenItem.creditHolderId, client);
            const previousOutstanding = parseFloat(creditHolder.amount_payable || 0);

            // Increment outstanding (reverse the collection)
            await db.incrementCreditHolderOutstanding(creditTakenItem.creditHolderId, collectionAmount, client);
            const newOutstanding = previousOutstanding + collectionAmount;
            console.log(`Reversed credit collected: added ${collectionAmount} back to credit holder ${creditTakenItem.creditHolderId}`);

            // Record transaction history
            await db.createCreditCollectionHistory({
              organisationId,
              creditHolderId: creditTakenItem.creditHolderId,
              amountCollected: collectionAmount,
              previousOutstanding: previousOutstanding,
              newOutstanding: newOutstanding,
              collectedBy: req.user.id,
              notes: 'Credit collection reversed - Sale rejected/deleted',
              transactionType: 'given', // Reversing "collected" is like "given"
              saleId: null, // Sale will be deleted
              collectionType: 'regular'
            }, client);
          }
        }
      }
    }

    // 4. Delete the sale (this will cascade delete balances and daily_expenses)
    console.log('Deleting sale record...');
    await db.deleteSale(id, client);

    await client.query('COMMIT');
    console.log('Sale deleted successfully');
    res.json({
      message: 'Sale report rejected and deleted successfully. All changes have been reversed.',
      reversedInventory: sale.status === 'approved',
      reversedCredit: sale.status === 'approved'
    });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error deleting sale:', error);
    res.status(500).json({ error: 'Server error while deleting sale' });
  } finally {
    client.release();
  }
};

module.exports = { getAllSales, getSale, createSale, updateSale, deleteSale, approveSale };
