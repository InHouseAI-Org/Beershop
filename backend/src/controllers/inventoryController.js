const db = require('../models/data');
const { createTimer } = require('../utils/timing');

const getAllInventory = async (req, res) => {
  const timer = createTimer('GET /api/inventory');
  try {
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    const inventory = await timer.measureDb(() => db.getInventoryByOrganisationId(organisationId));
    timer.finish();
    res.json(inventory);
  } catch (error) {
    timer.finish();
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

const getInventoryByProduct = async (req, res) => {
  try {
    const { productId } = req.params;
    const inventory = await db.getInventoryByProductId(productId);

    if (!inventory) {
      return res.status(404).json({ error: 'Inventory not found' });
    }

    // Check if inventory belongs to user's organisation
    if (inventory.organisation_id !== req.user.organisationId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(inventory);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

const updateInventory = async (req, res) => {
  try {
    const { id } = req.params;
    const { qty } = req.body;

    if (qty === undefined || qty === null) {
      return res.status(400).json({ error: 'Quantity is required' });
    }

    // First, get the existing inventory to check organisation
    const existingInventory = await db.getInventoryById(id);

    if (!existingInventory) {
      return res.status(404).json({ error: 'Inventory not found' });
    }

    // Check if inventory belongs to user's organisation
    if (existingInventory.organisation_id !== req.user.organisationId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const parsedQty = Number(qty);
    if (String(qty).trim() === '' || !Number.isFinite(parsedQty) || parsedQty < 0) {
      return res.status(400).json({ error: 'Quantity must be a valid non-negative number' });
    }

    const updatedInventory = await db.updateInventoryById(id, Math.trunc(parsedQty));

    res.json(updatedInventory);
  } catch (error) {
    console.error(error);
    // Check if it's a validation error
    if (error.message && error.message.includes('cannot be negative')) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Server error' });
  }
};

const createInventory = async (req, res) => {
  try {
    const { productId, qty } = req.body;
    const organisationId = req.user.organisationId;

    if (!productId || qty === undefined || qty === null) {
      return res.status(400).json({ error: 'Product ID and quantity are required' });
    }

    // Verify product belongs to user's organisation
    const product = await db.getProductById(productId);
    if (!product || product.organisation_id !== organisationId) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const parsedQty = Number(qty);
    if (String(qty).trim() === '' || !Number.isFinite(parsedQty) || parsedQty < 0) {
      return res.status(400).json({ error: 'Quantity must be a valid non-negative number' });
    }

    // Use upsert to create or update inventory
    const inventory = await db.upsertInventory({
      organisationId,
      productId,
      qty: Math.trunc(parsedQty)
    });

    res.status(201).json(inventory);
  } catch (error) {
    console.error(error);
    if (error.message && error.message.includes('cannot be negative')) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Server error' });
  }
};

const getLowInventoryAlerts = async (req, res) => {
  try {
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    const inventory = await db.getInventoryByOrganisationId(organisationId);
    const lowInventory = inventory.filter(item => item.is_low_stock && item.alert_qty > 0);

    res.json(lowInventory);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

module.exports = { getAllInventory, getInventoryByProduct, updateInventory, createInventory, getLowInventoryAlerts };
